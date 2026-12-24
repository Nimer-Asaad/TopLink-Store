// تقارير تيلي لينك والمنصة وفرح نت زي ما هي بمواقعهم. بتقرأها إضافة كروم (extension) من صفحات صاحب المحل المفتوحة.
import { all, one, run, tx } from "../db.js";
import { localDate, round2 } from "../util.js";
import { getShop } from "./shops.js";

const PROVIDERS = new Set(["telelink", "platform", "farahnet"]);
const STATUS = new Set(["done", "pending", "cancelled", "failed"]);
const PROBLEMS = new Set(["signed_out", "closed"]);
const DAY = /^\d{4}-\d\d-\d\d$/, AT = /^\d{4}-\d\d-\d\d \d\d:\d\d$/;
const MAX = 5000;

const figure = (v) => {
  if (typeof v !== "number" || !Number.isFinite(v)) throw new Error("رقم غلط بالتقرير");
  return round2(v);
};
const label = (v, max = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** قراءة كاملة لفترة، أو خبر إنه الموقع مسكّر أو طلّعنا. القراءة الغلط ما بتحفظ إشي. */
export function saveProviderReport(shopId, { provider, from, to, balance, ops, problem }) {
  if (!PROVIDERS.has(provider)) throw new Error("موقع غير معروف");
  if (problem) {
    if (!PROBLEMS.has(problem)) throw new Error("حالة غير معروفة");
    run(`INSERT INTO provider_sync (shop_id, provider, problem) VALUES (?,?,?) ON CONFLICT DO UPDATE SET problem = excluded.problem`, shopId, provider, problem);
    return { ok: true };
  }
  if (!DAY.test(from ?? "") || !DAY.test(to ?? "") || from > to) throw new Error("فترة غلط");
  if (!Array.isArray(ops) || ops.length > MAX) throw new Error("تقرير غلط");
  const rows = ops.map((o) => {
    const ref = label(o.ref, 60), at = String(o.at ?? "");
    if (!ref || !AT.test(at) || at.slice(0, 10) < from || at.slice(0, 10) > to || !STATUS.has(o.status)) throw new Error("عملية غلط بالتقرير");
    return [shopId, provider, ref, at, label(o.name) || "عملية", figure(o.amount), figure(o.cost), figure(o.profit), label(o.phone), o.status, o.balance_after == null ? null : figure(o.balance_after)];
  });
  const now = figure(balance), today = localDate(getShop(shopId).timezone);
  return tx(() => {
    for (const r of rows) {
      run(`INSERT INTO provider_ops (shop_id, provider, ref, at, name, amount, cost, profit, phone, status, balance_after) VALUES (?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT DO UPDATE SET at = excluded.at, name = excluded.name, amount = excluded.amount, cost = excluded.cost, profit = excluded.profit,
             phone = excluded.phone, status = excluded.status, balance_after = excluded.balance_after`, ...r);
    }
    run("INSERT INTO provider_balances (shop_id, provider, local_date, balance) VALUES (?,?,?,?) ON CONFLICT DO UPDATE SET balance = excluded.balance", shopId, provider, today, now);
    run(`INSERT INTO provider_sync (shop_id, provider, synced_at, problem) VALUES (?,?,datetime('now'),'')
         ON CONFLICT DO UPDATE SET synced_at = excluded.synced_at, problem = ''`, shopId, provider);
    return { saved: rows.length };
  });
}

/** ملخص الموقع ليوم: عملياته، ربحه، ورصيده آخر اليوم. null = ما انقرأ ولا مرة. */
export function providerDay(shopId, provider, date) {
  const sync = one("SELECT synced_at, problem FROM provider_sync WHERE shop_id = ? AND provider = ?", shopId, provider);
  if (!sync) return null;
  const sum = (from) => one(`SELECT COUNT(*) AS count, IFNULL(SUM(amount),0) AS amount, IFNULL(SUM(cost),0) AS cost, IFNULL(SUM(profit),0) AS profit FROM provider_ops
    WHERE shop_id = ? AND provider = ? AND status = 'done' AND at >= ? AND at <= ?`, shopId, provider, from, date + " 99");
  const tidy = ({ count, ...sums }) => ({ count, ...Object.fromEntries(Object.entries(sums).map(([k, v]) => [k, round2(v)])) });
  const balance = one("SELECT balance FROM provider_balances WHERE shop_id = ? AND provider = ? AND local_date = ?", shopId, provider, date)?.balance ?? null;
  return { ...tidy(sum(date)), month: tidy(sum(date.slice(0, 8) + "01")), balance, synced_at: sync.synced_at, problem: sync.problem };
}

export const providerOps = (shopId, date) => all(
  "SELECT provider, ref, at, name, amount, cost, profit, phone, status FROM provider_ops WHERE shop_id = ? AND at >= ? AND at <= ? ORDER BY at DESC", shopId, date, date + " 99");
