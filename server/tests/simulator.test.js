// المحاكي مسكّر بدون رمز، ومع رمز بدخل بس اللي معه
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

Object.assign(process.env, {
  DB_PATH: path.join(fs.mkdtempSync(path.join(os.tmpdir(), "sim-")), "shop.db"),
  SIMULATE: "true", TELEGRAM_BOT_TOKEN: "", ADMIN_TOKEN: "", WHATSAPP_APP_SECRET: "",
});
const { app } = await import("../src/server.js");
const { config } = await import("../src/config.js");
const { one } = await import("../src/db.js");
const { createShop } = await import("../src/business/shops.js");
const shop = createShop({ name: "محل", owner_phone: "970599000019", wa_phone_id: "555" });

let server, base;
before(async () => { server = app.listen(0, "127.0.0.1"); await new Promise((r) => server.once("listening", r)); base = `http://127.0.0.1:${server.address().port}`; });
after(() => server.close());

const json = { "Content-Type": "application/json" };
const routes = [
  ["GET", "/simulator"], ["GET", "/sim/shops"], ["GET", `/sim/outbox?shop_id=${shop.id}`],
  ["POST", "/sim/message", { shop_id: shop.id, phone: "970599000019", text: "مرحبا" }],
  ["POST", "/sim/run/daily_report", { shop_id: shop.id }],
];
const statuses = (headers = {}) => Promise.all(routes.map(async ([method, url, body]) =>
  (await fetch(base + url, { method, headers: { ...json, ...headers }, body: body && JSON.stringify(body) })).status));
const count = (table) => one(`SELECT COUNT(*) AS n FROM ${table}`).n;

test("بدون ADMIN_TOKEN المحاكي مسكّر، حتى من نفس الجهاز", async () => {
  for (const h of [{}, { "x-admin-token": "guess" }, { "x-admin-token": "undefined" }]) assert.deepEqual(await statuses(h), [404, 404, 404, 404, 404]);
  assert.equal(count("messages") + count("outbox"), 0);
});

test("مع ADMIN_TOKEN بدخل بس الرمز الصح", async () => {
  config.adminToken = "right-token";
  try {
    for (const h of [{}, { "x-admin-token": "wrong" }]) assert.deepEqual(await statuses(h), [401, 401, 401, 401, 401]);
    assert.equal(count("messages") + count("outbox"), 0);
    assert.equal((await fetch(base + "/sim/shops", { headers: { "x-admin-token": "right-token" } })).status, 200);
    assert.equal((await fetch(base + "/simulator?token=right-token")).status, 200);
    assert.equal((await fetch(base + "/sim/shops?token=right-token&token=x")).status, 401);
  } finally { config.adminToken = ""; }
});

test("رسالة واتساب بدون سر معرّف مرفوضة", async () => {
  const body = { entry: [{ changes: [{ value: { metadata: { phone_number_id: "555" }, messages: [{ id: "m1", from: "970599000019", type: "text", text: { body: "مرحبا" } }] } }] }] };
  const r = await fetch(base + "/webhook/whatsapp", { method: "POST", headers: json, body: JSON.stringify(body) });
  assert.equal(r.status, 401);
  assert.equal(count("wa_inbound"), 0);
});
