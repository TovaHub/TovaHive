import assert from "node:assert/strict";
import test from "node:test";
import type { Project, WorkType } from "../shared/staff";
import { call, createTestUnit, fixture } from "./fixture";

test("renaming a project updates only its name on the board and in the project list", async t => {
  const f = await fixture(t);
  const other = await f.project("sim-two");
  const before = (await f.board()).project;
  const untouched = (await other.board()).project;
  const expected = { ...before, name: "V2" };
  assert.equal((await f.http("rename", "POST", { name: "  " })).status, 400);
  assert.deepEqual(await f.api("rename", "POST", { name: " V2 " }), expected);
  assert.deepEqual((await f.board()).project, expected);
  assert.deepEqual((await other.board()).project, untouched);
  const projects = await f.siteApi<Project[]>("projects");
  assert.deepEqual(projects.find(row => row.slug === before.slug), expected);
  await f.siteApi("session/logout", "POST", {});
  assert.equal((await f.http("rename", "POST", { name: "Deny" })).status, 401);
});

test("the web API and lead MCP share records and validation when updating a group work type", async t => {
  const f = await fixture(t);
  const { client: lead } = await f.lead();
  await f.employee("editor");
  const unit = await createTestUnit(lead, "editor");
  const first = { unit, key: "release-review", name: "Pre-release check", enabled: true };
  const created = await f.api<WorkType>("work-types", "POST", first);
  const listFromMcp = () => call<{ work_types: WorkType[] }>(lead, "list_work_types");
  assert.deepEqual((await listFromMcp()).work_types, [created]);

  const changed = await call<WorkType>(lead, "set_work_type", { ...first, name: "Delivery check", enabled: false });
  assert.equal(changed.createdAt, created.createdAt);
  assert.deepEqual(await f.api<WorkType[]>("work-types"), [changed]);
  const invalid = { ...first, name: "" };
  assert.equal((await f.http("work-types", "POST", invalid)).status, 400);
  const rejected = await lead.callTool({ name: "set_work_type", arguments: invalid });
  assert.equal(rejected.isError, true);
  assert.deepEqual((await listFromMcp()).work_types, [changed]);

  const removed = await f.managerHttp("/api/session", "DELETE");
  assert([404, 405].includes(removed.status));
  assert.deepEqual(await f.siteApi("session/logout", "POST", {}), { authenticated: false });
  assert.equal((await f.managerHttp("/api/projects")).status, 401);
});
