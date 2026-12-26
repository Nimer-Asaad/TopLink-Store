// المتجر العام وطلباته وبضاعة التاجر (بدون إنترنت).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "store-"));
process.env.DB_PATH = path.join(dir, "store.db");
process.env.SIMULATE = "true";
process.env.TELEGRAM_BOT_TOKEN = "";
process.env.STORE_BOT_KEY = "bot-secret";
fs.mkdirSync(path.join(dir, "images"));
fs.writeFileSync(path.join(dir, "images", "atoz-a.webp"), "picture");

const { app } = await import("../src/server.js");
const { all, one, run } = await import("../src/db.js");
const { createShop } = await import("../src/business/shops.js");
const { saveSupplierCatalog } = await import("../src/business/supplier-catalog.js");
const { productPreview, withPreview } = await import("../src/preview.js");
const { combine, detailsOf } = await import("../scripts/import-atoz.js");

const shop = createShop({ name: "محل المتجر", owner_phone: "970599000009" });
const H = { Authorization: `Bearer ${shop.api_key}`, "Content-Type": "application/json" };
let server, base;
before(async () => { server = app.listen(0); await new Promise((r) => server.once("listening", r)); base = `http://127.0.0.1:${server.address().port}/api`; });
after(() => server.close());

const from = { name: "A to Z", prefix: "atoz" };
const entry = (n, more = {}) => ({
  id: `atoz-${n}`, name: `كفر - لون ${n}`, sku: `S${n}`, sell: 2000, cost: 1455, available: true, image: "/api/images/atoz-a.webp",
  card: "atoz-1", cardName: "كفر", cardImage: null, category: "حمايات", subcategory: "كفرات", options: ["اللون"], choice: [`لون ${n}`], ...more,
});
const list = () => [entry(2), entry(3, { available: false }), entry(4, { card: "atoz-4", cardName: "شاحن", options: [], choice: [], sell: 1999 })];
const load = (entries) => saveSupplierCatalog(shop.id, from, entries);
const product = (code) => one("SELECT p.*, s.listed FROM products p JOIN store_items s ON s.product_id = p.id WHERE s.code = ?", code);
const catalog = async () => (await fetch(base + "/catalog")).json();
const order = (body, ip = randomUUID()) => fetch(base + "/public/orders/" + shop.id, {
  method: "POST", headers: { "Content-Type": "application/json", "X-Forwarded-For": ip },
  body: JSON.stringify({ key: randomUUID(), name: "سامي", phone: "٠٥٩٩ 123-456", address: "نابلس", note: "", ...body }),
});
const owner = async (method, url, body) => {
  const res = await fetch(base + url, { method, headers: H, body: body && JSON.stringify(body) });
  assert.ok(res.ok, `${url}: ${res.status}`);
  return res.json();
};

test("قراءة موقع التاجر: كل لون سطر لحاله وسعر الجملة جنب سعر الزبون", () => {
  const item = (n, price, more = {}) => ({
    uid: `${Buffer.from(`${n}`).toString("base64")}?store=ar`, sku: `S${n}`, name: `raw ${n}`, stock_status: "IN_STOCK",
    price_range: { minimum_price: { final_price: { value: price, currency: "ILS" } } }, small_image: { url: `https://site/${n}.jpg?store=ar` }, categories: null, ...more,
  });
  const site = (part) => [
    item(1, 80 * part, { name: " Battery  AA ", categories: [{ name: "Mobile", url_path: "b/m", level: 3 }, { name: " Devices", url_path: "d", level: 2 }, { name: "Batteries", url_path: "d/b", level: 3 }] }),
    item(2, 20 * part, {
      name: "Case", configurable_options: [{ attribute_code: "color", label: "Colour", position: 1 }, { attribute_code: "model", label: "Model", position: 0 }],
      variants: [3, 4].map((n) => ({ attributes: [{ code: "color", label: "Red" }, { code: "model", label: ` A${n}` }], product: item(n, 14.55 * part) })),
    }),
    item(5, 9),
  ];
  const entries = combine(site(1), site(0.5).slice(0, 2));
  assert.deepEqual(entries.map((e) => [e.id, e.name, e.sell, e.cost, e.card]), [
    ["atoz-1", "Battery AA", 8000, 4000, "atoz-1"],
    ["atoz-3", "Case - A3 - Red", 1455, 728, "atoz-2"],
    ["atoz-4", "Case - A4 - Red", 1455, 728, "atoz-2"],
  ]);
  assert.deepEqual([entries[0].category, entries[0].subcategory, entries[0].image], ["Devices", "Batteries", "https://site/1.jpg"]);
  assert.deepEqual([entries[1].options, entries[1].choice], [["Model", "Colour"], ["A3", "Red"]]);
});

test("بضاعة التاجر بتنعرض بدون تكلفة ولا كمية، والمتجر مسكّر لحد النشر", async () => {
  assert.deepEqual(load(list()), { added: 3, changed: 0, gone: 0 });
  assert.equal((await fetch(base + "/catalog")).status, 404);
  assert.equal((await order({})).status, 404);
  await owner("PATCH", "/shop", { catalog_enabled: 1 });
  const cards = await catalog();
  assert.deepEqual(cards.map((c) => [c.id, c.name, c.options, c.items]), [
    ["atoz-1", "كفر", ["اللون"], [
      { id: "atoz-2", price: 2000, image: "/api/images/atoz-a.webp", available: true, choice: ["لون 2"] },
      { id: "atoz-3", price: 2000, image: "/api/images/atoz-a.webp", available: false, choice: ["لون 3"] }]],
    ["atoz-4", "شاحن", [], [{ id: "atoz-4", price: 1999, image: "/api/images/atoz-a.webp", available: true, choice: [] }]],
  ]);
  assert.ok(!/cost|quantity|14\.55|1455/.test(JSON.stringify(cards)));
  assert.deepEqual((await (await fetch(base + "/public/catalog")).json()).cards, cards.map((c) => ({ ...c, tag: null })));
  const picture = await fetch(base + "/images/atoz-a.webp");
  assert.equal(picture.status, 200);
  assert.match(picture.headers.get("cache-control"), /immutable/);
  assert.equal((await fetch(base + "/images/..%2fstore.db")).status >= 400, true);
});

test("رابط منتج واحد: الاسم والسعر والصورة للواتساب، والرمز الغلط بيفتح المتجر", () => {
  assert.deepEqual(productPreview(undefined, "atoz-2", "https://shop.test"), {
    title: "كفر (لون 2)", description: "20 شيكل · محل المتجر", image: "https://shop.test/api/images/atoz-a.webp", url: "https://shop.test/?p=atoz-2",
  });
  assert.equal(productPreview(shop.id, "atoz-3", "https://shop.test").description, "غير متوفر · محل المتجر");
  assert.equal(productPreview(undefined, "atoz-999", "https://shop.test"), null);
  const html = withPreview("<head><title>TopLink Store</title></head>", { title: 'كيبل "$&" <b>', description: "5", image: null, url: "https://shop.test/" });
  assert.ok(html.includes('<meta property="og:title" content="كيبل &#34;$&#38;&#34; &#60;b&#62;" />'));
  assert.ok(!html.includes("<b>") && !html.includes("og:image"));
});

test("إعادة النقل: الأسعار بتتحدث، واللي غيّره المحل بيضل، واللي راح بينخفى", async () => {
  await owner("PATCH", "/products/" + product("atoz-2").id, { sell_price: 25 });
  assert.deepEqual(load(list()), { added: 0, changed: 0, gone: 0 });
  assert.deepEqual(load([entry(2, { sell: 2200, cost: 1500 }), entry(3, { sell: 2200 })]), { added: 0, changed: 2, gone: 1 });
  assert.deepEqual([product("atoz-2").sell_price, product("atoz-2").cost_price, product("atoz-3").sell_price], [25, 15, 22]);
  assert.deepEqual((await catalog()).map((c) => c.id), ["atoz-1"]);
  assert.equal(all("SELECT * FROM suppliers WHERE shop_id = ?", shop.id).length, 1);
  await owner("PATCH", "/products/" + product("atoz-2").id, { sell_price: 22 });
  load(list());
  assert.equal((await catalog()).length, 2);
});

test("طلب من الموقع: السعر من عنا، ومرة وحدة، وبيوصل لصاحب المحل، وبيصير بيعة بربحها", async () => {
  run("UPDATE products SET sell_price = 20 WHERE id = ?", product("atoz-2").id);
  const items = [{ id: "atoz-2", qty: 2 }, { id: "atoz-4", qty: 1 }];
  const key = randomUUID();
  for (const bad of [{ phone: "12" }, { address: " " }, { items: [] }, { items: [{ id: "atoz-2", qty: 0 }] }, { key: "x" }]) {
    assert.equal((await order({ items, total: 5999, ...bad })).status, 400);
  }
  assert.equal((await order({ items, total: 100 })).status, 409);
  assert.equal((await order({ items: [{ id: "atoz-3", qty: 1 }], total: 2000 })).status, 409, "مش موجود عند التاجر");
  const first = await (await order({ key, items, total: 5999 })).json();
  assert.equal(first.total, 5999);
  assert.deepEqual(await (await order({ key, items, total: 5999 })).json(), first);

  assert.equal((await fetch(base + "/customer-orders")).status, 401);
  const orders = await owner("GET", "/customer-orders");
  assert.equal(orders.length, 1);
  assert.deepEqual([orders[0].customer_phone, orders[0].address, orders[0].source, orders[0].total], ["970599123456", "نابلس", "website", 59.99]);
  const sent = all("SELECT text FROM outbox WHERE to_phone = ?", shop.owner_phone);
  assert.equal(sent.filter((m) => m.text.includes("من الموقع")).length, 1);

  await owner("POST", `/customer-orders/${first.id}/confirm`);
  const done = await owner("POST", `/customer-orders/${first.id}/complete`);
  const sale = await owner("GET", "/sales/" + done.sale_id);
  assert.deepEqual([sale.total, sale.total_cost, sale.source], [59.99, 43.65, "website_order"]);
  assert.equal(product("atoz-2").quantity, 0, "القطعة إجت من التاجر وطلعت للزبون");
});

test("بضاعة المحل نفسه بتنحجز من لحظة الطلب، والطلبات الكثيرة بتوقف", async () => {
  const p = await owner("POST", "/products", { name: "سماعة عندي", sell_price: 10, cost_price: 4, quantity: 1 });
  assert.equal((await catalog())[0].id, "p" + p.id);
  assert.equal((await order({ items: [{ id: "p" + p.id, qty: 2 }], total: 2000 })).status, 409);
  const one = async (id) => (await order({ items: [{ id, qty: 1 }], total: 1000 }, "10.0.0.1")).status;
  assert.deepEqual([await one("p" + p.id), await one("p" + p.id)], [200, 409], "القطعة الوحيدة انحجزت لأول طلب");
  const many = await owner("POST", "/products", { name: "كفر عندي", sell_price: 10, cost_price: 4, quantity: 20 });
  const codes = [];
  for (let i = 0; i < 10; i++) codes.push(await one("p" + many.id));
  assert.deepEqual(codes, [...Array(9).fill(200), 429]);
  await owner("PATCH", "/products/" + many.id, { online: 0 });
  assert.equal((await owner("GET", "/products?limit=-1")).find((x) => x.id === p.id).quantity, 0);
});

test("التوصيل حسب المنطقة: بينضاف للمجموع وما بينحسب ربح", async () => {
  const items = [{ id: "atoz-4", qty: 1 }];
  const bad = await fetch(base + "/shop", { method: "PATCH", headers: H, body: JSON.stringify({ delivery_areas: "القدس ثلاثين" }) });
  assert.equal(bad.status, 400);
  await owner("PATCH", "/shop", { delivery_areas: "الضفة = 20 = ثاني يوم\nالقدس=30\n", store_hours: "5 لـ 10", store_contact: "970500000000" });
  const info = await (await fetch(base + "/public/shop")).json();
  assert.deepEqual([info.areas, info.hours], [[{ name: "الضفة", fee: 2000, when: "ثاني يوم" }, { name: "القدس", fee: 3000, when: null }], "5 لـ 10"]);
  assert.equal(info.api_key, undefined);
  assert.deepEqual([info.free_delivery_over, info.offers.coupon, info.offers.best], [null, false, undefined]);
  const ask = (body, token = "bot-secret") => fetch(base + "/bot-quote", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: JSON.stringify(body),
  });
  assert.equal((await ask({ items }, "x")).status, 401);
  assert.equal((await ask({ items: [{ id: "atoz-999", qty: 1 }] })).status, 409);
  assert.deepEqual(await (await ask({ items, area: "القدس", coupon: "NO" })).json(), {
    items: [{ id: "atoz-4", qty: 1, price: 1999 }], subtotal: 1999, net: 1999, fee: 3000, total: 4999, discount: 0, offers: [], coupon: "invalid",
  });
  assert.equal((await order({ items, total: 1999 })).status, 400, "بدون منطقة");
  assert.equal((await order({ items, area: "القدس", total: 3999 })).status, 409, "سعر منطقة ثانية");
  const { id, total } = await (await order({ items, area: "القدس", total: 4999 })).json();
  assert.equal(total, 4999);
  const done = await owner("POST", `/customer-orders/${id}/complete`);
  assert.equal(done.profit, 5.44);
  assert.equal((await owner("GET", "/sales/" + done.sale_id)).total, 49.99);
});

test("طلب من بوت الواتساب: بالسر بس، وبالأسعار اللي وافق عليها الزبون", async () => {
  const body = {
    key: "tigerx-2-15", name: "رنا", phone: "970599000111", address: "رام الله", area: "الضفة", delivery: 2000, note: null,
    items: [{ id: "atoz-4", qty: 2, price: 1500 }, { id: "atoz-999", name: "منتج راح", qty: 1, price: 1000 }], total: 6000,
  };
  const send = (more, token = "bot-secret") => fetch(base + "/bot-orders", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: JSON.stringify({ ...body, ...more }),
  });
  assert.equal((await send({}, "x")).status, 401);
  assert.equal((await send({ total: 1 })).status, 400);
  assert.equal((await send({ items: [] })).status, 400);
  const { id } = await (await send({})).json();
  assert.equal((await (await send({})).json()).id, id);
  const [o] = await owner("GET", "/customer-orders?status=pending");
  assert.deepEqual([o.id, o.source, o.total, o.area, o.items.map((i) => [i.name, i.unit_price])],
    [id, "whatsapp", 60, "الضفة", [["كفر - لون 4", 15], ["منتج راح", 10]]]);
  await owner("POST", `/customer-orders/${id}/complete`);
});

test("ملخص المبيعات والأرباح للبوت: بالسر بس", async () => {
  const report = (q = "", token = "bot-secret") => fetch(base + "/bot-report" + q, { headers: { Authorization: "Bearer " + token } });
  assert.equal((await report("", "x")).status, 401);
  assert.equal((await fetch(base + "/bot-report")).status, 401);
  assert.equal((await report("?from=2026-02-02&to=2026-01-01")).status, 400);
  const r = await (await report()).json();
  const sales = await owner("GET", "/sales");
  assert.equal(r.sales.count, sales.length);
  assert.equal(r.sales.profit, Math.round(sales.reduce((n, s) => n + s.profit, 0) * 100));
  assert.equal(r.orders.whatsapp, 1);
  assert.equal(r.orders.count, r.orders.whatsapp + r.orders.website);
  assert.ok(r.sold.length && r.sold.every((s) => !s.name.startsWith("توصيل")));
  assert.ok(r.orders.products.some((p) => p.name === "منتج راح"));
  const old = await (await report("?from=2020-01-01&to=2020-01-02")).json();
  assert.deepEqual([old.sales.count, old.sales.revenue, old.orders.count], [0, 0, 0]);
});

test("وصف المنتج لحاله، وكلمات البحث المخفية لحالها", () => {
  assert.deepEqual(detailsOf({ short_description: { html: '<p>شاحن&nbsp;20 واط &amp; كيبل.</p><p><span style="font-size: 8px; color: #ffffff;">شواحن ايفون</span></p>' } }),
    { description: "شاحن 20 واط & كيبل.", keywords: "شواحن ايفون" });
  assert.deepEqual(detailsOf({}), { description: "", keywords: "" });
});

test("طلب الموقع بيوصل للبوت موقّع، وبينعاد لحد ما يستلمه، وطلب البوت ما بيرجعله", async () => {
  const { createServer } = await import("node:http");
  const { createHmac } = await import("node:crypto");
  const { config } = await import("../src/config.js");
  const { forwardOrders } = await import("../src/order-webhook.js");
  const got = [];
  let status = 500;
  const bot = createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => (raw += d)).on("end", () => { got.push([raw, req.headers["x-signature-256"]]); res.writeHead(status).end(); });
  });
  bot.listen(0, "127.0.0.1");
  await new Promise((r) => bot.once("listening", r));
  run("UPDATE customer_orders SET forwarded_at = 'x'");
  config.storeOrdersUrl = `http://127.0.0.1:${bot.address().port}/store-orders`;
  try {
    const { id } = await (await order({ items: [{ id: "atoz-4", qty: 1 }], area: "الضفة", total: 3999 })).json();
    while (!got.length) await new Promise((r) => setTimeout(r, 10));
    status = 200;
    await new Promise((r) => setTimeout(r, 30));
    await forwardOrders();
    await forwardOrders();
    assert.equal(got.length, 2);
    const [raw, signature] = got[1];
    assert.equal(signature, "sha256=" + createHmac("sha256", "bot-secret").update(raw).digest("hex"));
    assert.deepEqual(JSON.parse(raw), {
      id, name: "سامي", phone: "970599123456", address: "نابلس", area: "الضفة", note: null,
      items: [{ name: "كفر - لون 4", qty: 1, price: 1999 }], delivery: 2000, total: 3999,
    });
  } finally {
    config.storeOrdersUrl = "";
    bot.close();
  }
});

test("لوحة الطلبات: المرحلة والملاحظة بتوصل للبوت مرة، والتراجع ما بيطلع، والتسليم بيسجل بيعة وحدة", async () => {
  const { createServer } = await import("node:http");
  const { config } = await import("../src/config.js");
  const { sendStages } = await import("../src/order-stages.js");
  const got = [];
  const bot = createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => (raw += d)).on("end", () => {
      const body = JSON.parse(raw);
      if (req.url === "/store-orders/stage") got.push(body);
      res.end(JSON.stringify(body.stage === "on_the_way" ? { told: false, why: "never_wrote" } : { told: true }));
    });
  });
  bot.listen(0, "127.0.0.1");
  await new Promise((r) => bot.once("listening", r));
  const place = async () => (await (await order({ items: [{ id: "atoz-4", qty: 1 }], area: "الضفة", total: 3999 })).json()).id;
  const seen = async (id) => (await owner("GET", "/customer-orders?board=1")).find((o) => o.id === id);
  const move = (id, status) => owner("POST", `/customer-orders/${id}/move`, { status });
  const fromBot = (body, token = "bot-secret") => fetch(base + "/bot-order-stage", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: JSON.stringify(body),
  });
  const [a, b] = [await place(), await place()];
  run("UPDATE customer_orders SET forwarded_at = 'x', stage_sent = CASE WHEN id < ? THEN status END", a);
  config.storeOrdersUrl = `http://127.0.0.1:${bot.address().port}/store-orders`;
  try {
    assert.deepEqual([(await seen(a)).in_shop, (await seen(a)).when, (await seen(a)).notes], [false, "ثاني يوم", []]);
    await move(a, "arrived");
    await sendStages();
    assert.equal(got.length, 0, "بمهلة التراجع");
    await move(a, "pending");
    config.stageHoldSeconds = 0;
    await sendStages();
    assert.equal(got.length, 0, "تراجع");
    await move(a, "arrived");
    await sendStages();
    assert.equal((await seen(a)).customer_told, "yes");
    await move(a, "shipped");
    await sendStages();
    await sendStages();
    assert.deepEqual([(await seen(a)).status, (await seen(a)).customer_told], ["shipped", "never_wrote"]);
    await move(a, "arrived");
    await sendStages();
    assert.deepEqual(got, [{ id: String(a), stage: "at_shop" }, { id: String(a), stage: "on_the_way" }]);

    got.length = 0;
    await owner("POST", `/customer-orders/${a}/notes`, { text: "بدو فاتورة" });
    await owner("POST", `/customer-orders/${a}/notes`, { text: " تأخرنا شوي ", send: true });
    const notes = (await seen(a)).notes;
    assert.deepEqual(notes.map((n) => [n.text, n.send, n.told]), [["بدو فاتورة", 0, null], ["تأخرنا شوي", 1, "yes"]]);
    assert.deepEqual(got, [{ id: String(a), note: "تأخرنا شوي", note_id: String(notes[1].id) }]);
    await owner("DELETE", "/order-notes/" + notes[0].id);
    assert.equal((await fetch(base + "/order-notes/" + notes[1].id, { method: "DELETE", headers: H })).status, 404);
    assert.equal((await seen(a)).notes.length, 1);
    assert.equal((await fetch(base + `/customer-orders/${a}/move`, { method: "POST" })).status, 401);

    got.length = 0;
    assert.equal((await fromBot({ id: b, stage: "at_shop" }, "x")).status, 401);
    assert.equal((await fromBot({ id: "999999", stage: "at_shop" })).status, 404);
    assert.equal((await fromBot({ id: String(b), stage: "constructor" })).status, 400);
    assert.equal((await fromBot({ id: String(b), stage: "at_shop" })).status, 200);
    assert.equal((await seen(b)).status, "arrived");
    const sales = (await owner("GET", "/sales")).length;
    for (let i = 0; i < 2; i++) assert.equal((await fromBot({ id: String(b), stage: "delivered" })).status, 200);
    assert.equal((await owner("GET", "/sales")).length, sales + 1);
    assert.equal((await fromBot({ id: String(b), stage: "cancelled" })).status, 409);
    await sendStages();
    assert.equal(got.length, 0, "اللي أجا من البوت ما بيرجعله");

    // إلغاء بعد التسليم أو "كان تجربة" أو تراجع: البوت بيعرف بصمت
    await owner("POST", `/customer-orders/${b}/move`, { status: "cancelled", trial: true });
    await sendStages();
    const last = async () => (await owner("GET", "/operations?side=online"))[0].id;
    await owner("POST", `/operations/${await last()}/undo`);
    await sendStages(); await sendStages();
    await owner("POST", `/customer-orders/${a}/move`, { status: "cancelled", trial: true });
    await sendStages();
    await owner("POST", `/operations/${await last()}/undo`);
    await sendStages();
    assert.deepEqual(got.map((g) => [g.id, g.stage, g.quiet]), [[String(b), "cancelled", true], [String(b), "delivered", true], [String(a), "cancelled", true], [String(a), "at_shop", true]]);
    await move(a, "shipped");
    await sendStages();
    assert.equal(got.at(-1).quiet, undefined, "الخبر العادي بيرجع يوصل للزبون");
  } finally {
    config.storeOrdersUrl = "";
    bot.close();
  }
});

test("صفحة الإدارة: التقرير لصاحب المحل، ومحادثات البوت بتمر من السيرفر بالسر", async () => {
  const { createServer } = await import("node:http");
  const { config } = await import("../src/config.js");
  for (const url of ["/admin/report", "/admin/bot/conversations", "/admin/bot/replies"]) assert.equal((await fetch(base + url)).status, 401);
  const report = await owner("GET", "/admin/report");
  assert.equal(report.sales.count, (await owner("GET", "/sales")).length);
  assert.equal(report.sales.without_cost, 1, "المنتج اللي راح ما إله تكلفة");
  assert.equal(report.days.at(-1).date, report.today);

  assert.equal((await fetch(base + "/admin/bot/summary", { headers: H })).status, 503, "مش مربوط");
  const asked = [];
  const bot = createServer((req, res) => {
    asked.push([req.url, req.headers.authorization]);
    if (req.url.includes("broken")) return res.writeHead(500).end();
    res.end(JSON.stringify([{ id: 7 }]));
  });
  bot.listen(0, "127.0.0.1");
  await new Promise((r) => bot.once("listening", r));
  config.storeOrdersUrl = `http://127.0.0.1:${bot.address().port}/store-orders`;
  try {
    assert.deepEqual(await owner("GET", "/admin/bot/conversations"), [{ id: 7 }]);
    await owner("GET", "/admin/bot/conversations/a%2Fb");
    await owner("GET", "/admin/bot/replies");
    assert.deepEqual(asked, ["conversations?limit=100", "conversations/a%2Fb", "replies"].map((path) => ["/store-admin/" + path, "Bearer bot-secret"]));
    assert.equal((await fetch(base + "/admin/bot/conversations/broken", { headers: H })).status, 503);
  } finally {
    config.storeOrdersUrl = "";
    bot.close();
  }
});

test("الشارة: من صفحة الإدارة، لكل ألوان المنتج، وبتضل بعد إعادة النقل", async () => {
  load(list());
  await owner("PATCH", "/shop", { catalog_enabled: 1 });
  const tags = async () => Object.fromEntries((await (await fetch(base + "/public/catalog")).json()).cards.map((c) => [c.id, c.tag]));
  await owner("PATCH", `/products/${product("atoz-2").id}`, { tag: "sale" });
  assert.deepEqual([product("atoz-2").tag, product("atoz-3").tag, product("atoz-4").tag], ["sale", "sale", null]);
  load(list());
  const now = await tags();
  assert.deepEqual([now["atoz-1"], now["atoz-4"]], ["sale", null]);
  assert.ok((await catalog()).every((c) => !("tag" in c)), "البوت بياخد نفس الشكل القديم");
  const bad = await fetch(`${base}/products/${product("atoz-4").id}`, { method: "PATCH", headers: H, body: JSON.stringify({ tag: "x" }) });
  assert.equal(bad.ok, false);
  await owner("PATCH", `/products/${product("atoz-3").id}`, { tag: null });
  assert.equal((await tags())["atoz-1"], null);
});

test("المخفي: بيطلع عند الزباين أو بينشال من صفحة المنتجات، لحاله أو بكل موديلاته، وبيضل مخفي بعد التحديث", async () => {
  load(list());
  const seen = async () => (await catalog()).flatMap((c) => c.items.map((i) => i.id));
  const show = (id, body) => owner("POST", `/products/${product(id).id}/online`, body);
  await show("atoz-2", { online: false });
  assert.deepEqual([(await seen()).includes("atoz-2"), (await seen()).includes("atoz-3")], [false, true]);
  await show("atoz-2", { online: false, whole: true });
  assert.deepEqual([product("atoz-2").online, product("atoz-3").online, product("atoz-4").online], [0, 0, 1]);
  load([...list(), entry(9)]);
  assert.ok(!(await seen()).some((id) => ["atoz-2", "atoz-3", "atoz-9"].includes(id)), "موديل جديد لمنتج مخفي بيضل مخفي");
  await show("atoz-3", { online: true, whole: true });
  assert.ok((await seen()).includes("atoz-2"));

  // كل اللي بالصفحة مرة وحدة، واللي للفرز بيضل مخفي، وبترجع كلها بعملية وحدة
  for (const id of ["atoz-2", "atoz-3", "atoz-4"]) await show(id, { online: false });
  await owner("PATCH", `/products/${product("atoz-3").id}`, { notes: "للفرز: أصلي أو تقليد" });
  const ids = ["atoz-2", "atoz-3", "atoz-4"].map((id) => product(id).id);
  assert.equal((await owner("POST", "/products/show", { ids })).shown, 2);
  assert.deepEqual(["atoz-2", "atoz-3", "atoz-4"].map((id) => product(id).online), [1, 0, 1]);
  const [op] = await owner("GET", "/operations").then((o) => o.list ?? o.operations ?? o);
  assert.equal(op.title, "عرض منتجات للزباين");
  await owner("POST", `/operations/${op.id}/undo`, {});
  assert.deepEqual(["atoz-2", "atoz-3", "atoz-4"].map((id) => product(id).online), [0, 0, 0]);
  await owner("PATCH", `/products/${product("atoz-3").id}`, { notes: null });
  assert.equal((await owner("POST", "/products/show", { ids })).shown, 3);
});

test("غير متوفر: بيضل ظاهر وما بينطلب، ومن الإدارة أو البوت نفس العلامة، وبتضل بعد إعادة النقل", async () => {
  load(list());
  const available = async () => Object.fromEntries((await catalog()).flatMap((c) => c.items.map((i) => [i.id, i.available])));
  const mark = (id, body) => owner("POST", `/products/${product(id).id}/availability`, body);
  const buy = () => order({ items: [{ id: "atoz-2", qty: 1 }], total: 2000 });
  assert.equal((await available())["atoz-2"], true);
  await mark("atoz-2", { available: false });
  load(list());
  assert.equal((await available())["atoz-2"], false);
  assert.equal((await buy()).status, 409);
  await mark("atoz-2", { available: true, whole: true });
  await mark("atoz-2", { available: false, whole: true });
  assert.deepEqual([product("atoz-2").stopped, product("atoz-3").stopped, product("atoz-4").stopped], [1, 1, 0]);
  load([...list(), entry(9)]);
  assert.equal((await available())["atoz-9"], false);

  const bot = (body, key = "bot-secret") => fetch(base + "/bot-availability", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + key }, body: JSON.stringify(body) });
  assert.equal((await bot({ ids: ["atoz-2"], available: true }, "x")).status, 401);
  assert.equal((await bot({ ids: [], available: true })).status, 400);
  assert.deepEqual(await (await bot({ ids: ["atoz-2", "atoz-404"], available: true })).json(), { updated: ["atoz-2"] });
  assert.deepEqual([product("atoz-2").stopped, product("atoz-3").stopped], [0, 1]);
});

test("الإدارة: كل صنف معه المنتج تبعه، وحذف المنتج كله بضل بعد النقل حتى مع لون جديد", async () => {
  const rows = async () => (await owner("GET", "/products?limit=-1")).filter((p) => p.card === "atoz-del");
  const colors = (...names) => names.map((name, i) => ({ ...entry(i + 50), card: "atoz-del", cardName: "كفر للحذف", options: ["اللون"], choice: [name] }));
  load([...list(), ...colors("أحمر", "أزرق")]);
  const before = await rows();
  assert.deepEqual(before.map((p) => [p.card_name, p.model, p.choices]).sort(), [["كفر للحذف", "أحمر", 2], ["كفر للحذف", "أزرق", 2]]);
  await owner("DELETE", `/products/${before[0].id}`);
  assert.deepEqual((await rows()).map((p) => p.choices), [1]);
  await owner("DELETE", `/products/${before[1].id}?whole=1`);
  assert.equal(product("atoz-2").active, 1);
  load([...list(), ...colors("أحمر", "أزرق", "أخضر")]);
  assert.equal((await rows()).length, 0);
  load(list());
});

test("التاجر: ظاهر بالإدارة وبالطلب بس، وما بيطلع للزبون ولا للبوت", async () => {
  const mine = await owner("POST", "/products", { name: "سلك محلي", sell_price: 10, quantity: 5, supplier: "أبو علي" });
  const row = async (id) => (await owner("GET", "/products?limit=-1")).find((p) => p.id === id);
  assert.equal((await row(mine.id)).supplier, "أبو علي");
  const imported = await row(product("atoz-2").id);
  assert.deepEqual([imported.supplier, imported.choices >= 2], ["A to Z", true]);
  await owner("PATCH", `/products/${mine.id}`, { supplier: "" });
  assert.equal((await row(mine.id)).supplier, null);
  const orders = await owner("GET", "/customer-orders");
  assert.ok(orders.some((o) => o.items.some((i) => i.supplier === "A to Z" && i.supplier_code)));
  for (const url of ["/catalog", "/public/catalog"]) assert.ok(!/A to Z|أبو علي|supplier/.test(await (await fetch(base + url)).text()), url);
});

test("بضاعة Ovi بس بتطلع بالقائمة مع original: false", async () => {
  saveSupplierCatalog(shop.id, { name: "Ovi Mobile", prefix: "ovi" }, [entry(9, { id: "ovi-9", card: "ovi-9", cardName: "كفر سادة", options: [], choice: [] })]);
  const cards = await catalog();
  assert.ok(cards.length > 1);
  assert.deepEqual(cards.filter((c) => "original" in c).map((c) => [c.id, c.original]), [["ovi-9", false]]);
});

test("الصيانة والبوت: آخر حالة بتوصل مرة، والرجوع ما بيطلع، والزبون بيشوف أجهزة رقمه بس", async () => {
  const { createServer } = await import("node:http");
  const { config } = await import("../src/config.js");
  const { sendRepairNews } = await import("../src/repair-news.js");
  const got = [];
  const bot = createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => (raw += d)).on("end", () => {
      const body = JSON.parse(raw);
      if (req.url === "/store-orders/repair") got.push(body);
      res.end(JSON.stringify(body.stage === "ready" ? { told: false, why: "day_over" } : { told: true }));
    });
  });
  bot.listen(0, "127.0.0.1");
  await new Promise((r) => bot.once("listening", r));
  config.storeOrdersUrl = `http://127.0.0.1:${bot.address().port}/store-orders`;
  config.stageHoldSeconds = 10;
  const add = (more) => owner("POST", "/pos/repairs", { customer_name: "ليلى", customer_phone: "0599222333", device: "آيفون", model: "11", issue: "البطارية", notes: "سر", ...more });
  const stage = (id, status) => owner("POST", `/pos/repairs/${id}/stage`, { status });
  const news = async () => { await sendRepairNews(); return got.splice(0).map((x) => [x.id, x.stage]); };
  const ask = (phone, token = "bot-secret") => fetch(`${base}/bot-repairs?phone=${phone}`, { headers: { Authorization: "Bearer " + token } });
  try {
    const { id } = await add();
    await add({ customer_phone: "" });
    assert.deepEqual(await news(), [], "بمهلة التراجع");
    config.stageHoldSeconds = 0;
    await stage(id, "in_repair");
    await owner("POST", `/pos/repairs/${id}/parts`, { name: "بطارية", unit_price: 60, unit_cost: 35 });
    await sendRepairNews();
    assert.deepEqual(got.splice(0), [{ id: String(id), stage: "in_repair", device: "آيفون 11", issue: "البطارية", total: 6000, paid: 0, phone: "970599222333", name: "ليلى", currency: "شيكل" }]);
    assert.equal((await owner("GET", "/pos/repairs/" + id)).customer_told, "yes");
    await stage(id, "ready");
    assert.deepEqual(await news(), [[String(id), "ready"]]);
    assert.equal((await owner("GET", "/pos/repairs/" + id)).customer_told, "day_over");
    await stage(id, "checking");
    assert.deepEqual(await news(), [], "الرجوع لورا");
    await owner("POST", `/pos/repairs/${id}/deliver`, { labor: 20, paid: 50 });
    assert.deepEqual(await news(), [[String(id), "delivered"]]);
    assert.deepEqual(await news(), []);

    assert.equal((await ask("970599222333", "x")).status, 401);
    assert.equal((await ask("")).status, 400);
    assert.deepEqual((await (await ask("970599000999")).json()).repairs, []);
    const [mine, ...rest] = (await (await ask("972599222333")).json()).repairs;
    assert.deepEqual([rest.length, mine.id, mine.stage, mine.total, mine.paid], [0, String(id), "delivered", 8000, 5000]);
    assert.ok(!JSON.stringify(mine).includes("سر"));
  } finally {
    config.storeOrdersUrl = "";
    bot.close();
  }
});

test("تاريخ الطلبات بتوقيت المحل، والمفتوح بيضل ظاهر", async () => {
  const rows = all("SELECT id FROM customer_orders ORDER BY id LIMIT 4").map((r) => r.id);
  const old = all("SELECT id, status, updated_at FROM customer_orders");
  const set = (id, status, at) => run("UPDATE customer_orders SET status = ?, updated_at = ? WHERE id = ?", status, at, id);
  run("UPDATE customer_orders SET status = 'cancelled', updated_at = '2020-01-01 00:00:00'");
  // نص الليل بالضفة الساعة 10 المسا بغرينتش
  set(rows[0], "completed", "2026-12-23 21:59:59");
  set(rows[1], "completed", "2026-12-23 22:00:00");
  set(rows[2], "pending", "2026-11-01 10:00:00");
  set(rows[3], "cancelled", "2026-12-24 21:59:59");
  const ids = async (q) => (await owner("GET", "/customer-orders?" + q)).map((o) => o.id);
  assert.deepEqual(await ids("board=1&from=2026-12-24&to=2026-12-24"), [rows[2], rows[1]]);
  assert.deepEqual(await ids("board=1&from=2026-12-23&to=2026-12-23"), [rows[2], rows[0]]);
  assert.deepEqual(await ids("board=1&from=&to="), [rows[2], rows[1], rows[0]]);
  assert.deepEqual(await ids("status=cancelled&from=2026-12-24&to=2026-12-24"), [rows[3]]);
  assert.equal((await fetch(base + "/customer-orders?board=1&from=x", { headers: H })).status, 400);
  for (const o of old) set(o.id, o.status, o.updated_at);
});

test("صور زيادة من صاحب المتجر: للمنتج كله، وتحديث المورد ما بيلمسها", async () => {
  const jpeg = (n) => "data:image/jpeg;base64," + Buffer.from([255, 216, n]).toString("base64");
  const up = async (n) => (await owner("POST", "/photos", { photo: jpeg(n) })).url;
  const [one1, two] = [await up(1), await up(2)];
  const pub = (url) => fetch(base + url.replace("/api/product-photo/", "/public/photo/"));
  assert.equal((await pub(one1)).status, 404, "قبل ما تنحط على منتج");
  await assert.rejects(owner("POST", "/photos", { photo: "data:image/png;base64,AAAA" }));

  const rows = all("SELECT product_id AS id, card_id FROM store_items WHERE card_id = (SELECT card_id FROM store_items WHERE listed = 1 GROUP BY card_id HAVING COUNT(*) > 1 LIMIT 1)");
  assert.ok(rows.length > 1);
  await owner("PATCH", "/products/" + rows[0].id, { photos: [one1, two] });
  const seen = async (id) => (await owner("GET", "/products?limit=-1")).find((p) => p.id === id);
  assert.deepEqual((await seen(rows[1].id)).photos, [one1, two], "كل الموديلات");
  // موديل جديد من تحديث الليل ما إله صور، فبياخد صور إخوته
  run("UPDATE products SET photos = NULL WHERE id = ?", rows[1].id);
  assert.deepEqual((await seen(rows[1].id)).photos, [one1, two]);
  const card = (await (await fetch(base + "/public/catalog")).json()).cards.find((c) => c.id === rows[0].card_id);
  assert.deepEqual(card.photos, [one1, two].map((u) => u.replace("product-photo", "public/photo")));
  assert.equal((await pub(two)).status, 200);

  await owner("PATCH", "/products/" + rows[0].id, { image_url: two, photos: [one1], image_for_all: true });
  assert.deepEqual([(await seen(rows[1].id)).image_url, (await seen(rows[1].id)).photos], [two, [one1]]);
  const again = (await (await fetch(base + "/public/catalog")).json()).cards.find((c) => c.id === rows[0].card_id);
  assert.equal(again.image, two.replace("product-photo", "public/photo"));

  await assert.rejects(owner("PATCH", "/products/" + rows[0].id, { photos: Array(11).fill(one1) }));
  await assert.rejects(owner("PATCH", "/products/" + rows[0].id, { photos: ["/api/product-photo/00000000-0000-0000-0000-000000000000"] }));
  await assert.rejects(owner("PATCH", "/products/" + rows[0].id, { photos: ["javascript:alert(1)"] }));
  await owner("PATCH", "/products/" + rows[0].id, { photos: [] });
  assert.deepEqual((await seen(rows[1].id)).photos, []);
  assert.equal((await pub(one1)).status, 404);
});

test("فيديو المنتج: قطع، تجهيز، ومكان التصوير بينشال", { timeout: 60_000 }, async () => {
  const { execFileSync, spawnSync } = await import("node:child_process");
  const { default: ffmpeg } = await import("ffmpeg-static");
  const { videosDir } = await import("../src/videos.js");
  const from = path.join(os.tmpdir(), `film-${randomUUID()}.mov`);
  execFileSync(ffmpeg, ["-v", "error", "-f", "lavfi", "-i", "testsrc=size=321x181:rate=10:duration=1", "-metadata", "location=+32.25+035.26/", from]);
  const film = fs.readFileSync(from), b64 = (a, b) => film.subarray(a, b).toString("base64"), half = film.length >> 1;
  fs.rmSync(from);
  const { id } = await owner("POST", "/videos", { size: film.length });
  await owner("POST", `/videos/${id}/part`, { at: 0, data: b64(0, half) });
  await owner("POST", `/videos/${id}/part`, { at: 0, data: b64(0, half) }); // انعادت لأنه النت قطع
  await assert.rejects(owner("POST", `/videos/${id}/finish`, {}), "لسا ما كمل");
  await owner("POST", `/videos/${id}/part`, { at: half, data: b64(half) });
  await assert.rejects(owner("POST", `/videos/${id}/part`, { at: film.length, data: "AAAA" }));
  const done = async (id) => {
    for (;;) { const s = await owner("GET", "/videos/" + id); if (s.state !== "working") return s; await new Promise((r) => setTimeout(r, 100)); }
  };
  await owner("POST", `/videos/${id}/finish`, {});
  const { state, url } = await done(id);
  assert.equal(state, "ready");
  const res = await fetch(base.replace(/\/api$/, "") + url, { headers: { Range: "bytes=0-9" } });
  assert.deepEqual([res.status, res.headers.get("content-type")], [206, "video/mp4"]);
  assert.equal((await fetch(base.replace(/\/api$/, "") + url.replace("mp4", "jpg"))).status, 200);
  const about = spawnSync(ffmpeg, ["-i", path.join(videosDir, id + ".mp4")]).stderr.toString();
  assert.match(about, /h264.*yuv420p.*320x18[02]/);
  assert.doesNotMatch(about, /32\.25/);

  const p = product("atoz-4");
  await owner("PATCH", "/products/" + p.id, { video: url });
  const card = async () => (await (await fetch(base + "/public/catalog")).json()).cards.find((c) => c.items.some((i) => i.id === "atoz-4"));
  assert.equal((await card()).video, url);
  await assert.rejects(owner("PATCH", "/products/" + p.id, { video: "https://x.test/a.mp4" }));
  await owner("PATCH", "/products/" + p.id, { video: null });
  assert.equal((await card()).video, undefined);

  // ملف مش فيديو، وقائمة بتأشر على ملفات السيرفر
  for (const text of ["hello", "#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\nfile:///etc/passwd\n#EXT-X-ENDLIST"]) {
    const bad = await owner("POST", "/videos", { size: Buffer.byteLength(text) });
    await owner("POST", `/videos/${bad.id}/part`, { at: 0, data: Buffer.from(text).toString("base64") });
    await owner("POST", `/videos/${bad.id}/finish`, {});
    assert.equal((await done(bad.id)).state, "failed");
  }
  assert.deepEqual(fs.readdirSync(videosDir).filter((n) => /part/.test(n)), []);
});
