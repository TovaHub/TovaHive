import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { hashSecret, fixture } from "./fixture";

test("sign-in requires both credentials and changing the password invalidates the old password and all prior sessions", async t => {
  const f = await fixture(t);
  const login = (username: string, password: string) =>
    fetch(f.url + "/api/session", {
      method: "POST", headers: { Origin: f.url, "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
  const wrongUser = await login("different-manager", f.password);
  const wrongPassword = await login(f.username, f.password + "x");
  assert.equal(wrongUser.status, 401);
  assert.equal(wrongPassword.status, 401);
  assert.deepEqual(await wrongUser.json(), await wrongPassword.json());
  const anotherSession = await login(f.username, f.password);
  assert.equal(anotherSession.status, 200);
  const secondCookie = anotherSession.headers.get("set-cookie")?.split(";")[0];
  assert(secondCookie);

  const replacement = randomBytes(32).toString("hex");
  const change = await f.managerHttp("/api/session/password", "POST", { currentPassword: f.password, newPassword: replacement });
  assert.equal(change.status, 200);
  assert.deepEqual(await change.json(), { authenticated: false });
  assert.equal((await f.managerHttp("/api/projects")).status, 401);
  const stale = await fetch(f.url + "/api/projects", { headers: { Cookie: secondCookie } });
  assert.equal(stale.status, 401);
  const revoked = await fetch(f.url + "/api/session", { headers: { Cookie: secondCookie } });
  assert.deepEqual(await revoked.json(), { authenticated: false });
  assert.equal(revoked.headers.get("set-cookie"), null);
  assert.equal((await login(f.username, f.password)).status, 401);
  const fresh = await login(f.username, replacement);
  assert.equal(fresh.status, 200);
  const freshCookie = fresh.headers.get("set-cookie")?.split(";")[0];
  assert(freshCookie);
  assert.equal((await fetch(f.url + "/api/projects", { headers: { Cookie: freshCookie } })).status, 200);
});

test("temporary admins must change their password first and repeated setup preserves the account and password", async t => {
  const f = await fixture(t);
  const temporary = "admin";
  assert.notEqual(await f.createAccount("other-admin", temporary, true), 0);
  assert.equal(await f.createAccount("admin", temporary, true), 0);
  assert.notEqual(await f.createAccount("admin", "unrelated-value", true), 0);
  const login = await f.managerHttp("/api/session", "POST", { username: "admin", password: temporary });
  assert.equal(login.status, 200);
  assert.equal((await login.json()).passwordChangeRequired, true);
  assert.match(login.headers.get("set-cookie") ?? "", /Max-Age=604800\b/);
  const cookie = login.headers.get("set-cookie")?.split(";")[0];
  assert(cookie);
  const headers = { Cookie: cookie, Origin: f.url, "Content-Type": "application/json" };
  const temporarySession = await fetch(f.url + "/api/session", { headers });
  assert.equal((await temporarySession.json()).passwordChangeRequired, true);
  assert.equal(temporarySession.headers.get("set-cookie"), null);
  const shortSession = f.db.prepare("SELECT expiresAt FROM sessions WHERE id=?").get(hashSecret(cookie.split("=")[1]));
  assert(shortSession && Number(shortSession.expiresAt) <= Date.now() + 7 * 86_400_000);
  assert.equal((await fetch(f.url + "/api/projects", { headers })).status, 403);
  const newPassword = "abcdefgh";
  const tooShort = await fetch(f.url + "/api/session/password", {
    method: "POST", headers, body: JSON.stringify({ currentPassword: temporary, newPassword: newPassword.slice(0, 7) }),
  });
  assert.equal(tooShort.status, 400);
  const change = await fetch(f.url + "/api/session/password", {
    method: "POST", headers, body: JSON.stringify({ currentPassword: temporary, newPassword }),
  });
  assert.equal(change.status, 200);
  assert.equal((await fetch(f.url + "/api/projects", { headers })).status, 401);
  assert.notEqual(await f.createAccount("admin", temporary, true), 0);
  const fresh = await f.managerHttp("/api/session", "POST", { username: "admin", password: newPassword });
  assert.equal(fresh.status, 200);
  assert.equal((await fresh.json()).passwordChangeRequired, false);
});

test("sessions last 185 days and legacy cookies renew only for active, unexpired sessions on enabled accounts", async t => {
  const f = await fixture(t);
  const sessionUrl = f.url + "/api/session";
  const day = 86_400_000;
  function session(id: string) {
    const row = f.db.prepare("SELECT expiresAt FROM sessions WHERE id=?").get(id);
    if (row) return { expiresAt: new Date(Number(row.expiresAt)) };
  }
  const expiry = f.db.prepare("UPDATE sessions SET expiresAt=? WHERE id=?");
  const start = Date.now();
  const login = await f.managerHttp("/api/session", "POST", { username: f.username, password: f.password });
  const cookieHeader = login.headers.get("set-cookie");
  assert(cookieHeader && /Max-Age=15984000\b/.test(cookieHeader));
  const cookie = cookieHeader.split(";")[0];
  const filter = hashSecret(cookie.split("=")[1]);
  const first = session(filter);
  assert(first && first.expiresAt.getTime() >= start + 185 * day);
  assert(first.expiresAt.getTime() <= Date.now() + 185 * day);
  const headers = { Cookie: cookie };
  const read = () => fetch(sessionUrl, { headers });
  async function assertSignedOut() {
    const res = await read();
    assert.deepEqual(await res.json(), { authenticated: false });
    assert.equal(res.headers.get("set-cookie"), null);
  }

  const legacyExpiry = new Date(Date.now() + 7 * day);
  expiry.run(+legacyExpiry, filter);
  const beforeRenewal = Date.now();
  for (const res of await Promise.all([read(), read()])) {
    assert.equal((await res.json()).authenticated, true);
    const renewed = res.headers.get("set-cookie");
    assert(renewed && renewed.split(";")[0] === cookie);
    assert(/HttpOnly/i.test(renewed) && /SameSite=Strict/i.test(renewed) && /; Secure/i.test(renewed));
    assert(!/;\s*Domain=/i.test(renewed));
    assert(Number(/Max-Age=(\d+)/i.exec(renewed)?.[1]) >= 184 * 86_400);
  }
  const migrated = session(filter);
  assert(migrated && migrated.expiresAt.getTime() >= beforeRenewal + 185 * day);
  assert(migrated.expiresAt.getTime() <= Date.now() + 185 * day);
  assert.equal((await (await read()).json()).authenticated, true);
  assert.equal((session(filter))?.expiresAt.getTime(), migrated.expiresAt.getTime());

  expiry.run(+legacyExpiry, filter);
  f.db.prepare("UPDATE accounts SET enabled=? WHERE username=?").run(+false,f.username);
  await assertSignedOut();
  assert.equal(session(filter), undefined);

  f.db.prepare("UPDATE accounts SET enabled=? WHERE username=?").run(+true,f.username);
  await assertSignedOut();
  const nextLogin = await f.managerHttp("/api/session", "POST", { username: f.username, password: f.password });
  const nextCookie = nextLogin.headers.get("set-cookie")?.split(";")[0];
  assert(nextCookie);
  const nextHeaders = { Cookie: nextCookie };
  const logout = await fetch(sessionUrl + "/logout", {
    method: "POST", headers: { ...nextHeaders, "Content-Type": "application/json", Origin: f.url }, body: "{}",
  });
  assert.equal(logout.status, 200);
  const loggedOut = await fetch(sessionUrl, { headers: nextHeaders });
  assert.deepEqual(await loggedOut.json(), { authenticated: false });
  assert.equal(loggedOut.headers.get("set-cookie"), null);

  const expiredLogin = await f.managerHttp("/api/session", "POST", { username: f.username, password: f.password });
  const expiredCookie = expiredLogin.headers.get("set-cookie")?.split(";")[0];
  assert(expiredCookie);
  const expiredFilter = hashSecret(expiredCookie.split("=")[1]);
  const expiredAt = new Date(Date.now() - 1000);
  expiry.run(+expiredAt, expiredFilter);
  const expired = await fetch(sessionUrl, { headers: { Cookie: expiredCookie } });
  assert.deepEqual(await expired.json(), { authenticated: false });
  assert.equal(expired.headers.get("set-cookie"), null);
  const record = session(expiredFilter);
  assert(!record || record.expiresAt.getTime() === expiredAt.getTime());
});
