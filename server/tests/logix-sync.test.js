// تحديث Logix (بدون إنترنت): موقع وهمي بنفس شكل صفحاتهم
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "logix-"));
process.env.DB_PATH = path.join(dir, "test.db");
process.env.IMAGES_DIR = path.join(dir, "images");
process.env.SIMULATE = "true";
process.env.LOGIX_PAUSE = "0";
fs.mkdirSync(process.env.IMAGES_DIR);
const { createShop } = await import("../src/business/shops.js");
const { all, one, run } = await import("../src/db.js");
const { connectLogix, decideLogix, logixStatus, refreshLogix } = await import("../src/logix-sync.js");
const { adminProducts } = await import("../src/business/inventory.js");
const { readCatalog } = await import("../src/store.js");
const { id } = createShop({ name: "Test", owner_phone: "970599000009" });

const site = { password: "right", wholesale: true, broken: false, pages: 0, products: [] };
const esc = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
const put = (pid, name, category, variants, extra = {}) => site.products.push({ id: pid, name, category, variants, images: [`${pid}a.webp`, `${pid}b.webp`], text: "", ...extra });
const card = (p, mine) => `<article class="product-card" data-product-id="${p.id}"><a href="/product.php?slug=p-${p.id}"><h3><a>${esc(p.name)}</a></h3>
  <button data-product='${esc(JSON.stringify({ id: p.id, name: p.name, variants: p.variants.map(([vid, variant_name, price, cost, stock_quantity]) => ({
    id: vid, variant_name, price: mine && cost ? cost : price, stock_quantity, image_url: `/uploads/products/${p.images[0]}?v=1`, is_wholesale: !!(mine && cost) })) }))}'></button></article>`;
globalThis.fetch = async (url, o = {}) => {
  const u = new URL(url);
  assert.equal(u.host, "logix-mobile.com");
  const mine = (o.headers?.cookie ?? "").includes("in=1");
  if (u.pathname === "/login.php") {
    if (o.method === "POST") {
      const ok = o.body.get("csrf") === "t&1" && o.body.get("phone") === "0590000000" && o.body.get("password") === site.password;
      return new Response("", ok ? { status: 302, headers: { location: "/account.php", "set-cookie": "in=1; Path=/" } } : { status: 200 });
    }
    return new Response('<input type="hidden" name="csrf" value="t&amp;1"><input name="password">', { headers: { "set-cookie": "PHPSESSID=x; Path=/" } });
  }
  if (u.pathname === "/shop.php") {
    const n = Number(u.searchParams.get("page"));
    if (site.broken && n === 2) return new Response("", { status: 500 });
    return Response.json({ ok: true, has_more: true, html: site.products.slice(n * 2 - 2, n * 2).map((p) => card(p, mine && site.wholesale)).join("") });
  }
  if (u.pathname === "/product.php") {
    site.pages++;
    const p = site.products.find((x) => `p-${x.id}` === u.searchParams.get("slug"));
    return new Response(`<div class="breadcrumbs"><a href="/index.php">x</a> / <a href="/shop.php?category=${p.category}">y</a></div><div class="product-detail">` +
      p.images.map((i) => `<button type="button" class="gallery-thumb active" data-image="/uploads/products/${i}?v=1"></button>`).join("") + `<p class="product-description">${esc(p.text)}</p></div>`);
  }
  return new Response(p2(u.pathname), { headers: { "content-type": "image/webp" } });
};
const p2 = (name) => name.replace(/b\.webp$/, "a.webp"); // نفس الصورة مرفوعة مرتين
const item = (code) => one("SELECT p.id, p.sell_price sell, p.cost_price cost, s.available, s.card_name name, s.options, s.choice FROM products p JOIN store_items s ON s.product_id=p.id WHERE s.code=?", code);
const settle = async () => { while (logixStatus(id).running) await new Promise((r) => setTimeout(r, 10)); };

put(1044, "كابل HDTV", "cables-chargers", [[1, "1.5m", 15, 9, 4], [2, "3m", "1,025.50", 12, 0], [3, "5m", 0, 0, 3]]);
put(1056, "True Wireless", "audio", [[4, "اسود", 40, 0, 1], [5, "ابيض", 40, 25, 1]]);
put(896, "HP 250R", "laptops", [[6, "رمادي", 2700, 2500, 1]]);
put(1201, "Apple AirPods 4 Copy", "audio", [[7, "ابيض", 60, 40, 1]]);

test("حساب غلط أو بدون جملة ما بينحفظ، والصح بيربط وبينزّل", async () => {
  await assert.rejects(connectLogix(id, "0590000000", "wrong"), /ما قبل/);
  site.wholesale = false;
  await assert.rejects(connectLogix(id, "0590000000", "right"), /أسعار الجملة/);
  site.wholesale = true;
  assert.equal(logixStatus(id).linked, false);
  await connectLogix(id, " 0590000000 ", "right");
  await settle();
  const s = logixStatus(id);
  assert.deepEqual([s.linked, s.failed, s.waiting, s.copies], [true, false, [], []]);
  assert.ok(!JSON.stringify(s).includes("0590000000"));
  assert.equal(fs.statSync(path.join(dir, ".logix-" + id)).mode & 0o777, 0o600);
  assert.deepEqual([item("logix-1044000001").sell, item("logix-1044000001").cost, item("logix-1044000002").sell, item("logix-1044000002").available, item("logix-1044000003")], [15, 9, 1025.5, 0, undefined]);
  assert.deepEqual([item("logix-1044000001").options, item("logix-1044000001").choice], ['["الطول"]', '["1.5 م"]']);
  assert.deepEqual([item("logix-1056000004").cost, item("logix-1056000005").choice], [40, '["أبيض"]']); // بدون سعر جملة
  assert.equal(all("SELECT 1 FROM store_items WHERE code LIKE 'logix-1201%'").length, 0);
  const gallery = JSON.parse(fs.readFileSync(path.join(dir, "gallery/logix.json"), "utf8"));
  assert.equal(gallery["logix-1044"].images.length, 1); // المكررة مرة وحدة
  assert.ok(gallery["logix-1044"].tabs[0].lines.length);
  const crop = fs.readFileSync(new URL("../scripts/logix-pictures/896.webp", import.meta.url));
  assert.deepEqual(fs.readFileSync(path.join(process.env.IMAGES_DIR, path.basename(gallery["logix-896"].images[0]))), crop);
  assert.equal(all("SELECT * FROM owner_notices").length, 0);
  assert.equal(adminProducts(id).find((p) => p.card === "logix-896")?.supplier, "Logix");
  run("UPDATE products SET online=1");
  assert.equal(readCatalog(id).find((c) => c.id === "logix-1056").original, undefined);
});

test("الجديد بينزل لحاله مع خبر، والماركة بتستنى، والكوبي ما بينزل، والقديم ما بينقرأ من جديد", async () => {
  run("UPDATE products SET sell_price=20 WHERE id=?", item("logix-1044000001").id);
  put(1300, "ماوس JEQANG X1", "laptop-accessories", [[10, "اسود", 30, 20, 2]], { text: "ماوس لاسلكي [1.3.1، 1.3.2]. كفالة سنة من لوجكس." });
  put(1301, "Samsung Charger 25W", "cables-chargers", [[11, "ابيض", 50, 30, 2]]);
  put(1302, "سماعة كوبي", "audio", [[12, "ابيض", 50, 30, 2]]);
  site.products[0].variants[0][2] = 18;
  site.pages = 0;
  await refreshLogix(id);
  await settle();
  assert.equal(site.pages, 3);
  assert.equal(item("logix-1044000001").sell, 20);
  assert.equal(item("logix-1300000010").name, "ماوس JEQANG X1");
  assert.equal(one("SELECT description d FROM store_items WHERE code='logix-1300000010'").d, "ماوس لاسلكي.");
  assert.deepEqual(logixStatus(id).waiting.map((p) => [p.id, p.price]), [[1301, 5000]]);
  assert.deepEqual(logixStatus(id).copies, ["سماعة كوبي"]);
  assert.match(all("SELECT text FROM owner_notices").at(-1).text, /ماوس JEQANG X1[\s\S]*ماركة/);
  assert.throws(() => decideLogix(id, { id: 1301, action: "approve" }), /أصلي/);
  assert.throws(() => decideLogix(id, { id: 1302, action: "approve", original: true }), /مش بالقائمة/);
  decideLogix(id, { id: 1301, action: "approve", original: true });
  await settle();
  assert.equal(item("logix-1301000011").sell, 50);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "gallery/logix.json"), "utf8"))["logix-1301"].images.length, 1);
});

test("قراءة ناقصة ما بتغيّر إشي", async () => {
  site.products[0].variants[1][2] = 99;
  site.broken = true;
  await refreshLogix(id);
  assert.equal(logixStatus(id).failed, true);
  assert.equal(item("logix-1044000002").sell, 1025.5);
  site.broken = false;
  site.products.splice(1, 3);
  await refreshLogix(id);
  assert.equal(logixStatus(id).failed, true);
  assert.equal(item("logix-1056000005").available, 1);
});
