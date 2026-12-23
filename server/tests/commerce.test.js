import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "growth-"));
process.env.DB_PATH = path.join(dir, "test.db");
process.env.IMAGES_DIR = path.join(dir, "images");
process.env.SIMULATE = "true";
const { createShop } = await import("../src/business/shops.js");
const { run, one } = await import("../src/db.js");
const { connect, quote, rules, saveRules, review, offers, sync, dashboard } = await import("../src/commerce.js");
const { placeWebOrder } = await import("../src/store.js");
const { id } = createShop({ name: "Test", owner_phone: "970599000009" });
const shop = { id, areas: [{ name: "A", fee: 2000 }] };
const product = (name) =>
  "p" +
  run("INSERT INTO products(shop_id,name,quantity,cost_price,sell_price,online) VALUES(?,?,10,70,100,1)", id, name)
    .lastInsertRowid;
const a = product("first"),
  b = product("second");
const items = [
  { id: a, qty: 1 },
  { id: b, qty: 1 },
];
test("discounts use highest rate, enforce cost, free delivery on net, no coupon disclosure", () => {
  saveRules(id, {
    ...rules(id),
    free: 15000,
    code: "TEST",
    coupon: 80,
    sale: 10,
    expires: Date.now() + 50000,
    bundle: 20,
    pairA: a,
    pairB: b,
  });
  assert.equal(quote(shop, items, "", "A").total, 16000);
  assert.equal(quote(shop, items, "test", "A").total, 16000);
  assert.equal(quote(shop, items, "TEST", "A").fee, 2000);
  assert.equal(quote(shop, [items[0]], "", "A").total, 11000);
  assert.throws(() => quote(shop, items, "bad", "A"));
  assert.equal(offers(id).code, undefined);
});
test("checkout rejects tampering, records paid prices, requires completed purchase for reviews", () => {
  const key = randomUUID(),
    order = { key, items, name: "سامي", phone: "0599123456", area: "A", address: "نابلس", total: 16000 };
  assert.throws(() => placeWebOrder(shop, { ...order, total: 1 }));
  const result = placeWebOrder(shop, order);
  assert.equal(result.order.total, 160);
  assert.equal(result.order.items[0].unit_price, 80);
  const r = { key, card: a, stars: 5, body: "great" };
  assert.throws(() => review(id, r));
  run("UPDATE customer_orders SET status='completed' WHERE id=?", result.id);
  review(id, r);
  review(id, r);
  assert.throws(() => review(id, { ...r, card: "p9999" }));
  assert.equal(one("SELECT count(*) n FROM store_reviews").n, 1);
});
test("failed login preserves session, failed sync preserves products", async () => {
  const before = global.fetch;
  global.fetch = async () => Response.json({ errors: [{ message: "unauthorized" }] });
  const file = path.join(dir, ".atoz-" + id);
  fs.writeFileSync(file, "previous");
  try {
    await assert.rejects(connect(id, "0500000000", "test"));
    assert.equal(fs.readFileSync(file, "utf8"), "previous");
    saveRules(id, { ...rules(id), sync: true });
    await sync(id);
    assert.match(dashboard(id).message, /جلسة/);
    assert.equal(one("select count(*) n from products").n, 2);
  } finally {
    global.fetch = before;
  }
});
