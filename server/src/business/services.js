// الخدمات: شحن رصيد، كهربا، محافظ إلكترونية، إنترنت... (بدل شاشات البرامج بتطبيق Flutter)
import { one, all, run } from "../db.js";
import { localDate, round2 } from "../util.js";
import { getShop } from "./shops.js";

export const SERVICE_CATEGORIES = {
  recharge: "شحن رصيد", electricity: "كهربا", wallet: "محفظة إلكترونية",
  internet: "إنترنت", bill: "فاتورة", other: "خدمة ثانية",
};

export function addService(shopId, s) {
  const shop = getShop(shopId);
  const amount = Number(s.amount);
  if (!(amount > 0)) throw new Error("المبلغ لازم يكون أكبر من صفر");
  const cat = SERVICE_CATEGORIES[s.category] ? s.category : "other";
  const cost = Number(s.provider_cost ?? 0);
  const profit = s.profit != null ? Number(s.profit) : round2(amount - cost);
  const r = run(`INSERT INTO service_transactions (shop_id, category, provider, customer_name, reference, amount,
                   provider_cost, profit, note, local_date) VALUES (?,?,?,?,?,?,?,?,?,?)`,
    shopId, cat, s.provider || null, s.customer_name || null, s.reference || null, amount, cost, profit,
    s.note || null, localDate(shop.timezone));
  return one("SELECT * FROM service_transactions WHERE id = ?", Number(r.lastInsertRowid));
}

export function reverseService(shopId, id) {
  const t = one("SELECT * FROM service_transactions WHERE shop_id = ? AND id = ?", shopId, id);
  if (!t) throw new Error(`ما في عملية رقم ${id}`);
  if (t.status === "reversed") throw new Error("العملية ملغاة من قبل");
  run("UPDATE service_transactions SET status = 'reversed', reversed_at = datetime('now') WHERE id = ?", id);
  return { ...t, status: "reversed" };
}

export function servicesOn(shopId, date) {
  return all("SELECT * FROM service_transactions WHERE shop_id = ? AND local_date = ? ORDER BY id DESC", shopId, date);
}

export function servicesSummary(shopId, date) {
  return one(`SELECT COUNT(*) AS count, IFNULL(SUM(amount),0) AS amount, IFNULL(SUM(profit),0) AS profit
              FROM service_transactions WHERE shop_id = ? AND local_date = ? AND status = 'done'`, shopId, date);
}
