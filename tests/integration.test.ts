import assert from "node:assert/strict";
import test from "node:test";
import type { Board } from "../shared/staff";
import { call, denied, fixture, report, type Progress } from "./fixture";

test("employees and leads submit short personal reports and management tools exclude assignment and review", async (t) => {
  const f = await fixture(t);
  for (const table of ["tasks", "settings"]) {
    assert.equal(f.db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name=?").get(table), undefined);
  }
  const { token: leadToken } = await f.api<{ token: string }>("lead-token", "POST", {});
  const lead = await f.connect(leadToken);
  const capabilities = (await lead.listTools()).tools;
  const tools = capabilities.map(({ name }) => name).sort();
  assert.deepEqual(tools, [
    "get_progress_event",
    "issue_employee_token",
    "list_employees",
    "list_progress",
    "list_units",
    "list_work_types",
    "report_progress",
    "revoke_employee_token",
    "set_unit",
    "set_work_type",
    "upsert_employee",
  ]);
  assert.deepEqual(Object.keys(capabilities.find(({ name }) => name === "report_progress")?.inputSchema.properties ?? {}).sort(),
    ["event_key", "summary", "unit", "work_type"]);
  assert.deepEqual(Object.keys(capabilities.find(({ name }) => name === "list_progress")?.inputSchema.properties ?? {}).sort(),
    ["cursor", "employee_id", "limit", "unit", "work_type"]);

  await call(lead, "upsert_employee", { id: "author", name: "Writer", role: "Writing", kind: "support" });
  const { token } = await call<{ token: string }>(lead, "issue_employee_token", { employeeId: "author" });
  const author = await f.connect(token);
  assert.deepEqual(
    (await author.listTools()).tools.map(({ name }) => name).sort(),
    ["list_work_types", "report_progress", "start_work", "sync_status"],
  );

  const input = report("first-entry", "Organized the project materials");
  const [first, retry] = await Promise.all([
    call<Progress>(author, "report_progress", input),
    call<Progress>(author, "report_progress", input),
  ]);
  assert.deepEqual(retry, first);
  assert.equal(first.employee_id, "author");
  assert.equal(first.employee_name, "Writer");
  assert.equal("status" in first, false);
  assert.equal(first.summary, input.summary);
  assert(Number.isFinite(Date.parse(first.at)));
  const record = f.db.prepare("SELECT * FROM work_records WHERE id=?").get(first.event_id);
  assert(record);
  assert.equal("status" in record, false);

  await denied(author, "report_progress", { ...input, summary: "Reusing an event key must not overwrite the original report" });
  await denied(author, "report_progress", { ...report("legacy-task"), task_id: "old-task-field" });
  await denied(author, "report_progress", { ...report("legacy-status"), status: "working" });
  await denied(author, "report_progress", { ...report("upload"), evidence: [{ kind: "file", value: "large" }] });

  const maximum = "😀".repeat(200);
  const accepted = await call<Progress>(author, "report_progress", report("unicode-max", maximum));
  assert.equal([...accepted.summary].length, 200);
  const tooLong = await author.callTool({ name: "report_progress", arguments: report("unicode-over", maximum + "😀") });
  assert.equal(tooLong.isError, true);

  const source = await call<Progress>(author, "report_progress", report("source", "Requested the source materials"));
  const latestReport = await call<Progress>(author, "report_progress", report("summary", "Compiled the materials received"));
  const latest = await f.board();
  assert.deepEqual(latest.employees, [{ id: "author", name: "Writer", role: "Writing", lastReportAt: latestReport.at }]);

  const page = await call<{ events: Progress[]; next_cursor: string | null }>(lead, "list_progress", { employee_id: "author" });
  assert.deepEqual(page.events.map((event) => event.event_id), [latestReport.event_id, source.event_id, accepted.event_id, first.event_id]);
  assert(page.events.every((event) => event.employee_id === "author"));
  await denied(lead, "list_progress", { status: "done" });
  await denied(lead, "list_progress", { since: first.at });

  const detail = await call<{ event: Progress }>(lead, "get_progress_event", { event_id: first.event_id });
  assert.deepEqual(detail.event, first);
  await denied(lead, "get_progress_event", { task_id: "old-task", event_id: first.event_id });
  await denied(lead, "create_task", {});
  await denied(lead, "review_task", {});
  await denied(lead, "reassign_task", {});
  await denied(author, "list_progress");

  await call(lead, "revoke_employee_token", { employeeId: "author" });
  await denied(author, "report_progress", report("after-revoke"));
  const history = await call<{ events: Progress[] }>(lead, "list_progress", { employee_id: "author" });
  assert.equal(history.events.length, 4);
});

test("tokens, work logs, and pagination cursors are isolated by project", async (t) => {
  const first = await fixture(t);
  const second = await first.project("sim-two");
  const [{ client: one }, { client: two }] = await Promise.all([
    first.employee("writer"),
    second.employee("writer"),
  ]);
  const event = await call<Progress>(one, "report_progress", report("project-one"));
  assert.equal((await call<{ events: Progress[] }>(two, "list_progress").catch(() => ({ events: [] }))).events.length, 0);
  await denied((await second.lead()).client, "get_progress_event", { event_id: event.event_id });
  assert.equal((await first.api<{ events: Progress[] }>("progress?employee_id=writer")).events[0]?.event_id, event.event_id);
  assert.equal((await second.board()).employees[0].lastReportAt, undefined);
  assert.deepEqual((await second.api<{ events: Progress[] }>("progress?employee_id=writer")).events, []);
});

test("long historical reports are shortened for display without changing stored text", async (t) => {
  const f = await fixture(t);
  const author = await f.employee("author");
  const current = await call<Progress>(author.client, "report_progress", report("new-record", "Current local report"));
  const now = Date.now();
  f.seedReport({
    id: "legacy-worker", employeeId: author.id, summary: "Old".repeat(80), at: new Date(now - 60_000),
  });

  const board: Board = await f.board();
  assert.deepEqual(board.employees, [{ id: "author", name: "Test author", role: "Review", lastReportAt: current.at }]);
  const { client: lead } = await f.lead();
  const page = await call<{ events: Progress[]; next_cursor: string | null }>(lead, "list_progress", { employee_id: "author" });
  assert.deepEqual(page.events.map(({ event_id }) => event_id), [current.event_id, "legacy-worker"]);
  assert.equal([...page.events[1].summary].length, 200);
  assert.equal(f.db.prepare("SELECT summary FROM work_records WHERE id='legacy-worker'").get()?.summary, "Old".repeat(80));
  await denied(lead, "get_progress_event", { event_id: "missing-event" });
});
