import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { liveFreshMs } from "../shared/staff";
import { call, denied, fixture, report } from "./fixture";
import type { LiveBoard } from "../shared/staff";

// Exercise the shipped hook payloads through the HTTP MCP transport, never a mocked controller.
const { hooks } = JSON.parse(readFileSync(new URL("../plugins/tovahive/hooks/hooks.json", import.meta.url), "utf8"));
const events = {
  UserPromptSubmit: "working", PermissionRequest: "approval", PreModelRequest: "working",
  Interrupt: "interrupted", Stop: "idle",
} as const;
function payload(event: keyof typeof events, thread: string) {
  const hook = hooks[event][0].hooks[0];
  assert.deepEqual(hook, {
    type: "mcp_tool", server: "tovahive", tool: "sync_status",
    input: { thread_id: "${session_id}", event }, timeout: 2,
  });
  return { ...hook.input, thread_id: thread };
}

test("the Codex plugin syncs only the employee's registered session and respects privacy, handoffs, and project boundaries", async t => {
  const f = await fixture(t);
  const { client: lead } = await f.lead();
  const editor = await f.employee("editor");
  const writer = await f.employee("writer");
  const live = () => f.api<LiveBoard>("live");
  const row = async () => (await live()).employees[0];
  const thread_id = randomUUID();
  const update = (event: keyof typeof events) => call(editor.client, "sync_status", payload(event, thread_id));
  assert.deepEqual(Object.keys(hooks).sort(), Object.keys(events).sort());
  assert.equal((await f.http("watch")).status, 404);
  assert.equal((await f.http("sync", "POST", {})).status, 404);
  assert.equal((await fetch(f.url + "/api/projects/sim-one/live")).status, 401);
  assert.deepEqual(await update("UserPromptSubmit"), {});
  assert.equal((await row()).state, "unbound");
  await call(editor.client, "report_progress", report("before-registration"));
  const before = await f.api("progress");
  await denied(lead, "start_work", { thread_id });
  await denied(lead, "sync_status", payload("Stop", thread_id));
  await denied(editor.client, "start_work", { thread_id, employee_id: "writer" });
  await denied(editor.client, "start_work", { thread_id: "not-an-id" });
  const result = await call<{ work_dir: string; employee_id: string }>(editor.client, "start_work", { thread_id });
  assert.equal(result.work_dir, "team/editor/");
  assert.equal(result.employee_id, "editor");
  await denied(writer.client, "start_work", { thread_id });
  await call(writer.client, "sync_status", payload("Stop", thread_id));
  assert.equal((await row()).state, "unknown");
  for (const extra of [{ event: "made-up" }, { employee_id: "writer" }, { prompt: "private" },
    { threadTitle: "private" }, { thread_id: "invalid" }, { observedAt: new Date().toISOString() }]) {
    await denied(editor.client, "sync_status", { ...payload("Stop", thread_id), ...extra });
  }
  for (const [event, expected] of Object.entries(events)) {
    const name = event as keyof typeof events;
    assert.deepEqual(await update(name), {});
    const current = await row();
    assert.equal(current.state, expected);
    await update(name);
    assert.deepEqual(await row(), current);
  }
  assert(!JSON.stringify(await live()).includes(thread_id));
  await call(editor.client, "start_work", { thread_id });
  assert.equal((await row()).state, "idle");
  f.db.prepare("UPDATE employees SET observedAt=? WHERE currentThread=?").run(Date.now() - liveFreshMs, thread_id);
  assert.equal((await row()).state, "unknown");
  await update("PreModelRequest");
  assert.equal((await row()).state, "working");
  const second = randomUUID();
  await call(editor.client, "start_work", { thread_id: second });
  await denied(editor.client, "start_work", { thread_id });
  await denied(writer.client, "start_work", { thread_id });
  await update("Stop");
  assert.equal((await row()).state, "unknown");
  const other = await f.project("other");
  const peer = await other.employee("editor");
  await call(peer.client, "start_work", { thread_id: second });
  await call(peer.client, "sync_status", payload("Stop", second));
  assert.equal((await row()).state, "unknown");
  assert.equal((await other.api<LiveBoard>("live")).employees[0].state, "idle");
  await call(lead, "revoke_employee_token", { employeeId: editor.id });
  await denied(editor.client, "sync_status", payload("Stop", second));
  assert.equal((await row()).state, "unbound");
  assert.deepEqual(await f.api("progress"), before);
});

test("project streams publish registrations, plugin events, and revocations and return a fresh snapshot on reconnect", { timeout: 20000 }, async t => {
  const f = await fixture(t);
  const editor = await f.employee("editor");
  const thread = randomUUID();
  const base = f.url + "/api/projects/sim-one/";
  assert.equal((await fetch(base + "live-stream")).status, 401);
  async function listen() {
    const response = await f.http("live-stream");
    assert.match(response.headers.get("content-type") ?? "", /text\/event-stream/);
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    return {
      close: () => reader.cancel(),
      async next() {
        while (!buffer.includes("\n\n")) {
          const frame = await reader.read();
          assert(!frame.done);
          buffer += frame.value;
        }
        const [event] = buffer.split("\n\n");
        buffer = buffer.slice(event.length + 2);
        assert(!event.includes(thread));
        return (JSON.parse(event.slice(6)) as LiveBoard).employees[0].state;
      },
    };
  }
  const stream = await listen();
  try {
    assert.equal(await stream.next(), "unbound");
    await call(editor.client, "start_work", { thread_id: thread });
    assert.equal(await stream.next(), "unknown");
    await call(editor.client, "sync_status", payload("UserPromptSubmit", thread));
    assert.equal(await stream.next(), "working");
    await call(editor.client, "sync_status", payload("Stop", thread));
    assert.equal(await stream.next(), "idle");
  } finally {
    await stream.close();
  }
  const again = await listen();
  try {
    assert.equal(await again.next(), "idle");
    await call((await f.lead()).client, "revoke_employee_token", { employeeId: editor.id });
    assert.equal(await again.next(), "unbound");
  } finally {
    await again.close();
  }
});
