import assert from "node:assert/strict";
import test from "node:test";
import { call, createTestUnit, denied, fixture, report, type Progress } from "./fixture";

type Page = { events: Progress[]; next_cursor: string | null };

test("work log listings include legacy links and receipts and lead MCP can retrieve a single entry", async (t) => {
  const f = await fixture(t);
  const other = await f.project("sim-other");
  const editor = await f.employee("editor");
  const writer = await f.employee("writer");
  const { client: lead, token: leadToken } = await f.lead();
  const unit = await createTestUnit(lead, editor.id, writer.id);
  await f.api("work-types", "POST", { unit, key: "proof", name: "Proofreading" });
  const first = await call<Progress>(editor.client, "report_progress", {
    ...report("editor-entry", "Asked the author for more material"),
    work_type: "proof",
  });
  const second = await call<Progress>(writer.client, "report_progress", report("writer-entry", "Compiled the index"));

  const base = f.url + "/api/projects/sim-one/";
  for (const headers of [{}, { Authorization: "Bearer " + editor.token }, { Authorization: "Bearer " + leadToken }]) {
    const response = await fetch(base + "progress", { headers: headers as Record<string, string> });
    assert.equal(response.status, 401);
  }
  assert.deepEqual(await other.api<Page>("progress"), { events: [], next_cursor: null });
  const { client: otherLead } = await other.lead();
  await denied(otherLead, "get_progress_event", { event_id: first.event_id });

  const full = await f.api<Page>("progress");
  assert.deepEqual(new Set(full.events.map(({ employee_id }) => employee_id)), new Set(["editor", "writer"]));
  assert.deepEqual(new Set(full.events.map(({ event_id }) => event_id)), new Set([first.event_id, second.event_id]));
  const filtered = await f.api<Page>("progress?employee_id=editor&work_type=proof");
  assert.deepEqual(filtered.events.map(({ event_id }) => event_id), [first.event_id]);
  assert.equal(filtered.events[0].summary, "Asked the author for more material");
  assert.deepEqual(filtered.events[0].work_type, { key: "proof", name: "Proofreading" });
  const detail = await call<{ event: Progress }>(lead, "get_progress_event", { event_id: first.event_id });
  assert.deepEqual(detail.event, first);
  assert.equal((await f.http("progress/" + first.event_id)).status, 404);
  assert.equal((await f.http("progress/not-a-record")).status, 404);

  const at = new Date(Date.now() + 60_000);
  const sameTime = ["tie-a-0001", "tie-b-0002", "tie-c-0003"].map((id, index) => ({
    id,
    employeeId: index === 0 ? "editor" : "writer",
    summary: "Entry in the same millisecond " + id,
    eventKey: id,
    digest: "test-digest-" + id,
    at,
  }));
  sameTime.forEach(f.seedReport);
  const references = [
    { kind: "url", value: "https://example.org/legacy" },
    { kind: "receipt", value: "Receipt 42" },
  ];
  const storedEvidence = [...references, { kind: "file", value: "legacy-file.txt" }];
  f.seedReport({ id: "tie-0000", employeeId: "editor", summary: "🙂".repeat(230), at, evidence: storedEvidence });

  const head = await f.api<Page>("progress?limit=2");
  assert.equal(head.events.length, 2);
  assert(head.next_cursor);
  const tail = await f.api<Page>("progress?limit=2&cursor=" + head.next_cursor);
  assert.equal(tail.events.length, 2);
  assert(tail.next_cursor);
  assert.deepEqual([...head.events, ...tail.events].map(({ event_id }) => event_id),
    ["tie-c-0003", "tie-b-0002", "tie-a-0001", "tie-0000"]);
  assert.equal([...tail.events[1].summary].length, 200);
  assert.deepEqual(tail.events[1].evidence, references);
  assert([...head.events, ...tail.events].every((event) => !("status" in event)));
  const end = await f.api<Page>("progress?limit=2&cursor=" + tail.next_cursor);
  assert.deepEqual(new Set(end.events.map(({ event_id }) => event_id)), new Set([first.event_id, second.event_id]));
  assert.equal(end.next_cursor, null);
  const stored = f.db.prepare("SELECT summary,evidence FROM work_records WHERE id='tie-0000'").get();
  assert.equal(stored?.summary, "🙂".repeat(230));
  assert.deepEqual(JSON.parse(String(stored?.evidence)), storedEvidence);
  assert.equal((await f.http("progress?employee_id=editor&cursor=" + head.next_cursor)).status, 400);
  assert.equal((await other.http("progress?cursor=" + head.next_cursor)).status, 400);
  assert.equal((await f.api<Page>("progress?employee_id=writer")).events.at(-1)?.event_id, second.event_id);
  const legacy = await call<{ event: Progress }>(lead, "get_progress_event", { event_id: "tie-0000" });
  assert.deepEqual(legacy.event.evidence, references);
  const compact = await call<Page>(lead, "list_progress", { employee_id: "editor" });
  assert(compact.events.some(({ event_id }) => event_id === "tie-0000"));
  assert(compact.events.every((event) => event.evidence === undefined));
  const employeeFirst = await f.api<Page>("progress?employee_id=editor&limit=1");
  assert(employeeFirst.next_cursor);
  const employeeNext = await f.api<Page>("progress?employee_id=editor&limit=1&cursor=" + employeeFirst.next_cursor);
  assert.equal(employeeNext.events[0].event_id, "tie-0000");
  assert.doesNotMatch(JSON.stringify([full, legacy]), /eventKey|digest|identityVersion|tokenHash/);

  for (const bad of ["limit=10000", "limit=0", "limit=1.5", "employee_id=editor&employee_id=writer", "status=done", "since=" + encodeURIComponent(first.at)]) {
    assert.equal((await f.http("progress?" + bad)).status, 400);
  }
});
