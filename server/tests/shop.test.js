// البيع جوّا المحل: الحسابات، المخزون الواحد مع الأونلاين، والنقل من البرنامج القديم.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shop-"));
process.env.DB_PATH = path.join(dir, "shop.db");
process.env.SIMULATE = "true";
process.env.TELEGRAM_BOT_TOKEN = "";

const { one, all, run } = await import("../src/db.js");
const { createShop } = await import("../src/business/shops.js");
const { addKinds, adjustStock, inventoryValue, addProduct, adminProducts, deleteCard, getProduct, joinProducts, recordSale, setOnline, updateProduct, withSuppliers } = await import("../src/business/inventory.js");
const { completeCustomerOrder, createCustomerOrder, allInShop, asOrdered, cancelOrder, getCustomerOrder, takeFromShop, withNear, heldProducts, setCustomerOrderStatus } = await import("../src/business/orders.js");
const { checkout, returnSale, shopSale, listShopSales } = await import("../src/business/shop-sales.js");
const repairs = await import("../src/business/shop-repairs.js");
const { adjustSupplier, payPurchase, removePayment, purchaseDetails, purchaseList, returnPurchase, savePurchase, supplierAccount } = await import("../src/business/shop-suppliers.js");
const { addSupplier, recordPurchase, supplierDebt } = await import("../src/business/suppliers.js");
const { listDebts, listCustomers, payDebt, customerProfile, renameCustomer } = await import("../src/business/customers.js");
const { reverseService } = await import("../src/business/services.js");
const { addOnlineExpense, onlineReport, removeOnlineExpense, saveServiceCount, serviceCount, shopReport } = await import("../src/business/shop-report.js");
const { storeReport } = await import("../src/business/reports.js");
const { shopDay } = await import("../src/business/shop-day.js");
const { removeWanted, saveWanted, skipWanted, wantedCount, wantedList } = await import("../src/business/wanted.js");
const { config } = await import("../src/config.js");
const { judgeNew, judgeNow, loadMatches, questionsOf } = await import("../src/business/matches.js");
const { matchNew } = await import("../src/scheduler.js");
const { answerTwin, findTwins, setOnlinePrice, twinsOf } = await import("../src/business/twins.js");
const { addOnlineEntry, editOnlineEntry, onlineAccount, onlineAccounts, removeOnlineEntry } = await import("../src/business/online-accounts.js");
const { moveOrder } = await import("../src/order-stages.js");
const { getShop, updateShop } = await import("../src/business/shops.js");
const { readCatalog, placeWebOrder } = await import("../src/store.js");
const { recorded, undo } = await import("../src/business/undo.js");
const { cheapest, offers, oldPurchases } = await import("../src/business/offers.js");
const { decideMove, lookalikes, moveEmpty, moveHistory, moveList, moveSales, moveShop } = await import("../src/business/shop-move.js");
const { localDate } = await import("../src/util.js");

let n = 0;
const newShop = () => createShop({ name: "محل", owner_phone: "9705990000" + String(++n).padStart(2, "0") }).id;
const today = localDate("Asia/Hebron");
const stock = (shop, id) => getProduct(shop, id).quantity;

test("بيعة فيها بضاعة وخدمة: الدفع للبضاعة أول والباقي دين على الخدمة", () => {
  const shop = newShop();
  const p = addProduct(shop, { name: "شاحن", cost_price: 10, sell_price: 25, quantity: 5 });
  const r = checkout(shop, {
    items: [{ product_id: p.id, quantity: 2, unit_price: 25 }], services: [{ plan: "tele_games", amount: 30, note: "ببجي" }, { plan: "side", amount: 7, note: "نقل صور" }],
    discount: 5, paid: 60, customer_name: "سامي", due_date: "2027-01-05",
  });
  assert.deepEqual([r.total, r.paid, r.owed, r.change], [82, 60, 22, 0]);
  assert.deepEqual([r.sale.total, r.sale.profit, r.sale.paid, r.sale.source], [45, 25, 45, "shop"]);
  assert.equal(stock(shop, p.id), 3);
  assert.deepEqual(r.services.map((s) => [s.amount, s.profit, s.balance]), [[30, 2.82, "telelink"], [7, 7, null]]);
  assert.deepEqual(listDebts(shop).map((d) => [d.source_type, d.remaining, d.due_date]), [["service", 7, "2027-01-05"], ["service", 15, "2027-01-05"]]);
  // إلغاء الخدمة: الدين بينشال والمدفوع بيرجع
  assert.equal(reverseService(shop, r.services[0].id).cash_back, 15);
  assert.equal(listCustomers(shop).find((c) => c.name === "سامي").debt, 7);
  payDebt(shop, { customer_name: "سامي", amount: 7 });
  assert.equal(listDebts(shop).length, 0);
  assert.equal(customerProfile(shop, "", "سامي").payments.length, 1);
  renameCustomer(shop, { name: "سامي", new_name: "سامي علي", new_phone: "970599111222" });
  assert.equal(customerProfile(shop, "970599111222").sales.length, 1);
});

test("الخصم تحت التكلفة بينرفض، والبيعة ما بتنحفظ مرتين", () => {
  const shop = newShop();
  const a = addProduct(shop, { name: "كفر", cost_price: 9, sell_price: 10, quantity: 5 });
  const b = addProduct(shop, { name: "تصفية", cost_price: 50, sell_price: 30, quantity: 5 });
  const sell = (more) => checkout(shop, { items: [{ product_id: a.id, quantity: 1, unit_price: 10 }], ...more });
  assert.throws(() => sell({ discount: 1.5 }), /تحت التكلفة بـ 0.5/);
  assert.throws(() => sell({ discount: 11 }), /أكبر من مجموع/);
  assert.throws(() => sell({ discount: -1 }), /رقم غلط/);
  assert.throws(() => sell({ paid: 2 }), /اسم الزبون/);
  assert.throws(() => sell({ items: [{ product_id: a.id, quantity: 9 }] }), /موجود منه 5/);
  assert.throws(() => checkout(shop, { items: [], services: [{ plan: "fawry", amount: 10 }], discount: 1 }), /مش على الخدمات/);
  assert.throws(() => checkout(shop, { items: [{ product_id: a.id, quantity: 1 }], services: [{ plan: "x", amount: 10 }] }), /غير معروفة/);
  assert.equal(stock(shop, a.id), 5, "الغلط ما بيغيّر إشي");
  assert.equal(all("SELECT 1 FROM sales WHERE shop_id = ?", shop).length, 0);
  checkout(shop, { items: [{ product_id: b.id, quantity: 1, unit_price: 30 }] });
  assert.throws(() => checkout(shop, { items: [{ product_id: b.id, quantity: 1, unit_price: 29 }] }), /تحت التكلفة/);
  assert.equal(sell({ discount: 1, key: "k1", paid: 20 }).change, 11);
  assert.throws(() => sell({ discount: 1, key: "k1" }), /من قبل/);
  assert.equal(stock(shop, a.id), 4);
});

test("الإرجاع: حصته من الخصم، من الدين أول، والباقي كاش", () => {
  const shop = newShop();
  const a = addProduct(shop, { name: "سماعة", cost_price: 20, sell_price: 60, quantity: 3 });
  const b = addProduct(shop, { name: "كيبل", cost_price: 5, sell_price: 20, quantity: 3 });
  const { sale } = checkout(shop, { items: [{ product_id: a.id, quantity: 2 }, { product_id: b.id, quantity: 1 }], discount: 14, paid: 100, customer_name: "ليلى" });
  assert.equal(sale.debt, 26);
  const line = sale.items.find((i) => i.product_id === a.id);
  assert.throws(() => returnSale(shop, sale.id, [{ item_id: line.id, quantity: 3 }]), /2 بس/);
  assert.deepEqual(returnSale(shop, sale.id, [{ item_id: line.id, quantity: 1 }]), { refund: 54, off_debt: 26, cash: 28, unknown: [] });
  const left = shopSale(shop, sale.id);
  assert.deepEqual([left.total, left.discount, left.total_cost, left.profit, left.paid, left.debt], [72, 8, 25, 47, 72, 0]);
  assert.equal(stock(shop, a.id), 2);
  assert.equal(returnSale(shop, sale.id, left.items.map((i) => ({ item_id: i.id, quantity: i.quantity }))).cash, 72);
  assert.equal(listShopSales(shop, { from: today, to: today }).length, 0);
  assert.deepEqual([stock(shop, a.id), stock(shop, b.id), listDebts(shop).length], [3, 3, 0]);
});

test("مخزون واحد: طلب الأونلاين بيحجز، والإلغاء بيرجّع، والتسليم ما بيخصم مرتين", () => {
  const shop = newShop();
  const p = addProduct(shop, { name: "سماعة بلوتوث", cost_price: 20, sell_price: 50, quantity: 2 });
  const order = (quantity) => createCustomerOrder(shop, { customer_phone: "970599000111", items: [{ product_id: p.id, quantity }] });
  const one1 = order(1);
  assert.equal(stock(shop, p.id), 1);
  assert.equal(heldProducts(shop).get(p.id), 1);
  assert.ok(allInShop(shop, one1));
  assert.throws(() => checkout(shop, { items: [{ product_id: p.id, quantity: 2 }] }), /موجود منه 1/);
  checkout(shop, { items: [{ product_id: p.id, quantity: 1 }] });
  assert.ok(allInShop(shop, getCustomerOrder(shop, one1.id)), "قطعته محجوزة حتى لو خلص الباقي");
  setCustomerOrderStatus(shop, one1.id, "arrived");
  assert.equal(stock(shop, p.id), 0);
  const { sale } = completeCustomerOrder(shop, one1.id);
  assert.deepEqual([stock(shop, p.id), sale.items.length, heldProducts(shop).size], [0, 1, 0]);
  returnSale(shop, sale.id, [{ item_id: sale.items[0].id, quantity: 1 }]);
  const two = order(1);
  assert.equal(stock(shop, p.id), 0);
  setCustomerOrderStatus(shop, two.id, "cancelled");
  assert.equal(stock(shop, p.id), 1);
  const moves = one("SELECT SUM(qty_delta) AS n FROM stock_movements WHERE product_id = ?", p.id).n;
  assert.equal(moves, 1, "سجل الحركة مطابق للكمية");
});

test("الصيانة: قطع من المخزون ومن مورد، تسليم بدين، تراجع، وإلغاء", () => {
  const shop = newShop();
  const screen = addProduct(shop, { name: "شاشة A10", cost_price: 60, sell_price: 100, quantity: 1 });
  const supplier = addSupplier(shop, { name: "مورد القطع" });
  assert.throws(() => repairs.saveRepair(shop, null, { device: "A10", issue: "شاشة" }), /اسم الزبون/);
  const r = repairs.saveRepair(shop, null, { customer_name: "أحمد", device: "سامسونج", model: "A10", issue: "شاشة مكسورة", labor: 40, deposit: 50 });
  assert.equal(r.price, 40);
  repairs.addPart(shop, r.id, { product_id: screen.id });
  assert.throws(() => repairs.addPart(shop, r.id, { product_id: screen.id }), /موجود منه 0/);
  let now = repairs.addPart(shop, r.id, { name: "فلاتة", unit_price: 20, unit_cost: 8, supplier_id: supplier.id });
  assert.deepEqual([now.price, now.part_cost, supplierDebt(shop, supplier.id), stock(shop, screen.id)], [160, 68, 8, 0]);
  now = repairs.removePart(shop, r.id, now.parts[1].id);
  assert.deepEqual([now.price, supplierDebt(shop, supplier.id)], [140, 0]);
  repairs.setRepairStage(shop, r.id, "ready");
  assert.equal(shopReport(shop, today, today).repairs, 80);
  const done = repairs.deliverRepair(shop, r.id, { discount: 10, paid: 30 });
  assert.deepEqual([done.repair.price, done.owed, done.repair.debt, done.repair.status], [130, 50, 50, "delivered"]);
  assert.equal(shopReport(shop, today, today).repairs, 70);
  assert.throws(() => returnSale(shop, done.repair.sale_id, [{ item_id: 1, quantity: 1 }]), /شاشة الصيانة/);
  assert.throws(() => repairs.addPart(shop, r.id, { name: "x", unit_price: 1 }), /ما بيتعدل/);
  assert.equal(repairs.undoDelivery(shop, r.id).price, 140);
  assert.deepEqual([listDebts(shop).length, all("SELECT 1 FROM sales WHERE shop_id = ?", shop).length], [0, 0]);
  const again = repairs.deliverRepair(shop, r.id, { labor: 50, paid: 150 });
  assert.deepEqual([again.change, again.owed], [50, 0]);
  const other = repairs.saveRepair(shop, null, { customer_name: "أحمد", device: "x", issue: "y", deposit: 20 });
  assert.equal(repairs.cancelRepair(shop, other.id).cash_back, 20);
  assert.deepEqual(repairs.listShopRepairs(shop).length, 0);
});

test("الموردين: فاتورة بخصم ودفعة، وإرجاع بيطلع من المخزون ومن الحساب", () => {
  const shop = newShop();
  const s = addSupplier(shop, { name: "مورد" });
  const bill = recordPurchase(shop, { supplier_id: s.id, items: [{ name: "لزقة", quantity: 10, unit_cost: 3, sell_price: 10, online: 0 }], paid: 10, discount: 2 });
  assert.equal(bill.debt_now, 18);
  const p = one("SELECT * FROM products WHERE shop_id = ?", shop);
  assert.deepEqual([p.quantity, p.online, p.cost_price], [10, 0, 3]);
  const [line] = supplierAccount(shop, s.id).entries.find((e) => e.kind === "purchase").lines;
  assert.equal(returnPurchase(shop, bill.invoice_id, { items: [{ line_id: line.id, quantity: 4 }] }).debt_now, 6);
  assert.equal(stock(shop, p.id), 6);
  assert.throws(() => returnPurchase(shop, bill.invoice_id, { items: [{ line_id: line.id, quantity: 7 }] }), /6 بس/);
});

test("فواتير المشتريات: رقم لحاله، بدون مورد، والمتبقي بعد الدفعة والخصم والمرتجع", () => {
  const shop = newShop();
  const s = addSupplier(shop, { name: "مورد القطع" });
  const p = addProduct(shop, { name: "شاشة", cost_price: 50, sell_price: 100, quantity: 1, supplier_id: s.id });
  const a = savePurchase(shop, { supplier: "مورد القطع", items: [{ product_id: p.id, quantity: 3, unit_cost: 60 }], paid: "30", discount: "10" });
  savePurchase(shop, { supplier: "", invoice_no: "77", items: [{ product_id: p.id, quantity: 1, unit_cost: 40 }], paid: "40" });
  assert.equal(one("SELECT supplier_id FROM products WHERE id = ?", p.id).supplier_id, s.id, "بدون مورد ما بيغيّر مورد المنتج");
  assert.equal(stock(shop, p.id), 5);
  const [loose, bill] = purchaseList(shop);
  assert.deepEqual([loose.supplier, loose.invoice_no, loose.left], ["بدون مورد", "77", 0]);
  assert.deepEqual([bill.invoice_no, bill.left], [`${today}-001`, 140]);
  assert.throws(() => payPurchase(shop, a.invoice_id, { amount: 141 }), /140 بس/);
  payPurchase(shop, a.invoice_id, { amount: 80 });
  returnPurchase(shop, a.invoice_id, { items: [{ line_id: purchaseDetails(shop, a.invoice_id).lines[0].id, quantity: 1 }] });
  assert.deepEqual([purchaseDetails(shop, a.invoice_id).left, supplierDebt(shop, s.id)], [0, 0]);
  assert.equal(purchaseList(shop).length, 2, "الدفعة على الفاتورة ما بتبان لحالها");
  assert.equal(purchaseList(shop, { q: "القطع" }).length, 1);
  assert.equal(purchaseList(shop, { to: "2000-01-01" }).length, 0);
});

test("جرد الخدمات والتقرير: المحل لحاله والأونلاين لحاله", () => {
  const shop = newShop();
  const p = addProduct(shop, { name: "بطارية", cost_price: 10, sell_price: 40, quantity: 5 });
  checkout(shop, { items: [{ product_id: p.id, quantity: 1 }], services: [{ plan: "mada", amount: 200 }, { plan: "side", amount: 5 }] });
  completeCustomerOrder(shop, createCustomerOrder(shop, { customer_phone: "970599000111", items: [{ product_id: p.id, quantity: 2 }] }).id);
  const r = shopReport(shop, today, today), net = onlineReport(shop, today, today);
  assert.deepEqual([r.top.length, r.top[0].quantity, net.top[0].quantity, r.parts_cost, listShopSales(shop, { from: today, to: today }).length], [1, 1, 2, 10, 1], "كل جهة ببيعها");
  assert.deepEqual([r.shop.profit, net.profit, r.services.profit, r.side, r.total, r.split.third], [30, 60, 1, 5, 36, 12]);
  addOnlineExpense(shop, { name: "إعلان", amount: "15.5" });
  addOnlineExpense(shop, { name: "أكياس", amount: 4, date: "2026-01-05" });
  assert.throws(() => addOnlineExpense(shop, { name: "", amount: 5 }), /عن شو/);
  assert.throws(() => addOnlineExpense(shop, { name: "إعلان", amount: "" }), /المبلغ/);
  const online = onlineReport(shop, today, today), { total } = shopReport(shop, today, today);
  assert.deepEqual([online.spent, online.mine, online.partner, online.expenses.length, total], [15.5, 30, 14.5, 1, 36], "نص بنص والمصاريف من الشريك، والمصروف القديم برّا الفترة، والمحل ما بيتأثر");
  removeOnlineExpense(shop, online.expenses[0].id);
  assert.equal(onlineReport(shop, today, today).partner, 30);
  addOnlineExpense(shop, { name: "إعلان", amount: 40.01 });
  assert.deepEqual([onlineReport(shop, today, today).mine, onlineReport(shop, today, today).partner], [30, -10.01], "المصاريف أكثر من حصته");
  removeOnlineExpense(shop, onlineReport(shop, today, today).expenses[0].id);
  assert.equal(storeReport(shop, today, today).sales.profit, 6000, "صفحة الأونلاين بدون بيع المحل");
  const mine = () => serviceCount(shop, today).balances.find((b) => b.balance === "palpay");
  assert.deepEqual([mine().sales, mine().profit, mine().last_closing], [200, 1, null]);
  saveServiceCount(shop, { date: "2026-01-01", balance: "palpay", opening: 900, closing: 800 });
  assert.equal(mine().last_closing, null, "إغلاق قديم ما بينفع افتتاحي");
  saveServiceCount(shop, { date: localDate("Asia/Hebron", new Date(Date.now() - 864e5)), balance: "palpay", opening: 500, closing: 450 });
  saveServiceCount(shop, { date: today, balance: "palpay", opening: 450, closing: 250 });
  saveServiceCount(shop, { date: today, balance: "palpay", opening: 450, closing: 249 });
  assert.deepEqual([mine().last_closing, mine().saved.closing], [450, 249]);
  assert.throws(() => saveServiceCount(shop, { date: "2999-01-01", balance: "palpay", opening: 1, closing: 1 }), /التاريخ/);
});

test("النقل من البرنامج القديم: الأرصدة والديون والصيانة، والمنتجات بالاختيار ومخفية", () => {
  const file = path.join(dir, "pos_store.sqlite");
  const old = new DatabaseSync(file);
  const T = 1734771600;
  old.exec(`
    CREATE TABLE suppliers (id, name, phone, address, created_at); CREATE TABLE products (id, name, barcode, category, supplier_id, sell_price, cost_price, qty);
    CREATE TABLE customers (id, name, phone, balance); CREATE TABLE debts (id, customer_id, customer_name, customer_phone, source_type, amount, due_date, note, created_at, is_settled);
    CREATE TABLE purchases (id, supplier_id, total, paid, discount); CREATE TABLE purchase_payments (id, purchase_id, supplier_id, amount, discount);
    CREATE TABLE purchase_returns (id, purchase_id, total);
    CREATE TABLE repairs (id, customer_id, customer_name, customer_phone, device, model, imei, issue, status, estimated_cost, paid_at_receive, created_at, transaction_status);
    CREATE TABLE repair_parts (id, repair_id, product_id, qty, unit_price);
    CREATE TABLE service_daily_inventory (id, date, provider, opening_balance_cents, closing_balance_cents, notes);
    CREATE TABLE missing_products_notes (id, item_name, requested_qty, customer_note, status);
    INSERT INTO suppliers VALUES ('s1','مورد','0599100100',NULL,${T});
    INSERT INTO products VALUES ('p1','شاشة A10','111','قطع صيانه','s1',15000,9000,4), ('p2','شاحن سريع 25W','222','اكسسوارات',NULL,3500,1500,10), ('p3','خلصان','333','x',NULL,1,1,0), ('p4','كفر iPhone 13','','اكسسوارات',NULL,2000,500,2);
    INSERT INTO customers VALUES ('c1','أبو أحمد','0599111222',99999), ('c2','بدون رقم',NULL,0);
    INSERT INTO debts VALUES ('d1','c1','أبو أحمد',NULL,'sale',5000,NULL,NULL,${T},0), ('d2','c2','بدون رقم',NULL,'service',2050,NULL,'كهربا',${T},0), ('d3',NULL,'مسدد',NULL,'sale',999,NULL,NULL,${T},1);
    INSERT INTO purchases VALUES ('P1','s1',90000,40000,1000); INSERT INTO purchase_payments VALUES ('x','P1','s1',40000,500), ('y',NULL,'s1',10000,0); INSERT INTO purchase_returns VALUES ('r','P1',3000);
    INSERT INTO repairs VALUES ('r1','c1','أبو أحمد','0599111222','سامسونج','A10',NULL,'شاشة','Fixing',5000,2000,${T},'normal'), ('r2',NULL,'زبون',NULL,'x',NULL,NULL,'y','Delivered',1,1,${T},'normal');
    INSERT INTO repair_parts VALUES ('rp','r1','p1',1,15000);
    INSERT INTO service_daily_inventory VALUES ('a',${T}000,'telelink',10000,8000,NULL), ('b',${T + 86400}000,'telelink',8000,7000,NULL);
    INSERT INTO missing_products_notes VALUES ('m','كيبل',3,'علي','open');`);
  old.close();
  const before = fs.readFileSync(file);
  const shop = newShop();
  const here = addProduct(shop, { name: "شاحن سريع 25W", cost_price: 14, sell_price: 39, quantity: 1 });
  addProduct(shop, { name: "كفر iPhone 14", cost_price: 5, sell_price: 20 });
  const stats = moveShop(shop, file, { dryRun: true });
  assert.equal(all("SELECT 1 FROM suppliers WHERE shop_id = ?", shop).length, 0, "التجربة ما بتكتب");
  assert.deepEqual(moveShop(shop, file), stats);
  assert.deepEqual(stats, { suppliers: 1, suppliers_debt: 355, customers: 2, debts: 2, debts_total: 70.5, repairs: 1, products: 3, products_empty: 1, wanted: 1, service_counts: 1 });
  assert.deepEqual(fs.readFileSync(file), before);
  assert.throws(() => moveShop(shop, file), /من قبل/);
  assert.equal(supplierDebt(shop, one("SELECT id FROM suppliers WHERE shop_id = ?", shop).id), 355);
  assert.equal(purchaseList(shop).length, 0, "الرصيد القديم مش فاتورة");
  const [r] = repairs.listShopRepairs(shop);
  assert.deepEqual([r.status, r.price, r.part_cost, r.deposit, r.parts.length], ["in_repair", 200, 90, 20, 1]);
  const list = moveList(shop), by = (name) => list.find((m) => m.name === name);
  assert.deepEqual([by("شاحن سريع 25W").like.id, by("شاحن سريع 25W").like.same, by("كفر iPhone 13").like], [here.id, true, null]);
  decideMove(shop, { add: [{ id: by("شاحن سريع 25W").id, product_id: here.id }, { id: by("شاشة A10").id }], skip: [by("كفر iPhone 13").id] });
  assert.deepEqual([getProduct(shop, here.id).quantity, getProduct(shop, here.id).sell_price, getProduct(shop, here.id).scan_code], [11, 39, "222"]);
  const screen = one("SELECT * FROM products WHERE shop_id = ? AND scan_code = '111'", shop);
  assert.deepEqual([screen.online, screen.quantity, screen.cost_price, screen.sell_price], [0, 4, 90, 150]);
  decideMove(shop, { add: [{ id: by("شاشة A10").id }] });
  assert.equal(stock(shop, screen.id), 4, "ما بينضاف مرتين");
  assert.equal(decideMove(shop, { restore: [by("كفر iPhone 13").id] }).waiting, 1);
  assert.throws(() => moveEmpty(newShop(), file), /أول/);
  assert.deepEqual(moveEmpty(shop, file, { dryRun: true }), { products: 1, below_zero: 0 });
  assert.equal(moveList(shop).length, 3, "التجربة ما بتكتب");
  moveEmpty(shop, file);
  const gone = moveList(shop).find((m) => m.name === "خلصان");
  assert.deepEqual([gone.state, gone.quantity], ["waiting", 0]);
  assert.throws(() => moveEmpty(shop, file), /من قبل/);
});

test("تبديل منتج المحل بمنتج المورد: كمية وحدة، والفواتير والطلبات والصيانة بيرجعوا عليه", () => {
  const shop = newShop();
  const mine = addProduct(shop, { name: "سماعة P9 المحل", cost_price: 20, sell_price: 45, quantity: 10, scan_code: "777", image_url: "/images/mine.jpg" });
  const site = addProduct(shop, { name: "سماعة رأس P9 أسود", cost_price: 18, sell_price: 50, quantity: 1 });
  const other = addProduct(shop, { name: "كفر سيليكون", cost_price: 2, sell_price: 10, quantity: 5 });
  run(`INSERT INTO store_items (product_id, shop_id, code, card_id, card_name, category, subcategory, options, choice, position, list_price, available)
       VALUES (?,?,'atoz-1','c1','سماعة رأس P9','سماعات','سماعات','[]','[]',0,50,1)`, site.id, shop);
  const sale = checkout(shop, { items: [{ product_id: mine.id, quantity: 2 }] }).sale;
  const order = createCustomerOrder(shop, { customer_phone: "970599000111", items: [{ product_id: mine.id, quantity: 1 }] });
  const repair = repairs.saveRepair(shop, null, { device: "سامسونج", issue: "سماعة", customer_name: "زبون" });
  repairs.addPart(shop, repair.id, { product_id: mine.id });
  assert.equal(stock(shop, mine.id), 6);

  assert.deepEqual(lookalikes(shop, { name: mine.name, except: mine.id }).map((p) => p.id), [site.id]);
  assert.deepEqual(lookalikes(shop, { q: "p9 أسود" }).map((p) => p.id), [site.id]);
  assert.equal(lookalikes(shop, { q: "777" })[0].id, mine.id);

  assert.throws(() => joinProducts(shop, mine.id, mine.id), /نفس/);
  assert.throws(() => joinProducts(shop, site.id, mine.id), /المورد/);
  assert.throws(() => joinProducts(newShop(), mine.id, site.id), /مش موجود/);
  const now = joinProducts(shop, mine.id, site.id);
  assert.deepEqual([now.quantity, now.sell_price, now.cost_price, now.scan_code, now.image_url], [7, 45, 18, "777", "/images/mine.jpg"]);
  assert.deepEqual([getProduct(shop, mine.id).active, stock(shop, mine.id)], [0, 0]);
  assert.throws(() => joinProducts(shop, mine.id, site.id), /مش موجود/);
  assert.deepEqual([heldProducts(shop).get(site.id), heldProducts(shop).has(mine.id)], [1, false]);

  returnSale(shop, sale.id, [{ item_id: sale.items[0].id, quantity: 2 }]);
  setCustomerOrderStatus(shop, order.id, "cancelled");
  repairs.cancelRepair(shop, repair.id);
  assert.equal(stock(shop, site.id), 11, "كله رجع على المنتج اللي ضل");
  assert.equal(one("SELECT SUM(qty_delta) AS n FROM stock_movements WHERE product_id = ?", site.id).n, 11);

  assert.equal(joinProducts(shop, other.id, site.id).sell_price, 10);
  assert.equal(stock(shop, site.id), 16);
});

test("سجل المشتريات القديم للعرض بس، ومنه ومن مواقع الموردين بيطلع سعر المنتج عند كل واحد", () => {
  const file = path.join(dir, "history.sqlite"), old = new DatabaseSync(file);
  old.exec(`CREATE TABLE suppliers (id, name); INSERT INTO suppliers VALUES ('s','مورد نابلس'), ('t','مورد رام الله');
    CREATE TABLE products (id, name, barcode, category, supplier_id, sell_price, cost_price, qty);
    INSERT INTO products VALUES ('p','جفر سداسي','55','كفرات','s',2000,500,3), ('q','شاشة A12',NULL,NULL,NULL,1,1,0);
    CREATE TABLE purchases (id, supplier_id, invoice_number, total, paid, discount, created_at);
    INSERT INTO purchases VALUES ('b1','s',NULL,1000,400,100,1772400000), ('b2','s',NULL,1200,0,0,1782400000), ('b3','t',NULL,350,0,0,1782500000), ('b4',NULL,'9',700,700,0,1782600000);
    CREATE TABLE purchase_items (id, purchase_id, product_id, qty, unit_cost, line_total);
    INSERT INTO purchase_items VALUES ('i1','b1','p',2,500,1000), ('i2','b2','p',2,600,1200), ('i3','b3','p',1,350,350), ('i4','b4','q',1,700,700);
    CREATE TABLE purchase_returns (id, purchase_id, supplier_id, total); INSERT INTO purchase_returns VALUES ('r','b1','s',500);
    CREATE TABLE purchase_return_items (id, purchase_item_id, qty); INSERT INTO purchase_return_items VALUES ('ri','i1',1);
    CREATE TABLE purchase_payments (id, purchase_id, supplier_id, amount, description, payment_date, discount); INSERT INTO purchase_payments VALUES ('pp',NULL,'s',300,'كاش',1782700000,0);`);
  old.close();
  const shop = newShop();
  assert.throws(() => moveHistory(shop, file), /أول/);
  moveShop(shop, file);
  const before = all("SELECT * FROM supplier_ledger WHERE shop_id = ?", shop);
  assert.deepEqual(moveHistory(shop, file, { dryRun: true }), { purchases: 4, items: 4, purchases_total: 32.5, payments: 1, payments_total: 3 });
  assert.equal(oldPurchases(shop).length, 0, "التجربة ما بتكتب");
  moveHistory(shop, file);
  assert.throws(() => moveHistory(shop, file), /من قبل/);
  assert.deepEqual(all("SELECT * FROM supplier_ledger WHERE shop_id = ?", shop), before, "حساب المورد ما بيتغير");
  const list = oldPurchases(shop);
  assert.deepEqual(list.map((b) => [b.kind, b.supplier, b.amount]), [["payment", "مورد نابلس", 3], ["purchase", "بدون مورد", 7], ["purchase", "مورد رام الله", 3.5], ["purchase", "مورد نابلس", 12], ["purchase", "مورد نابلس", 10]]);
  assert.deepEqual([list[4].paid, list[4].discount, list[4].returned, list[4].lines[0].returned], [4, 1, 5, 1]);

  const site = addProduct(shop, { name: "كفر سداسي شفاف", cost_price: 4, sell_price: 15 }), atoz = addSupplier(shop, { name: "A to Z" });
  run(`INSERT INTO store_items (product_id, shop_id, code, card_id, card_name, category, subcategory, options, choice, position, list_price, available)
       VALUES (?,?,'atoz-9','c9','كفر سداسي شفاف','كفرات','كفرات','[]','[]',0,15,1)`, site.id, shop);
  run("INSERT INTO supplier_prices (shop_id, product_id, supplier_id, unit_cost, kind) VALUES (?,?,?,4,'quote')", shop, site.id, atoz.id);
  const brief = (o) => o.map((x) => [x.supplier, x.cost, x.same, !!x.bought]);
  assert.equal(offers(shop, { name: "جفر سداسي" }).length, 2, "الشبيه ما بيطلع بدون جواب");
  loadMatches(shop, [["جفر سداسي", "كفر سداسي شفاف", "like"]]);
  assert.deepEqual(brief(offers(shop, { name: "جفر سداسي" })), [["مورد رام الله", 3.5, true, true], ["مورد نابلس", 6, true, true], ["A to Z", 4, false, false]], "آخر سعر من كل مورد، والجفر هو الكفر");
  // بعد التبديل السجل القديم بيصير للمنتج اللي ضل
  decideMove(shop, { add: [{ id: moveList(shop).find((x) => x.name === "جفر سداسي").id, product_id: site.id }] });
  assert.deepEqual(brief(offers(shop, { product_id: site.id })), [["مورد رام الله", 3.5, true, true], ["A to Z", 4, true, false], ["مورد نابلس", 6, true, true]]);
  assert.deepEqual(offers(shop, { name: "" }), []);
});

test("مقارنة الموردين: نفس النوع بس، والجواب من الذكاء بينحفظ، واللي مش أكيد ما بيطلع", async () => {
  const shop = newShop(), atoz = addSupplier(shop, { name: "A to Z" });
  let n = 0;
  const site = (name, cost) => {
    const p = addProduct(shop, { name, cost_price: cost, sell_price: cost * 2 });
    run(`INSERT INTO store_items (product_id, shop_id, code, card_id, card_name, category, subcategory, options, choice, position, list_price, available)
         VALUES (?,?,?,?,?,'x','x','[]','[]',0,?,1)`, p.id, shop, "m" + ++n, "m" + n, name, cost * 2);
    run("INSERT INTO supplier_prices (shop_id, product_id, supplier_id, unit_cost, kind) VALUES (?,?,?,?,'quote')", shop, p.id, atoz.id, cost);
  };
  site("شاحن TD-LTE T72 - Type-C", 5); site("شاحن TD-LTE T80 18W - Type-C", 16); site("سماعة الرأس P9 بلوتوث", 20); site("سماعة الرأس P9 Pro بلوتوث", 9);
  const bank = addProduct(shop, { name: "بوربانك PowerBank TD-LTE", cost_price: 50, sell_price: 70 }), head = addProduct(shop, { name: "Headset P9", cost_price: 30, sell_price: 50 });
  assert.deepEqual(offers(shop, { product_id: bank.id }), [], "شاحن مش بديل لبوربانك");
  assert.deepEqual(questionsOf(shop).map((q) => q.name), ["Headset P9"], "البوربانك ما بينسأل عنه مع الشواحن");
  assert.deepEqual(offers(shop, { product_id: head.id }), []);

  const realFetch = globalThis.fetch, asked = [];
  let answer = (c) => (c.name.includes("Pro") ? "no" : "same"), ok = true;
  globalThis.fetch = async (url, { body }) => {
    const items = JSON.parse(JSON.parse(body).contents[0].parts[0].text);
    asked.push(items);
    const out = items.flatMap((q) => q.candidates.map((c) => ({ item: q.item, candidate: c.candidate, answer: answer(c) })));
    return { ok, status: ok ? 200 : 429, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify([...out, { item: 99, candidate: 0, answer: "same" }]) }] } }] }) };
  };
  const before = { matchKey: config.matchKey, matchDaily: config.matchDaily };
  try {
    assert.equal(await judgeNew(shop), 0);
    assert.equal(asked.length, 0, "بدون مفتاح ما في سؤال");
    config.matchKey = "test";
    ok = false;
    await judgeNew(shop);
    assert.deepEqual(offers(shop, { product_id: head.id }), [], "الذكاء ما ردّ: ما بيطلع إشي");
    ok = true;
    assert.equal(await judgeNew(shop), 1);
    assert.ok(!JSON.stringify(asked).match(/cost|price|"30"/), "أسماء بس");
    assert.deepEqual(offers(shop, { product_id: head.id }).map((o) => [o.name, o.cost, o.same]), [["سماعة الرأس P9 بلوتوث", 20, true]]);
    assert.equal(cheapest(shop, [{ product_id: head.id, name: "Headset P9" }])[0].cost, 20);
    const count = asked.length;
    await judgeNew(shop); await judgeNow(shop, "headset  p9");
    assert.equal(asked.length, count, "الجواب محفوظ");

    run("UPDATE products SET name = 'سماعة راس P9 جديدة' WHERE id = ?", head.id);
    assert.deepEqual(offers(shop, { product_id: head.id }), [], "اسم جديد = سؤال جديد");
    answer = (c) => (c.name.includes("Pro") ? "like" : "maybe");
    await judgeNow(shop, "سماعة راس P9 جديدة");
    assert.deepEqual(offers(shop, { product_id: head.id }).map((o) => [o.cost, o.same]), [[9, false]], "جواب غريب ما بينحفظ");
    assert.equal(cheapest(shop, [{ product_id: 0, name: "سماعة راس P9 جديدة" }])[0], null, "الشبيه مش أرخص سعر لنفس المنتج");

    // لحاله بالليل، مرة وحدة، حتى لو المجدول تبع الرسائل مسكّر
    run("UPDATE products SET name = 'سماعة راس P9 ليل' WHERE id = ?", head.id);
    const askedFor = () => asked.flat().filter((q) => q.name === "سماعة راس P9 ليل").length;
    await matchNew(new Date("2026-12-25T10:00:00Z"));
    assert.equal(askedFor(), 0, "بالنهار ما بيشتغل");
    await matchNew(new Date("2026-12-26T01:30:00Z"));
    assert.equal(askedFor(), 1);
    await matchNew(new Date("2026-12-26T01:31:00Z"));
    assert.equal(askedFor(), 1);
    const spent = asked.length;
    await matchNew(new Date("2026-12-27T01:30:00Z"));
    assert.equal(asked.length, spent, "ليلة بدون إشي جديد: ولا طلب");
    answer = () => undefined;
    run("UPDATE products SET name = 'سماعة راس P9 ناقص' WHERE id = ?", head.id);
    await matchNew(new Date("2026-12-28T01:30:00Z"));
    assert.equal(asked.length, spent + 1);
    await matchNew(new Date("2026-12-29T01:30:00Z"));
    assert.equal(asked.length, spent + 1, "حتى لو الجواب ناقص ما بينعاد السؤال");
    run("UPDATE products SET name = 'سماعة راس P9 جديدة' WHERE id = ?", head.id);

    config.matchDaily = asked.length;
    const last = asked.length;
    await judgeNow(shop, "سماعة P9 سودا");
    assert.equal(asked.length, last, "الحد اليومي");
  } finally {
    globalThis.fetch = realFetch;
    Object.assign(config, before);
  }

  const pairs = [["سماعة راس P9 جديدة", "سماعة الرأس P9 بلوتوث", "same"], ["سماعة راس P9 جديدة", "مش موجود", "same"]];
  assert.deepEqual(loadMatches(shop, pairs, { dryRun: true }), { same: 1, like: 0, maybe: 0, no: 0, unknown: ["مش موجود"] });
  assert.equal(offers(shop, { product_id: head.id }).length, 1, "التجربة ما بتكتب");
  loadMatches(shop, pairs, { restNo: true });
  assert.deepEqual(offers(shop, { product_id: head.id }).map((o) => [o.cost, o.same]), [[20, true], [9, false]]);
  assert.deepEqual(questionsOf(shop), []);
});

test("زيّه عند المورد: صاحب المحل بيقرر، بدون دمج، والزباين بيشوفوا واحد بس حسب الكمية", () => {
  const shop = newShop(), atoz = addSupplier(shop, { name: "A to Z" }), ovi = addSupplier(shop, { name: "Ovi" });
  let n = 0;
  const site = (supplier, card, color, sell, extra = "[]") => {
    const p = addProduct(shop, { name: [card, color, ...JSON.parse(extra)].join(" - "), cost_price: 10, sell_price: sell, supplier_id: supplier.id });
    run(`INSERT INTO store_items (product_id, shop_id, code, card_id, card_name, category, subcategory, options, choice, position, list_price, available)
         VALUES (?,?,?,?,?,'x','x',?,?,?,?,1)`, p.id, shop, `t${shop}-${++n}`, "card-" + card, card, extra === "[]" ? '["اللون"]' : '["اللون","السعة"]', JSON.stringify([color, ...JSON.parse(extra)]), n, sell);
    run("INSERT INTO supplier_prices (shop_id, product_id, supplier_id, unit_cost, kind) VALUES (?,?,?,10,'quote')", shop, p.id, supplier.id);
    return p.id;
  };
  const black = site(atoz, "سماعة الرأس P9 بلوتوث", "أسود", 40), blue = site(atoz, "سماعة الرأس P9 بلوتوث", "أزرق", 40), other = site(ovi, "سماعة راس P9", "أسود", 35);
  const big = site(atoz, "ذاكرة Adata", "أسود", 50, '["128 جيجا"]'), small = site(atoz, "ذاكرة Adata", "أسود", 30, '["64 جيجا"]');
  const mine = addProduct(shop, { name: "Headset P9", cost_price: 12, sell_price: 45, quantity: 1 }).id, card = addProduct(shop, { name: "ذاكره 128", cost_price: 12, sell_price: 45, quantity: 0 }).id;
  loadMatches(shop, [["Headset P9", "سماعة الرأس P9 بلوتوث", "same"], ["Headset P9", "سماعة راس P9", "maybe"], ["ذاكره 128", "ذاكرة Adata - 128 جيجا", "maybe"]]);
  const seen = () => readCatalog(shop).flatMap((c) => c.items.map((i) => i.id)), code = (id) => one("SELECT code FROM store_items WHERE product_id = ?", id)?.code ?? "p" + id;
  const everything = [black, blue, other, big, small, mine, card].map(code).sort();
  const pairs = twinsOf(shop), p9 = pairs.find((t) => t.site.supplier === "A to Z" && t.product_id === mine), o9 = pairs.find((t) => t.site.supplier === "Ovi"), mem = pairs.find((t) => t.product_id === card);
  assert.deepEqual(pairs.length, 3);
  assert.deepEqual([p9.sure, p9.same, p9.site.ids.sort(), o9.sure, mem.site.ids, mem.model, mem.mine.quantity], [true, null, [black, blue].sort(), false, [big], "128 جيجا", 0], "حتى الخالص من المحل");
  assert.deepEqual(seen().sort(), everything, "قبل الجواب ما بيتغير إشي على الزباين");
  assert.equal(offers(shop, { product_id: mine }).some((o) => o.supplier === "Ovi"), false, "ممكن = مش سعر أكيد");

  const say = (t, same) => recorded(shop, { title: "جواب" }, () => answerTwin(shop, { product_id: t.product_id, card: t.card, model: t.model, same })).id;
  const before = all("SELECT * FROM products WHERE shop_id = ? ORDER BY id", shop);
  say(p9, true); say(o9, true); const last = say(mem, true);
  assert.deepEqual(all("SELECT * FROM products WHERE shop_id = ? ORDER BY id", shop), before, "ما في إشي اندمج ولا تغيّر");
  assert.deepEqual(seen().sort(), [mine, big, small].map(code).sort(), "تبع المحل موجود فهو الظاهر، والخالص بيبين تبع المورد");
  assert.ok(offers(shop, { product_id: mine }).some((o) => o.supplier === "Ovi" && o.same), "جوابه بيدخل بمقارنة الأسعار");
  assert.deepEqual([twinsOf(shop).find((t) => t.product_id === mine && t.card === p9.card).site.hidden, twinsOf(shop).find((t) => t.product_id === card).mine.hidden], [true, true]);

  // اللي بسلة الزبون من قبل ما يتبدل بضل بينطلب، وبينحسب بتكلفته هو
  const web = { id: shop, areas: [] }, order = (id, price) => placeWebOrder(web, { key: crypto.randomUUID(), name: "سامي", phone: "0599111222", address: "عصيرة", items: [{ id: code(id), qty: 1 }], total: price });
  assert.ok(order(black, 4000).id);
  assert.equal(stock(shop, mine), 1);
  const mineOrder = order(mine, 4500);
  if (stock(shop, mine) === 1) run("UPDATE products SET quantity = 0 WHERE id = ?", mine);
  assert.deepEqual(seen().sort(), [other, big, small].map(code).sort(), "خلص من المحل: مورد واحد، المتوفر والأرخص");
  run("UPDATE store_items SET available = 0 WHERE product_id = ?", other);
  assert.deepEqual(seen().sort(), [black, blue, big, small].map(code).sort());
  assert.equal(getCustomerOrder(shop, mineOrder.id).items[0].product_id, mine, "الطلب بضل على اللي انطلب");

  undo(shop, last);
  assert.ok(seen().includes(code(card)), "التراجع بيرجّع الاثنين");
  say(mem, false);
  assert.equal(twinsOf(shop).some((t) => t.product_id === card), false, "مش نفسه ما بينسأل عنه كمان مرة");
  assert.ok(seen().includes(code(card)));
  run("UPDATE products SET name = 'سماعة P9 سودا' WHERE id = ?", mine);
  assert.equal(twinsOf(shop).filter((t) => t.product_id === mine && t.same).length, 2, "الجواب بضل بعد تغيير الاسم");
  run("UPDATE products SET quantity = 3, online = 0 WHERE id = ?", mine);
  assert.ok(!seen().includes(code(mine)) && seen().includes(code(black)), "تبع المحل مخفي: تبع المورد بضل ظاهر");
  say(p9, null);
  assert.equal(twinsOf(shop).filter((t) => t.product_id === mine && t.same).length, 1);
  assert.throws(() => answerTwin(shop, { product_id: black, card: p9.card, model: "", same: true }), /مش موجود/);
  assert.throws(() => answerTwin(shop, { product_id: mine, card: "مش موجود", model: "", same: true }), /المورد/);
});

test("سعر نفس المنتج: سعر المحل لحد ما تخلص القطعة المكلّفة، وبعدها سعر المورد، واللي انكتب بيمشي", () => {
  const shop = newShop(), atoz = addSupplier(shop, { name: "A to Z" });
  let n = 0;
  const site = (card, color, sell, cost) => {
    const p = addProduct(shop, { name: `${card} ${color}`.trim(), cost_price: cost, sell_price: sell, supplier_id: atoz.id });
    run(`INSERT INTO store_items (product_id, shop_id, code, card_id, card_name, category, subcategory, options, choice, position, list_price, available)
         VALUES (?,?,?,?,?,'x','x',?,?,?,?,1)`, p.id, shop, `t${shop}-${++n}`, "c-" + card, card, color ? '["اللون"]' : "[]", JSON.stringify(color ? [color] : []), n, sell);
    return p.id;
  };
  const pad = site("يد تحكم W11", "", 10, 5), red = site("سماعة P9", "أحمر", 40, 20);
  const code = (id) => one("SELECT code FROM store_items WHERE product_id = ?", id)?.code ?? "p" + id;
  site("سماعة P9", "أزرق", 40, 20);
  const own = addProduct(shop, { name: "Game Controller w11", cost_price: 7, sell_price: 15, quantity: 1, online: 0 }).id;
  const head = addProduct(shop, { name: "Headset P9", cost_price: 25, sell_price: 45, quantity: 1, online: 0 }).id;
  answerTwin(shop, { product_id: own, card: "c-يد تحكم W11", model: "", same: true });
  answerTwin(shop, { product_id: head, card: "c-سماعة P9", model: "", same: true });
  const shown = () => Object.fromEntries(readCatalog(shop).flatMap((c) => c.items).map((x) => [x.id, x.price / 100]));
  const why = (id) => { const { mine } = twinsOf(shop).find((t) => t.product_id === id); return [mine.online_price, mine.price_why]; };
  const order = (id, qty, price) => getCustomerOrder(shop, placeWebOrder({ id: shop, areas: [] }, { key: crypto.randomUUID(), name: "سامي", phone: "0599111222", address: "عصيرة", items: [{ id: code(id), qty }], total: price * qty * 100 }).id);

  // مخفي بالمحل: منتج المورد بينعرض بسعر المحل، وكل الطلب بسعر واحد
  assert.deepEqual([shown()[code(pad)], why(own)], [15, [15, "shop"]]);
  assert.throws(() => order(pad, 1, 10), /سعر/);
  const two = order(pad, 2, 15);
  assert.deepEqual(two.items.map((i) => [i.product_id, i.quantity, i.unit_price]), [[own, 1, 15], [pad, 1, 15]]);
  assert.deepEqual([shown()[code(pad)], why(own)], [10, [10, "supplier"]], "خلصت القطعة");
  setCustomerOrderStatus(shop, two.id, "cancelled");
  assert.equal(shown()[code(pad)], 15, "رجعت القطعة");
  // معروض من المحل
  run("UPDATE products SET online = 1 WHERE id = ?", own);
  assert.deepEqual([shown()[code(own)], shown()[code(pad)]], [15, undefined]);
  assert.equal(order(own, 1, 15).items[0].unit_price, 15);
  // بضاعة جديدة مش أغلى من المورد
  recordPurchase(shop, { supplier_id: atoz.id, items: [{ product_id: own, quantity: 3, unit_cost: 5 }] });
  assert.deepEqual([shown()[code(own)], why(own)], [10, [10, "supplier"]]);
  assert.equal(getProduct(shop, own).sell_price, 15, "سعر الكاشير ما بيتغير");
  // اللي انكتب للموقع أقوى، حتى لو نفس سعر المورد، والرجوع عنه بيرجّع الحساب لحاله
  run("UPDATE products SET cost_price = 7 WHERE id = ?", own);
  setOnlinePrice(shop, own, 10);
  assert.deepEqual([shown()[code(own)], why(own)], [10, [10, "typed"]]);
  setOnlinePrice(shop, own, 12);
  assert.equal(shown()[code(own)], 12);
  setOnlinePrice(shop, own, null);
  assert.deepEqual([shown()[code(own)], getProduct(shop, pad).sell_price], [15, 10]);

  // المورد عنده كم لون: المخفي ما بينأخذ لحاله، فالسعر سعر المورد. ولما ينعرض بيبين بسعره
  assert.deepEqual([shown()[code(red)], why(head)], [40, [40, "colors"]]);
  run("UPDATE products SET online = 1 WHERE id = ?", head);
  assert.deepEqual([shown()[code(head)], why(head)], [45, [45, "shop"]]);

  // كذا منتج بالمحل: سعر اللي الطلب رح ياخده
  run("UPDATE products SET online = 0 WHERE id = ?", own);
  const cheap = addProduct(shop, { name: "W11 ثاني", cost_price: 4, sell_price: 20, quantity: 9, online: 0 }).id;
  answerTwin(shop, { product_id: cheap, card: "c-يد تحكم W11", model: "", same: true });
  assert.equal(shown()[code(pad)], 10);
  run("UPDATE products SET quantity = 1 WHERE id = ?", cheap);
  assert.deepEqual([stock(shop, own), shown()[code(pad)]], [3, 15]);
});

test("نفس المنتج بالمحل وعند المورد: الطلب بياخد قطعة المحل أول، والناقص من المورد", () => {
  const shop = newShop(), atoz = addSupplier(shop, { name: "A to Z" }), trader = addSupplier(shop, { name: "مورد نابلس" });
  let n = 0;
  const site = (card, color, sell, cost) => {
    const p = addProduct(shop, { name: `${card} ${color}`.trim(), cost_price: cost, sell_price: sell, supplier_id: atoz.id });
    run(`INSERT INTO store_items (product_id, shop_id, code, card_id, card_name, category, subcategory, options, choice, position, list_price, available)
         VALUES (?,?,?,?,?,'x','x',?,?,?,?,1)`, p.id, shop, `s${shop}-${++n}`, "c-" + card, card, color ? '["اللون"]' : "[]", JSON.stringify(color ? [color] : []), n, sell);
    return p.id;
  };
  const pad = site("يد تحكم W11", "", 10, 5), red = site("سماعة P9", "أحمر", 40, 20);
  site("سماعة P9", "أزرق", 40, 20);
  const own = addProduct(shop, { name: "Game Controller w11", cost_price: 7, sell_price: 15, quantity: 1, supplier_id: trader.id, online: 0 }).id;
  const head = addProduct(shop, { name: "Headset P9", cost_price: 12, sell_price: 45, quantity: 1 }).id;
  const web = { id: shop, areas: [] }, code = (id) => one("SELECT code FROM store_items WHERE product_id = ?", id)?.code ?? "p" + id;
  const order = (id, qty, price) => getCustomerOrder(shop, placeWebOrder(web, { key: crypto.randomUUID(), name: "سامي", phone: "0599111222", address: "عصيرة", items: [{ id: code(id), qty }], total: price * qty * 100 }).id);
  const lines = (o) => o.items.map((i) => [i.product_id, i.quantity, i.shop, i.unit_price]);

  const before = order(pad, 1, 10);
  assert.deepEqual(lines(before), [[pad, 1, 0, 10]], "قبل الجواب ما في توأم");
  setCustomerOrderStatus(shop, before.id, "cancelled");
  answerTwin(shop, { product_id: own, card: "c-يد تحكم W11", model: "", same: true });
  answerTwin(shop, { product_id: head, card: "c-سماعة P9", model: "", same: true });
  setOnlinePrice(shop, own, 10); // السعر اللي بينحسب لحاله إله فحصه فوق

  // المخفي بالمحل: الزبون بيشوف تبع المورد، والقطعة من المحل
  const one1 = order(pad, 1, 10);
  assert.deepEqual([lines(one1), stock(shop, own), allInShop(shop, one1)], [[[own, 1, 1, 10]], 0, true]);
  assert.deepEqual(asOrdered(one1.items), [{ name: "يد تحكم W11", quantity: 1, unit_price: 10 }], "الزبون بيشوف اللي طلبه");
  assert.deepEqual(withSuppliers(shop, [one1])[0].items.map((i) => [i.own, i.supplier, i.shop_name]), [[true, null, "Game Controller w11"]], "مش المورد اللي اشتريناها منه");
  const none = order(pad, 1, 10);
  assert.deepEqual([lines(none), allInShop(shop, none)], [[[pad, 1, 0, 10]], false], "خلصت من المحل: من المورد");
  setCustomerOrderStatus(shop, one1.id, "cancelled");
  assert.equal(stock(shop, own), 1, "الإلغاء بيرجّع قطعة المحل");

  // أكثر من الموجود: سطرين، وسطر واحد للزبون، والربح من تكلفة كل قطعة
  const many = order(pad, 3, 10);
  assert.deepEqual([lines(many), many.total, allInShop(shop, many)], [[[own, 1, 1, 10], [pad, 2, 0, 10]], 30, false]);
  assert.deepEqual(asOrdered(many.items), [{ name: "يد تحكم W11", quantity: 3, unit_price: 10 }]);
  const { sale } = completeCustomerOrder(shop, many.id);
  assert.deepEqual([sale.profit, stock(shop, own), stock(shop, pad)], [30 - 7 - 5 - 5, 0, 0]);
  cancelOrder(shop, many.id);
  assert.deepEqual([stock(shop, own), stock(shop, pad)], [1, 0]);

  // الظاهر تبع المحل، والزبون بدو أكثر
  run("UPDATE products SET online = 1 WHERE id = ?", own);
  const shown = () => readCatalog(shop).flatMap((c) => c.items).filter((x) => [code(own), code(pad)].includes(x.id)).map((x) => [x.id, x.price]);
  assert.deepEqual(shown(), [[code(own), 1000]], "سعر الموقع واحد، سعر المورد");
  assert.equal(getProduct(shop, own).sell_price, 15, "سعر الكاشير ما بيتغير");
  run("UPDATE products SET cost_price = 30 WHERE id = ?", own);
  setCustomerOrderStatus(shop, order(own, 1, 10).id, "cancelled");
  run("UPDATE products SET cost_price = 7 WHERE id = ?", own);
  setOnlinePrice(shop, own, 12);
  assert.deepEqual([shown(), getProduct(shop, own).sell_price, getProduct(shop, pad).sell_price], [[[code(own), 1200]], 15, 12]);
  assert.throws(() => setOnlinePrice(shop, own, 0), /سعر/);
  assert.throws(() => setOnlinePrice(shop, red, 5), /نفسه/);
  assert.deepEqual(lines(order(own, 2, 12)), [[own, 1, 1, 12], [pad, 1, 0, 12]]);
  run("UPDATE store_items SET available = 0 WHERE product_id = ?", pad);
  assert.throws(() => order(own, 1, 12), /مش متوفرة/);
  run("UPDATE store_items SET available = 1 WHERE product_id = ?", pad);

  // كم لون عند المورد: ما بننقص لحالنا، وصاحب المحل بيختار
  assert.throws(() => order(head, 2, 40), /مش متوفرة/);
  const colour = order(red, 2, 40);
  assert.deepEqual([lines(colour), withNear(shop, colour).items[0].near], [[[red, 2, 0, 40]], { name: "Headset P9", quantity: 1 }]);
  const op = recorded(shop, { title: "قطعة من المحل لطلب" }, () => takeFromShop(shop, colour.id, 0));
  assert.deepEqual([lines(op.out), op.out.total, stock(shop, head), withNear(shop, op.out).items.some((i) => i.near)], [[[head, 1, 1, 40], [red, 1, 0, 40]], 80, 0, false]);
  assert.throws(() => takeFromShop(shop, colour.id, 1), /ما في منه/);
  undo(shop, op.id);
  assert.deepEqual([lines(getCustomerOrder(shop, colour.id)), stock(shop, head)], [[[red, 2, 0, 40]], 1]);
  setCustomerOrderStatus(shop, colour.id, "confirmed");
  assert.throws(() => takeFromShop(shop, colour.id, 0), /من قبل/);

  // نفس منتج المورد بسطرين: التسليم بيحسبهم سوا
  run("UPDATE products SET quantity = 1 WHERE id = ?", own);
  const two = getCustomerOrder(shop, placeWebOrder(web, { key: crypto.randomUUID(), name: "سامي", phone: "0599111222", address: "عصيرة", items: [{ id: code(own), qty: 2 }, { id: code(pad), qty: 1 }], total: 3600 }).id);
  assert.deepEqual(lines(two), [[own, 1, 1, 12], [pad, 1, 0, 12], [pad, 1, 0, 12]]);
  assert.equal(completeCustomerOrder(shop, two.id).sale.profit, 36 - 7 - 5 - 5);
});

test("حسابات الأونلاين: تكلفة كل قطعة على صاحبها مرة وحدة، والإلغاء والرجوع والتصحيح ما بيخربوا إشي", async () => {
  const shop = newShop(), atoz = addSupplier(shop, { name: "A to Z" });
  const pad = addProduct(shop, { name: "يد W11", cost_price: 5, sell_price: 10, supplier_id: atoz.id }).id;
  run(`INSERT INTO store_items (product_id, shop_id, code, card_id, card_name, category, subcategory, options, choice, position, list_price, available)
       VALUES (?,?,?,'pad','يد W11','x','x','[]','[]',1,10,1)`, pad, shop, "a" + shop);
  const own = addProduct(shop, { name: "Game Controller w11", cost_price: 7, sell_price: 15, quantity: 2, online: 0 }).id;
  answerTwin(shop, { product_id: own, card: "pad", model: "", same: true });
  setOnlinePrice(shop, own, 10);
  const order = (quantity) => createCustomerOrder(shop, { customer_phone: "0599111222", customer_name: "سامي", items: [{ product_id: pad, quantity }] }).id;
  const move = (id, status, why) => recorded(shop, { title: "حركة طلب" }, () => moveOrder(getShop(shop), id, status, undefined, why));
  const go = async (...a) => { const r = move(...a); await r.out; return r.id; };
  const owed = () => onlineAccounts(shop).map((a) => a.balance);

  const first = order(3);
  assert.deepEqual(owed(), [0, 0], "الجديد لسا ما انطلب");
  await go(first, "confirmed");
  assert.deepEqual(owed(), [14, 5], "قطعتين من المحل وقطعة من A to Z");
  run("UPDATE products SET cost_price = 6 WHERE id = ?", pad);
  await go(first, "arrived"); await go(first, "shipped");
  assert.deepEqual(owed(), [14, 5], "مرة وحدة وبسعر يومها");
  await go(first, "pending");
  assert.deepEqual(owed(), [0, 0], "رجع جديد");
  await go(first, "confirmed");
  assert.deepEqual(owed(), [14, 6]);
  assert.deepEqual([supplierDebt(shop, atoz.id), stock(shop, own)], [0, 0], "دين المحل للمورد ما بيتغير");

  // تصحيح: بعد التسليم الربح بيمشي مع التكلفة الصحيحة
  const row = onlineAccount(shop, atoz.id).entries[0];
  editOnlineEntry(shop, row.id, { amount: 5.5 });
  await go(first, "completed");
  const profit = () => one("SELECT profit FROM sales WHERE id = ?", getCustomerOrder(shop, first).sale_id).profit;
  assert.deepEqual([owed(), profit()], [[14, 5.5], 30 - 14 - 5.5]);
  editOnlineEntry(shop, row.id, { amount: 4 });
  assert.equal(profit(), 12);
  editOnlineEntry(shop, row.id, { off: true });
  assert.deepEqual([owed(), profit()], [[14, 0], 12], "برّا الحساب، والتكلفة بتضل بالربح");
  editOnlineEntry(shop, row.id, { off: false });
  addOnlineEntry(shop, atoz.id, { amount: 4 }); addOnlineEntry(shop, 0, { amount: 10 });
  assert.deepEqual(owed(), [4, 0]);
  assert.throws(() => removeOnlineEntry(shop, row.id), /من طلب/);
  assert.throws(() => addOnlineEntry(shop, atoz.id, { kind: "charge", amount: 3 }), /عن شو/);
  assert.throws(() => addOnlineEntry(shop, 999, { amount: 3 }), /الحساب/);

  // خصم من المورد: بينقص من اللي إله وبيدخل ربح الأونلاين وقسمته، وما بيلمس تقارير المحل
  const online = () => { const r = onlineReport(shop, today, today); return [r.discounts, r.profit, r.mine, r.partner]; };
  assert.deepEqual(online(), [0, 12, 6, 6]);
  const before = shopReport(shop, today, today), cut = recorded(shop, { title: "حساب أونلاين" }, () => addOnlineEntry(shop, atoz.id, { kind: "discount", amount: 3 })).id;
  assert.deepEqual([owed(), online(), profit()], [[4, -3], [3, 15, 7.5, 7.5], 12]);
  assert.deepEqual([shopReport(shop, today, today), supplierDebt(shop, atoz.id)], [before, 0]);
  undo(shop, cut);
  assert.deepEqual([owed(), online()], [[4, 0], [0, 12, 6, 6]]);
  assert.throws(() => addOnlineEntry(shop, 0, { kind: "discount", amount: 3 }), /المورد بس/);

  // رجع من الزبون وضل بالمحل: المورد بضل إله، والمحل أخذ قطعته الثالثة
  const back = await go(first, "cancelled", { goods: true });
  assert.deepEqual([owed(), stock(shop, own), stock(shop, pad)], [[-10 - 4, 0], 2, 1]);
  undo(shop, back);
  assert.deepEqual([owed(), stock(shop, own), stock(shop, pad), profit()], [[4, 0], 0, 0, 12], "التراجع بيرجّع الحسابات");
  await go(first, "cancelled", { goods: false });
  assert.deepEqual([owed(), stock(shop, own), stock(shop, pad)], [[-10, -4], 2, 0], "الدفعات بتضل محسوبة");

  // انلغى بعد ما وصل المحل
  run("UPDATE products SET quantity = 0 WHERE id = ?", own);
  const late = order(1), kept = order(1), old = order(1);
  for (const id of [late, kept]) { await go(id, "confirmed"); await go(id, "arrived"); }
  assert.deepEqual(owed(), [-10, 8]);
  await go(late, "cancelled");
  assert.deepEqual([owed(), stock(shop, pad)], [[-10, 2], 0]);
  await go(kept, "cancelled", { goods: true });
  assert.deepEqual([owed(), stock(shop, pad)], [[-16, 2], 1]);

  // دخلت المحل بعد الطلب: بتطلع من المحل، ومش من المورد. ومعها طلب قديم بدون shop
  run("UPDATE customer_orders SET items = json_remove(items, '$[0].shop') WHERE id = ?", old);
  await go(old, "shipped");
  assert.deepEqual([owed(), stock(shop, pad)], [[-10, 2], 0], "القطعة اللي المحل تحمّلها رجعت طلعت أونلاين، فرجع حسابه زي ما كان");
  await go(old, "completed");
  assert.deepEqual([owed(), stock(shop, pad)], [[-10, 2], 0]);
  await go(old, "cancelled", { trial: true });
  assert.deepEqual(owed(), [-16, 2]);
});

test("سجل البيع القديم: بيطلع بتقارير شهره بس، ونقله ما بيلمس المخزون والديون، وفواتيره بترجع", () => {
  const file = path.join(dir, "sales.sqlite"), old = new DatabaseSync(file);
  const T = Date.UTC(2026, 10, 30, 22) / 1000; // أول الشهر بتوقيت الخليل
  old.exec(`CREATE TABLE products (id, name, barcode, category, supplier_id, sell_price, cost_price, qty); INSERT INTO products VALUES ('p','كفر','1','x','s',2000,500,3);
    CREATE TABLE suppliers (id, name, phone, address, created_at); INSERT INTO suppliers VALUES ('s','مورد',NULL,NULL,1);
    CREATE TABLE customers (id, name, phone, balance); INSERT INTO customers VALUES ('c','سامر','0599333444',0);
    CREATE TABLE debts (id, customer_id, customer_name, customer_phone, source_type, amount, due_date, note, created_at, is_settled); INSERT INTO debts VALUES ('d','c','سامر',NULL,'sale',500,NULL,NULL,${T},0);
    CREATE TABLE sales (id, customer_id, total, discount, paid, payment_type, created_at, status);
    INSERT INTO sales VALUES ('a','c',3500,500,3000,'Cash',${T},'normal'), ('b',NULL,2000,0,2000,'Cash',${T - 1},'normal'), ('r',NULL,2000,0,2000,'Cash',${T},'reversed');
    CREATE TABLE sale_items (id, sale_id, product_id, qty, unit_price); INSERT INTO sale_items VALUES ('1','a','p',2,2000), ('2','b','p',1,2000), ('3','r','p',1,2000);
    CREATE TABLE service_transactions (id, provider, provider_label, amount_cents, profit_cents, customer_name, notes, created_at, status);
    INSERT INTO service_transactions VALUES ('v','platform','المنصة الإلكترونية - رصيد',5000,150,NULL,NULL,${T},'normal'), ('w','fawry','فوري',5000,150,NULL,NULL,${T},'reversed');
    CREATE TABLE side_revenue (id, description, amount, notes, operated_at, status); INSERT INTO side_revenue VALUES ('e','تصوير',300,NULL,${T},'normal');
    CREATE TABLE repairs (id, customer_id, customer_name, customer_phone, device, model, imei, issue, status, final_cost, discount, paid_at_receive, total_paid, created_at, updated_at, transaction_status);
    INSERT INTO repairs VALUES ('x','c',NULL,NULL,'آيفون','11',NULL,'شاشة','Delivered',10000,1000,0,9000,${T},${T},'normal'), ('y',NULL,'ز',NULL,'آيفون','11',NULL,'شاشة','Cancelled',10000,0,0,0,${T},${T},'normal');
    CREATE TABLE repair_parts (id, repair_id, product_id, qty, unit_price); INSERT INTO repair_parts VALUES ('q','x','p',1,2000);
    CREATE TABLE purchases (id, supplier_id, invoice_number, total, paid, discount, created_at); INSERT INTO purchases VALUES ('m','s',NULL,1000,900,100,${T}), ('n','s',NULL,1000,800,200,${T - 1});
    CREATE TABLE purchase_items (id, purchase_id, product_id, qty, unit_cost, line_total);`);
  old.close();
  const shop = newShop();
  assert.throws(() => moveSales(shop, file, { month: "2026-12" }), /أول/);
  moveShop(shop, file); moveHistory(shop, file);
  const kept = () => ["products", "customer_debts", "supplier_ledger", "stock_movements"].map((t) => all(`SELECT * FROM ${t}`));
  const before = kept(), report = (from = "2026-12-01", to = "2026-12-31") => shopReport(shop, from, to);
  assert.equal(report().supplier_discounts, 0, "خصم الشهر بينحسب بس لما ينتقل سجله");
  assert.throws(() => moveSales(shop, file, { month: "12" }), /الشهر/);
  const stats = moveSales(shop, file, { month: "2026-12", dryRun: true });
  assert.deepEqual(stats, { month: "2026-12", sales: 1, sales_total: 35, sales_profit: 25, services: 1, services_profit: 1.5, side: 1, side_profit: 3, repairs: 1, repairs_profit: 85 });
  assert.equal(report().shop.count, 0, "التجربة ما بتكتب");
  assert.deepEqual(moveSales(shop, file, { month: "2026-12" }), stats);
  assert.throws(() => moveSales(shop, file, { month: "2026-12" }), /من قبل/);
  assert.deepEqual(kept(), before, "ولا كمية ولا دين تغيّر");
  const r = report();
  assert.deepEqual([r.shop.total, r.repairs, r.side, r.supplier_discounts, r.total, r.parts_cost, r.repairs_open, r.top[0].name, r.top[0].quantity], [35, 85, 3, 1, 115.5, 15, 0, "كفر", 2]);
  assert.deepEqual([report("2026-11-01", "2026-11-30").total, onlineReport(shop, "2026-12-01", "2026-12-31").count], [0, 0]);
  const rows = listShopSales(shop, { from: "2026-12-01", to: "2026-12-01" }), sale = rows.find((x) => !x.repair_id), fix = rows.find((x) => x.repair_id);
  assert.equal(sale.customer_phone, "970599333444");
  assert.throws(() => repairs.undoDelivery(shop, fix.repair_id), /القديم/);
  const day = shopDay(shop, "2026-12-01");
  assert.deepEqual([day.count, day.revenue, day.before_discount, day.discount, day.net, day.cost, day.sales_profit, day.services_profit, day.side, day.repairs, day.supplier_discounts, day.profit],
    [4, 178, 40, 5, 35, 10, 25, 1.5, 3, 85, 1, 115.5]);
  assert.equal(day.rows.filter((x) => x.old).length, 4);
  assert.equal(one("SELECT COUNT(*) AS n FROM repairs WHERE shop_id = ? AND status IS NOT stage_sent", shop).n, 0, "البوت ما بيخبّر عن تصليح قديم");
  // قبل ما ينضاف المنتج عنا: الفاتورة بترجع، والكمية بتنحكى لصاحب المحل
  const debt = () => one("SELECT SUM(amount - paid) AS n FROM customer_debts WHERE shop_id = ?", shop).n;
  assert.equal(debt(), 5);
  assert.deepEqual(returnSale(shop, sale.id, [{ item_id: shopSale(shop, sale.id).items[0].id, quantity: 1 }]), { refund: 17.5, off_debt: 5, cash: 12.5, unknown: ["كفر"] });
  assert.ok(!debt(), "الدين اللي انتقل لحاله نزل مع فاتورته");
  decideMove(shop, { add: [{ id: moveList(shop)[0].id }] });
  const product = moveList(shop)[0].product_id, had = getProduct(shop, product).quantity;
  assert.deepEqual(returnSale(shop, sale.id, "all"), { refund: 17.5, off_debt: 0, cash: 17.5, unknown: [] });
  assert.equal(getProduct(shop, product).quantity, had + 1);
  reverseService(shop, one("SELECT id FROM service_transactions WHERE shop_id = ? AND old_id = 'v'", shop).id);
  const left = shopDay(shop, "2026-12-01");
  assert.deepEqual([left.count, left.net, left.services_profit, left.profit], [2, 0, 0, 89]);
});

test("النواقص: اللي خلص بيدخل لحاله، واللي انشال ما بيرجع إلا إذا رجعت بضاعته", () => {
  const shop = newShop(), list = () => wantedList(shop), names = () => list().items.map((w) => w.name).sort();
  const cover = addProduct(shop, { name: "كفر أسود", cost_price: 5, sell_price: 20, quantity: 1 }), cable = addProduct(shop, { name: "كيبل", cost_price: 5, sell_price: 20, quantity: 5 });
  const old = addProduct(shop, { name: "موديل قديم", cost_price: 5, sell_price: 20, quantity: 0 }), site = addProduct(shop, { name: "أسود كفر", cost_price: 4, sell_price: 20, quantity: 0 });
  const trader = addSupplier(shop, { name: "مورد الموقع" });
  run(`INSERT INTO store_items (product_id, shop_id, code, card_id, card_name, category, subcategory, options, choice, position, list_price, available) VALUES (?,?,'w-1','w','أسود كفر','x','x','[]','[]',0,15,1)`, site.id, shop);
  run("INSERT INTO supplier_prices (shop_id, product_id, supplier_id, unit_cost, kind) VALUES (?,?,?,4,'quote')", shop, site.id, trader.id);
  assert.deepEqual([names(), list().empty.map((p) => p.id), wantedCount(shop)], [[], [old.id], 0], "بضاعة الموقع مش نواقص، والقديم بيستنى قرار");
  const sell = (id, quantity = 1) => checkout(shop, { items: [{ product_id: id, quantity }], paid: 20 * quantity }).sale;
  const sale = sell(cover.id);
  let [w] = list().items;
  assert.deepEqual([w.product_id, w.auto, w.left, w.best.supplier, w.best.cost, wantedCount(shop)], [cover.id, 1, 0, "مورد الموقع", 4, 1]);
  returnSale(shop, sale.id, "all");
  assert.deepEqual(names(), [], "رجعت القطعة");
  // انشال: ما بيرجع لحاله ولا بيبان بالقديم
  sell(cover.id);
  removeWanted(shop, list().items[0].id);
  assert.deepEqual([names(), list().empty.map((p) => p.id), wantedCount(shop)], [[], [old.id], 0]);
  savePurchase(shop, { supplier: "مورد", items: [{ product_id: cover.id, quantity: 1, unit_cost: 5 }], paid: 5 });
  assert.deepEqual(names(), []);
  sell(cover.id);
  assert.deepEqual(names(), ["كفر أسود"], "دخل بضاعة وخلصت كمان مرة");
  saveWanted(shop, { id: list().items[0].id, status: "ordered", quantity: 3 });
  assert.deepEqual([wantedCount(shop), list().items[0].quantity], [0, 3]);
  savePurchase(shop, { supplier: "مورد", items: [{ product_id: cover.id, quantity: 3, unit_cost: 5 }], paid: 15 });
  assert.deepEqual(names(), [], "وصل فطلع لحاله");
  // إضافة بالإيد: منتج ضايل منه شوي بيضل لحد ما يوصل المطلوب، وإشي مش من عنا
  saveWanted(shop, { product_id: cable.id, quantity: 4, note: "أبيض" });
  saveWanted(shop, { name: "ستاند سيارة" });
  assert.throws(() => saveWanted(shop, { name: "ستاند سيارة" }), /موجود/);
  assert.throws(() => saveWanted(shop, { product_id: cable.id }), /موجود/);
  assert.throws(() => saveWanted(shop, { name: " " }), /اكتب/);
  assert.throws(() => saveWanted(shop, { name: "x", quantity: 1.5 }), /الكمية/);
  sell(cable.id);
  assert.deepEqual(names(), ["ستاند سيارة", "كيبل"]);
  savePurchase(shop, { supplier: "مورد", items: [{ product_id: cable.id, quantity: 5, unit_cost: 5 }], paid: 25 });
  assert.deepEqual(names(), ["ستاند سيارة"]);
  removeWanted(shop, list().items[0].id);
  // القديم: ما بلزم، وبعدين غيّر رأيه
  skipWanted(shop, { ids: [old.id, cable.id] });
  assert.deepEqual([names(), list().empty], [[], []]);
  saveWanted(shop, { product_id: old.id });
  assert.deepEqual(names(), ["موديل قديم"]);
});

test("النواقص: طلب أونلاين من مستودع المورد ما بيدخلها", () => {
  const shop = newShop(), p = addProduct(shop, { name: "سماعة", cost_price: 5, sell_price: 20, quantity: 0 });
  run(`INSERT INTO store_items (product_id, shop_id, code, card_id, card_name, category, subcategory, options, choice, position, list_price, available) VALUES (?,?,'o-1','o','سماعة','x','x','[]','[]',0,20,1)`, p.id, shop);
  wantedCount(shop);
  const order = createCustomerOrder(shop, { customer_name: "ز", customer_phone: "970599000001", address: "نابلس", items: [{ product_id: p.id, quantity: 1 }] });
  completeCustomerOrder(shop, order.id);
  assert.equal(wantedCount(shop), 0);
});

test("أصناف تحت منتج المحل: كمية وسعر لكل صنف، والزبون بيشوف منتج واحد", () => {
  const shop = newShop(), at = (id) => getProduct(shop, id);
  const glass = addProduct(shop, { name: "Glass لزقه", category: "لزقات", cost_price: 3, sell_price: 10, quantity: 20, image_url: "/api/images/g.webp", about: "شرح" });
  const card = () => readCatalog(shop).filter((c) => c.name === "Glass لزقه"), choices = () => card()[0].items.map((i) => [i.choice[0], i.price, i.available]);
  assert.deepEqual([card()[0].options, card()[0].items[0].choice], [[], []], "منتج بدون أصناف زي ما كان");

  addKinds(shop, glass.id, { from_stock: true, kinds: [{ name: "iPhone 15", quantity: 5 }, { name: " iPhone 15  برايفسي ", quantity: "3", sell_price: 20, cost_price: 6, scan_code: "555" }] });
  const [a, b] = all("SELECT * FROM products WHERE shop_id = ? AND parent_id = ? ORDER BY id", shop, glass.id);
  assert.deepEqual([a.name, a.quantity, a.sell_price, a.cost_price, a.category, a.image_url], ["Glass لزقه - iPhone 15", 5, 10, 3, "لزقات", "/api/images/g.webp"]);
  assert.deepEqual([b.kind, b.quantity, b.sell_price, b.scan_code, at(glass.id).quantity], ["iPhone 15 برايفسي", 3, 20, "555", 12]);
  addKinds(shop, a.id, { kinds: [{ name: "A15", quantity: 4 }] });
  assert.deepEqual([at(glass.id).quantity, one("SELECT parent_id FROM products WHERE shop_id = ? AND kind = 'A15'", shop).parent_id], [12, glass.id], "بضاعة جديدة ما بتنقص من الموجود، وصنف من صنف بيجي تحت المنتج نفسه");
  assert.deepEqual(card().length, 1);
  assert.deepEqual([card()[0].id, card()[0].options, card()[0].description], [`p${glass.id}`, ["الصنف"], "شرح"]);
  assert.deepEqual(choices(), [["عادي", 1000, true], ["iPhone 15", 1000, true], ["iPhone 15 برايفسي", 2000, true], ["A15", 1000, true]]);

  const before = all("SELECT id, quantity FROM products WHERE shop_id = ?", shop);
  for (const [kinds, from_stock, why] of [[[], false, /صنف واحد/], [[{ name: "" }], false, /اسم الصنف/], [[{ name: "a15" }], false, /موجود/], [[{ name: "عادي" }], false, /موجود/], [[{ name: "X", quantity: 1.5 }], false, /صحيح/], [[{ name: "X", quantity: 50 }], true, /12 بس/], [[{ name: "X" }, { name: "x" }], false, /موجود/]])
    assert.throws(() => addKinds(shop, glass.id, { kinds, from_stock }), why);
  assert.deepEqual(all("SELECT id, quantity FROM products WHERE shop_id = ?", shop), before, "الغلط ما بيترك نص شغل");

  const row = (id) => adminProducts(shop, "", { limit: -1 }).find((p) => p.id === id);
  assert.deepEqual([row(b.id).card, row(b.id).card_name, row(b.id).model, row(b.id).choices, row(glass.id).model], [`p${glass.id}`, "Glass لزقه", "iPhone 15 برايفسي", 4, "عادي"]);
  updateProduct(shop, glass.id, { name: "لزقة شاشة", category: "حماية" });
  updateProduct(shop, b.id, { name: "ما بيتغير من هون", kind: "iPhone 15 خصوصية", about: "شرح جديد" });
  assert.deepEqual([at(a.id).name, at(a.id).category, at(b.id).name, row(a.id).about], ["لزقة شاشة - iPhone 15", "حماية", "لزقة شاشة - iPhone 15 خصوصية", "شرح جديد"]);
  assert.throws(() => updateProduct(shop, b.id, { kind: "A15" }), /موجود/);

  recordSale(shop, { items: [{ product_id: b.id, quantity: 1 }] });
  assert.deepEqual([at(b.id).quantity, at(glass.id).quantity], [2, 12]);
  // الأصلي خلص وما إله اسم صنف: ما بيبين مع أصنافه، ولا عالنواقص لما قطعه تتوزع
  wantedList(shop);
  addKinds(shop, glass.id, { from_stock: true, kinds: [{ name: "S24", quantity: 12 }] });
  assert.equal(wantedList(shop).items.length + wantedList(shop).empty.length, 0);
  assert.deepEqual(readCatalog(shop)[0].items.map((i) => i.choice[0]), ["iPhone 15", "iPhone 15 خصوصية", "A15", "S24"]);
  updateProduct(shop, glass.id, { kind: "كل الأجهزة" });
  assert.equal(readCatalog(shop)[0].items.length, 5);

  const other = addProduct(shop, { name: "لزقه ثانية", quantity: 1 });
  assert.throws(() => joinProducts(shop, glass.id, other.id), /أصناف/);
  setOnline(shop, a.id, false, true);
  assert.equal(readCatalog(shop).some((c) => c.name === "لزقة شاشة"), false, "الإخفاء للمنتج كله");
  setOnline(shop, a.id, true, true);
  updateProduct(shop, glass.id, { active: 0 });
  assert.deepEqual([readCatalog(shop).find((c) => c.name === "لزقة شاشة").items.length, row(a.id).choices], [4, 4], "الأصناف بتضل لو انحذف الأصلي");
  deleteCard(shop, a.id);
  assert.deepEqual(readCatalog(shop).map((c) => c.name), ["لزقه ثانية"]);
});

test("صاحب المحل بيختار بإيده اللي زي منتجه عند المورد", () => {
  const shop = newShop(), atoz = addSupplier(shop, { name: "A to Z" });
  const site = (name, image, n) => {
    const p = addProduct(shop, { name, cost_price: 20, sell_price: 45, supplier_id: atoz.id, image_url: image });
    run(`INSERT INTO store_items (product_id, shop_id, code, card_id, card_name, category, subcategory, options, choice, position, list_price, available) VALUES (?,?,?,?,?,'x','x','[]','[]',?,45,1)`, p.id, shop, `f${shop}-${n}`, `find-${n}`, name, n);
  };
  site("ريموت عالمي للتلفزيون", "/api/images/tv.webp", 1);
  site("(ريموت | ماوس | كيبورد) C120", "/api/images/air.webp", 2);
  const mine = addProduct(shop, { name: "Air mouse", quantity: 1, image_url: "/api/images/air.webp" }).id;
  assert.deepEqual(findTwins(shop, mine).map((f) => [f.card, f.photo]), [["find-2", true], ["find-1", false]]);
  assert.deepEqual(findTwins(shop, mine, "تلفزيون").map((f) => f.card), ["find-1"]);
  answerTwin(shop, { product_id: mine, card: "find-2", model: "", same: true });
  assert.deepEqual(findTwins(shop, mine).map((f) => f.card), ["find-1"]);
  assert.deepEqual(questionsOf(shop).map((q) => q.candidates.map((c) => c.name)), [["(ريموت | ماوس | كيبورد) C120"]], "اسم إنجليزي وعربي لنفس شغلة الريموت بينسأل عنهم");
});

test("تصحيح حساب مورد: بيغيّر حسابه بس، وإله سبب وتراجع", () => {
  const shop = newShop(), s = addSupplier(shop, { name: "تاجر" });
  savePurchase(shop, { supplier: "تاجر", items: [{ name: "كيبل", quantity: 2, unit_cost: 50 }] });
  const rest = () => [{ ...shopReport(shop, today, today), suppliers_owed: 0 }, inventoryValue(shop)], before = rest();
  assert.equal(adjustSupplier(shop, s.id, { set: 350, note: "بضاعة ما انكتبت" }).debt_now, 350);
  assert.equal(adjustSupplier(shop, s.id, { by: -20.5, note: "انحسبت مرتين" }).debt_now, 329.5);
  assert.equal(adjustSupplier(shop, s.id, { set: -10, note: "إلنا عنده" }).debt_now, -10);
  assert.deepEqual(rest(), before, "لا ربح ولا مخزون");
  const account = supplierAccount(shop, s.id);
  assert.deepEqual(account.entries.map((e) => [e.kind, e.amount]), [["adjust", -339.5], ["adjust", -20.5], ["adjust", 250], ["purchase", 100]]);
  assert.equal(purchaseList(shop).length, 1, "التصحيح مش فاتورة");
  for (const bad of [{ set: 5 }, { set: "", note: "x" }, { note: "x" }, { by: 0, note: "x" }, { set: -10, note: "x" }, { set: 1, by: 1, note: "x" }, { by: "abc", note: "x" }]) assert.throws(() => adjustSupplier(shop, s.id, bad));
  removePayment(shop, account.entries[0].id);
  assert.equal(supplierDebt(shop, s.id), 329.5);
});

test("البيع لما الكمية المكتوبة صفر: بالكاشير بس ولما يكون شغال، والجرد بيصلّحه", () => {
  const shop = newShop(), p = addProduct(shop, { name: "لزقة", cost_price: 5, sell_price: 10, quantity: 1 }).id;
  const sell = (quantity) => checkout(shop, { items: [{ product_id: p, quantity }] });
  assert.throws(() => sell(2), /موجود منه 1/);
  updateShop(shop, { sell_short: 1 });
  const sold = sell(3).sale;
  assert.deepEqual([stock(shop, p), sold.profit], [-2, 15]);
  assert.equal(inventoryValue(shop).cost_value, 0, "الناقص ما بينقّص رأس المال");
  assert.throws(() => recordSale(shop, { items: [{ product_id: p, quantity: 1 }] }), /موجود منه/);
  assert.throws(() => createCustomerOrder(shop, { items: [{ product_id: p, quantity: 1 }], customer_phone: "0599000000" }), /موجود منه/);
  assert.equal(readCatalog(shop)[0].items[0].available, false);
  assert.equal(adjustStock(shop, p, 1).quantity, -1);
  // التراجع عن بيعة من اثنتين، والكمية لسا تحت الصفر
  const { id } = recorded(shop, { title: "بيع" }, () => sell(2));
  const second = recorded(shop, { title: "بيع" }, () => sell(1));
  updateShop(shop, { sell_short: 0 });
  undo(shop, id);
  assert.equal(stock(shop, p), -2);
  undo(shop, second.id);
  assert.equal(stock(shop, p), -1);
  updateProduct(shop, p, { quantity: 4 });
  assert.equal(stock(shop, p), 4);
  assert.throws(() => sell(5), /موجود منه 4/);

  // قطعة محجوزة لطلب أونلاين، والكاشير باع زيادة: الطلب بيتسلّم والناقص بضل ناقص
  updateShop(shop, { sell_short: 1 });
  updateProduct(shop, p, { quantity: 1 });
  const order = createCustomerOrder(shop, { items: [{ product_id: p, quantity: 1 }], customer_phone: "0599000000" });
  sell(2);
  assert.equal(stock(shop, p), -2);
  completeCustomerOrder(shop, order.id, {});
  assert.equal(stock(shop, p), -2);
});
