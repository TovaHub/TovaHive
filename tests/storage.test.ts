import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { call, denied, fixture, rustServer } from "./fixture";

async function isolated(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "tovahive-files-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return (name: string) => join(root, name);
}
function cli(path: string, args: string[], input?: Buffer) {
  return spawnSync(rustServer, ["db", ...args], {
    env: { PATH: process.env.PATH, TOVAHIVE_DB: path },
    input,
  }).status;
}

test("Rust rejects legacy settings, relative paths and missing custom databases", async t => {
  const file = await isolated(t);
  const path = file("app.sqlite");
  for (const env of [
    { TOVAHIVE_DB: "relative" },
    { TOVAHIVE_DB: path, MONGO_URI: "legacy" },
    { TOVAHIVE_DB: path, MONGO_DB_NAME: "legacy" },
  ]) {
    assert.equal(spawnSync(rustServer, ["db", "init"], { env, cwd: file(".") }).status, 1);
  }
  assert.equal(cli(path, ["check"]), 1);
  await assert.rejects(stat(path), { code: "ENOENT" });
});

test("online backups include WAL changes and restore to a new path while protecting existing files and rejecting corruption", async (t) => {
  const file = await isolated(t);
  const path = file("app.sqlite"),
    copy = file("copy.sqlite"),
    restored = file("restored.sqlite");
  assert.equal(cli(path, ["init"]), 0);
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode=WAL");
  try {
    assert.equal(db.prepare("PRAGMA journal_mode").get()?.journal_mode, "wal");
    db.exec("INSERT INTO projects(slug,name,createdAt) VALUES('demo','before','2026-01-01')");
    assert((await stat(path + "-wal")).size > 0);
    assert.equal(cli(path, ["backup", copy]), 0);
    db.exec("UPDATE projects SET name='after'");
    assert.equal(cli(path, ["backup", copy]), 1);
    assert.equal(cli(path, ["restore", copy]), 1);
    assert.equal(db.prepare("SELECT name FROM projects").get()?.name, "after");
  } finally {
    db.close();
  }
  const bytes = await readFile(copy);
  assert.equal(cli(restored, ["restore", "-"], bytes.subarray(0, 250)), 1);
  await assert.rejects(stat(restored), { code: "ENOENT" });
  assert.equal(cli(restored, ["restore", "-"], bytes), 0);
  assert.equal(cli(file("second.sqlite"), ["restore", copy]), 0);
  await writeFile(file("other.sqlite-wal"), "protected");
  assert.equal(cli(file("other.sqlite"), ["restore", copy]), 1);
  assert.equal(cli(restored, ["check"]), 0);
  const check = new DatabaseSync(restored, { readOnly: true });
  try {
    assert.equal(check.prepare("SELECT name FROM projects").get()?.name, "before");
  } finally {
    check.close();
  }
});

test("resetting an administrator password revokes existing sessions", async t => {
  const f = await fixture(t);
  const password = randomBytes(32).toString("hex");
  const reset = spawnSync(rustServer, ["account", "reset", f.username], {
    env: { TOVAHIVE_DB: f.path }, input: password,
  });
  assert.equal(reset.status, 0);
  assert.equal((await f.managerHttp("/api/projects")).status, 401);
  assert.equal(f.db.prepare("SELECT count(*) n FROM sessions").get()?.n, 0);
  const login = await f.managerHttp("/api/session", "POST", { username: f.username, password });
  assert.equal(login.status, 200);
});

test("the group CLI rolls back failed batches and credential rotation prevents stale writes", async (t) => {
  const f = await fixture(t);
  const ids = ["writer", "editor"];
  await f.employee("writer");
  const editor = await f.employee("editor");
  const unit = {
    key: "team", name: "Group", ownerId: "writer", memberIds: ids, goal: "Goal",
    result: "", status: "active", nextAction: "Work", nextDue: new Date().toISOString(), expectedRevision: 0,
  };
  function run(rows: object[]) {
    return spawnSync(rustServer, ["init-units", "sim-one"], {
      env: { TOVAHIVE_DB: f.path }, input: JSON.stringify(rows),
    }).status;
  }
  assert.equal(run([unit, unit]), 1);
  assert.deepEqual((await f.board()).units, []);
  assert.equal(run([unit]), 0);
  const thread_id = randomUUID();
  await call(editor.client, "start_work", { thread_id });
  await call((await f.lead()).client, "issue_employee_token", { employeeId: "editor" });
  await denied(editor.client, "start_work", { thread_id: randomUUID() });
  await denied(editor.client, "sync_status", { thread_id, event: "Stop" });
});
