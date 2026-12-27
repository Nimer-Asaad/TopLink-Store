// مين بيدخل الإدارة: صاحب المحل بس، والزبون لا، حتى لو على نفس المتصفح
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const ORIGIN = "https://shop.example.test", OWNER = "owner@example.test";
// خدمة جلسات POS: "good" جلسة صاحب المحل، و"other" مستخدم ثاني
const sessions = http.createServer((req, res) => {
  const id = { "pos_session=good": "u1", "pos_session=other": "u2" }[req.headers.cookie?.match(/pos_session=\w+/)?.[0]];
  res.writeHead(id ? 200 : 401, { "content-type": "application/json" }).end(JSON.stringify({ id }));
});
await new Promise((r) => sessions.listen(0, "127.0.0.1", r));
Object.assign(process.env, {
  DB_PATH: path.join(fs.mkdtempSync(path.join(os.tmpdir(), "access-")), "shop.db"), SIMULATE: "true", TELEGRAM_BOT_TOKEN: "",
  PUBLIC_APP_URL: ORIGIN, POS_SHOP_ID: "1", POS_OWNER_ID: "u1", POS_SESSION_URL: `http://127.0.0.1:${sessions.address().port}/`,
  STORE_GOOGLE_CLIENT_ID: "id", STORE_GOOGLE_CLIENT_SECRET: "secret", STORE_GOOGLE_OWNER_EMAIL: OWNER,
});
const { app } = await import("../src/server.js");
const { one, run } = await import("../src/db.js");
const { createShop } = await import("../src/business/shops.js");
const shop = createShop({ name: "محل", owner_phone: "970599000019" });
run("UPDATE shops SET catalog_enabled=1 WHERE id=?", shop.id);

let server, base;
before(async () => { server = app.listen(0); await new Promise((r) => server.once("listening", r)); base = `http://127.0.0.1:${server.address().port}/api`; });
after(() => { server.close(); sessions.close(); });

const admin = async (cookie = "") => Promise.all(["/me", "/commerce", "/products", "/store-accounts"].map(async (url) => (await fetch(base + url, { headers: { cookie } })).status));
const post = (url, body, cookie = "") => fetch(base + "/public/customer/" + url, { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN, cookie }, body: JSON.stringify(body) });
const ownerSession = (token, email = OWNER) => {
  run("INSERT INTO storefront_owner_sessions VALUES (?,?,?,?)", createHash("sha256").update(token).digest("hex"), shop.id, email, Date.now() + 60_000);
  return "toplink_owner=" + token;
};
const customer = { name: "زبون", email: "customer@example.test", password: "test-password-123" };

test("الإدارة لصاحب المحل بس", async () => {
  const joined = await post("register/" + shop.id, customer);
  assert.equal(joined.status, 200);
  const asCustomer = joined.headers.getSetCookie().find((c) => c.startsWith("toplink_customer=")).split(";")[0];
  for (const cookie of ["", asCustomer, "toplink_owner=guess", "pos_session=guess", ownerSession("x", "someone@example.test")]) assert.deepEqual(await admin(cookie), [401, 401, 401, 401], cookie);
  assert.deepEqual(await admin("pos_session=other"), [403, 403, 403, 403]);
  assert.equal((await fetch(base + "/me", { headers: { authorization: "Bearer " + shop.api_key } })).status, 401);
  assert.deepEqual(await admin("pos_session=good"), [200, 200, 200, 200]);
  assert.deepEqual(await admin(ownerSession("mine")), [200, 200, 200, 200]);
});

test("دخول زبون على نفس المتصفح بيسكّر دخول الإدارة", async () => {
  const mine = ownerSession("shared");
  const res = await post("login/" + shop.id, customer, mine);
  assert.equal(res.status, 200);
  assert.deepEqual(await admin(mine), [401, 401, 401, 401]);
  const gone = res.headers.getSetCookie().filter((c) => /Expires=Thu, 01 Jan 1970/.test(c));
  assert.ok(gone.some((c) => c.startsWith("toplink_owner=;") && c.includes("Path=/api;")));
  assert.ok(gone.some((c) => c.startsWith("pos_session=;") && c.includes("Path=/api;")));
});

test("تسجيل الخروج بيسكّر جلسة جوجل كمان", async () => {
  const mine = ownerSession("leaving");
  assert.equal((await post("owner-logout", {}, mine)).status, 200);
  assert.deepEqual(await admin(mine), [401, 401, 401, 401]);
  assert.equal(one("SELECT COUNT(*) AS n FROM storefront_owner_sessions WHERE email=?", OWNER).n, 1);
});
