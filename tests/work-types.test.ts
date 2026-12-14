import assert from "node:assert/strict";
import test from "node:test";
import { call, createTestUnit, denied, fixture, report, type Progress } from "./fixture";
import type { WorkType } from "../shared/staff";

type Listed = { work_types: WorkType[] };

test("work type icons survive renames and unsupported icon updates", async t => {
  const f = await fixture(t);
  const { client } = await f.lead();
  await denied(client, "set_work_type", { key: "analysis", name: "Analysis" });
  assert.equal((await f.http("work-types", "POST", { key: "analysis", name: "Analysis" })).status, 400);
  await f.employee("editor");
  const unit = await createTestUnit(client, "editor");
  const type = { unit, key: "analysis", name: "Analysis", icon: "chart" };
  assert.equal((await f.api<WorkType>("work-types", "POST", type)).icon, "chart");
  await call(client, "set_work_type", { unit, key: type.key, name: "Data analysis" });
  assert.equal((await f.api<WorkType[]>("work-types"))[0].icon, "chart");
  await f.api("work-types", "POST", { ...type, icon: "compass" });
  assert.equal((await f.http("work-types", "POST", { ...type, icon: "invalid" })).status, 400);
  assert.equal((await call<Listed>(client, "list_work_types")).work_types[0].icon, "compass");
});

test("groups with matching names in different projects define independent work types and snapshot names in reports", async (t) => {
  const first = await fixture(t);
  const second = await first.project("sim-other");
  const owner = await first.employee("editor");
  const worker = await first.employee("observer");
  const otherWorker = await second.employee("editor");
  const { client: lead } = await first.lead();
  const config = { id: "editor", name: "Test editor", role: "Review", kind: "channel" };
  const unit = await createTestUnit(lead, owner.id, worker.id);
  await createTestUnit((await second.lead()).client, otherWorker.id);
  const key = "review";
  const firstType = { unit, key, name: "Document proofreading", enabled: true };
  const nextType = { unit, key, name: "Technical review", enabled: true };
  const list = async (client: typeof owner.client) => (await call<Listed>(client, "list_work_types")).work_types;

  assert(!(await owner.client.listTools()).tools.some(({ name }) => name === "set_work_type"));
  await call(lead, "upsert_employee", { ...config, canManageWorkTypes: true });
  assert((await owner.client.listTools()).tools.some(({ name }) => name === "set_work_type"));
  assert(!(await otherWorker.client.listTools()).tools.some(({ name }) => name === "set_work_type"));
  await denied(worker.client, "set_work_type", firstType);
  await call(owner.client, "set_work_type", firstType);
  await second.api("work-types", "POST", nextType);
  assert.deepEqual((await list(worker.client)).map(({ key: itemKey, name }) => [itemKey, name]), [[key, firstType.name]]);
  assert.deepEqual((await list(otherWorker.client)).map(({ key: itemKey, name }) => [itemKey, name]), [[key, nextType.name]]);

  await denied(worker.client, "report_progress", { ...report("invalid-type"), work_type: "unknown" });
  const event = await call<Progress>(worker.client, "report_progress", { ...report("entry-1"), work_type: key });
  assert.deepEqual(event.work_type, { key, name: firstType.name });
  await denied(worker.client, "report_progress", { ...report("old-field"), title: "Assignment title" });

  await call(owner.client, "set_work_type", { unit, key, name: "Updated proofreading" });
  const nextEvent = await call<Progress>(worker.client, "report_progress", { ...report("entry-2"), work_type: key });
  assert.equal(nextEvent.work_type?.name, "Updated proofreading");
  await call(owner.client, "set_work_type", { unit, key, name: "Updated proofreading", enabled: false });
  assert(!(await list(worker.client)).some(({ key: itemKey }) => itemKey === key));
  await denied(worker.client, "report_progress", { ...report("disabled-type"), work_type: key });
  assert.equal((await call<Progress>(worker.client, "report_progress", { ...report("entry-2"), work_type: key })).event_id, nextEvent.event_id);
  assert.equal((await first.api<{ events: Progress[] }>("progress?employee_id=observer")).events[0].work_type?.name, "Updated proofreading");

  const replacement = await first.connect((await first.api<{ token: string }>("lead-token", "POST", {})).token);
  assert.deepEqual((await call<Listed>(replacement, "list_work_types")).work_types.map(({ name }) => name), ["Updated proofreading"]);
  assert.deepEqual((await second.api<{ events: Progress[] }>("progress?employee_id=editor")).events, []);
  assert.equal((await second.api<WorkType[]>("work-types"))[0].name, nextType.name);
  await call(replacement, "upsert_employee", { ...config, canManageWorkTypes: false });
  assert(!(await owner.client.listTools()).tools.some(({ name }) => name === "set_work_type"));
  await denied(replacement, "report_progress", { ...report("too-long"), summary: "🙂".repeat(201) });
});

test("upgrades copy legacy work types into groups and preserve local edits and original types", async t => {
  const f = await fixture(t);
  const { client } = await f.lead();
  const worker = await f.employee("editor");
  const unit = await createTestUnit(client, "editor");
  const existing = (await f.board()).units![0];
  const { revision, updatedAt, ...fields } = existing;
  await call(client, "set_unit", { ...fields, key: "second", expectedRevision: 0 });
  await f.api("work-types", "POST", { unit, key: "proof", name: "Group proofreading", enabled: false });
  const now = new Date().toISOString();
  f.db.prepare("INSERT INTO work_types(project,id,name,enabled,createdAt,updatedAt) VALUES(?,?,?,1,?,?)")
    .run("sim-one","proof","Proofreading",now,now);
  await f.stop();
  await f.start();
  const types = await f.api<WorkType[]>("work-types");
  assert.equal(types.length, 3);
  assert.equal(types.find(type => !type.unit)?.name, "Proofreading");
  assert.equal(types.find(type => type.unit === unit)?.enabled, false);
  const second = types.find(type => type.unit === "second");
  assert.equal(second?.name, "Proofreading");
  const event = await call<Progress>(await f.connect(worker.token), "report_progress", {
    ...report("after-upgrade"), unit: "second", work_type: "proof",
  });
  assert.equal(event.work_type?.name, "Proofreading");
});

test("work type pagination is specific to the project, groups and visibility", async t => {
  const f = await fixture(t);
  const other = await f.project("sim-other");
  const { client } = await f.lead();
  const writer = await f.employee("writer");
  const unit = await createTestUnit(client, writer.id);
  await other.employee("writer");
  const { client: second } = await other.lead();
  await createTestUnit(second, writer.id);
  for (const lead of [client, second]) {
    for (const key of ["a_one", "beta"]) await call(lead, "set_work_type", { unit, key, name: key });
  }
  const { next_cursor: cursor } = await call<{ next_cursor: string }>(client, "list_work_types", { limit: 1 });
  assert(cursor);
  const tail = await call<Listed>(client, "list_work_types", { cursor, limit: 50 });
  assert.deepEqual(tail.work_types.map(type => type.key), ["beta"]);
  await denied(second, "list_work_types", { cursor });
  await denied(client, "list_work_types", { cursor, unit });
  await denied(writer.client, "list_work_types", { cursor });
  await denied(client, "list_work_types", { cursor: "team:a_one" });
});
