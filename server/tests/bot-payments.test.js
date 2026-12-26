// دفعات من الواتساب: الزباين والموردين، والعمال اللي بيستنوا موافقة صاحب المحل
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "payments-"));
process.env.DB_PATH = path.join(dir, "shop.db");
process.env.SIMULATE = "true";
process.env.TELEGRAM_BOT_TOKEN = "";
process.env.STORE_BOT_KEY = "bot-secret";

const { one, run } = await import("../src/db.js");
const { createShop } = await import("../src/business/shops.js");
const { addDebt, listCustomers } = await import("../src/business/customers.js");
const { addSupplier, supplierDebt } = await import("../src/business/suppliers.js");
const { savePurchase } = await import("../src/business/shop-suppliers.js");
const { undoBill } = await import("../src/business/bot-bills.js");
const { operations, undo } = await import("../src/business/undo.js");
const { addWorker, decidePayment, findPeople, listWorkers, payPerson, removeWorker, reportPayment, waitingPayments } = await import("../src/business/bot-payments.js");
const { config } = await import("../src/config.js");
const { sendPaymentNews } = await import("../src/payment-news.js");
const { publicRoutes } = await import("../src/storefront.js");
const { default: express } = await import("express");

let n = 0;
function newShop() {
  const shop = createShop({ name: "محل", owner_phone: "9705980000" + String(++n).padStart(2, "0") }).id;
  addDebt(shop, { customer_name: "أحمد خالد", customer_phone: "970599111222", amount: 70 });
  addDebt(shop, { customer_name: "أحمد خالد", customer_phone: "970599111222", amount: 50 });
  addDebt(shop, { customer_name: "سامي", amount: 30 });
  addSupplier(shop, { name: "أبو أحمد" });
  savePurchase(shop, { supplier: "أبو أحمد", invoice_no: "1", items: [{ product_id: null, name: "كيبل", quantity: 100, unit_cost: 5 }], paid: 0, discount: 0 });
  addWorker(shop, { name: "محمد", phone: "0598765432" });
  return shop;
}
const status = (work, code, message) => assert.throws(work, (e) => (assert.equal(e.status, code, e.message), !message || message.test(e.message)));
const debtOf = (shop, name) => listCustomers(shop, {}).find((c) => c.name === name)?.debt;
const WORKER = "972598765432";

test("الاسم: زبون عليه دين أو مورد، ونفس الاسم قبل اللي بيحتويه، والعامل ما بيشوف حسابات", () => {
  const shop = newShop(), names = (...list) => findPeople(shop, { names: list }).people.map((p) => p.name);
  assert.deepEqual(names("احمد"), ["أحمد خالد", "أبو أحمد"]);
  assert.deepEqual(names("ابو احمد"), ["أبو أحمد"]);
  addSupplier(shop, { name: "سامي للجملة" });
  assert.deepEqual(findPeople(shop, { names: ["سامي"] }).people.map((p) => [p.kind, p.exact]), [["customer", true], ["supplier", false]]);
  assert.deepEqual(names("سامي"), ["سامي", "سامي للجملة"]);
  assert.deepEqual(names("لخالد", "خالد"), ["أحمد خالد"]);
  assert.deepEqual(names("0599111222"), ["أحمد خالد"]);
  assert.deepEqual(names("ليلى"), []);
  assert.deepEqual(findPeople(shop, { names: ["خالد"] }), { people: [{ kind: "customer", ref: "970599111222", name: "أحمد خالد", phone: "222", debt: 12000, exact: false }], more: false });
  assert.deepEqual(findPeople(shop, { names: ["خالد"], worker_phone: WORKER }).people, [{ kind: "customer", ref: "970599111222", name: "أحمد خالد", phone: "222", exact: false }]);
  status(() => findPeople(shop, { names: ["خالد"], worker_phone: "970591111111" }), 403);
  status(() => findPeople(shop, { names: ["خالد"], worker_phone: "" }), 403);
});

test("دفعة زبون من صاحب المحل: مرة وحدة، مش أكثر من الدين، وإلها تراجع", () => {
  const shop = newShop(), pay = { key: "wamid.1", kind: "customer", ref: "970599111222", amount: 10000 };
  status(() => payPerson(shop, { ...pay, amount: 12001 }), 400, /عليه 120 بس/);
  status(() => payPerson(shop, { ...pay, discount: 100 }), 400);
  assert.deepEqual(payPerson(shop, pay), { kind: "customer", name: "أحمد خالد", amount: 10000, discount: 0, debt: 2000, receipt: 1 });
  payPerson(shop, pay);
  assert.equal(debtOf(shop, "أحمد خالد"), 20);
  status(() => payPerson(shop, { ...pay, key: "wamid.2", amount: 100, ref: "970590000000" }), 400, /دين/);
  payPerson(shop, { key: "wamid.3", kind: "customer", ref: "name:سامي", amount: 1000 });
  status(() => payPerson(shop, { key: "wamid.4", kind: "customer", ref: "name:سامي", amount: 1000 }), 409);
  assert.equal(payPerson(shop, { key: "wamid.4", kind: "customer", ref: "name:سامي", amount: 1000, again: true }).debt, 1000);
  undoBill(shop, "wamid.1");
  assert.equal(debtOf(shop, "أحمد خالد"), 120);
  assert.equal(one("SELECT COUNT(*) AS n FROM debt_payments WHERE shop_id = ?", shop).n, 2);
});

test("دفعة العامل ما بتنزل قبل الموافقة، واسمه بالسجل", () => {
  const shop = newShop(), body = { key: "w.1", worker_phone: WORKER, kind: "customer", ref: "970599111222", amount: 5000 };
  status(() => reportPayment(shop, { ...body, worker_phone: "970591111111" }), 403);
  status(() => reportPayment(shop, { ...body, worker_phone: undefined }), 403);
  const r = reportPayment(shop, body);
  assert.equal(reportPayment(shop, body).id, r.id);
  assert.deepEqual([r.worker, r.name, r.amount, r.debt, r.state], ["محمد", "أحمد خالد", 5000, 12000, "waiting"]);
  assert.deepEqual([debtOf(shop, "أحمد خالد"), waitingPayments(shop).length], [120, 1]);
  status(() => decidePayment(shop, { id: r.id }), 400);
  status(() => decidePayment(newShop(), { id: r.id, yes: true }), 404);
  const done = decidePayment(shop, { id: r.id, yes: true }, true);
  assert.deepEqual([done.state, done.debt, done.fresh, done.worker_phone], ["approved", 7000, true, WORKER]);
  assert.equal(decidePayment(shop, { id: r.id, yes: false }).state, "approved");
  assert.equal(decidePayment(shop, { id: r.id, yes: true }).fresh, false);
  assert.deepEqual([debtOf(shop, "أحمد خالد"), waitingPayments(shop).length], [70, 0]);
  const [op] = operations(shop);
  assert.match(op.title, /دفعة من زبون، بلّغ عنها محمد/);
  undo(shop, op.id);
  assert.equal(debtOf(shop, "أحمد خالد"), 120);

  const second = reportPayment(shop, { ...body, key: "w.2", kind: "supplier", ref: String(one("SELECT id FROM suppliers WHERE shop_id = ? AND name = 'أبو أحمد'", shop).id), amount: 20000, discount: 500 });
  assert.equal(decidePayment(shop, { id: second.id, yes: true }).debt, 29500);
  assert.match(one("SELECT note FROM supplier_ledger WHERE shop_id = ? AND kind = 'payment' ORDER BY id DESC", shop).note, /محمد/);
  const same = reportPayment(shop, { ...body, key: "w.3", kind: "supplier", ref: second.kind === "supplier" ? String(one("SELECT id FROM suppliers WHERE shop_id = ? AND name = 'أبو أحمد'", shop).id) : "", amount: 20000 });
  status(() => decidePayment(shop, { id: same.id, yes: true }), 409);
  assert.equal(waitingPayments(shop).length, 1, "بتضل تستنى");
  assert.equal(decidePayment(shop, { id: same.id, yes: false }).state, "refused");
  assert.equal(supplierDebt(shop, one("SELECT id FROM suppliers WHERE shop_id = ? AND name = 'أبو أحمد'", shop).id), 295);
});

test("العمال: إضافة وحذف، ومن لحظة الحذف ما بيقدر يبلّغ", () => {
  const shop = newShop();
  for (const bad of [{ name: "", phone: "0599000000" }, { name: "علي", phone: "12" }, { name: "علي", phone: "+970 598-765432" }]) status(() => addWorker(shop, bad), 400);
  status(() => addWorker(shop, { name: "أنا", phone: one("SELECT owner_phone FROM shops WHERE id = ?", shop).owner_phone }), 400);
  assert.deepEqual(listWorkers(shop).map((w) => [w.name, w.phone]), [["محمد", "970598765432"]]);
  removeWorker(shop, listWorkers(shop)[0].id);
  status(() => reportPayment(shop, { key: "w.9", worker_phone: WORKER, kind: "customer", ref: "name:سامي", amount: 100 }), 403);
});

test("مسارات البوت بالمفتاح بس، والقرار من الموقع بيوصل للبوت مرة", async () => {
  const shop = newShop(), router = express.Router(), app = express();
  run("UPDATE shops SET catalog_enabled = id = ?", shop);
  publicRoutes(router);
  app.use("/api", router);
  const got = [];
  app.post("/store-orders/payment", express.json(), (req, res) => { got.push(req.body); res.json({ told: true }); });
  const server = app.listen(0);
  await new Promise((done) => server.once("listening", done));
  const base = `http://127.0.0.1:${server.address().port}`;
  const send = (what, body, key = "bot-secret") => fetch(`${base}/api/bot-payments/${what}`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` }, body: JSON.stringify(body) });
  for (const what of ["workers", "people", "pay", "report", "waiting", "decide"]) assert.equal((await send(what, {}, "x")).status, 401);
  assert.deepEqual((await (await send("workers", {})).json()).workers, [{ name: "محمد", phone: "970598765432" }]);
  assert.equal((await send("people", { names: ["سامي"], worker_phone: "970591111111" })).status, 403);
  const report = async (key) => (await send("report", { key, worker_phone: WORKER, kind: "customer", ref: "name:سامي", amount: 500 })).json();
  const a = await report("n.1"), b = await report("n.2");
  assert.equal((await (await send("waiting", {})).json()).payments.length, 2);
  assert.equal((await (await send("decide", { id: a.id, yes: false })).json()).state, "refused");
  config.storeOrdersUrl = base + "/store-orders";
  decidePayment(shop, { id: b.id, yes: true });
  await sendPaymentNews();
  await sendPaymentNews();
  assert.deepEqual(got.filter((x) => x.name === "سامي"), [{ id: b.id, phone: WORKER, kind: "customer", name: "سامي", amount: 500, discount: 0, state: "approved" }]);
  config.storeOrdersUrl = "";
  server.close();
});

test("السندات: رقم واحد لكل عملية بين البوت والموقع، وما بيرجع ينعطى", async () => {
  const { ledgerVoucher } = await import("../src/business/vouchers.js"), { recordSupplierPayment } = await import("../src/business/suppliers.js"), { removePayment, supplierAccount } = await import("../src/business/shop-suppliers.js"), { enterReturn } = await import("../src/business/bot-returns.js");
  const shop = newShop(), id = one("SELECT id FROM suppliers WHERE shop_id = ?", shop).id, pay = { key: "v1", kind: "supplier", ref: String(id), amount: 10000, discount: 1000 };
  assert.equal(payPerson(shop, pay).receipt, 1);
  assert.equal(payPerson(shop, pay).receipt, 1);
  assert.equal(payPerson(shop, { key: "v2", kind: "customer", ref: "970599111222", amount: 2000 }).receipt, 2);
  const entry = (kind) => supplierAccount(shop, id).entries.find((e) => e.kind === kind).id, first = entry("payment");
  const seen = ledgerVoucher(shop, first);
  assert.deepEqual({ ...seen, date: 0 }, { number: 1, kind: "out", name: "أبو أحمد", amount: 100, discount: 10, debt: 390, lines: [], date: 0 });
  // دفعة من الموقع، والسند القديم بيضل زي ما كان
  const typed = recordSupplierPayment(shop, id, 40, "كاش").id;
  assert.deepEqual([ledgerVoucher(shop, typed).number, ledgerVoucher(shop, typed).debt, ledgerVoucher(shop, first).debt], [3, 350, 390]);
  // انحذفت، والسطر الجديد أخذ رقمها: سند جديد برقم جديد
  removePayment(shop, typed);
  run("UPDATE vouchers SET source_at = '2026-01-01 00:00:00' WHERE shop_id = ? AND source_id = ?", shop, typed);
  const next = recordSupplierPayment(shop, id, 40, "كاش").id;
  assert.equal(next, typed);
  assert.equal(ledgerVoucher(shop, next).number, 4);
  const product = one("SELECT id FROM products WHERE shop_id = ?", shop).id, back = { supplier_id: id, product_id: product, quantity: 2, price: 500 };
  assert.deepEqual([enterReturn(shop, { ...back, key: "r1", way: "money" }).receipt, enterReturn(shop, { ...back, key: "r2", way: "swap", reason: "خربانة" }).receipt], [5, 6]);
  assert.deepEqual([ledgerVoucher(shop, entry("return")).number, ledgerVoucher(shop, entry("return")).lines], [5, [{ name: "كيبل", quantity: 2, price: 5, sum: 10 }]]);
  assert.deepEqual(supplierAccount(shop, id).swaps.map((s) => [s.name, s.quantity, s.left, s.reason]), [["كيبل", 2, 2, "خربانة"]]);
  // فاتورة شراء مع دفعة وخصم، ومرتجع مش من فاتورة
  const { purchasePaper } = await import("../src/business/vouchers.js"), was = supplierDebt(shop, id);
  const bought = savePurchase(shop, { supplier: "أبو أحمد", invoice_no: "77", items: [{ product_id: null, name: "شاحن", quantity: 2, unit_cost: 30 }], paid: 20, discount: 5 }).invoice_id;
  recordSupplierPayment(shop, id, 7, "بعدها", 0);
  assert.deepEqual({ ...purchasePaper(shop, bought), date: 0 }, { number: "77", kind: "purchase", name: "أبو أحمد", amount: 60, discount: 5, paid: 20, debt: was + 35, lines: [{ name: "شاحن", quantity: 2, price: 30, sum: 60 }], date: 0 });
  assert.equal(enterReturn(shop, { ...back, key: "r3", way: "money", price: 450 }).receipt, 7);
  assert.deepEqual(ledgerVoucher(shop, entry("return")).lines, [{ name: "كيبل", quantity: 2, price: 4.5, sum: 9 }]);
  // التراجع بيشيل الدفعة، والرقم بيضل محجوز
  undoBill(shop, "v2");
  run("UPDATE vouchers SET source_at = '2026-01-01 00:00:00' WHERE shop_id = ? AND source = 'debt_payments'", shop);
  assert.equal(payPerson(shop, { key: "v3", kind: "customer", ref: "970599111222", amount: 2000 }).receipt, 8);
  assert.throws(() => ledgerVoucher(newShop(), first), /ما لقيت/);
});

test("سند قبض لدفعة زبون من الموقع: الباقي زي ما كان وقتها، ونفس رقم البوت", async () => {
  const { customerVoucher } = await import("../src/business/vouchers.js"), { addDebt, customerProfile, payDebt } = await import("../src/business/customers.js");
  const shop = newShop(), who = { customer_name: "سامر", customer_phone: "970598000111" };
  addDebt(shop, { ...who, amount: 100 });
  run("UPDATE customer_debts SET created_at = '2026-01-01 00:00:00' WHERE shop_id = ?", shop);
  const first = payDebt(shop, { ...who, amount: 30 }).id;
  run("UPDATE debt_payments SET created_at = '2026-01-02 00:00:00' WHERE id = ?", first);
  addDebt(shop, { ...who, amount: 50 });
  const second = payDebt(shop, { ...who, amount: 20 }).id;
  const seen = customerVoucher(shop, first);
  assert.deepEqual({ ...seen, date: 0 }, { number: 1, kind: "in", name: "سامر", amount: 30, discount: 0, debt: 70, lines: [], date: 0 });
  assert.deepEqual([customerVoucher(shop, second).debt, customerVoucher(shop, second).number, customerVoucher(shop, first).number], [100, 2, 1]);
  assert.equal(payPerson(shop, { key: "w1", kind: "customer", ref: "970598000111", amount: 1000 }).receipt, 3);
  const [last] = customerProfile(shop, "970598000111").payments;
  assert.deepEqual([customerVoucher(shop, last.id).number, customerVoucher(shop, last.id).debt], [3, 90]);
  assert.throws(() => customerVoucher(newShop(), first), /ما لقيت/);
});
