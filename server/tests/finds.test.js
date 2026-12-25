// صور وشرح للمنتجات: بيدوّر، بيقترح، وما بينحفظ إشي بدون موافقة.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "finds-"));
process.env.DB_PATH = path.join(dir, "finds.db");
process.env.SIMULATE = "true";
const { config } = await import("../src/config.js");
const { all, one, run } = await import("../src/db.js");
const { createShop } = await import("../src/business/shops.js");
const { addProduct, getProduct, updateProduct } = await import("../src/business/inventory.js");
const { approveFind, askFind, findOf, findsOf, noticeNew, polish, skipFind, startSweep, workFinds } = await import("../src/business/finds.js");
const { english, isPublic, getImage, webPictures } = await import("../src/business/web-pictures.js");
const { operations, recorded, undo } = await import("../src/business/undo.js");
const { savePhoto } = await import("../src/storefront.js");

const shop = createShop({ name: "صور", owner_phone: "970599000020" }).id;
fs.mkdirSync(config.imagesDir, { recursive: true });
// شكل مختلف لكل لون، لأنه الصور المتشابهة بتنشال
const color = async (file, fill) => { fs.writeFileSync(path.join(config.imagesDir, file), await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="#fff"/><circle cx="${fill === "red" ? 60 : 220}" cy="150" r="60" fill="${fill}"/></svg>`)).jpeg().toBuffer()); return "/api/images/" + file; };
const red = await color("red.jpg", "red"), blue = await color("blue.jpg", "blue");
const add = (name, more) => addProduct(shop, { name, sell_price: 10, quantity: 1, online: 0, ...more }).id;

let asked = [], reply = () => ({ pictures: [], about: "" });
globalThis.fetch = async (url, { body }) => {
  asked.push({ url, body: JSON.parse(body) });
  const out = reply(asked.at(-1).body);
  return typeof out === "number" ? new Response("", { status: out }) : Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] });
};
Object.assign(config, { matchKey: "test", findDaily: 50, searchKey: "" });
const work = () => workFinds(shop, { gap: 0 });

const old = add("بطاريه ايفون 11", { image_url: red, about: "بطارية" });
noticeNew(shop);

test("المنتج الجديد بيدخل لحاله، والموافقة هي اللي بتحفظ، وبترجع", async () => {
  add("كفر قديم انضاف قبل", { image_url: blue, about: "كفر" });
  const id = add("بطارية ايفون 11");
  noticeNew(shop);
  reply = () => ({ pictures: [{ n: 0, fit: "exact" }], about: "بطارية بديلة لجوال iPhone 11. سعتها 3110 ملي أمبير. بطارية أصلية. السعر 50." });
  await work();
  const f = findOf(shop, id);
  assert.equal(f.state, "ready");
  assert.equal(f.pictures[0].url, red);
  assert.equal(f.about, "بطارية بديلة لجوال iPhone 11. السعر شامل التركيب بالمحل. الصورة للتوضيح، والشكل ممكن يختلف.");
  assert.equal(getProduct(shop, id).image_url, null);
  assert.equal(findsOf(shop).ready.length, 1);

  recorded(shop, { title: "صورة وشرح لمنتج" }, () => approveFind(shop, f.id, { pictures: [0], about: f.about }));
  const p = getProduct(shop, id);
  assert.deepEqual([p.image_url, p.about, p.sell_price, p.quantity, p.online], [red, f.about, 10, 1, 0]);
  assert.throws(() => approveFind(shop, f.id, { pictures: [0] }));
  undo(shop, operations(shop)[0].id);
  assert.equal(getProduct(shop, id).image_url, null);
  assert.equal(startSweep(shop).queued, 1);
  await work();
  skipFind(shop, findOf(shop, id).id);
  assert.equal(startSweep(shop).queued, 0);
  updateProduct(shop, id, { name: "بطارية ايفون 11 pro" });
  assert.equal(startSweep(shop).queued, 1);
  run("DELETE FROM product_finds");
  updateProduct(shop, id, { active: 0 });
});

test("ما بيقترح يغيّر اللي حطه صاحب المحل، وصورته ما بتروح لو اختار غيرها", async () => {
  const photo = savePhoto(shop, "data:image/jpeg;base64," + (await sharp({ create: { width: 40, height: 40, channels: 3, background: "green" } }).jpeg().toBuffer()).toString("base64"));
  const id = add("سماعة ZX90 بلوتوث", { image_url: photo });
  add("سماعة بلوتوث ZX90 سوداء", { image_url: blue, about: "x" });
  assert.equal(startSweep(shop).queued, 1);
  reply = () => ({ pictures: [], about: "سماعة ZX90 بلوتوث." });
  await work();
  assert.deepEqual(findOf(shop, id).pictures, []);
  assert.equal(findOf(shop, id).about, "سماعة ZX90 بلوتوث.");
  askFind(shop, id);
  // رقم 0 صورة صاحب المحل
  reply = () => ({ pictures: [{ n: 1, fit: "exact" }], about: "سماعة ZX90." });
  await work();
  const f = findOf(shop, id);
  assert.equal(f.pictures[0].url, blue);
  approveFind(shop, f.id, { pictures: [0], about: "" });
  assert.equal(getProduct(shop, id).image_url, blue);
  assert.deepEqual(JSON.parse(getProduct(shop, id).photos), [photo]);
  assert.equal(getProduct(shop, id).about, null);
  updateProduct(shop, id, { about: "شرحي" });
  assert.equal(startSweep(shop).queued, 0);
});

test("شاشة 5G لاسم ما بيحدد: للتوضيح بس، والصورة المكررة بتنشال", async () => {
  const id = add("شاشه سامسونج a14"), copy = await sharp(path.join(config.imagesDir, "red.jpg")).resize(200).jpeg({ quality: 50 }).toBuffer();
  fs.writeFileSync(path.join(config.imagesDir, "copy.jpg"), copy);
  add("شاشه samsung a14 lcd", { image_url: red, about: "x" });
  add("شاشه a14 سامسونج اصلي", { image_url: "/api/images/copy.jpg", about: "x" });
  askFind(shop, id);
  reply = (body) => ({ pictures: body.contents[0].parts.filter((p) => p.inlineData).map((_, n) => ({ n, seen: "A14 5G", fit: "exact" })), about: "شاشة بديلة." });
  await work();
  assert.deepEqual(findOf(shop, id).pictures.map((p) => p.fit), ["kind"]);
  run("DELETE FROM product_finds WHERE product_id = ?", id);
  updateProduct(shop, id, { active: 0 });
});

test("صورة للتوضيح: بينقترح بس لو لقينا المنتج نفسه", async () => {
  const id = add("شاحن Kakusiga KSC-99", { image_url: red, about: "شاحن. الصورة للتوضيح، والشكل ممكن يختلف." });
  add("KSC-99 شاحن Kakusiga سريع", { image_url: blue, about: "x" });
  assert.equal(startSweep(shop).queued, 1);
  reply = () => ({ pictures: [{ n: 0, fit: "kind" }], about: "شاحن." });
  await work();
  assert.equal(findOf(shop, id).state, "none");
  assert.equal(startSweep(shop).queued, 0);
});

test("الحد المجاني بيوقّف اللفة، والمنتج الجديد إله حصته", async () => {
  run("DELETE FROM job_runs WHERE job = 'find_ai'");
  config.findDaily = 1;
  const ids = ["يد تحكم W11", "ماوس لاسلكي G7", "كيبورد K400"].map((n) => add(n));
  assert.equal(startSweep(shop).queued, 3);
  reply = () => ({ pictures: [], about: "منتج مفيد." });
  await work();
  let s = findsOf(shop);
  assert.deepEqual([s.total, s.left, s.paused], [3, 2, "day"]);
  askFind(shop, ids[0]);
  await work();
  assert.equal(findOf(shop, ids[0]).state, "ready");
  config.findDaily = 50;
  run("DELETE FROM product_finds");
  // الذكاء نفسه بيقول خلص الحد: بيضل بالدور
  askFind(shop, ids[1]);
  reply = () => 429;
  await work();
  s = findOf(shop, ids[1]);
  assert.deepEqual([s.state, s.paused], ["queued", "day"]);
});

test("الشرح: بس اللي إله مصدر", () => {
  assert.equal(polish("شاحن بقوة 20 واط. مدخل USB.", { name: "شاحن 20w" }), "شاحن بقوة 20 واط. مدخل USB.");
  assert.equal(polish("شاحن بقوة 65 واط. مدخل USB. من شركة Apple.", { name: "شاحن 20w" }), "مدخل USB.");
  assert.equal(polish("شاحن اصلي.", { name: "شاحن اصلي 45w" }), "شاحن اصلي.");
  assert.equal(polish("سماعة سعتها 57 ساعة.", { name: "JBL", sources: "JBL 57h battery" }), "سماعة سعتها 57 ساعة.");
});

test("صور النت: ما بنوصل للشبكة الداخلية", async () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "192.168.1.1", "172.20.0.1", "::1", "::ffff:127.0.0.1", "fd00::1", "fe80::1", "0.0.0.0", "2002:7f00:1::"]) assert.equal(isPublic(ip), false, ip);
  for (const ip of ["8.8.8.8", "2606:4700::1111"]) assert.equal(isPublic(ip), true, ip);
  for (const url of ["http://example.com/a.jpg", "https://127.0.0.1/a.jpg", "https://[::1]/a.jpg", "https://localhost/a.jpg", "https://a:b@example.com/a.jpg", "https://example.com:3000/a.jpg", "file:///etc/passwd"]) await assert.rejects(getImage(url), url);
});

test("البحث بالنت: الإنجليزي أول، وإذا ما طلع صور بنجرب الاسم زي ما هو", async () => {
  assert.equal(english("بطاريه ايفون 11"), "replacement battery iphone 11");
  assert.equal(english("جفر جوكر"), null);
  config.searchKey = "test";
  const real = globalThis.fetch, queries = [];
  globalThis.fetch = async (_url, { body }) => {
    queries.push(JSON.parse(body).query);
    return Response.json(queries.length === 1 ? { images: [], results: [{ title: "صفحة", url: "https://www.a.com/x", images: ["https://a.com/logo.png", "https://a.com/1.jpg"] }] } : { images: [{ url: "https://b.com/2.jpg" }, { url: "http://b.com/3.jpg" }], results: [] });
  };
  let n = 0;
  const found = await webPictures("بطاريه ايفون 11", () => n++);
  assert.deepEqual(queries, ["replacement battery iphone 11", "بطاريه ايفون 11"]);
  assert.equal(n, 2);
  assert.deepEqual(found.map((f) => [f.url, f.from]), [["https://a.com/1.jpg", "a.com"], ["https://b.com/2.jpg", "من النت"]]);
  globalThis.fetch = async () => new Response("", { status: 432 });
  await assert.rejects(webPictures("x9", () => {}), (e) => e.over === "month");
  globalThis.fetch = real;
  config.searchKey = "";
});
