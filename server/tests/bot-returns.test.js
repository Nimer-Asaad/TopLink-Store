// المرتجع للمورد من الواتساب: بدل أو خصم، الناقص بالمخزون، والتراجع.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bot-returns-"));
process.env.DB_PATH = path.join(dir, "t.db");
process.env.UPLOADS_PATH = path.join(dir, "uploads");
const { createShop } = await import("../src/business/shops.js");
const { addProduct, getProduct } = await import("../src/business/inventory.js");
const { undoBill } = await import("../src/business/bot-bills.js");
const { enterReturn, openReturns, settleReturn } = await import("../src/business/bot-returns.js");
const { purchaseList, savePurchase } = await import("../src/business/shop-suppliers.js");
const { supplierDebt } = await import("../src/business/suppliers.js");
const { operations } = await import("../src/business/undo.js");

let n = 0;
function newShop() {
  const shop = createShop({ name: "محل", owner_phone: "9705970000" + String(++n).padStart(2, "0") }).id;
  const p = addProduct(shop, { name: "شاحن 25W", cost_price: 15, sell_price: 30, quantity: 0 });
  const bill = savePurchase(shop, { supplier: "أبو أحمد", invoice_no: "7", items: [{ product_id: p.id, name: p.name, quantity: 5, unit_cost: 15 }], paid: 0, discount: 0 });
  const supplier = openReturns(shop, { supplier: "أبو أحمد" }).supplier.id;
  return { shop, p, bill, supplier, stock: () => getProduct(shop, p.id).quantity, debt: () => supplierDebt(shop, supplier), give: (key, more = {}) => enterReturn(shop, { key, supplier_id: supplier, product_id: p.id, quantity: 2, price: 1500, way: "swap", ...more }) };
}

test("بدل: القطع بتطلع وبتستنى، ولما توصل بترجع للمخزون، والحساب ما بيتغيّر", () => {
  const { shop, stock, debt, give } = newShop();
  const r = give("a", { reason: "ما بيشحن" });
  assert.deepEqual([r.taken, stock(), debt()], [2, 3, 75]);
  assert.deepEqual(give("a", { reason: "ما بيشحن" }), r, "نفس الطلب مرتين");
  const [open] = openReturns(shop, {}).items;
  assert.deepEqual([open.supplier, open.quantity, open.reason, open.price], ["أبو أحمد", 2, "ما بيشحن", 1500]);
  assert.equal(settleReturn(shop, { key: "b", id: r.id, how: "arrived", quantity: 1 }).left, 1);
  assert.deepEqual([stock(), openReturns(shop, { supplier: "أبو أحمد" }).items[0].quantity], [4, 1]);
  assert.throws(() => settleReturn(shop, { key: "c", id: r.id, how: "arrived", quantity: 2 }), { status: 400 });
  assert.throws(() => undoBill(shop, "a"), { status: 409 }, "وصل منها قطعة بعدها");
  settleReturn(shop, { key: "d", id: r.id, how: "arrived" });
  assert.deepEqual([stock(), debt(), openReturns(shop, {}).items.length], [5, 75, 0]);
  assert.throws(() => settleReturn(shop, { key: "e", id: r.id, how: "arrived" }), { status: 409 });
  undoBill(shop, "d");
  assert.deepEqual([stock(), openReturns(shop, {}).items[0].quantity], [4, 1]);
  assert.match(operations(shop, {}).rows?.[1]?.detail ?? operations(shop, {})[1]?.detail ?? "", /أبو أحمد · 1× شاحن 25W/);
});

test("خصم: بينزل من حسابه على نفس فاتورة الشراء، والتراجع بيرجّع كل إشي", () => {
  const { shop, stock, debt, give } = newShop();
  give("a", { way: "money" });
  assert.deepEqual([stock(), debt(), purchaseList(shop)[0].returned, openReturns(shop, {}).items.length], [3, 45, 30, 0]);
  undoBill(shop, "a");
  assert.deepEqual([stock(), debt()], [5, 75]);
  give("b", { way: "money", price: 1400 });
  assert.deepEqual([stock(), debt(), purchaseList(shop)[0].returned], [3, 47, 0], "سعر غير سعر الفاتورة: ع الحساب لحاله");
});

test("بدل صار خصم: المخزون ما بيتغيّر مرة ثانية", () => {
  const { shop, stock, debt, give } = newShop(), { id } = give("a");
  settleReturn(shop, { key: "b", id, how: "money" });
  assert.deepEqual([stock(), debt(), openReturns(shop, {}).items.length], [3, 45, 0]);
});

test("المكتوب بالمخزون أقل: بينقص الموجود بس، والبدل بيدخل كامل", () => {
  const { shop, stock, debt, give } = newShop();
  const r = give("a", { quantity: 6 });
  assert.deepEqual([r.taken, stock()], [5, 0]);
  settleReturn(shop, { key: "b", id: r.id, how: "arrived" });
  assert.equal(stock(), 6);
  give("c", { quantity: 7, way: "money" });
  assert.deepEqual([stock(), debt()], [0, -30]);
});

test("غلط: مورد أو منتج مش موجود، أو خصم بدون سعر", () => {
  const { shop, give } = newShop();
  for (const more of [{ supplier_id: 999 }, { product_id: 999 }, { quantity: 0 }, { way: "x" }, { way: "money", price: 0 }]) assert.throws(() => give("z", more), { status: 400 });
  assert.deepEqual(openReturns(shop, { supplier: "مش موجود" }), { supplier: null, items: [] });
});
