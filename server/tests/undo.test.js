// التراجع عن العمليات عن طريق الواجهة: كل إشي لازم يرجع زي ما كان بالزبط.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "undo-")), "undo.db");
process.env.SIMULATE = "true";
process.env.TELEGRAM_BOT_TOKEN = "";
const { app } = await import("../src/server.js");
const { all, one, run } = await import("../src/db.js");
const { createShop } = await import("../src/business/shops.js");
const { createCustomerOrder, completeCustomerOrder, cancelOrder } = await import("../src/business/orders.js");
const { onlineReport } = await import("../src/business/shop-report.js");
const { storeReport } = await import("../src/business/reports.js");

const shop = createShop({ name: "تراجع", owner_phone: "970599000009" });
let server, base;
before(async () => { server = app.listen(0); await new Promise((r) => server.once("listening", r)); base = `http://127.0.0.1:${server.address().port}/api`; });
after(() => server.close());
const call = async (method, url, body) => {
  const res = await fetch(base + url, { method, headers: { Authorization: `Bearer ${shop.api_key}`, "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return { data, op: Number(res.headers.get("x-undo")) || null };
};
const undo = (id) => call("POST", `/operations/${id}/undo`, {});
const SOFT = ["updated_at", "stage_at", "stage_sent", "customer_told", "finished_at", "tracking_token", "quiet"];
const TABLES = ["products", "sales", "sale_items", "sale_returns", "stock_movements", "customer_debts", "debt_payments", "supplier_ledger", "supplier_prices", "purchase_returns", "suppliers",
  "service_transactions", "service_counts", "repairs", "repair_parts", "customer_orders", "online_expenses", "wanted_items", "twins", "order_notes", "contacts", "store_rules", "shops", "partners", "partner_entries", "provider_marks", "expenses"];
const state = () => Object.fromEntries(TABLES.map((t) => [t, all(`SELECT rowid AS r, * FROM ${t} ORDER BY rowid`).map((x) => Object.fromEntries(Object.entries(x).filter(([k]) => !SOFT.includes(k))))]));
/** بيعمل العملية، بيتراجع، بيقارن، بعدين بيرجّع العملية وبيقارن كمان */
const roundTrip = async (name, method, url, body) => {
  const first = state(), { data, op } = await call(method, url, body), done = state();
  assert.ok(op, `${name}: انحفظت`);
  assert.notDeepEqual(done, first, name);
  await undo(op);
  assert.deepEqual(state(), first, `${name}: رجع زي ما كان`);
  await assert.rejects(undo(op), /من قبل/);
  const row = (await call("GET", "/operations")).data.find((o) => o.id === op);
  assert.ok(row.undone_at && row.redo, name);
  await undo(row.redo);
  assert.deepEqual(state(), done, `${name}: انعملت من جديد`);
  assert.equal((await call("GET", "/operations")).data.find((o) => o.id === op).undone_at, null);
  return { data, op };
};

test("كل عملية بترجع هي وعكسها", async () => {
  const p = (await roundTrip("منتج", "POST", "/products", { name: "كيبل", cost_price: 5.55, sell_price: 20, quantity: 10 })).data;
  const twin = (await roundTrip("منتج ثاني", "POST", "/products", { name: "كيبل ثاني", cost_price: 6, sell_price: 22, quantity: 2, scan_code: "77" })).data;
  await roundTrip("جرد", "PATCH", `/products/${p.id}`, { quantity: 12, sell_price: 21 });
  await roundTrip("أصناف", "POST", `/products/${p.id}/kinds`, { from_stock: true, kinds: [{ name: "متر", quantity: 1 }, { name: "مترين", quantity: 1, sell_price: 30 }] });
  const site = Number(run("INSERT INTO products (shop_id, name, sell_price) VALUES (?, 'كيبل المورد', 30)", shop.id).lastInsertRowid);
  run("INSERT INTO store_items (product_id, shop_id, code, card_id, card_name, category, subcategory, options, choice, position, list_price, available) VALUES (?,?,'x1','x','كيبل المورد','x','x','[]','[]',0,30,1)", site, shop.id);
  await roundTrip("نفس المنتج", "POST", "/twins", { product_id: p.id, card: "x", same: true });
  await roundTrip("مش نفسه", "POST", "/twins", { product_id: p.id, card: "x", same: false });
  const sale = (await roundTrip("بيع بدين وخدمة", "POST", "/pos/checkout", { items: [{ product_id: p.id, quantity: 3 }], services: [{ plan: "mada", amount: 200 }], paid: 230, customer_name: "سامر", customer_phone: "0599111222" })).data;
  const fixed = (await call("POST", "/pos/suppliers", { name: "مورد للتصحيح" })).data;
  await roundTrip("تصحيح حساب مورد", "POST", `/pos/suppliers/${fixed.id}/adjust`, { set: 120, note: "بضاعة ما انكتبت" });
  await roundTrip("دفعة", "POST", "/pos/debts/pay", { customer_phone: "0599111222", amount: 10 });
  await roundTrip("إرجاع", "POST", `/pos/sales/${sale.sale.id}/return`, { items: [{ item_id: sale.sale.items[0].id, quantity: 1 }] });
  await roundTrip("زبون", "PATCH", "/pos/customer", { phone: "0599111222", name: "سامر", new_name: "سامر أحمد", new_phone: "0599111222" });
  await roundTrip("خدمة", "POST", `/pos/services/${sale.services[0].id}/reverse`, {});
  await roundTrip("فاتورة شراء", "POST", "/pos/purchases", { supplier: "مورد", items: [{ product_id: p.id, quantity: 4, unit_cost: 7 }, { name: "جديد", quantity: 2, unit_cost: 3, sell_price: 9 }], paid: 10, discount: 1 });
  const bill = one("SELECT id, supplier_id FROM supplier_ledger WHERE kind = 'purchase'");
  await roundTrip("دفعة فاتورة", "POST", `/pos/purchases/${bill.id}/payment`, { amount: 5 });
  await roundTrip("إرجاع لمورد", "POST", `/pos/purchases/${bill.id}/return`, { items: [{ line_id: one("SELECT id FROM supplier_prices WHERE ledger_id = ?", bill.id).id, quantity: 1 }] });
  const paid = await roundTrip("دفعة مورد", "POST", `/pos/suppliers/${bill.supplier_id}/payment`, { amount: 3 });
  await roundTrip("حذف دفعة", "DELETE", `/pos/supplier-payments/${paid.data.id ?? one("SELECT MAX(id) AS id FROM supplier_ledger").id}`);
  await roundTrip("نواقص", "POST", "/pos/wanted", { name: "شاحن", quantity: 2 });
  await roundTrip("شيل نواقص", "DELETE", `/pos/wanted/${one("SELECT MAX(id) AS id FROM wanted_items").id}`);
  await roundTrip("مصروف", "POST", "/pos/online-expenses", { name: "إعلان", amount: 15 });
  await roundTrip("جرد خدمات", "POST", "/pos/services/count", { date: "2026-01-01", balance: "palpay", opening: 900, closing: 800 });
  const r = (await roundTrip("صيانة", "POST", "/pos/repairs", { device: "سامسونج", issue: "شاشة", customer_name: "علي", customer_phone: "0599333444", labor: 50, deposit: 20 })).data;
  await roundTrip("قطعة", "POST", `/pos/repairs/${r.id}/parts`, { product_id: p.id, quantity: 1 });
  await roundTrip("جاهز", "POST", `/pos/repairs/${r.id}/stage`, { status: "ready" });
  await roundTrip("تسليم", "POST", `/pos/repairs/${r.id}/deliver`, { labor: 50, paid: 30 });
  assert.equal(one("SELECT COUNT(*) AS n FROM repairs WHERE status IS NOT stage_sent AND status = 'ready'").n, 0);
  await roundTrip("تبديل", "POST", `/pos/products/${twin.id}/join`, { into: p.id });
  await roundTrip("حذف منتج", "DELETE", `/products/${p.id}`);
  await roundTrip("إعدادات", "PATCH", "/shop", { partner_name: "شريك" });
  await roundTrip("عروض", "POST", "/commerce", { ...(await call("GET", "/commerce")).data.rules, free: 200 });
  const log = all("SELECT before, after FROM undo_log WHERE tbl = 'shops'").map((x) => x.before + x.after).join("");
  assert.ok(!log.includes(shop.api_key) && !log.includes("api_key"), "بدون أسرار بالسجل");
  assert.deepEqual((await call("GET", "/operations?side=online")).data.map((o) => o.side).filter((s) => s === "shop"), []);
});

test("صار بعدها إشي: بيرفض وبيقول شو، وما بيغيّر إشي", async () => {
  const p = (await call("POST", "/products", { name: "شاحن", cost_price: 5, sell_price: 20, quantity: 0 })).data;
  const bill = await call("POST", "/pos/purchases", { supplier: "مورد 2", items: [{ product_id: p.id, quantity: 4, unit_cost: 7 }] });
  const id = one("SELECT MAX(id) AS id FROM supplier_ledger WHERE kind = 'purchase'").id;
  const pay = await call("POST", `/pos/purchases/${id}/payment`, { amount: 5 });
  let was = state();
  await assert.rejects(undo(bill.op), /بعدها/);
  assert.deepEqual(state(), was);
  await undo(pay.op);
  const sale = await call("POST", "/pos/checkout", { items: [{ product_id: p.id, quantity: 1 }], paid: 0, customer_name: "دين" });
  was = state();
  await assert.rejects(undo(bill.op), /ما بتكفي/);
  assert.deepEqual(state(), was);
  const paid = await call("POST", "/pos/debts/pay", { customer_name: "دين", amount: 5 });
  await assert.rejects(undo(sale.op), /دفعة من زبون · دين · 5/);
  await undo(paid.op); await undo(sale.op); await undo(bill.op);
  assert.equal(one("SELECT quantity FROM products WHERE id = ?", p.id).quantity, 0);
  // التحديث الليلي ما بينحفظ، وإذا غيّر نفس الإشي ما بنمحي تغييره
  const price = await call("PATCH", `/products/${p.id}`, { sell_price: 25 });
  run("UPDATE products SET sell_price = 30 WHERE id = ?", p.id);
  await assert.rejects(undo(price.op), /تغيير ثاني/);
  const next = await call("POST", "/products", { name: "x", sell_price: 1, quantity: 5 });
  const a = await call("POST", "/pos/checkout", { items: [{ product_id: next.data.id, quantity: 1 }] });
  await undo(a.op);
  const b = await call("POST", "/pos/checkout", { items: [{ product_id: next.data.id, quantity: 1 }] });
  assert.ok(b.data.sale.id > a.data.sale.id, "رقم الفاتورة الملغية ما بينعاد");
  const count = () => one("SELECT COUNT(*) AS n FROM undo_ops").n, had = count();
  await assert.rejects(call("POST", "/pos/checkout", { items: [{ product_id: next.data.id, quantity: 99 }] }));
  assert.equal(count(), had, "العملية اللي ما زبطت ما بتنحفظ");
});

test("طلب تسلّم: إلغاء، أو تجربة بتطلع من التقارير، والتراجع بيرجّعه", async () => {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: shop.timezone }).format();
  const p = (await call("POST", "/products", { name: "ساعة", cost_price: 50, sell_price: 90, quantity: 1 })).data;
  run(`INSERT INTO store_items (product_id, shop_id, code, card_id, card_name, category, subcategory, options, choice, position, list_price, available) VALUES (?,?,'c1','c1','ساعة','x','x','[]','[]',0,90,1)`, p.id, shop.id);
  const order = () => createCustomerOrder(shop.id, { customer_phone: "970599000111", customer_name: "ز", items: [{ product_id: p.id, quantity: 3 }] }).id;
  const pieces = () => one("SELECT quantity FROM products WHERE id = ?", p.id).quantity;
  const id = order();
  assert.equal(pieces(), 0);
  await call("POST", `/customer-orders/${id}/move`, { status: "completed" });
  assert.deepEqual([pieces(), onlineReport(shop.id, today, today).profit, storeReport(shop.id, today, today).orders.count], [0, 120, 1]);
  const gone = await call("POST", `/customer-orders/${id}/move`, { status: "cancelled", trial: true });
  assert.deepEqual([pieces(), onlineReport(shop.id, today, today).count, storeReport(shop.id, today, today).orders.count, storeReport(shop.id, today, today).sales.count], [1, 0, 0, 0], "القطعة اللي كانت بالمحل رجعت، واللي من المستودع لا");
  const sent = () => one("SELECT stage_sent FROM customer_orders WHERE id = ?", id).stage_sent;
  assert.notEqual(sent(), "cancelled", "البوت لازم يعرف إنه انلغى بعد التسليم");
  run("UPDATE customer_orders SET stage_sent = 'cancelled' WHERE id = ?", id);
  await undo(gone.op);
  assert.deepEqual([pieces(), onlineReport(shop.id, today, today).profit, sent(), one("SELECT status FROM customer_orders WHERE id = ?", id).status], [0, 120, "cancelled", "completed"], "والرجوع كمان بينبعث للبوت");
  await call("POST", `/customer-orders/${id}/move`, { status: "cancelled", goods: true });
  assert.deepEqual([pieces(), onlineReport(shop.id, today, today).profit, storeReport(shop.id, today, today).orders.cancelled], [3, 0, 1]);
  await assert.rejects(call("POST", `/customer-orders/${id}/move`, { status: "confirmed" }), /من قبل/);
  const open = order();
  const moved = await call("POST", `/customer-orders/${open}/move`, { status: "confirmed" });
  await undo(moved.op);
  assert.deepEqual({ ...one("SELECT status, quiet FROM customer_orders WHERE id = ?", open) }, { status: "pending", quiet: 1 });
  cancelOrder(shop.id, open, { trial: true });
  assert.equal(one("SELECT quiet FROM customer_orders WHERE id = ?", open).quiet, 1, "طلب مفتوح: الزبون ما بيوصله خبر");
  assert.equal(pieces(), 3);
  // طلبين متل بعض ورا بعض: كل واحد بياخد قطعه هو بس
  const [x, y] = [order(), order()];
  completeCustomerOrder(shop.id, x); completeCustomerOrder(shop.id, y);
  assert.equal(pieces(), 0);
  cancelOrder(shop.id, y, { trial: true });
  assert.equal(pieces(), 0);
  cancelOrder(shop.id, x, { trial: true });
  assert.equal(pieces(), 3);
});

test("سجل اليوم: استرجاع أي معاملة وإلغاء الاسترجاع", async () => {
  const day = async () => (await call("GET", "/pos/day")).data;
  const p = (await call("POST", "/products", { name: "سماعة اليوم", cost_price: 10, sell_price: 30, quantity: 5 })).data;
  const start = await day();
  const sold = await call("POST", "/pos/checkout", { items: [{ product_id: p.id, quantity: 2 }], services: [{ plan: "mada", amount: 100 }], discount: 5, paid: 155 });
  const id = sold.data.sale.id, service = sold.data.services[0].id, full = await day();
  assert.equal(full.count, start.count + 2);
  assert.equal(Math.round((full.net - start.net) * 100), 5500);
  assert.equal(Math.round((full.sales_profit - start.sales_profit) * 100), 3500);
  const row = (d, kind, id) => d.rows.find((x) => x.kind === kind && x.id === id);
  const same = (a, b) => assert.deepEqual([a.count, a.revenue, a.profit, a.net, a.cost], [b.count, b.revenue, b.profit, b.net, b.cost]);
  // كل سطر بيرجع لحاله
  await call("POST", `/pos/sales/${id}/return`, { all: true });
  let now = await day();
  assert.equal(one("SELECT quantity FROM products WHERE id = ?", p.id).quantity, 5);
  assert.deepEqual([row(now, "sale", id).reversed, row(now, "sale", id).amount, row(now, "sale", id).detail, row(now, "service", service).reversed, now.count], [true, 55, "2× سماعة اليوم", false, start.count + 1]);
  await call("POST", `/pos/services/${service}/reverse`, {});
  now = await day();
  same(now, start);
  assert.ok(row(now, "service", service).reversed);
  // وبترجع زي ما كانت، وبتنسترجع كمان مرة، وبتتراجع عن هاي كمان
  await undo(row(now, "service", service).redo);
  for (let n = 0; n < 3; n++) {
    await undo(row(await day(), "sale", id).redo);
    same(await day(), full);
    assert.equal(row(await day(), "sale", id).reversed, false);
    await call("POST", `/pos/sales/${id}/return`, { all: true });
  }
  // تراجع، رجّعها، تراجع من سجل الحركات
  const back = (await call("GET", "/operations")).data[0].id;
  await undo(back);
  await undo((await call("GET", "/operations")).data.find((o) => o.id === back).redo);
  await undo(row(await day(), "sale", id).redo);
  same(await day(), full);
  // تراجع عن البيع كله: السطرين بيطلعوا مسترجعين وبيرجعوا سوا
  await undo(sold.op);
  now = await day();
  same(now, start);
  assert.equal(row(now, "sale", id).redo, row(now, "service", service).redo);
  await undo(row(now, "sale", id).redo);
  same(await day(), full);
  assert.equal((await call("GET", "/pos/day?date=2020-01-01")).data.rows.length, 0);
});
