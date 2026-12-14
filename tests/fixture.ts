import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import type { TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Board, ProgressEvent, Project } from "../shared/staff";

// A test never consumes production environment variables or a caller-supplied database name.
export const rustServer = resolve(process.env.TOVAHIVE_TEST_SERVER || "./target/debug/tovahive");

export function hashSecret(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

const loopback = "127.0.0.1";

export async function freePort() {
  const listener = createServer();
  listener.listen(0, loopback);
  await once(listener, "listening");
  const address = listener.address();
  assert(address && typeof address === "object");
  await new Promise<void>((resolve, reject) => listener.close(error => error ? reject(error) : resolve()));
  return address.port;
}

export async function fixture(t: TestContext, base = "") {
  const directory = await mkdtemp(join(tmpdir(), "tovahive-test-"));
  const path = join(directory, "test.sqlite");
  let cookie = "";
  const port = await freePort();
  const url = "http://" + loopback + ":" + port;
  const serviceEnv = {
    PATH: process.env.PATH, NODE_ENV: "test", PORT: String(port), TOVAHIVE_DB: path,
    STAFF_BASE_PATH: base + "/", STAFF_ORIGIN: "https://staff.example.org",
  };
  const clients: Client[] = [];
  let processHandle: ChildProcess | undefined;
  async function stop() {
    await Promise.all(clients.splice(0).map(client => client.close()));
    const child = processHandle;
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, "exit");
    const force = setTimeout(() => child.kill("SIGKILL"), 4000);
    try {
      child.kill("SIGTERM");
      await exited;
    } finally {
      clearTimeout(force);
    }
  }

  async function start() {
    processHandle = spawn(rustServer, [], {
      cwd: new URL("../", import.meta.url),
      env: serviceEnv,
      stdio: "ignore",
    });
    for (let i = 0; i < 150; i++) {
      assert.equal(processHandle.exitCode, null, "TovaHive exited before /api/health became ready");
      const response = await fetch(url + "/api/health", {signal: AbortSignal.timeout(500)}).catch(() => null);
      if (response?.ok && (await response.json()).ok === true) return;
      await delay(100);
    }
    throw Error("TovaHive readiness timed out");
  }
  async function managerHttp(path: string, method = "GET", body?: unknown) {
    return fetch(url + base + path, {
      method,
      headers: { Cookie: cookie, "Content-Type": "application/json", Origin: url },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }
  const siteHttp = (path: string, method = "GET", body?: unknown) => managerHttp("/api/" + path, method, body);
  async function siteApi<T>(path: string, method = "GET", body?: unknown): Promise<T> {
    const res = await siteHttp(path, method, body);
    assert(res.ok, method + " /api/" + path + " returned " + res.status);
    return res.json();
  }
  async function createAccount(name: string, value: string, temporary = false) {
    const args = ["account", "bootstrap", name];
    if (temporary) args.push("--temporary");
    const child = spawn(rustServer, args, {
      cwd: new URL("../", import.meta.url), env: serviceEnv, stdio: ["pipe", "ignore", "ignore"],
    });
    const exited = once(child, "exit");
    child.stdin.end(value + "\n");
    const [code] = await exited;
    return code;
  }
  async function signIn(username: string, password: string) {
    const login = await siteHttp("session", "POST", { username, password });
    assert(login.ok);
    const header = login.headers.get("set-cookie");
    assert(header && /HttpOnly/i.test(header));
    assert(/(?:^|; )Secure(?:;|$)/i.test(header));
    assert(/SameSite=Strict/i.test(header) && header.split("; ").includes("Path=" + base + "/"));
    assert(!/;\s*Domain=/i.test(header));
    cookie = header.split(";")[0];
  }
  async function connectToProject(slug: string, token: string) {
    const client = new Client({ name: "staff-integration-test", version: "1" });
    await client.connect(new StreamableHTTPClientTransport(new URL(base + "/projects/" + slug + "/mcp", url), {
      requestInit: { headers: { Authorization: "Bearer " + token } },
    }));
    clients.push(client);
    return client;
  }

  assert.equal(spawnSync(rustServer, ["db", "init"], { env: { TOVAHIVE_DB: path } }).status, 0);
  const db = new DatabaseSync(path);
  t.after(async () => {
    try {
      await stop();
    } finally {
      db.close();
      await rm(directory, { recursive: true, force: true });
    }
  });
  db.exec("PRAGMA busy_timeout=5000");
  function seedReport(row: {
    id: string; employeeId: string; summary: string; at: Date;
    eventKey?: string; digest?: string; workType?: { key: string; name: string };
    evidence?: unknown[]; unit?: string | null;
  }) {
    db.prepare(`INSERT INTO work_records
      (project,id,employeeId,summary,at,eventKey,digest,typeKey,typeName,evidence,unit,implicitUnit)
      VALUES('sim-one',?,?,?,?,?,?,?,?,?,?,?)`).run(
      row.id, row.employeeId, row.summary, +row.at, row.eventKey ?? null, row.digest ?? null,
      row.workType?.key ?? null, row.workType?.name ?? null, row.evidence ? JSON.stringify(row.evidence) : null,
      row.unit ?? null, Number(row.unit === undefined),
    );
  }
  const password = randomBytes(32).toString("hex");
  const username = "staff-manager";
  assert.equal(await createAccount(username, password), 0, "Account bootstrap must succeed");
  await start();
  assert.equal((await siteHttp("projects")).status, 401);
  await signIn(username, password);
  assert.deepEqual(await siteApi<Project[]>("projects"), []);
  async function project(slug: string) {
    const created = await siteApi<Project>("projects", "POST", { slug, name: "Test project " + slug });
    assert.equal(created.slug, slug);
    assert(Number.isFinite(Date.parse(created.createdAt)));
    const prefix = "projects/" + slug + "/";
    const api = <T>(path: string, method = "GET", body?: unknown) => siteApi<T>(prefix + path, method, body);
    const http = (path: string, method = "GET", body?: unknown) => siteHttp(prefix + path, method, body);
    const connect = (token: string) => connectToProject(slug, token);
    let leadConnection: Promise<{ client: Client; token: string }> | undefined;
    function lead() {
      return leadConnection ??= api<{ token: string }>("lead-token", "POST", {}).then(async ({ token }) => ({
        token,
        client: await connect(token),
      }));
    }
    async function employee(id: string, kind: "channel" | "support" = "channel") {
      const { client: manager } = await lead();
      await call(manager, "upsert_employee", { id, name: "Test " + id, role: "Review", kind });
      const { token } = await call<{ token: string }>(manager, "issue_employee_token", { employeeId: id });
      const client = await connect(token);
      return { id, client, token };
    }
    return { api, http, connect, lead, employee,
      board: () => api<Board>("board"),
    };
  }
  return { ...await project("sim-one"), project, siteApi, managerHttp, db, path, seedReport, stop, start, url, username, password, createAccount };
}

export async function call<T>(client: Client, name: string, args: Record<string, unknown> = {}): Promise<T> {
  const response = await client.callTool({ name, arguments: args });
  assert(!response.isError, name + " returned MCP tool error");
  assert(response.structuredContent, name + " did not return structuredContent");
  return response.structuredContent as T;
}

export async function denied(client: Client, name: string, args: Record<string, unknown> = {}) {
  // Invalid bearer tokens can be rejected by HTTP transport. Domain validation uses MCP errors.
  const response = await client.callTool({ name, arguments: args }).catch((error: unknown) => {
    const message = String(error);
    assert.match(message, /\b(401|403)\b/);
    return null;
  });
  if (response) assert.equal(response.isError, true, name + " should have been denied");
}

export async function createTestUnit(lead: Client, ...memberIds: string[]) {
  await call(lead, "set_unit", {
    key: "team", name: "Test group", ownerId: memberIds[0], memberIds,
    goal: "Update materials", status: "active", result: "", nextAction: "Proofreading",
    nextDue: "2026-12-20T09:00:00.000Z", expectedRevision: 0,
  });
  return "team";
}

export type Progress = ProgressEvent;
export function report(event_key: string, summary = "Test report " + event_key) {
  return { event_key, summary };
}
