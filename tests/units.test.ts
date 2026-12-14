import assert from "node:assert/strict";
import test from "node:test";
import type { BusinessUnit } from "../shared/staff";
import { call, denied, fixture, report, type Progress } from "./fixture";

type UnitInput = Omit<BusinessUnit, "revision" | "updatedAt"> & { expectedRevision: number };
type UnitResult = { unit: BusinessUnit };
type UnitList = { units: BusinessUnit[] };
type Page = { events: Progress[]; next_cursor: string | null };

const unitInput: UnitInput = {
  key: "launch",
  name: "Release team",
  ownerId: "editor",
  memberIds: ["editor", "writer"],
  goal: "Publish updated materials",
  status: "active",
  result: "Finished the first proofreading pass",
  nextAction: "Check the release notes",
  nextDue: "2026-12-20T09:00:00.000Z",
  evidenceUrl: "https://example.org/release-notes",
  expectedRevision: 0,
};

test("only project leads can manage groups and writes reject invalid members and stale revisions", async (t) => {
  const f = await fixture(t);
  const other = await f.project("sim-other");
  const { client: lead, token } = await f.lead();
  const { client: otherLead } = await other.lead();
  const editor = await f.employee("editor");
  await f.employee("writer");
  await other.employee("editor");
  await other.employee("foreign");
  await call(lead, "upsert_employee", {
    id: editor.id, name: "Test editor", role: "Review", kind: "channel", canManageWorkTypes: true,
  });
  const editorTools = (await editor.client.listTools()).tools.map(({ name }) => name);
  assert(editorTools.includes("set_work_type"));
  assert(!editorTools.includes("list_units") && !editorTools.includes("set_unit"));
  await denied(editor.client, "list_units");
  await denied(editor.client, "set_unit", unitInput);
  await assert.rejects(other.connect(token), /401|Unauthorized/i);
  assert.deepEqual(await call<UnitList>(lead, "list_units"), { units: [] });
  assert.deepEqual((await f.board()).units ?? [], []);

  for (const invalid of [
    { ownerId: "writer", memberIds: ["editor"] },
    { memberIds: ["editor", "editor"] },
    { memberIds: ["editor", "foreign"] },
    { ownerId: "staff-project-lead", memberIds: ["staff-project-lead", "editor"] },
    { status: "blocked" },
    { evidenceUrl: "http://example.org/release-notes" },
    { expectedRevision: 1 },
    { revision: 1, updatedAt: "2026-12-01T09:00:00.000Z" },
  ]) {
    await denied(lead, "set_unit", { ...unitInput, ...invalid });
  }
  assert.deepEqual(await call<UnitList>(lead, "list_units"), { units: [] });

  const { unit: created } = await call<UnitResult>(lead, "set_unit", unitInput);
  const { expectedRevision, ...fields } = unitInput;
  assert(Number.isFinite(Date.parse(created.updatedAt)));
  assert.deepEqual(created, { ...fields, updatedAt: created.updatedAt, revision: expectedRevision + 1 });
  assert.deepEqual(await call<UnitList>(lead, "list_units"), { units: [created] });
  assert.deepEqual((await f.board()).units, [created]);
  assert.deepEqual(await call<UnitList>(otherLead, "list_units"), { units: [] });
  assert.deepEqual((await other.board()).units ?? [], []);
  await denied(otherLead, "set_unit", { ...unitInput, expectedRevision: created.revision });
  const { unit: independent } = await call<UnitResult>(otherLead, "set_unit", {
    ...unitInput, name: "Separate release team", memberIds: ["editor", "foreign"],
  });
  assert.deepEqual(await call<UnitList>(otherLead, "list_units"), { units: [independent] });
  assert.deepEqual((await f.board()).units, [created]);
  await denied(lead, "set_unit", { ...unitInput, name: "Duplicate group" });

  const next = { ...unitInput, status: "blocked", blocker: "Awaiting final approval", expectedRevision: created.revision };
  const competingResults = ["Submitted materials for review", "Completed the release checklist"];
  const updates = await Promise.all(competingResults.map(result => lead.callTool({
    name: "set_unit",
    arguments: { ...next, result },
  })));
  assert.equal(updates.filter(response => response.isError).length, 1);
  const winnerIndex = updates.findIndex(response => !response.isError);
  const saved = (updates[winnerIndex].structuredContent as UnitResult | undefined)?.unit;
  assert(saved && Number.isFinite(Date.parse(saved.updatedAt)));
  assert.deepEqual(saved, {
    ...fields,
    status: "blocked",
    blocker: next.blocker,
    result: competingResults[winnerIndex],
    updatedAt: saved.updatedAt,
    revision: created.revision + 1,
  });
  await denied(lead, "set_unit", { ...next, result: "Stale update" });
  assert.deepEqual(await call<UnitList>(lead, "list_units"), { units: [saved] });
  assert.deepEqual((await f.board()).units, [saved]);
  assert.deepEqual((await other.board()).units, [independent]);
});

test("groups manage identical type keys independently and employees in multiple groups must specify a group", async t => {
  const f = await fixture(t);
  const { client: lead } = await f.lead();
  const editor = await f.employee("editor");
  const writer = await f.employee("writer");
  const beforeJoining = await call<Progress>(editor.client, "report_progress", report("unassigned"));
  assert.equal(beforeJoining.unit, undefined);
  await call(lead, "set_unit", unitInput);
  await call(lead, "set_unit", { ...unitInput, key: "marketing", name: "Marketing", memberIds: ["editor"] });
  const marketing = { unit: "marketing", key: "review", name: "Campaign review", icon: "chart" };
  const launch = { unit: "launch", key: "review", name: "Release review", icon: "clipboard" };
  await f.api("work-types", "POST", launch);
  await call(lead, "set_work_type", marketing);
  await denied(lead, "set_work_type", { key: "review", name: "Unspecified" });
  assert.equal((await f.http("work-types", "POST", { ...launch, unit: "missing" })).status, 400);
  assert.equal((await f.http("work-types?unit=missing")).status, 400);
  const types = await f.api<typeof marketing[]>("work-types?unit=marketing");
  assert.deepEqual(types.map(({ key, name, icon, unit }) => ({ key, name, icon, unit })), [marketing]);
  type Catalog = { units: { key: string; name: string }[]; work_types: typeof marketing[]; next_cursor: string | null };
  const allowed = await call<Catalog>(writer.client, "list_work_types");
  assert.deepEqual(allowed.units, [{ key: "launch", name: unitInput.name }]);
  assert.deepEqual(allowed.work_types.map(type => type.unit), ["launch"]);
  await denied(writer.client, "list_work_types", { unit: "marketing" });
  await call(lead, "upsert_employee", {
    id: writer.id, name: "Test writer", role: "Copywriter", kind: "channel", canManageWorkTypes: true,
  });
  await denied(writer.client, "set_work_type", marketing);
  const page = await call<Catalog>(editor.client, "list_work_types", { limit: 1 });
  assert(page.next_cursor);
  const tail = await call<Catalog>(editor.client, "list_work_types", { cursor: page.next_cursor });
  assert.deepEqual([...page.work_types, ...tail.work_types].map(type => type.name), [launch.name, marketing.name]);
  const input = { ...report("group-entry"), work_type: "review" };
  await denied(editor.client, "report_progress", input);
  await denied(writer.client, "report_progress", { ...input, unit: "marketing" });
  const one = await call<Progress>(editor.client, "report_progress", { ...input, unit: "marketing" });
  const two = await call<Progress>(editor.client, "report_progress", { ...report("other"), unit: "launch", work_type: "review" });
  assert.equal(one.work_type?.name, marketing.name);
  assert.equal(two.work_type?.name, launch.name);
  assert.equal((await call<{ event: Progress }>(lead, "get_progress_event", { event_id: one.event_id })).event.unit, "marketing");
  await f.api("work-types", "POST", { ...marketing, enabled: false });
  await denied(editor.client, "report_progress", { ...report("disabled"), unit: "marketing", work_type: "review" });
  const again = await call<Progress>(writer.client, "report_progress", input);
  assert.equal(again.unit, "launch");
  const logs = await f.api<Page>("progress?unit=marketing&work_type=review&employee_id=editor");
  assert.deepEqual(logs.events, [one]);
  const result = await call<Page>(lead, "list_progress", { unit: "launch", employee_id: "editor" });
  assert.deepEqual(result.events, [two]);
  await call(lead, "set_unit", { ...unitInput, ownerId: writer.id, memberIds: [writer.id], expectedRevision: 1 });
  assert.deepEqual((await f.api<Page>("progress?unit=launch&employee_id=editor")).events, [two]);
  assert.deepEqual((await f.api<Page>("progress?unit=marketing")).events, [one]);
  await denied(editor.client, "report_progress", { ...report("left"), unit: "launch", work_type: "review" });
  assert((await f.api<Page>("progress")).events.some(row => row.event_id === beforeJoining.event_id));
});

test("web and lead queries combine group membership, employee, and work type filters across current and legacy logs", async (t) => {
  const f = await fixture(t);
  const { client: lead } = await f.lead();
  const editor = await f.employee("editor");
  const writer = await f.employee("writer");
  const reviewer = await f.employee("reviewer");
  // Pre-group records have a type snapshot, but no unit field.
  const legacy = (employeeId: string, key: string, name: string) => ({
    id: employeeId + "-" + key, employeeId, workType: { key, name }, at: new Date(),
    summary: name, eventKey: key, digest: "legacy",
  });
  const history = [
    legacy(editor.id, "proof", "Proofreading"), legacy(editor.id, "notes", "Minutes"),
    legacy(writer.id, "proof", "Proofreading"), legacy(reviewer.id, "proof", "Proofreading"),
  ];
  history.forEach(f.seedReport);
  const [edit, note, draft, review] = history.map(row => ({ event_id: row.id, at: row.at.toISOString() }));
  f.seedReport({
    id: "legacy-editor-proof", employeeId: editor.id, summary: "Legacy proofreading entry",
    at: new Date(Date.parse(edit.at) - 60_000), workType: { key: "proof", name: "Proofreading" },
  });

  const { unit: launch } = await call<UnitResult>(lead, "set_unit", { ...unitInput, memberIds: [editor.id] });
  await call<UnitResult>(lead, "set_unit", {
    ...unitInput, key: "review", name: "Proofreading team", ownerId: reviewer.id, memberIds: [reviewer.id],
  });
  assert.deepEqual(new Set((await f.board()).units?.map(({ key }) => key)), new Set(["launch", "review"]));

  const eventIds = ({ events }: Page) => events.map(({ event_id }) => event_id);
  assert.deepEqual(new Set(eventIds(await f.api<Page>("progress?unit=launch"))),
    new Set([edit.event_id, note.event_id, "legacy-editor-proof"]));
  assert.deepEqual(eventIds(await f.api<Page>("progress?unit=review")), [review.event_id]);
  const filter = { unit: "launch", employee_id: editor.id, work_type: "proof" };
  const query = new URLSearchParams(filter).toString();
  const filteredIds = [edit.event_id, "legacy-editor-proof"];
  assert.deepEqual(eventIds(await f.api<Page>("progress?" + query)), filteredIds);
  assert.deepEqual(eventIds(await call<Page>(lead, "list_progress", filter)), filteredIds);
  assert.deepEqual(await f.api<Page>("progress?unit=launch&employee_id=writer"), { events: [], next_cursor: null });

  const first = await f.api<Page>("progress?" + query + "&limit=1");
  assert.deepEqual(eventIds(first), [edit.event_id]);
  assert(first.next_cursor);
  const cursor = "&cursor=" + first.next_cursor;
  const second = await f.api<Page>("progress?" + query + "&limit=1" + cursor);
  assert.deepEqual(second.events.map(({ event_id }) => event_id), ["legacy-editor-proof"]);
  assert.equal(second.next_cursor, null);
  assert.equal((await f.http("progress?unit=review&employee_id=editor&work_type=proof&limit=1" + cursor)).status, 400);

  await call<UnitResult>(lead, "set_unit", {
    ...unitInput, ownerId: writer.id, memberIds: [writer.id], expectedRevision: launch.revision,
  });
  assert.equal((await f.http("progress?" + query + "&limit=1" + cursor)).status, 400);
  assert.deepEqual(eventIds(await f.api<Page>("progress?unit=launch&work_type=proof")), [draft.event_id]);
  assert.deepEqual(eventIds(await call<Page>(lead, "list_progress", { unit: "launch" })), [draft.event_id]);
  assert.deepEqual(await f.api<Page>("progress?" + query), { events: [], next_cursor: null });
  assert.deepEqual(eventIds(await f.api<Page>("progress?employee_id=editor&work_type=proof")), filteredIds);
});

test("group logs include lead reports and employee filters return only the selected employee's entries", async (t) => {
  const f = await fixture(t);
  const { client: lead } = await f.lead();
  const editor = await f.employee("editor");
  const writer = await f.employee("writer");
  await call<UnitResult>(lead, "set_unit", { ...unitInput, memberIds: [editor.id] });
  await call<UnitResult>(lead, "set_unit", {
    ...unitInput, key: "launch-archive", name: "Archive team", ownerId: writer.id, memberIds: [writer.id],
  });
  await call(lead, "set_work_type", { unit: "launch", key: "proof", name: "Proofreading" });

  const memberReport = await call<Progress>(editor.client, "report_progress", report("proofread"));
  const leadReport = await call<Progress>(lead, "report_progress", { ...report("unit/launch/release"), work_type: "proof" });
  const otherLeadReport = await call<Progress>(lead, "report_progress", report("unit/launch-archive/release"));
  const unscopedLeadReport = await call<Progress>(lead, "report_progress", report("daily/unit/launch/release"));
  const outsiderReport = await call<Progress>(writer.client, "report_progress", report("unit/launch/release"));

  const eventIds = ({ events }: Page) => new Set(events.map(({ event_id }) => event_id));
  const expected = new Set([memberReport.event_id, leadReport.event_id]);
  assert.deepEqual(eventIds(await f.api<Page>("progress?unit=launch")), expected);
  assert.deepEqual(eventIds(await call<Page>(lead, "list_progress", { unit: "launch" })), expected);
  assert.deepEqual(eventIds(await f.api<Page>("progress?unit=launch&work_type=proof")), new Set([leadReport.event_id]));
  assert.deepEqual(eventIds(await f.api<Page>("progress?unit=launch-archive")),
    new Set([otherLeadReport.event_id, outsiderReport.event_id]));
  const head = await f.api<Page>("progress?unit=launch&limit=1");
  assert(head.next_cursor);
  const tail = await f.api<Page>("progress?unit=launch&limit=1&cursor=" + head.next_cursor);
  assert.equal(head.events.length, 1);
  assert.equal(tail.events.length, 1);
  assert.deepEqual(new Set([...eventIds(head), ...eventIds(tail)]), expected);
  assert.equal(tail.next_cursor, null);
  const byEmployee = new Set([memberReport.event_id]);
  assert.deepEqual(eventIds(await f.api<Page>("progress?unit=launch&employee_id=editor")), byEmployee);
  assert.deepEqual(eventIds(await call<Page>(lead, "list_progress", { unit: "launch", employee_id: editor.id })), byEmployee);
  assert(eventIds(await f.api<Page>("progress")).has(unscopedLeadReport.event_id));
});

test("group settings update members and leads, share project avatars, and preserve group details and revision checks", async t => {
  const f = await fixture(t);
  const other = await f.project("sim-other");
  const { client } = await f.lead();
  for (const id of ["editor", "writer", "artist"]) await f.employee(id);
  await other.employee("editor");
  const { unit } = await call<UnitResult>(client, "set_unit", unitInput);
  const avatar = { key: unit.key, employeeId: "editor", avatar: "cat" };
  const changeAvatar = (fields = {}) => f.http("units/avatar", "POST", { ...avatar, ...fields });
  assert.equal((await changeAvatar({ avatar: "custom" })).status, 400);
  assert.equal((await changeAvatar({ employeeId: "artist" })).status, 404);
  assert.equal((await changeAvatar()).status, 200);
  const profile = async () => (await f.board()).employees.find(row => row.id === "editor")!;
  assert.equal((await profile()).avatar, "cat");
  assert.equal((await other.board()).employees[0].avatar, undefined);
  const update = { key: unit.key, ownerId: "writer", memberIds: ["writer", "artist"], expectedRevision: unit.revision };
  const change = (fields = {}) => f.http("units/members", "POST", { ...update, ...fields });
  for (const memberIds of [["artist"], ["writer", "other"], ["writer", "writer"]]) {
    assert.equal((await change({ memberIds })).status, 400);
  }
  const { unit: saved } = await f.api<UnitResult>("units/members", "POST", update);
  assert.deepEqual(saved, { ...unit, memberIds: update.memberIds, ownerId: update.ownerId, revision: 2, updatedAt: saved.updatedAt });
  assert.equal((await change()).status, 409);
  assert.equal((await changeAvatar()).status, 404);
  assert.equal((await profile()).avatar, "cat");
  await call(client, "set_unit", { ...unitInput, key: "design", memberIds: ["editor"] });
  assert.equal((await changeAvatar({ key: "design", avatar: null })).status, 200);
  assert.equal((await profile()).avatar, undefined);
  await f.siteApi("session/logout", "POST", {});
  assert.equal((await change()).status, 401);
  assert.equal((await changeAvatar()).status, 401);
});
