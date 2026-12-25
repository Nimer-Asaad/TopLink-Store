// تقارير المحل وجرد أرصدة الخدمات اليومي
import { all, one, run } from "../db.js";
import { localDate, round2 } from "../util.js";
import { totalCustomerDebt } from "./customers.js";
import { inventoryValue } from "./inventory.js";
import { partners, splitProfit } from "./partners.js";
import { providerDay, providerOps } from "./provider-reports.js";
import { ONLINE } from "./reports.js";
import { BALANCES, countedOn, servicesOn } from "./services.js";
import { profitShare } from "./share.js";
import { getShop } from "./shops.js";
import { agorot, amount } from "./shop-sales.js";
import { totalSupplierDebt } from "./suppliers.js";

const DAY = /^\d{4}-\d\d-\d\d$/;

/** ربح الأونلاين بينقسم بالنص قبل المصاريف، والمصاريف كلها من حصة الشريك. إله حسابه، وما بيدخل بثلث المحل. */
function onlineShare(shopId, from, to, profit) {
  const expenses = all("SELECT id, name, amount, local_date FROM online_expenses WHERE shop_id = ? AND local_date BETWEEN ? AND ? ORDER BY local_date DESC, id DESC", shopId, from, to);
  const spent = expenses.reduce((n, e) => n + agorot(e.amount), 0), cents = agorot(profit), mine = Math.round(cents / 2);
  return { expenses, spent: spent / 100, mine: mine / 100, partner: (cents - mine - spent) / 100 };
}

export function addOnlineExpense(shopId, { name, amount: value, date }) {
  const today = localDate(getShop(shopId).timezone), day = date || today, label = String(name ?? "").trim();
  if (!label) throw new Error("اكتب عن شو المصروف");
  if (!DAY.test(day) || day > today) throw new Error("التاريخ غلط");
  const cents = amount(value, "المبلغ");
  if (!cents) throw new Error("اكتب المبلغ");
  run("INSERT INTO online_expenses (shop_id, name, amount, local_date) VALUES (?,?,?,?)", shopId, label, cents / 100, day);
}

export function removeOnlineExpense(shopId, id) {
  if (!run("DELETE FROM online_expenses WHERE shop_id = ? AND id = ?", shopId, id).changes) throw new Error("المصروف مش موجود");
}

/** ربح الأونلاين لحاله: الطلبات وخصومات الموردين، ومصاريفه، والقسمة */
export function onlineReport(shopId, from, to) {
  const args = [shopId, from, to];
  const sales = one(`SELECT COUNT(*) AS count, IFNULL(SUM(total),0) AS total, IFNULL(SUM(profit),0) AS profit FROM sales WHERE shop_id = ? AND local_date BETWEEN ? AND ? AND ${ONLINE}`, ...args);
  const { discounts } = one("SELECT IFNULL(SUM(amount),0) AS discounts FROM online_ledger WHERE shop_id = ? AND local_date BETWEEN ? AND ? AND kind = 'discount'", ...args);
  const profit = (agorot(sales.profit) + agorot(discounts)) / 100;
  return { from, to, ...sales, discounts: round2(discounts), profit, ...onlineShare(shopId, from, to, profit), top: topSold(...args, ONLINE) };
}

const topSold = (shopId, from, to, where) => all(`SELECT i.name, SUM(i.quantity) AS quantity, SUM(i.quantity * (i.unit_price - i.unit_cost)) AS profit FROM sale_items i JOIN sales s ON s.id = i.sale_id
  WHERE s.shop_id = ? AND s.local_date BETWEEN ? AND ? AND (i.product_id IS NOT NULL OR s.source = 'old_shop') AND ${where}
  GROUP BY IFNULL(CAST(i.product_id AS TEXT), i.name) ORDER BY quantity DESC, profit DESC LIMIT 10`, shopId, from, to);

/** أرباح المحل وقسمتها، بدون أي إشي من الأونلاين */
export function shopReport(shopId, from, to) {
  const share = profitShare(shopId, from, to);
  const args = [shopId, from, to];
  const sales = (where) => one(`SELECT COUNT(*) AS count, IFNULL(SUM(total),0) AS total, IFNULL(SUM(profit),0) AS profit, IFNULL(SUM(discount),0) AS discount,
    IFNULL(SUM(total - paid),0) AS unpaid, IFNULL(SUM(total_cost),0) AS cost FROM sales WHERE shop_id = ? AND local_date BETWEEN ? AND ? AND ${where}`, ...args);
  const shop = sales(`repair_id IS NULL AND NOT ${ONLINE}`), fixed = sales("repair_id IS NOT NULL");
  const services = one("SELECT COUNT(*) AS count, IFNULL(SUM(amount),0) AS amount FROM counted_services WHERE shop_id = ? AND local_date BETWEEN ? AND ? AND category <> 'side'", ...args);
  const cents = ["services", "side", "discounts", "repairs"].reduce((n, k) => n + agorot(share[k]), agorot(shop.profit));
  return {
    from, to, shop, parts_cost: round2(shop.cost + fixed.cost),
    repairs_open: one("SELECT COUNT(*) AS n FROM repairs WHERE shop_id = ? AND status NOT IN ('delivered','cancelled','rejected')", shopId).n,
    services: { ...services, profit: share.services }, side: share.side, supplier_discounts: share.discounts, repairs: share.repairs,
    total: cents / 100, split: splitProfit(shopId, from, to, cents / 100),
    methods: Object.fromEntries(all(`SELECT payment_method AS method, SUM(paid) AS n FROM sales WHERE shop_id = ? AND local_date BETWEEN ? AND ? AND NOT ${ONLINE} GROUP BY payment_method`, ...args).map((r) => [r.method, round2(r.n)])),
    providers: all(`SELECT IFNULL(provider, 'خدمة') AS name, COUNT(*) AS count, SUM(amount) AS amount, SUM(profit) AS profit FROM counted_services
      WHERE shop_id = ? AND local_date BETWEEN ? AND ? GROUP BY provider ORDER BY profit DESC`, ...args),
    top: topSold(...args, `NOT ${ONLINE}`),
    stock: inventoryValue(shopId), customers_owe: totalCustomerDebt(shopId), suppliers_owed: totalSupplierDebt(shopId),
  };
}

/** لكل رصيد: الافتتاحي، مبيعات اليوم، المتوقع، والموجود فعلاً. الافتتاحي المقترح = إغلاق آخر يوم انجرد. */
export function serviceCount(shopId, date) {
  if (!DAY.test(date ?? "")) throw new Error("التاريخ غلط");
  const counted = countedOn(shopId, date), hand = new Set(counted.map((s) => s.id));
  const services = servicesOn(shopId, date).map((s) => ({ ...s, counted: s.status !== "done" || hand.has(s.id) }));
  const balances = Object.entries(BALANCES).map(([balance, name]) => {
    const mine = counted.filter((s) => s.balance === balance);
    const saved = one("SELECT opening, closing, note FROM service_counts WHERE shop_id = ? AND local_date = ? AND balance = ?", shopId, date, balance) ?? null;
    // إغلاق قديم ما بينفع افتتاحي لليوم
    const last = one("SELECT closing FROM service_counts WHERE shop_id = ? AND balance = ? AND local_date < ? AND local_date >= date(?, '-7 days') ORDER BY local_date DESC LIMIT 1", shopId, balance, date, date);
    return { balance, name, sales: round2(mine.reduce((n, s) => n + s.amount, 0)), profit: round2(mine.reduce((n, s) => n + s.profit, 0)), used: round2(mine.reduce((n, s) => n + s.used, 0)), saved, last_closing: last?.closing ?? null, site: providerDay(shopId, balance, date) };
  });
  return { date, balances, services, site_ops: providerOps(shopId, date), partners: partners(shopId) };
}

export function saveServiceCount(shopId, { date, balance, opening, closing, note }) {
  if (!DAY.test(date ?? "") || date > localDate(getShop(shopId).timezone)) throw new Error("التاريخ غلط");
  if (!Object.hasOwn(BALANCES, balance)) throw new Error("رصيد غير معروف");
  // الرصيد ممكن يكون سالب عند بعض الشركات
  const [a, b] = [opening, closing].map((v) => (v === "" || v == null ? NaN : Number(v)));
  if (!Number.isFinite(a) || !Number.isFinite(b)) throw new Error("اكتب الرصيد الافتتاحي والحالي");
  run(`INSERT INTO service_counts (shop_id, local_date, balance, opening, closing, note) VALUES (?,?,?,?,?,?)
       ON CONFLICT DO UPDATE SET opening = excluded.opening, closing = excluded.closing, note = excluded.note`, shopId, date, balance, round2(a), round2(b), String(note ?? "").trim() || null);
}
