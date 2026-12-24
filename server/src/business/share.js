import { one, all } from "../db.js";
import { getShop } from "./shops.js";
import { localDate, round2 } from "../util.js";
import { oldDiscounts } from "./shop-history.js";

// Toplink attributes a ready or delivered repair to its intake day.
// A delivery also creates a sale, so exclude those sales from the goods subtotal.
export function profitShare(shopId, from, to) {
  if (![from, to].every((s) => /^\d{4}-\d\d-\d\d$/.test(s)) || from > to) throw new Error("تأكد من فترة التقرير");
  const args = [shopId, from, to];
  const sales = one(
    `SELECT SUM(profit) n FROM sales WHERE shop_id=? AND local_date BETWEEN ? AND ? AND repair_id IS NULL`,
    ...args,
  );
  const services = one(
    `SELECT SUM(CASE WHEN category='side' THEN 0 ELSE profit END) normal,
    SUM(CASE WHEN category='side' THEN profit ELSE 0 END) side FROM service_transactions
    WHERE shop_id=? AND local_date BETWEEN ? AND ? AND status='done'`,
    ...args,
  );
  const discounts = one(
    `SELECT SUM(amount) n FROM supplier_ledger WHERE shop_id=? AND local_date BETWEEN ? AND ? AND kind='discount'`,
    ...args,
  );
  const parts = {
    goods: round2(sales.n),
    services: round2(services.normal),
    side: round2(services.side),
    discounts: round2((discounts.n ?? 0) + oldDiscounts(shopId, from, to)),
    repairs: round2(countedRepairs(shopId, from, to).reduce((sum, r) => sum + (r.profit || 0), 0)),
  };
  const cents = Object.values(parts).reduce((n, x) => n + Math.round(x * 100), 0);
  return { ...parts, total: cents / 100, third: Math.round(cents / 3) / 100 };
}

/** التصليحات المحسوبة بالأرباح: الجاهز واللي تسلّم، حسب يوم الاستلام */
export function countedRepairs(shopId, from, to) {
  const timezone = getShop(shopId).timezone;
  return all(
    `SELECT r.*, CASE WHEN status='ready' THEN price-COALESCE(part_cost,0)
    ELSE (SELECT SUM(profit) FROM sales WHERE shop_id=r.shop_id AND repair_id=r.id) END AS profit
    FROM repairs r WHERE r.shop_id=? AND status IN ('ready','delivered')
    AND r.created_at>=date(?,'-1 day') AND r.created_at<date(?,'+2 days')`,
    shopId, from, to,
  ).filter((r) => {
    const day = localDate(timezone, new Date(r.created_at.replace(" ", "T") + "Z"));
    return day >= from && day <= to;
  });
}
