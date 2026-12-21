// الزباين وديونهم (منقول من شاشات الزباين والديون بتطبيق Flutter)
import { one, all, run, tx } from "../db.js";
import { localDate, normPhone, round2 } from "../util.js";
import { getShop } from "./shops.js";

const debtView = (d) => ({ ...d, remaining: round2(d.amount - d.paid) });

/** كل الزباين: من جهات الاتصال + أي حد عليه دين، مع مجموع الدين وعدد المشتريات */
export function listCustomers(shopId, { q = "", withDebtOnly = false, limit = 200 } = {}) {
  const map = new Map();
  const key = (phone, name) => (phone ? phone : `name:${name || ""}`);
  const get = (phone, name) => {
    const k = key(phone, name);
    if (!map.has(k)) map.set(k, { phone: phone || "", name: name || null, debt: 0, purchases: 0, repairs: 0 });
    const c = map.get(k);
    if (name && !c.name) c.name = name;
    return c;
  };
  for (const c of all("SELECT phone, name FROM contacts WHERE shop_id = ? AND role = 'customer'", shopId)) get(c.phone, c.name);
  for (const d of all(`SELECT customer_phone AS phone, MAX(customer_name) AS name, SUM(amount - paid) AS debt
                       FROM customer_debts WHERE shop_id = ? AND settled = 0
                       GROUP BY IFNULL(customer_phone, 'name:' || IFNULL(customer_name,''))`, shopId)) {
    get(d.phone, d.name).debt += d.debt;
  }
  for (const r of all("SELECT customer_phone AS phone, MAX(customer_name) AS name, COUNT(*) AS n FROM sales WHERE shop_id = ? AND customer_phone IS NOT NULL GROUP BY customer_phone", shopId)) {
    get(r.phone, r.name).purchases = r.n;
  }
  for (const r of all("SELECT customer_phone AS phone, MAX(customer_name) AS name, COUNT(*) AS n FROM repairs WHERE shop_id = ? GROUP BY customer_phone", shopId)) {
    get(r.phone, r.name).repairs = r.n;
  }
  const ql = q.trim().toLowerCase();
  return [...map.values()]
    .filter((r) => !ql || (r.name || "").toLowerCase().includes(ql) || r.phone.includes(ql))
    .filter((r) => !withDebtOnly || r.debt > 0.001)
    .map((r) => ({ ...r, debt: round2(r.debt) }))
    .sort((a, b) => b.debt - a.debt || (a.name || "").localeCompare(b.name || ""))
    .slice(0, limit);
}

export function customerProfile(shopId, phone) {
  const p = normPhone(phone);
  const contact = one("SELECT * FROM contacts WHERE shop_id = ? AND phone = ?", shopId, p);
  return {
    phone: p, name: contact?.name || null,
    debts: listDebts(shopId, { phone: p, includeSettled: true }),
    sales: all("SELECT * FROM sales WHERE shop_id = ? AND customer_phone = ? ORDER BY id DESC LIMIT 30", shopId, p),
    repairs: all("SELECT * FROM repairs WHERE shop_id = ? AND customer_phone = ? ORDER BY id DESC LIMIT 30", shopId, p),
  };
}

export function listDebts(shopId, { phone, includeSettled = false, limit = 300 } = {}) {
  let sql = "SELECT * FROM customer_debts WHERE shop_id = ?";
  const p = [shopId];
  if (!includeSettled) sql += " AND settled = 0";
  if (phone) { sql += " AND customer_phone = ?"; p.push(normPhone(phone)); }
  return all(sql + " ORDER BY settled, id DESC LIMIT ?", ...p, limit).map(debtView);
}

export function totalCustomerDebt(shopId) {
  return round2(one("SELECT IFNULL(SUM(amount - paid),0) AS t FROM customer_debts WHERE shop_id = ? AND settled = 0", shopId).t);
}

export function addDebt(shopId, { customer_name, customer_phone, amount, note, due_date }) {
  if (!(Number(amount) > 0)) throw new Error("المبلغ لازم يكون أكبر من صفر");
  if (!customer_name && !customer_phone) throw new Error("لازم اسم أو رقم الزبون");
  const r = run(`INSERT INTO customer_debts (shop_id, customer_name, customer_phone, source_type, amount, note, due_date)
                 VALUES (?,?,?, 'manual', ?,?,?)`,
    shopId, customer_name || null, normPhone(customer_phone) || null, Number(amount), note || null, due_date || null);
  return debtView(one("SELECT * FROM customer_debts WHERE id = ?", Number(r.lastInsertRowid)));
}

/** دفعة من زبون: على دين معيّن، أو (بدون debt_id) على أقدم ديونه بالترتيب */
export function payDebt(shopId, { debt_id, customer_phone, amount, method = "cash" }) {
  let left = round2(Number(amount));
  if (!(left > 0)) throw new Error("المبلغ لازم يكون أكبر من صفر");
  return tx(() => {
    const debts = debt_id
      ? [one("SELECT * FROM customer_debts WHERE shop_id = ? AND id = ? AND settled = 0", shopId, debt_id)].filter(Boolean)
      : all("SELECT * FROM customer_debts WHERE shop_id = ? AND customer_phone = ? AND settled = 0 ORDER BY id",
        shopId, normPhone(customer_phone));
    if (!debts.length) throw new Error("ما في دين مفتوح");
    const applied = [];
    for (const d of debts) {
      if (left <= 0) break;
      const rem = round2(d.amount - d.paid);
      const pay = Math.min(rem, left);
      const settled = pay >= rem - 0.001;
      run(`UPDATE customer_debts SET paid = paid + ?, settled = ?, settled_at = CASE WHEN ? THEN datetime('now') END WHERE id = ?`,
        pay, settled ? 1 : 0, settled ? 1 : 0, d.id);
      applied.push({ debt_id: d.id, paid: round2(pay), settled });
      left = round2(left - pay);
    }
    const total = round2(applied.reduce((a, x) => a + x.paid, 0));
    const first = debts[0];
    run("INSERT INTO debt_payments (shop_id, customer_name, customer_phone, amount, method, local_date) VALUES (?,?,?,?,?,?)",
      shopId, first.customer_name, first.customer_phone, total, method || "cash", localDate(getShop(shopId).timezone));
    return { applied, change: left > 0 ? left : 0 };
  });
}
