import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { call, fixture, hashSecret, report, type Progress } from "./fixture";

test("pagination cursors, report digests and thread bindings survive a restart", async t => {
  const f = await fixture(t);
  await f.stop();
  const token = randomBytes(32).toString("base64url");
  const thread_id = randomUUID();
  f.db.prepare(`INSERT INTO employees(project,id,name,role,kind,tokenHash,currentThread)
    VALUES('sim-one','writer','Writer','Author','channel',?,?)`).run(hashSecret(token), thread_id);
  f.db.prepare("INSERT INTO threads VALUES('sim-one',?,'writer')").run(thread_id);
  const input = report("retry", "Published a note 🌱");
  const at = new Date("2026-01-02T00:00:00Z");
  for (const entry of [report("earlier"), input]) {
    f.seedReport({
      id: entry.event_key, eventKey: entry.event_key, employeeId: "writer", summary: entry.summary,
      at, unit: null, digest: hashSecret(JSON.stringify(entry)),
    });
  }

  // Progress cursors include the project and both optional filters.
  const scope = createHash("sha256").update(JSON.stringify(["sim-one", "progress", null, null])).digest("base64url");
  const cursor = Buffer.from([scope, "retry", at.toISOString()].join("|")).toString("base64url");
  await f.start();
  const page = await f.api<{ events: Progress[] }>("progress?limit=1&cursor=" + cursor);
  assert.deepEqual(page.events.map(e => e.event_id), ["earlier"]);
  const client = await f.connect(token);
  const saved = await call<Progress>(client, "report_progress", input);
  assert.equal(saved.event_id, "retry");
  assert.equal(saved.summary, input.summary);
  await call(client, "sync_status", { thread_id, event: "Stop" });
  assert.equal((await f.api<{ employees: { state: string }[] }>("live")).employees[0].state, "idle");
});
