// تقارير المحل وجرد أرصدة الخدمات اليومي
import { all, one, run } from "../db.js";
import { localDate, round2 } from "../util.js";
import { totalCustomerDebt } from "./customers.js";
import { inventoryValue } from "./inventory.js";
import { ONLINE } from "./reports.js";
import { BALANCES, servicesOn } from "./services.js";
import { profitShare } from "./share.js";
import { getShop } from "./shops.js";
import { agorot } from "./shop-sales.js";
import { totalSupplierDebt } from "./suppliers.js";

const DAY = /^\d{4}-\d\d-\d\d$/;

/** أرباح المحل لحالها، والأونلاين لحاله، والثلث للاثنين */
export function shopReport(shopId, from, to) {
  const share = profitShare(shopId, from, to);
  const args = [shopId, from, to];
  const sales = (where) => one(`SELECT COUNT(*) AS count, IFNULL(SUM(total),0) AS total, IFNULL(SUM(profit),0) AS profit, IFNULL(SUM(discount),0) AS discount,
    IFNULL(SUM(total - paid),0) AS unpaid FROM sales WHERE shop_id = ? AND local_date BETWEEN ? AND ? AND ${where}`, ...args);
  const shop = sales(`repair_id IS NULL AND NOT ${ONLINE}`), online = sales(ONLINE);
  const services = one("SELECT COUNT(*) AS count, IFNULL(SUM(amount),0) AS amount FROM service_transactions WHERE shop_id = ? AND local_date BETWEEN ? AND ? AND status = 'done' AND category <> 'side'", ...args);
  const cents = ["services", "side", "discounts", "repairs"].reduce((n, k) => n + agorot(share[k]), agorot(shop.profit));
  const all3 = cents + agorot(online.profit);
  return {
    from, to, shop, online,
    services: { ...services, profit: share.services }, side: share.side, supplier_discounts: share.discounts, repairs: share.repairs,
    total: cents / 100, third: Math.round(cents / 3) / 100, total_with_online: all3 / 100, third_with_online: Math.round(all3 / 3) / 100,
    methods: Object.fromEntries(all(`SELECT payment_method AS method, SUM(paid) AS n FROM sales WHERE shop_id = ? AND local_date BETWEEN ? AND ? AND NOT ${ONLINE} GROUP BY payment_method`, ...args).map((r) => [r.method, round2(r.n)])),
    providers: all(`SELECT IFNULL(provider, 'خدمة') AS name, COUNT(*) AS count, SUM(amount) AS amount, SUM(profit) AS profit FROM service_transactions
      WHERE shop_id = ? AND local_date BETWEEN ? AND ? AND status = 'done' GROUP BY provider ORDER BY profit DESC`, ...args),
    top: all(`SELECT i.name, SUM(i.quantity) AS quantity, SUM(i.quantity * (i.unit_price - i.unit_cost)) AS profit FROM sale_items i JOIN sales s ON s.id = i.sale_id
      WHERE s.shop_id = ? AND s.local_date BETWEEN ? AND ? AND i.product_id IS NOT NULL GROUP BY i.product_id ORDER BY quantity DESC, profit DESC LIMIT 10`, ...args),
    stock: inventoryValue(shopId), customers_owe: totalCustomerDebt(shopId), suppliers_owed: totalSupplierDebt(shopId),
  };
}

/** لكل رصيد: الافتتاحي، مبيعات اليوم، المتوقع، والموجود فعلاً. الافتتاحي المقترح = إغلاق آخر يوم انجرد. */
export function serviceCount(shopId, date) {
  if (!DAY.test(date ?? "")) throw new Error("التاريخ غلط");
  const services = servicesOn(shopId, date);
  const balances = Object.entries(BALANCES).map(([balance, name]) => {
    const mine = services.filter((s) => s.balance === balance && s.status === "done");
    const saved = one("SELECT opening, closing, note FROM service_counts WHERE shop_id = ? AND local_date = ? AND balance = ?", shopId, date, balance) ?? null;
    // إغلاق قديم ما بينفع افتتاحي لليوم
    const last = one("SELECT closing FROM service_counts WHERE shop_id = ? AND balance = ? AND local_date < ? AND local_date >= date(?, '-7 days') ORDER BY local_date DESC LIMIT 1", shopId, balance, date, date);
    return { balance, name, sales: round2(mine.reduce((n, s) => n + s.amount, 0)), profit: round2(mine.reduce((n, s) => n + s.profit, 0)), saved, last_closing: last?.closing ?? null };
  });
  return { date, balances, services };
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
