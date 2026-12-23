// تحديث Ovi الليلي (بدون إنترنت): موقع وهمي بنفس شكل صفحاتهم
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ovi-"));
process.env.DB_PATH = path.join(dir, "test.db");
process.env.IMAGES_DIR = path.join(dir, "images");
process.env.SIMULATE = "true";
process.env.STORE_ORDERS_URL = "https://bot.test/orders";
process.env.STORE_BOT_KEY = "k";
process.env.OVI_PAUSE = "0";
fs.mkdirSync(process.env.IMAGES_DIR);
const { createShop } = await import("../src/business/shops.js");
const { all, one, run } = await import("../src/db.js");
const { connectOvi, decideOvi, disconnectOvi, oviStatus, scheduledOvi } = await import("../src/ovi-sync.js");
const { sendNotices } = await import("../src/owner-notices.js");
const { readCatalog } = await import("../src/store.js");
const { id } = createShop({ name: "Test", owner_phone: "970599000009" });
run("UPDATE products SET online=1");

const site = { down: false, broken: "", password: "right", products: {}, notices: [], told: true, logins: 0 };
const put = (n, title, price, cost, extra = {}) => (site.products[`OVI${n}`] = { title, price, cost, stock: 5, images: [`${n}a`], ...extra });
const wrap = (text) => `<script>self.__next_f.push([1,${JSON.stringify(text)}])</script>`;
globalThis.fetch = async (url, o = {}) => {
  const u = new URL(url);
  if (u.host === "bot.test") {
    site.notices.push(JSON.parse(o.body));
    return Response.json({ told: site.told });
  }
  if (u.host === "res.cloudinary.com") return new Response("webp", { headers: { "content-type": "image/webp" } });
  if (site.down) return new Response("", { status: 404 });
  if (u.pathname === "/login") {
    if (o.method !== "POST") return new Response('<form><input type="hidden" name="a" value="1"/><input name="password"/></form>');
    site.logins++;
    return new Response("", o.body.get("password") === site.password ? { status: 303, headers: { "set-cookie": "s=1; Path=/" } } : { status: 200 });
  }
  if (u.pathname === "/products") return new Response(wrap(u.searchParams.get("page") === "1" ? Object.keys(site.products).map((s) => `"sku":"${s}"`).join() : ""));
  const sku = u.pathname.split("/").pop(), p = site.products[sku];
  if (sku === site.broken) return new Response("half");
  const mine = !!o.headers?.cookie;
  return new Response(wrap(`{"images":${JSON.stringify(p.images.map((i) => ({ url: `https://res.cloudinary.com/x/image/upload/${i}`, mediaType: "IMAGE" })))}}` +
    JSON.stringify({ productId: "p", title: p.title, sku, priceCents: mine ? p.cost : p.price, isWholesale: mine, totalStock: p.stock, inventoryTrackingMode: "TOTAL_STOCK", deviceColorVariants: [] })));
};
const item = (n) => one("SELECT p.id, p.sell_price sell, p.cost_price cost, s.available, s.listed FROM products p JOIN store_items s ON s.product_id=p.id WHERE s.code=?", "ovi-" + n);
const settle = async () => { while (oviStatus(id).running) await new Promise((r) => setTimeout(r, 20)); };
const night = (days, hour = "21:59") => new Date(Date.parse(new Date().toISOString().slice(0, 10) + "T00:00Z") + days * 86400000 + (Number(hour.slice(0, 2)) * 60 + Number(hour.slice(3))) * 60000);

put(16, "كيبل", 2000, 1000);
put(18, "سماعه", 1500, 700);
put(21, "Aux", 800, 400);
put(2, "جفر لوجو ابل", 1500, 700);

test("كلمة سر غلط ما بتنحفظ، والصح بتربط وبتحدّث", async () => {
  await assert.rejects(connectOvi(id, "a@b.c", "wrong"), /ما قبل/);
  assert.equal(oviStatus(id).linked, false);
  await connectOvi(id, "a@b.c", "right");
  await settle();
  const file = path.join(dir, ".ovi-" + id);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  const s = oviStatus(id);
  assert.deepEqual([s.linked, s.failed, s.waiting.length], [true, false, 0]);
  assert.ok(!JSON.stringify(s).includes("right") && !JSON.stringify(s).includes("a@b.c"));
  assert.deepEqual([item(16).sell, item(16).cost, item(2)], [20, 10, undefined]);
});

test("الساعة 12: سعر جديد بينزل، وسعر صاحب المتجر و'غير متوفر' بيضلوا، والمشلول ما بينحذف", async () => {
  run("UPDATE products SET sell_price=33 WHERE id=?", item(18).id);
  run("UPDATE products SET stopped=1 WHERE id=?", item(21).id);
  site.products.OVI16.price = 2500;
  site.products.OVI18.price = 1700;
  site.products.OVI21.images = ["other"];
  const before = site.logins;
  await scheduledOvi(night(1, "21:00")); // قبل نص الليل بتوقيت الخليل (صيف أو شتا)
  const early = site.logins;
  await scheduledOvi(night(1, "22:01"));
  await scheduledOvi(night(1, "22:30"));
  assert.ok(early - before <= 1);
  assert.equal(item(16).sell, 25);
  assert.equal(item(18).sell, 33);
  assert.equal(one("SELECT stopped FROM products WHERE id=?", item(21).id).stopped, 1);
  const gallery = JSON.parse(fs.readFileSync(path.join(dir, "gallery/ovi.json"), "utf8"));
  assert.equal(gallery["ovi-21"].images.length, 1);
  assert.equal(fs.readdirSync(process.env.IMAGES_DIR).length, 3); // صورة جديدة لكرت موجود ما بتنزل لحالها
});

test("قراءة ناقصة أو موقع واقع: ما بيتغيّر إشي، ثلاث محاولات وخبر واحد", async () => {
  site.products.OVI16.price = 9900;
  site.broken = "OVI21";
  const now = Date.now, day = night(3, "10:00").getTime();
  try {
    for (const min of [0, 1, 31, 62, 93, 120]) {
      Date.now = () => day + min * 60000;
      await scheduledOvi(new Date(day + min * 60000));
    }
    assert.equal(item(16).sell, 25);
    assert.equal(all("SELECT * FROM owner_notices").length, 1);
    assert.equal(oviStatus(id).failed, true);
    site.broken = "";
    // نص القائمة اختفى
    const { OVI18, OVI21, ...rest } = site.products;
    site.products = rest;
    Date.now = () => day + 86400000;
    await scheduledOvi(new Date(day + 86400000));
    assert.deepEqual([item(16).sell, item(18).listed, item(18).available], [25, 1, 1]);
    site.products = { ...rest, OVI18, OVI21 };
    // كلمة السر تغيّرت: محاولة وحدة بس
    site.password = "changed";
    const logins = site.logins;
    for (const d of [2, 2.1]) {
      Date.now = () => day + d * 86400000;
      await scheduledOvi(new Date(day + d * 86400000));
    }
    assert.equal(site.logins, logins + 1);
    assert.match(oviStatus(id).message, /كلمة السر/);
    assert.equal(item(16).sell, 25);
  } finally {
    Date.now = now;
    site.password = "right";
  }
});

test("منتج جديد بيستنى الموافقة، واللي باسمه ماركة ما بينزل", async () => {
  put(200, "جفر جديد", 3000, 1200, { images: ["ok", "branded"] });
  put(201, "جفر لوجو سامسونج", 3000, 1200);
  const at = night(9, "10:00");
  await scheduledOvi(at);
  assert.equal(item(200), undefined);
  const waiting = oviStatus(id).waiting;
  assert.deepEqual(waiting.map((p) => [p.number, p.brand]), [[201, true], [200, false]]);
  const [branded, fresh] = waiting;
  const ok = { action: "approve", name: "كفر جديد", kind: "case", images: [fresh.images[0], "https://evil.example/x"], checked: true };
  assert.throws(() => decideOvi(id, { ...ok, number: 201, images: branded.images }), /ماركة/);
  assert.throws(() => decideOvi(id, { ...ok, number: 200, checked: false }), /أكّد/);
  assert.throws(() => decideOvi(id, { ...ok, number: 200, images: [] }), /صورة/);
  decideOvi(id, { ...ok, number: 200 });
  await settle();
  assert.equal(item(200).sell, 30);
  run("UPDATE products SET online=1");
  const card = readCatalog(id).find((c) => c.id === "ovi-200");
  assert.deepEqual([card.name, card.original, card.description.startsWith("كوبي ون، مش أصلي")], ["كفر جديد", false, true]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "gallery/ovi.json"), "utf8"))["ovi-200"].images.length, 1);
  decideOvi(id, { action: "refuse", number: 201 });
  await scheduledOvi(night(10, "10:00"));
  assert.ok(item(200).listed);
  assert.equal(oviStatus(id).waiting.length, 0);
});

test("الأخبار بتطلع للبوت من 9 الصبح، وبتنعاد إذا ما وصلت", async () => {
  run("UPDATE owner_notices SET sent=1, tried=0");
  run("INSERT INTO owner_notices(shop,text) VALUES(?,?)", id, "خبر");
  site.notices = [];
  process.env.PUBLIC_APP_URL = "https://shop.test";
  site.told = false;
  const midnight = night(1, "22:30").getTime(), morning = night(2, "09:30").getTime();
  await sendNotices(midnight);
  assert.equal(site.notices.length, 0);
  await sendNotices(morning);
  await sendNotices(morning + 60000);
  assert.equal(site.notices.length, 1);
  assert.equal(site.notices[0].text, "خبر\nhttps://shop.test/settings#ovi");
  site.told = true;
  await sendNotices(morning + 31 * 60000);
  await sendNotices(morning + 65 * 60000);
  assert.equal(site.notices.length, 2);
  assert.equal(site.notices[0].id, site.notices[1].id);
  disconnectOvi(id);
  assert.equal(oviStatus(id).linked, false);
});
