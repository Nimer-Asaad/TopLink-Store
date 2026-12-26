// درج الكاش: فتح وردية بمبلغ أول، حساب الكاش المتوقع من كل الحركات، وإغلاق بجرد (المعدود مقابل المتوقع).
//
// الكاش اللي بيدخل: البيعات الكاش (المدفوع)، دفعات الزباين الكاش، الخدمات (كهربا/رصيد...)، الدفعات المقدمة للتصليح، تسديد أصحاب الشغل، إيداع يدوي.
// الكاش اللي بيطلع: دفعات التجار، المصاريف، اللي أخذه أصحاب الشغل، سحب يدوي.
// حدود الوردية بأرقام آخر سجل بكل جدول وقت الفتح والإغلاق (الوقت بالثواني مش دقيق كفاية).
import { one, all, run, tx } from "../db.js";
import { localDate, round2 } from "../util.js";
import { getShop } from "./shops.js";

const TABLES = ["sales", "repairs", "debt_payments", "service_transactions", "supplier_ledger", "expenses", "partner_entries"];
const watermark = (shopId) => Object.fromEntries(TABLES.map((t) => [t, one(`SELECT IFNULL(MAX(id), 0) AS m FROM ${t}`).m]));

export const currentShift = (shopId) =>
  one("SELECT * FROM cash_shifts WHERE shop_id = ? AND closed_at IS NULL ORDER BY id DESC LIMIT 1", shopId) || null;

export const getShift = (shopId, id) => one("SELECT * FROM cash_shifts WHERE shop_id = ? AND id = ?", shopId, id) || null;

export function openShift(shopId, { opening_cash = 0, note } = {}) {
  if (currentShift(shopId)) throw new Error("في وردية مفتوحة — سكّرها قبل ما تفتح وحدة جديدة");
  const amount = Number(opening_cash || 0);
  if (amount < 0) throw new Error("المبلغ الأول ما بيصير سالب");
  const r = run("INSERT INTO cash_shifts (shop_id, opening_cash, local_date, note, start_ids) VALUES (?,?,?,?,?)",
    shopId, amount, localDate(getShop(shopId).timezone), note || null, JSON.stringify(watermark(shopId)));
  return getShift(shopId, Number(r.lastInsertRowid));
}

export function cashMovement(shopId, { kind, amount, reason }) {
  const shift = currentShift(shopId);
  if (!shift) throw new Error("ما في وردية مفتوحة — افتح الدرج أول");
  if (!["in", "out"].includes(kind)) throw new Error("نوع الحركة لازم in أو out");
  const a = Number(amount);
  if (!(a > 0)) throw new Error("المبلغ لازم يكون أكبر من صفر");
  const r = run("INSERT INTO cash_movements (shop_id, shift_id, kind, amount, reason) VALUES (?,?,?,?,?)",
    shopId, shift.id, kind, a, reason || null);
  return one("SELECT * FROM cash_movements WHERE id = ?", Number(r.lastInsertRowid));
}

/** حساب الكاش المتوقع لوردية (مفتوحة أو مسكّرة) */
export function shiftSummary(shopId, shift) {
  // الحركات بين أرقام السجلات وقت الفتح ووقت الإغلاق (للورديات القديمة بدون أرقام: بالوقت)
  const start = shift.start_ids ? JSON.parse(shift.start_ids) : null;
  const end = shift.end_ids ? JSON.parse(shift.end_ids) : null;
  const range = (t, alias = "") => {
    const c = alias ? `${alias}.` : "";
    if (!start) return [`${c}created_at >= ? AND ${c}created_at <= ?`, shift.opened_at, shift.closed_at || "9999-12-31 23:59:59"];
    return [`${c}id > ? AND ${c}id <= ?`, start[t] ?? 0, end ? end[t] ?? Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER];
  };
  const sum = (sql, ...p) => round2(one(sql, ...p).t || 0);
  const q = (t, base, ...p) => { const [w, a, b] = range(t); return sum(`${base} AND ${w}`, ...p, a, b); };

  const sales = q("sales", "SELECT SUM(paid) AS t FROM sales WHERE shop_id = ? AND payment_method = 'cash'", shopId);
  // الدفعة المقدمة للتصليح انحسبت لما استلمنا الجهاز، فبنطرحها من بيعة التسليم
  const [sw, sa, sb] = range("sales", "s");
  const depositsInDelivery = sum(
    `SELECT SUM(r.deposit) AS t FROM sales s JOIN repairs r ON r.id = s.repair_id
     WHERE s.shop_id = ? AND s.payment_method = 'cash' AND ${sw}`, shopId, sa, sb);
  const deposits = q("repairs", "SELECT SUM(deposit) AS t FROM repairs WHERE shop_id = ? AND deposit > 0", shopId);
  const debtPayments = q("debt_payments", "SELECT SUM(amount) AS t FROM debt_payments WHERE shop_id = ? AND method = 'cash'", shopId);
  // اللي طلع منها دين بيدخل لما الزبون يدفع (debt_payments)
  const services = q("service_transactions", `SELECT SUM(amount - IFNULL((SELECT SUM(d.amount) FROM customer_debts d WHERE d.source_type = 'service' AND d.source_id = service_transactions.id), 0)) AS t
    FROM service_transactions WHERE shop_id = ? AND status != 'reversed'`, shopId);
  const supplierPayments = q("supplier_ledger", "SELECT SUM(amount) AS t FROM supplier_ledger WHERE shop_id = ? AND kind = 'payment'", shopId);
  const expenses = q("expenses", "SELECT SUM(amount) AS t FROM expenses WHERE shop_id = ?", shopId);
  const partner = (is) => q("partner_entries", `SELECT SUM(amount) AS t FROM partner_entries WHERE shop_id = ? AND kind = '${is}'`, shopId);
  const partnersPaid = partner("payment"), partnersTook = partner("cash");
  const manualIn = sum("SELECT SUM(amount) AS t FROM cash_movements WHERE shift_id = ? AND kind = 'in'", shift.id);
  const manualOut = sum("SELECT SUM(amount) AS t FROM cash_movements WHERE shift_id = ? AND kind = 'out'", shift.id);

  const cashIn = round2(sales - depositsInDelivery + deposits + debtPayments + services + partnersPaid + manualIn);
  const cashOut = round2(supplierPayments + expenses + partnersTook + manualOut);
  const expected = round2(Number(shift.opening_cash) + cashIn - cashOut);
  return {
    shift_id: shift.id, opened_at: shift.opened_at, closed_at: shift.closed_at, opening_cash: shift.opening_cash,
    in: { sales: round2(sales - depositsInDelivery), repair_deposits: deposits, debt_payments: debtPayments, services, partners: partnersPaid, manual: manualIn },
    out: { supplier_payments: supplierPayments, expenses, partners: partnersTook, manual: manualOut },
    cash_in: cashIn, cash_out: cashOut, expected_cash: expected,
    counted_cash: shift.counted_cash ?? null, difference: shift.difference ?? null,
    movements: all("SELECT * FROM cash_movements WHERE shift_id = ? ORDER BY id", shift.id),
  };
}

export function closeShift(shopId, { counted_cash, note } = {}) {
  const shift = currentShift(shopId);
  if (!shift) throw new Error("ما في وردية مفتوحة");
  const counted = Number(counted_cash);
  if (counted_cash === undefined || counted_cash === null || counted_cash === "" || !(counted >= 0)) throw new Error("اكتب قديش عديت كاش بالدرج");
  return tx(() => {
    run("UPDATE cash_shifts SET closed_at = datetime('now'), end_ids = ? WHERE id = ?", JSON.stringify(watermark(shopId)), shift.id);
    const closed = getShift(shopId, shift.id);
    const s = shiftSummary(shopId, closed);
    const diff = round2(counted - s.expected_cash);
    run(`UPDATE cash_shifts SET counted_cash = ?, expected_cash = ?, difference = ?, breakdown = ?,
         note = COALESCE(?, note) WHERE id = ?`, counted, s.expected_cash, diff, JSON.stringify({ in: s.in, out: s.out }), note || null, shift.id);
    return shiftSummary(shopId, getShift(shopId, shift.id));
  });
}

export const listShifts = (shopId, limit = 30) =>
  all("SELECT * FROM cash_shifts WHERE shop_id = ? ORDER BY id DESC LIMIT ?", shopId, limit);

/** للتقرير اليومي: ورديات اليوم */
export function drawerForDay(shopId, date) {
  const shifts = all("SELECT * FROM cash_shifts WHERE shop_id = ? AND local_date = ? ORDER BY id", shopId, date);
  return shifts.map((s) => shiftSummary(shopId, s));
}
