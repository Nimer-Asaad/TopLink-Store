// صور وشرح لمنتجات المحل من ملف: ما بيلمس اللي حطه صاحب المحل، وبيرجع بكبسة.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fill-"));
process.env.DB_PATH = path.join(dir, "fill.db");
process.env.SIMULATE = "true";
const { one, run } = await import("../src/db.js");
const { createShop } = await import("../src/business/shops.js");
const { addProduct, getProduct, updateProduct } = await import("../src/business/inventory.js");
const { fillProducts } = await import("../src/business/fill-products.js");
const { operations, undo } = await import("../src/business/undo.js");
const { readCatalog } = await import("../src/store.js");

const shop = createShop({ name: "صور", owner_phone: "970599000019" });
const imagesDir = path.join(dir, "images"), photosDir = path.join(dir, "photos");
for (const d of [imagesDir, photosDir]) fs.mkdirSync(d);
fs.writeFileSync(path.join(imagesDir, "atoz-1.webp"), "x");
fs.writeFileSync(path.join(photosDir, "shop-2.webp"), "y");
const add = (name, more) => addProduct(shop.id, { name, sell_price: 10, quantity: 1, online: 0, ...more }).id;

test("بيعبّي الفاضي بس، وبيرجع", () => {
  const a = add("كيبل"), b = add("سماعة", { image_url: "/api/images/mine.webp" }), c = add("شاشة"), d = add("حماية  شاشة");
  const list = [
    { id: a, name: "كيبل", image: "atoz-1.webp", about: "كيبل شحن", notes: "للفرز" }, { id: b, name: "سماعة", image: "shop-2.webp", about: "سماعة سلكية" },
    { id: c, name: "اسم قديم", image: "shop-2.webp", about: "x" }, { id: d, name: "حماية شاشة", image: "shop-2.webp" }, { id: 9999, name: "راح", about: "x" },
  ];
  const want = { pictures: 2, texts: 2, gone: 1, renamed: 1, kept: 0 };
  assert.deepEqual(fillProducts(shop.id, list, { imagesDir, photosDir, dryRun: true }), want);
  assert.equal(getProduct(shop.id, a).image_url, null);
  assert.equal(fs.existsSync(path.join(imagesDir, "shop-2.webp")), false);

  assert.deepEqual(fillProducts(shop.id, list, { imagesDir, photosDir }), want);
  assert.equal(getProduct(shop.id, a).image_url, "/api/images/atoz-1.webp");
  assert.equal(getProduct(shop.id, b).image_url, "/api/images/mine.webp");
  assert.equal(getProduct(shop.id, b).about, "سماعة سلكية");
  assert.equal(getProduct(shop.id, c).about, null);
  assert.equal(getProduct(shop.id, d).image_url, "/api/images/shop-2.webp");
  assert.ok(fs.existsSync(path.join(imagesDir, "shop-2.webp")));
  assert.equal(getProduct(shop.id, a).notes, "للفرز");
  assert.equal(getProduct(shop.id, a).online, 0);

  undo(shop.id, operations(shop.id)[0].id);
  assert.equal(getProduct(shop.id, a).image_url, null);
  assert.equal(getProduct(shop.id, a).about, null);
  assert.equal(getProduct(shop.id, b).image_url, "/api/images/mine.webp");
});

test("رسم القطعة بينسخ، وصورة مش موجودة أو اسمها غلط بتوقف كل إشي", () => {
  const id = add("ماوس"), part = add("شاشه a12");
  fillProducts(shop.id, [{ id: part, name: "شاشه a12", image: "part-screen.jpg" }], { imagesDir });
  assert.ok(fs.existsSync(path.join(imagesDir, "part-screen.jpg")));
  for (const image of ["no.webp", "../fill.db"]) assert.throws(() => fillProducts(shop.id, [{ id, name: "ماوس", image }], { imagesDir, photosDir }));
  assert.equal(getProduct(shop.id, id).image_url, null);
});

test("الشرح بيوصل الزبون لما ينعرض المنتج، وصاحب المحل بيعدّله", () => {
  const id = add("شاحن", { about: "شاحن سريع", online: 1 });
  run("UPDATE shops SET catalog_enabled = 1 WHERE id = ?", shop.id);
  assert.equal(readCatalog(shop.id).find((x) => x.id === `p${id}`).description, "شاحن سريع");
  updateProduct(shop.id, id, { about: null });
  assert.equal(one("SELECT about FROM products WHERE id = ?", id).about, null);
});

test("الرسمة بتتبدّل بصورة حقيقية، وشرح صاحب المحل بيضل", () => {
  const a = add("شاشة A14", { image_url: "/api/images/part-screen.jpg", about: "رسم" }), b = add("بطارية A14", { image_url: "/api/images/part-battery.jpg", about: "شرحي" });
  const list = [{ id: a, name: "شاشة A14", image: "shop-2.webp", about: "مفصّل", was: "رسم" }, { id: b, name: "بطارية A14", image: "shop-2.webp", about: "مفصّل", was: "رسم" }];
  assert.deepEqual(fillProducts(shop.id, list, { imagesDir, photosDir }), { pictures: 2, texts: 1, gone: 0, renamed: 0, kept: 0 });
  assert.equal(getProduct(shop.id, a).about, "مفصّل");
  assert.equal(getProduct(shop.id, b).about, "شرحي");
  assert.equal(getProduct(shop.id, b).image_url, "/api/images/shop-2.webp");
  assert.equal(fillProducts(shop.id, list, { imagesDir, photosDir }).pictures, 0);
});

test("صورة غلط عبّيناها بتتبدّل، وصورة صاحب المحل بتضل", () => {
  const a = add("شاحن حيط", { image_url: "/api/images/atoz-1.webp" }), b = add("شاحن سيارة", { image_url: "/api/images/mine.webp" });
  const list = [a, b].map((id, i) => ({ id, name: i ? "شاحن سيارة" : "شاحن حيط", image: "shop-2.webp", was_image: "atoz-1.webp" }));
  assert.equal(fillProducts(shop.id, list, { imagesDir, photosDir }).pictures, 1);
  assert.equal(getProduct(shop.id, a).image_url, "/api/images/shop-2.webp");
  assert.equal(getProduct(shop.id, b).image_url, "/api/images/mine.webp");
});
