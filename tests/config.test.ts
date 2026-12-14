import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fixture, freePort, rustServer } from "./fixture";

test("a configured dashboard accepts its public origin and rejects the development proxy", async t => {
  const f = await fixture(t);
  const health = (origin: string) => fetch(f.url + "/api/health", { headers: { Origin: origin } });
  assert.equal((await health("https://staff.example.org")).status, 200);
  for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
    assert.equal((await health("http://" + host + ":3307")).status, 403);
  }
});

test("the server refuses invalid bindings and a fresh public installation", async t => {
  const directory = await mkdtemp(join(tmpdir(), "tovahive-config-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const env = { NODE_ENV: "test", PORT: String(await freePort()), TOVAHIVE_DB: join(directory, "test.sqlite") };
  assert.equal(spawnSync(rustServer, ["db", "init"], { env }).status, 0);
  for (const settings of [{ TOVAHIVE_BIND: "*" }, { PORT: "65536" }, { STAFF_ORIGIN: "https://staff.example.org" }]) {
    const result = spawnSync(rustServer, [], { env: { ...env, ...settings }, timeout: 5000 });
    assert.equal(result.status, 1);
  }
});
