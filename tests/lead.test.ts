import assert from "node:assert/strict";
import test from "node:test";
import { call, createTestUnit, denied, fixture, report, type Progress } from "./fixture";

const leadEmployeeId = "staff-project-lead";
type Token = { token: string };
type Roster = { employees: { id: string; tokenActive: boolean; canManageWorkTypes: boolean }[]; next_cursor: string | null };
type Timeline = { events: Progress[]; next_cursor: string | null };

test("leads use MCP to create employees, rotate credentials, configure work types, and read reports", async (t) => {
  const f = await fixture(t);
  const other = await f.project("sim-two");
  const tokenOne = (await f.api<Token>("lead-token", "POST", {})).token;
  const tokenTwo = (await other.api<Token>("lead-token", "POST", {})).token;
  const lead = await f.connect(tokenOne);
  const otherLead = await other.connect(tokenTwo);
  assert.deepEqual(await f.api("lead-token"), { tokenActive: true, tokenSuffix: tokenOne.slice(-4) });
  assert.deepEqual(await other.api("lead-token"), { tokenActive: true, tokenSuffix: tokenTwo.slice(-4) });

  const name = (await lead.listTools()).tools.map(({ name }) => name).sort();
  assert.deepEqual(name, [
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
  await denied(otherLead, "upsert_employee", { id: leadEmployeeId, name: "Impostor", role: "Lead", kind: "support" });
  await denied(lead, "issue_employee_token", { employeeId: leadEmployeeId });
  await denied(lead, "revoke_employee_token", { employeeId: leadEmployeeId });

  const employee = { id: "editor", name: "Editor", role: "Proofreader", kind: "support" };
  await denied(lead, "upsert_employee", { ...employee, threadId: "legacy-thread" });
  await call(lead, "upsert_employee", employee);
  await call(lead, "upsert_employee", { ...employee, id: "writer", name: "Writer" });
  f.db.prepare("INSERT INTO threads VALUES(?,?,?)").run("sim-one", "old-stored-thread", employee.id);
  const roster = await call<Roster>(lead, "list_employees", { limit: 1 });
  assert.equal("threadId" in roster.employees[0], false);
  assert.doesNotMatch(JSON.stringify(roster), /old-stored-thread|currentThread|threads/);
  assert.equal(roster.employees[0].tokenActive, false);
  assert(roster.next_cursor);
  const tail = await call<Roster>(lead, "list_employees", { limit: 1, cursor: roster.next_cursor });
  assert.deepEqual(tail.employees.map(({ id }) => id), ["writer"]);
  await denied(otherLead, "list_employees", { cursor: roster.next_cursor });

  const unit = await createTestUnit(lead, "editor", "writer");
  await call(lead, "set_work_type", { unit, key: "proofread", name: "Proofreading" });
  const { token } = await call<Token>(lead, "issue_employee_token", { employeeId: employee.id });
  const editor = await f.connect(token);
  assert.equal((await call<Roster>(lead, "list_employees", { limit: 1 })).employees[0].tokenActive, true);
  for (const [path, method] of [
    ["employees/editor", "GET"],
    ["employees", "POST"],
    ["employees/editor/update", "POST"],
    ["employees/editor/token", "POST"],
    ["employees/editor/token/revoke", "POST"],
  ]) {
    assert.equal((await f.http(path, method, method === "POST" ? {} : undefined)).status, 404);
  }
  await assert.rejects(other.connect(token), /401|Unauthorized/i);
  assert.deepEqual((await editor.listTools()).tools.map(({ name }) => name).sort(), ["list_work_types", "report_progress", "start_work", "sync_status"]);
  await denied(editor, "list_progress");
  await denied(editor, "issue_employee_token", { employeeId: "writer" });
  await denied(editor, "upsert_employee", { ...employee, id: "intruder" });

  const saved = await call<Progress>(editor, "report_progress", { ...report("source-1"), work_type: "proofread" });
  assert.deepEqual(saved.work_type, { key: "proofread", name: "Proofreading" });
  const writerToken = (await call<Token>(lead, "issue_employee_token", { employeeId: "writer" })).token;
  const writer = await f.connect(writerToken);
  const records: Progress[] = [];
  for (let i = 0; i < 32; i++) records.push(await call<Progress>(writer, "report_progress", report("writer-" + i)));
  const firstPage = await call<Timeline>(lead, "list_progress", { limit: 30 });
  assert.equal(firstPage.events.length, 30);
  assert(firstPage.next_cursor);
  await denied(lead, "list_progress", { limit: 10000 });
  const nextPage = await call<Timeline>(lead, "list_progress", { limit: 30, cursor: firstPage.next_cursor });
  assert.equal(nextPage.events.length, 3);
  assert.equal(nextPage.next_cursor, null);
  assert.equal(new Set([...firstPage.events, ...nextPage.events].map(({ event_id }) => event_id)).size, 33);
  assert.deepEqual((await call<Timeline>(lead, "list_progress", { employee_id: employee.id })).events.map(({ event_id }) => event_id), [saved.event_id]);
  const detail = await call<{ event: Progress }>(lead, "get_progress_event", { event_id: records[0].event_id });
  assert.equal(detail.event.employee_id, "writer");
  assert.doesNotMatch(JSON.stringify([firstPage, nextPage, detail]), /tokenHash|identityVersion|leadCredential|digest|eventKey/);

  const rotatedToken = (await call<Token>(lead, "issue_employee_token", { employeeId: employee.id })).token;
  await denied(editor, "report_progress", report("revoked"));
  const rotated = await f.connect(rotatedToken);
  assert.equal((await call<Progress>(rotated, "report_progress", report("after-rotation"))).employee_id, employee.id);
  await call(lead, "revoke_employee_token", { employeeId: employee.id });
  await denied(rotated, "report_progress", report("after-revoke"));
  assert.deepEqual((await f.api("lead-token/revoke", "POST", {})), { tokenActive: false });
  assert.deepEqual(await f.api("lead-token"), { tokenActive: false });
  await denied(lead, "list_progress");
});

test("legacy tokens remain valid, rotation exposes only the new suffix in listings, and revocation clears it", async t => {
  const f = await fixture(t);
  await f.api("lead-token", "POST", {});
  assert.equal(f.db.prepare("UPDATE employees SET leadTokenSuffix=NULL WHERE leadCredential=1").run().changes, 1);
  assert.deepEqual(await f.api("lead-token"), { tokenActive: true });
  const { token } = await f.api<Token>("lead-token", "POST", {});
  assert.deepEqual(await f.api("lead-token"), { tokenActive: true, tokenSuffix: token.slice(-4) });
  await f.api("lead-token/revoke", "POST", {});
  assert.equal(f.db.prepare("SELECT count(*) n FROM employees WHERE leadTokenSuffix IS NOT NULL").get()?.n, 0);
});
