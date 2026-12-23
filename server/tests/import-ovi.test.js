// قراءة ovimobile.net (بدون إنترنت)
import test from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { ask, combine, readList, readProduct } from "../scripts/import-ovi.js";

const wrap = (text) => `<script>self.__next_f.push([1,${JSON.stringify(text.slice(0, 40))}])</script><script>self.__next_f.push([1,${JSON.stringify(text.slice(40))}])</script>`;
const model = (id, brand, name, color, stock = 5) => ({ id, stock, brand: { name: brand }, model: { name }, color: { name: color } });
const pageOf = (sku, extra) => wrap(`1:["$",{"images":[{"url":"https://res.cloudinary.com/x/image/upload/v1/a.webp","mediaType":"IMAGE"},{"url":"https://evil.example/b.webp","mediaType":"IMAGE"}]},` +
  JSON.stringify({ productId: "p", title: 'جفر "شفاف"', sku, categoryName: "كفرات", priceCents: 1000, isWholesale: false, isSuperWholesale: false, totalStock: 9, inventoryTrackingMode: "TOTAL_STOCK", deviceColorVariants: [], description: null, ...extra }) + "]");
const models = [model("a", "Apple", "Xs MAX", "شفاف"), model("b", "Apple", "iPhone  17 pro", "شفاف"), model("c", "Samsung", "S25", "شفاف", 0), model("d", "ALL", "مشكل", "مشكل")];
const phone = { inventoryTrackingMode: "DEVICE_MODEL_COLOR", deviceColorVariants: models };

test("صفحة المنتج: السعر والموديلات وصور موقعهم بس", () => {
  const p = readProduct(pageOf("OVI04", phone), "OVI04");
  assert.deepEqual([p.title, p.price, p.wholesale, p.images], ['جفر "شفاف"', 1000, false, ["https://res.cloudinary.com/x/image/upload/v1/a.webp"]]);
  assert.equal(p.models.length, 4);
  assert.throws(() => readProduct(pageOf("OVI05"), "OVI04"));
  assert.deepEqual(readList(wrap('x"sku":"OVI04","sku":"OVI152","sku":"OVI04"' + " ".repeat(40))), ["OVI04", "OVI152"]);
});

test("سعر الزائر للبيع، سعر الجملة للتكلفة، ورقم كل موديل ثابت", () => {
  const seen = [readProduct(pageOf("OVI04", phone), "OVI04"), readProduct(pageOf("OVI16"), "OVI16")];
  const mine = [readProduct(pageOf("OVI04", { ...phone, isWholesale: true, priceCents: 600 }), "OVI04"), readProduct(pageOf("OVI16"), "OVI16")];
  const items = combine(seen, mine);
  assert.equal(items.length, 3, "بدون سعر جملة ما بينزل، ومشكل مش موديل");
  assert.ok(items.every((i) => /^ovi-4\d{8}$/.test(i.id) && i.card === "ovi-4" && i.sell === 1000 && i.cost === 600));
  assert.deepEqual(items[0].options, ["نوع الجوال", "الموديل"]);
  assert.deepEqual(items.map((i) => i.choice.join("/")), ["آيفون/iPhone 17 pro", "آيفون/iPhone Xs Max", "سامسونج/S25"]);
  assert.deepEqual(items.map((i) => i.available), [true, true, false]);
  assert.deepEqual(combine(seen, mine).map((i) => i.id), items.map((i) => i.id));
  assert.match(items[0].description, /كوبي ون، مش أصلي/);
  const branded = readProduct(pageOf("OVI50", { isWholesale: true }), "OVI50");
  assert.deepEqual(combine([branded], [branded]), [], "اللي عليه علبة ماركة ثانية ما بينزل");
  const mixed = { ...branded, sku: "OVI36", images: ["zqmwdic11u99gm9addhd", "x"].map((n) => `https://res.cloudinary.com/x/image/upload/v1/${n}.webp`) };
  assert.deepEqual(combine([mixed], [mixed])[0].images, [mixed.images[0]], "بالرسمة اللي بدون ماركة بس");
});

test("كلمة السر ما بتظهر وهي بتنكتب", async () => {
  const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {} });
  const screen = new PassThrough();
  let shown = "";
  screen.on("data", (d) => (shown += d));
  const answer = ask(input, screen);
  input.write("shop@example.com\r");
  await new Promise((r) => setTimeout(r, 50));
  for (const c of "S3cret") input.write(c);
  input.write("\r");
  assert.deepEqual(await answer, ["shop@example.com", "S3cret"]);
  assert.match(shown, /shop@example\.com/);
  for (const part of ["S3", "cr", "et"]) assert.ok(!shown.split("typing): ")[1].includes(part));
});
