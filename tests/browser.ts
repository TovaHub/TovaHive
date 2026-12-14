import { chromium } from "playwright-core";
import test from "node:test";
import assert from "node:assert/strict";
import { fixture, rustServer, call, freePort } from "./fixture";
import { randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

for (const base of ["", "/team"]) test(`dashboard at ${base}/ supports login, projects, reload and live activity`, async t => {
  const f = await fixture(t, base);
  const site = f.url + base;
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "en-US" });
  page.setDefaultTimeout(10000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.name));
  await page.goto(site + "/");
  await page.getByRole("heading", { name: "Sign in", exact: true }).waitFor();
  assert.equal(await page.locator("html").getAttribute("lang"), "en");
  await page.locator('[name="username"]').fill(f.username);
  await page.locator('[name="password"]').fill(f.password);
  await page.locator(".login-submit").click();
  await page.waitForURL(site + "/projects/sim-one/");
  await page.locator(".rail-add").click();
  await page.locator('[name="name"]').fill("Demo");
  await page.locator(".dialog-foot .primary").click();
  await page.waitForURL(/\/projects\/demo-/);
  await page.reload();
  await page.locator('.rail-project[title="Demo"]').waitFor();
  const employee = await f.employee("reviewer");
  const thread_id = randomUUID();
  const live = page.waitForResponse(r => r.url() === site + "/api/projects/sim-one/live-stream" && r.ok());
  await page.goto(site + "/projects/sim-one");
  await live;
  await call(employee.client, "start_work", { thread_id });
  await call(employee.client, "sync_status", { thread_id, event: "PreModelRequest" });
  await page.locator(".unit-overview [data-working]").first().waitFor();
  const archive = await page.request.get(site + "/assets/tovahive-codex.tar.gz");
  assert(archive.ok());
  assert.equal((await archive.body()).readUInt16BE(0), 0x1f8b);
  assert.deepEqual(errors, []);
});

test("a fresh standalone install creates one administrator and keeps it across restarts", async t => {
  const home = await mkdtemp(join(tmpdir(), "tovahive-setup-"));
  const port = String(await freePort());
  const url = "http://127.0.0.1:" + port;
  let child: ChildProcess;
  async function stop() {
    if (child?.exitCode === null && !child.signalCode) {
      const stopped = once(child, "exit");
      child.kill();
      await stopped;
    }
  }
  t.after(async () => {
    await stop();
    await rm(home, { recursive: true, force: true });
  });
  async function start() {
    child = spawn(rustServer, [], {
      cwd: home, env: { PATH: process.env.PATH, HOME: home, USERPROFILE: home, NODE_ENV: "test", PORT: port },
      stdio: "ignore",
    });
    for (let i = 0; i < 120; i++) {
      assert.equal(child.exitCode, null);
      if ((await fetch(url + "/api/health").catch(() => null))?.ok) return;
      await delay(100);
    }
    throw Error("Standalone server did not become ready");
  }
  await start();
  assert.equal((await (await fetch(url + "/api/session")).json()).setupRequired, true);
  await stop();
  await start();
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  // An unsupported browser language should still give a new admin an English setup page.
  const page = await browser.newPage({ locale: "de-DE" });
  page.setDefaultTimeout(10000);
  await page.goto(url);
  await page.getByRole("heading", { name: "Welcome to TovaHive" }).waitFor();
  assert.equal(await page.locator("html").getAttribute("lang"), "en");
  const username = page.locator('[name="username"]');
  assert.equal(await username.inputValue(), "admin");
  assert.equal(await username.isEditable(), false);
  const password = randomUUID();
  await page.locator('[name="password"]').fill(password);
  await page.locator('[name="confirmation"]').fill(randomUUID());
  await page.locator(".login-submit").click();
  await page.getByText("The new passwords don’t match.").first().waitFor();
  await page.locator('[name="confirmation"]').fill(password);
  await page.locator(".login-submit").click();
  await page.locator(".workspace-empty").waitFor();
  await page.locator(".rail-add").click();
  await page.locator('[name="name"]').fill("Demo");
  await page.locator(".dialog-foot .primary").click();
  await page.waitForURL(/\/projects\/demo-/);
  await page.getByRole("button", { name: "Language", exact: true }).click();
  await page.getByRole("button", { name: "Español" }).click();
  await page.reload();
  await page.getByRole("button", { name: "Idioma", exact: true }).waitFor();
  assert.equal(await page.locator("html").getAttribute("lang"), "es");
  await page.close();
  await stop();
  await start();
  const login = await browser.newPage();
  await login.goto(url);
  await login.locator('[name="username"]').fill("admin");
  assert.equal(await login.locator('[name="confirmation"]').count(), 0);
  await login.locator('[name="password"]').fill(password);
  await login.locator(".login-submit").click();
  await login.locator('.rail-project[title="Demo"]').waitFor();
});
