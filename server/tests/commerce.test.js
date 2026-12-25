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
const { run, one, all } = await import("../src/db.js");
const { connect, disconnect, quote, rules, saveRules, review, offers, sync, dashboard, moderate, seenAlerts, publicReviews, withSale } = await import("../src/commerce.js");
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
    margin: 0,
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
test("review shows only after approval, editing hides it again, owner can delete", () => {
  const { order_id } = one("SELECT order_id FROM store_reviews");
  assert.deepEqual(publicReviews(id, a), []);
  moderate(id, { order_id, card: a, action: "approve" });
  assert.deepEqual(publicReviews(id, a).map((r) => ({ ...r })), [{ stars: 5, body: "great" }]);
  const { client_key: key } = one("SELECT client_key FROM customer_orders WHERE id=?", order_id);
  review(id, { key, card: a, stars: 1, body: "edited" });
  assert.deepEqual(publicReviews(id, a), []);
  assert.throws(() => moderate(id, { order_id, card: a, action: "other" }));
  assert.throws(() => moderate(id + 1, { order_id, card: a, action: "delete" }));
  moderate(id, { order_id, card: a, action: "delete" });
  assert.equal(dashboard(id).reviews.length, 0);
});
test("minimum profit hides the cost, bot catalogue carries the sale", () => {
  const before = rules(id);
  run("UPDATE products SET cost_price=70.3 WHERE name='first'");
  saveRules(id, { ...before, coupon: 0, bundle: 0, free: 0, sale: 50, expires: Date.now() + 50000, margin: 10 });
  assert.equal(quote(shop, [items[0]], "", "A").net, 7800);
  assert.deepEqual(quote(shop, items, "", "A").offers, ["عرض مؤقت"]);
  const cards = [{ category: "x", items: [{ id: a, price: 10000 }, { id: b, price: null }] }];
  const [first, second] = withSale(id, cards)[0].items;
  assert.deepEqual([first.price, first.regular_price, typeof first.sale_ends], [7800, 10000, "string"]);
  assert.equal(second.price, null);
  saveRules(id, { ...rules(id), margin: 100 });
  assert.equal(quote(shop, [items[0]], "", "A").discount, 0);
  assert.equal(withSale(id, cards)[0].items[0].regular_price, undefined);
  saveRules(id, { ...rules(id), category: "other" });
  assert.equal(withSale(id, cards)[0], cards[0]);
  assert.throws(() => saveRules(id, { ...rules(id), margin: -1 }));
  run("UPDATE products SET cost_price=70 WHERE name='first'");
  saveRules(id, before);
});
test("cost notice leaves after it was opened and returns only for newer changes", () => {
  const add = (shop, name) => run("INSERT INTO cost_alerts(shop,name,previous,current) VALUES(?,?,8,7)", shop, name);
  add(id, "one");
  add(id, "two");
  const { alerts, unseen_alerts } = dashboard(id);
  assert.equal(unseen_alerts, 2);
  add(id, "came while the page was open");
  seenAlerts(id, alerts[0].id);
  assert.equal(dashboard(id).unseen_alerts, 1);
  seenAlerts(id, dashboard(id).alerts[0].id);
  seenAlerts(id, alerts[0].id);
  add(id + 1, "other shop");
  assert.equal(dashboard(id).unseen_alerts, 0);
  assert.equal(dashboard(id).alerts.length, 3);
  assert.throws(() => seenAlerts(id, "x"));
  for (let i = 0; i < 45; i++) add(id, "night " + i);
  assert.deepEqual([dashboard(id).unseen_alerts, dashboard(id).alerts.length], [45, 48], "كل الجديد بيبين حتى لو كثير");
  run("DELETE FROM cost_alerts");
  run("DELETE FROM cost_alerts_seen");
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
    await sync(id);
    const waiting = () => all("SELECT text FROM owner_notices WHERE sent=0").map((n) => n.text);
    assert.equal(waiting().length, 1, "خبر واحد مش مع كل محاولة");
    assert.match(waiting()[0], /^A to Z ما تحدّث.*من جديد/);
    assert.equal(one("select count(*) n from products").n, 2);
  } finally {
    global.fetch = before;
  }
});
test("renewal checks wholesale, scheduled refresh respects overrides, missing stock and journal", async () => {
  const { scheduledSync } = await import("../src/commerce.js");
  const beforeFetch = global.fetch;
  const beforeTime = Date.now;
  fs.mkdirSync(path.join(dir, "gallery"), { recursive: true });
  fs.writeFileSync(path.join(dir, "gallery/0.json"), "{}");
  let change = false,
    valid = false,
    signIns = 0,
    wrongPassword = false;
  global.fetch = async (_url, opts) => {
    if (JSON.parse(opts.body).query.includes("customLoginCustomer")) {
      signIns++;
      if (wrongPassword) return Response.json({ errors: [{ message: "Incorrect mobile" }] });
      return Response.json({ data: { customLoginCustomer: { customer_token: "renewed" } } });
    }
    const wholesale = valid && opts.headers.authorization === "Bearer renewed";
    const items = Array.from({ length: 10 }, (_, index) => {
      const n = change && index === 9 ? 11 : index + 1;
      return {
        uid: Buffer.from(String(n)).toString("base64"),
        sku: "sku-" + n,
        name: "Product " + n,
        stock_status: change && n === 2 ? "OUT_OF_STOCK" : "IN_STOCK",
        price_range: {
          minimum_price: { final_price: { value: wholesale ? (change ? 12 : 10) : change ? 25 : 20, currency: "ILS" } },
        },
      };
    });
    return Response.json({ data: { products: { total_count: items.length, items } } });
  };
  const wait = async () => {
    for (let i = 0; i < 200 && dashboard(id).running; i++) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(dashboard(id).running, false);
  };
  try {
    const file = path.join(dir, ".atoz-" + id);
    fs.writeFileSync(file, "original");
    saveRules(id, { ...rules(id), sync: true });
    await assert.rejects(connect(id, "0500000000", "test"));
    assert.equal(fs.readFileSync(file, "utf8"), "original");
    valid = true;
    await connect(id, "0500000000", "test");
    await wait();
    assert.equal(fs.readFileSync(file, "utf8"), "renewed");
    assert.equal(one("SELECT COUNT(*) n FROM owner_notices WHERE sent=0").n, 0, "تجدد الدخول، فما في داعي للخبر");
    const item = (n) =>
      one(
        "SELECT sell_price,cost_price,available,listed FROM products p JOIN store_items s ON p.id=s.product_id WHERE code=?",
        "atoz-" + n,
      );
    assert.equal(item(1).sell_price, 20);
    run("UPDATE products SET sell_price=30 WHERE id=(SELECT product_id FROM store_items WHERE code='atoz-1')");
    change = true;
    // آخر نجاح الظهر: ما في إشي لحد الساعة 12 بالليل بتوقيت المتجر
    run("UPDATE shops SET timezone='Asia/Hebron' WHERE id=?", id);
    run("UPDATE store_rules SET synced=? WHERE shop=?", Date.parse("2030-01-10T10:00:00Z"), id);
    Date.now = () => Date.parse("2030-01-10T21:59:00Z");
    scheduledSync();
    assert.equal(dashboard(id).running, false);
    Date.now = () => Date.parse("2030-01-10T22:00:00Z");
    // المعرض جديد، مشان ما ينزل من موقعهم الحقيقي وقت الفحص
    fs.utimesSync(path.join(dir, "gallery/0.json"), Date.now() / 1000, Date.now() / 1000);
    scheduledSync();
    assert.equal(dashboard(id).running, true);
    await wait();
    assert.equal(item(1).sell_price, 30);
    assert.equal(item(2).sell_price, 25);
    assert.equal(item(2).available, 0);
    assert.equal(item(10).available, 0);
    assert.equal(item(10).listed, 1);
    assert.equal(item(11).cost_price, 12);
    assert.equal(dashboard(id).alerts.length, 9);
    Date.now = () => Date.parse("2030-01-11T15:00:00Z");
    scheduledSync();
    assert.equal(dashboard(id).running, false);
    // الحساب محفوظ: دخول جديد كل ليلة، وكلمة سر مرفوضة بتنجرب مرة وحدة باليوم
    assert.equal(dashboard(id).saved, true);
    assert.equal(fs.statSync(file + "-login").mode & 0o777, 0o600);
    fs.writeFileSync(file, "expired");
    const before = signIns, cost = item(1).cost_price;
    Date.now = () => Date.parse("2030-01-11T22:00:00Z");
    fs.utimesSync(path.join(dir, "gallery/0.json"), new Date("2031-01-01"), new Date("2031-01-01"));
    scheduledSync();
    await wait();
    assert.equal(signIns, before + 1);
    assert.match(dashboard(id).message, /^جديد/);
    wrongPassword = true;
    for (const time of ["22:00", "22:20", "23:00"]) {
      Date.now = () => Date.parse(`2030-01-12T${time}:00Z`);
      scheduledSync();
      await wait();
    }
    assert.equal(signIns, before + 2);
    assert.match(dashboard(id).message, /جدّد/);
    assert.equal(item(1).cost_price, cost);
    disconnect(id);
    assert.deepEqual([dashboard(id).saved, dashboard(id).linked, rules(id).sync, fs.existsSync(file + "-login")], [false, false, false, false]);
  } finally {
    Date.now = beforeTime;
    global.fetch = beforeFetch;
  }
});
