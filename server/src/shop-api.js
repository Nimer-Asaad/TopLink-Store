// طلبات شاشات المحل: ‎/api/pos/...‎ (بعد تسجيل دخول صاحب المحل)
import express from "express";
import { all, one } from "./db.js";
import { addWorker, decidePayment, listWorkers, removeWorker, waitingPayments } from "./business/bot-payments.js";
import { addDebt, customerProfile, listCustomers, payDebt, removeDebt, renameCustomer } from "./business/customers.js";
import { shopDay } from "./business/shop-day.js";
import { joinProducts } from "./business/inventory.js";
import { markOps, opsToSell, saveProviderReport, setSiteProfit } from "./business/provider-reports.js";
import { reverseService, serviceToDebt } from "./business/services.js";
import { judgeNow } from "./business/matches.js";
import { offers, oldPurchases } from "./business/offers.js";
import { addPartnerEntry, addShopExpense, namePartners, partnerAccount, partners, removePartnerEntry, removeShopExpense, shopExpenses } from "./business/partners.js";
import { decideMove, lookalikes, moveList } from "./business/shop-move.js";
import { addPart, cancelRepair, deliverRepair, listShopRepairs, removePart, repairDetails, saveRepair, setRepairStage, undoDelivery } from "./business/shop-repairs.js";
import { addOnlineExpense, onlineReport, removeOnlineExpense, saveServiceCount, serviceCount, shopReport } from "./business/shop-report.js";
import { addOnlineEntry, editOnlineEntry, onlineAccount, onlineAccounts, removeOnlineEntry } from "./business/online-accounts.js";
import { checkout, listShopSales, returnSale, shopSale } from "./business/shop-sales.js";
import { adjustSupplier, payPurchase, purchaseDetails, purchaseList, removePayment, returnPurchase, savePurchase, supplierAccount, supplierNamed } from "./business/shop-suppliers.js";
import { addSupplier, listSuppliers, recordSupplierPayment, updateSupplier } from "./business/suppliers.js";
import { removeWanted, saveWanted, skipWanted, wantedCount, wantedList } from "./business/wanted.js";
import { sendPaymentNews } from "./payment-news.js";
import { sendRepairsSoon } from "./repair-news.js";
import { localDate, localToWa } from "./util.js";
import { customerVoucher, ledgerVoucher, purchasePaper, swapVoucher } from "./business/vouchers.js";

export function shopRoutes(wrap) {
  const r = express.Router();
  const id = (req) => Number(req.params.id);
  const today = (req) => localDate(req.shop.timezone);
  const period = (req) => ({ from: req.query.from || today(req), to: req.query.to || today(req) });
  r.use((req, _res, next) => {
    for (const k of ["phone", "new_phone", "customer_phone"]) if (req.body?.[k]) req.body[k] = localToWa(req.body[k]);
    next();
  });
  // الأرقام محفوظة 970599...، والبحث بينكتب 0599...
  const search = (req) => ({ ...req.query, q: String(req.query.q ?? "").trim().replace(/^0(?=5\d)/, "") });

  r.get("/home", wrap((req) => ({
    today: today(req),
    // لما البيع بدون كمية شغال: كمان اللي كميته صفر، إلا بضاعة المورد اللي عمرها ما دخلت المحل.
    // اللي بدون سعر أو علّمه صاحب المحل غير متوفر بيضل يبان، والكاشير بيقرر
    products: all(`SELECT id, name, category, sell_price, cost_price, quantity, scan_code, barcode, image_url, kind, COALESCE(parent_id, id) AS family,
        (SELECT 'TL'||number FROM tl_codes WHERE product_id=products.id) AS tl_code, (SELECT name FROM products r WHERE r.id = products.parent_id) AS family_name FROM products
      WHERE shop_id = ? AND active = 1 AND (quantity > 0 OR (? = 1 AND (quantity < 0 OR NOT EXISTS (SELECT 1 FROM store_items WHERE product_id = products.id)
        OR EXISTS (SELECT 1 FROM stock_movements WHERE product_id = products.id)))) ORDER BY quantity > 0 DESC, name`, req.shop.id, req.shop.sell_short),
    short: one("SELECT COUNT(*) AS n FROM products WHERE shop_id = ? AND active = 1 AND quantity < 0", req.shop.id).n,
    best: all(`SELECT i.product_id AS id FROM sale_items i JOIN sales s ON s.id = i.sale_id
      WHERE s.shop_id = ? AND i.product_id IS NOT NULL AND s.local_date >= date('now', '-60 days') GROUP BY i.product_id ORDER BY SUM(i.quantity) DESC LIMIT 40`, req.shop.id).map((x) => x.id),
    customers: listCustomers(req.shop.id, { limit: 2000 }).map(({ name, phone, debt }) => ({ name, phone, debt })),
    moving: one("SELECT COUNT(*) AS n FROM move_products WHERE shop_id = ? AND state = 'waiting'", req.shop.id).n,
  })));
  r.post("/checkout", wrap((req) => checkout(req.shop.id, req.body)));
  r.get("/sales", wrap((req) => listShopSales(req.shop.id, { ...period(req), q: search(req).q, channel: req.query.channel })));
  r.get("/sales/:id", wrap((req) => shopSale(req.shop.id, id(req))));
  r.post("/sales/:id/return", wrap((req) => returnSale(req.shop.id, id(req), req.body.all ? "all" : req.body.items)));

  r.get("/customers", wrap((req) => listCustomers(req.shop.id, { q: search(req).q, withDebtOnly: req.query.debt === "1", limit: 2000 })));
  r.get("/customer", wrap((req) => customerProfile(req.shop.id, req.query.phone, req.query.name)));
  r.patch("/customer", wrap((req) => renameCustomer(req.shop.id, req.body)));
  r.post("/debts", wrap((req) => addDebt(req.shop.id, req.body)));
  r.post("/debts/pay", wrap((req) => payDebt(req.shop.id, req.body)));
  r.post("/debt-payments/:id/voucher", wrap((req) => customerVoucher(req.shop.id, id(req))));
  r.delete("/debts/:id", wrap((req) => removeDebt(req.shop.id, id(req))));

  // دفعات العمال من الواتساب، ومين العمال
  r.get("/workers", wrap((req) => listWorkers(req.shop.id)));
  r.post("/workers", wrap((req) => addWorker(req.shop.id, req.body)));
  r.delete("/workers/:id", wrap((req) => removeWorker(req.shop.id, id(req))));
  r.get("/reported-payments", wrap((req) => waitingPayments(req.shop.id)));
  r.post("/reported-payments/:id", wrap((req) => {
    const r = decidePayment(req.shop.id, { id: id(req), yes: req.body.yes, again: req.body.again });
    void sendPaymentNews();
    return r;
  }));
  r.get("/suppliers", wrap((req) => listSuppliers(req.shop.id)));
  r.post("/suppliers", wrap((req) => addSupplier(req.shop.id, req.body)));
  r.patch("/suppliers/:id", wrap((req) => updateSupplier(req.shop.id, id(req), req.body)));
  r.get("/suppliers/:id", wrap((req) => supplierAccount(req.shop.id, id(req))));
  r.get("/purchases", wrap((req) => purchaseList(req.shop.id, { q: String(req.query.q ?? ""), from: String(req.query.from ?? ""), to: String(req.query.to ?? "") })));
  r.get("/old-purchases", wrap((req) => oldPurchases(req.shop.id)));
  // اسم جديد عم ينكتب: بنستنى المقارنة شوي، وإذا طوّلت بتطلع بالمرة الجاي
  r.get("/offers", wrap(async (req) => {
    const product_id = Number(req.query.product_id || 0), name = String(req.query.name ?? "");
    if (!product_id && name) await Promise.race([judgeNow(req.shop.id, name), new Promise((done) => setTimeout(done, 6000).unref())]);
    return offers(req.shop.id, { product_id, name });
  }));
  r.get("/purchases/:id", wrap((req) => purchaseDetails(req.shop.id, id(req))));
  r.post("/purchases", wrap((req) => savePurchase(req.shop.id, req.body)));
  r.post("/purchases/:id/payment", wrap((req) => payPurchase(req.shop.id, id(req), req.body)));
  r.post("/purchases/:id/return", wrap((req) => returnPurchase(req.shop.id, id(req), req.body)));
  r.post("/suppliers/:id/payment", wrap((req) => recordSupplierPayment(req.shop.id, id(req), req.body.amount, req.body.note, req.body.discount || 0)));
  r.post("/suppliers/:id/adjust", wrap((req) => adjustSupplier(req.shop.id, id(req), req.body)));
  r.post("/purchases/:id/paper", wrap((req) => purchasePaper(req.shop.id, id(req))));
  r.post("/supplier-entries/:id/voucher", wrap((req) => ledgerVoucher(req.shop.id, id(req))));
  r.post("/supplier-returns/:id/voucher", wrap((req) => swapVoucher(req.shop.id, id(req))));
  r.delete("/supplier-payments/:id", wrap((req) => removePayment(req.shop.id, id(req))));
  r.get("/wanted", wrap((req) => wantedList(req.shop.id)));
  r.get("/wanted/count", wrap((req) => ({ count: wantedCount(req.shop.id) })));
  r.post("/wanted", wrap((req) => saveWanted(req.shop.id, req.body)));
  r.post("/wanted/skip", wrap((req) => skipWanted(req.shop.id, req.body)));
  r.delete("/wanted/:id", wrap((req) => removeWanted(req.shop.id, id(req))));

  // الحالة تغيّرت، فالزبون بيوصله خبر
  const moves = (f) => wrap((req) => { const done = f(req); sendRepairsSoon(); return done; });
  r.get("/repairs", wrap((req) => listShopRepairs(req.shop.id, search(req))));
  r.post("/repairs", moves((req) => saveRepair(req.shop.id, null, req.body)));
  r.get("/repairs/:id", wrap((req) => repairDetails(req.shop.id, id(req))));
  r.patch("/repairs/:id", wrap((req) => saveRepair(req.shop.id, id(req), req.body)));
  r.post("/repairs/:id/stage", moves((req) => setRepairStage(req.shop.id, id(req), req.body.status)));
  r.post("/repairs/:id/parts", wrap((req) => addPart(req.shop.id, id(req), {
    ...req.body, supplier_id: req.body.supplier?.trim() ? supplierNamed(req.shop.id, req.body.supplier) : null,
  })));
  r.delete("/repairs/:id/parts/:part", wrap((req) => removePart(req.shop.id, id(req), Number(req.params.part))));
  r.post("/repairs/:id/deliver", moves((req) => deliverRepair(req.shop.id, id(req), req.body)));
  r.post("/repairs/:id/undo", wrap((req) => undoDelivery(req.shop.id, id(req))));
  r.post("/repairs/:id/cancel", moves((req) => cancelRepair(req.shop.id, id(req))));

  r.get("/services", wrap((req) => ({ today: today(req), ...serviceCount(req.shop.id, req.query.date || today(req)) })));
  r.post("/services/count", wrap((req) => saveServiceCount(req.shop.id, req.body)));
  r.get("/services/to-sell", wrap((req) => opsToSell(req.shop.id)));
  r.post("/services/mark", wrap((req) => markOps(req.shop.id, req.body)));
  r.get("/partners", wrap((req) => { const now = today(req), from = `${now.slice(0, 7)}-01`; return { today: now, partners: partners(req.shop.id), expenses: shopExpenses(req.shop.id, from, now) }; }));
  r.post("/partners", wrap((req) => namePartners(req.shop.id, req.body)));
  r.get("/partners/:id", wrap((req) => partnerAccount(req.shop.id, id(req))));
  r.post("/partners/:id", wrap((req) => addPartnerEntry(req.shop.id, id(req), req.body)));
  r.delete("/partner-entries/:id", wrap((req) => removePartnerEntry(req.shop.id, id(req))));
  r.post("/expenses", wrap((req) => addShopExpense(req.shop.id, req.body)));
  r.delete("/expenses/:id", wrap((req) => removeShopExpense(req.shop.id, id(req))));
  r.post("/services/site-profit", wrap((req) => { setSiteProfit(req.shop.id, req.body.provider, req.body.on); return { ok: true }; }));
  r.post("/provider-sync", wrap((req) => saveProviderReport(req.shop.id, req.body)));
  r.post("/services/:id/debt", wrap((req) => serviceToDebt(req.shop.id, id(req), req.body)));
  r.post("/services/:id/reverse", wrap((req) => reverseService(req.shop.id, id(req))));

  r.post("/online-expenses", wrap((req) => addOnlineExpense(req.shop.id, req.body)));
  r.delete("/online-expenses/:id", wrap((req) => removeOnlineExpense(req.shop.id, id(req))));
  r.get("/online-accounts", wrap((req) => onlineAccounts(req.shop.id)));
  r.get("/online-accounts/:id", wrap((req) => onlineAccount(req.shop.id, id(req))));
  r.post("/online-accounts/:id", wrap((req) => addOnlineEntry(req.shop.id, id(req), req.body)));
  r.patch("/online-entries/:id", wrap((req) => editOnlineEntry(req.shop.id, id(req), req.body)));
  r.delete("/online-entries/:id", wrap((req) => removeOnlineEntry(req.shop.id, id(req))));
  r.get("/online-report", wrap((req) => { const { from, to } = period(req); return { today: today(req), ...onlineReport(req.shop.id, from, to) }; }));
  r.get("/report", wrap((req) => { const { from, to } = period(req); return { today: today(req), ...shopReport(req.shop.id, from, to) }; }));

  r.get("/day", wrap((req) => ({ today: today(req), ...shopDay(req.shop.id, req.query.date || today(req)) })));

  r.get("/move", wrap((req) => moveList(req.shop.id)));
  r.get("/lookalikes", wrap((req) => lookalikes(req.shop.id, { q: String(req.query.q ?? ""), name: String(req.query.name ?? ""), except: Number(req.query.except || 0) })));
  r.post("/products/:id/join", wrap((req) => joinProducts(req.shop.id, id(req), Number(req.body.into))));
  r.post("/move", wrap((req) => decideMove(req.shop.id, req.body)));
  return r;
}
