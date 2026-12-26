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
  // اللي بدون رقم بينجمعوا بالاسم
  const people = (table) => all(`SELECT customer_phone AS phone, MAX(customer_name) AS name, COUNT(*) AS n FROM ${table}
    WHERE shop_id = ? AND (IFNULL(customer_phone,'') <> '' OR IFNULL(customer_name,'') <> '')
    GROUP BY IFNULL(NULLIF(customer_phone,''), 'name:' || customer_name)`, shopId);
  for (const r of people("sales")) get(r.phone, r.name).purchases = r.n;
  for (const r of people("repairs")) {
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

/** الزبون برقمه، أو باسمه إذا ما إله رقم */
export const mineOf = (phone, name) => {
  const p = normPhone(phone);
  return p ? ["customer_phone = ?", p] : ["IFNULL(customer_phone,'') = '' AND customer_name = ?", String(name ?? "")];
};

export function customerProfile(shopId, phone, name) {
  const [where, value] = mineOf(phone, name);
  const p = normPhone(phone);
  const contact = p && one("SELECT * FROM contacts WHERE shop_id = ? AND phone = ?", shopId, p);
  const rows = (table, order = "id DESC", limit = 30) => all(`SELECT * FROM ${table} WHERE shop_id = ? AND ${where} ORDER BY ${order} LIMIT ${limit}`, shopId, value);
  const debts = rows("customer_debts", "settled, id DESC", 300).map(debtView);
  const sales = rows("sales"), repairs = rows("repairs");
  return { phone: p, name: contact?.name || [...debts, ...sales, ...repairs].find((r) => r.customer_name)?.customer_name || name || null, debts, sales, repairs, payments: rows("debt_payments") };
}

/** تصحيح اسم الزبون أو رقمه بكل سجلاته */
export function renameCustomer(shopId, { phone, name, new_phone, new_name }) {
  const [where, value] = mineOf(phone, name);
  const cleanName = String(new_name ?? "").trim(), cleanPhone = normPhone(new_phone);
  if (!cleanName) throw new Error("اكتب اسم الزبون");
  if (!value) throw new Error("الزبون مش معروف");
  tx(() => {
    for (const t of ["customer_debts", "sales", "repairs", "debt_payments"])
      run(`UPDATE ${t} SET customer_name = ?, customer_phone = ? WHERE shop_id = ? AND ${where}`, cleanName, cleanPhone || (t === "repairs" ? "" : null), shopId, value);
    if (cleanPhone) run("INSERT INTO contacts (shop_id, phone, name) VALUES (?,?,?) ON CONFLICT (shop_id, phone) DO UPDATE SET name = excluded.name", shopId, cleanPhone, cleanName);
  });
}

/** دين انكتب بالإيد بالغلط، وما اندفع منه إشي */
export function removeDebt(shopId, id) {
  if (!run("DELETE FROM customer_debts WHERE shop_id = ? AND id = ? AND source_type = 'manual' AND paid = 0", shopId, id).changes)
    throw new Error("بس الدين اليدوي اللي ما اندفع منه إشي بينحذف");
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

/** بينزّل من دين فاتورة أو خدمة (بسبب إرجاع) لحد amount، وبيرجع قديش نزل */
export function forgiveDebt(shopId, sourceType, sourceId, amount) {
  return forgive(all("SELECT * FROM customer_debts WHERE shop_id = ? AND source_type = ? AND source_id = ? AND settled = 0", shopId, sourceType, sourceId), amount);
}

/** بينزّل المبلغ من ديون مفتوحة، وبيرجّع قديش نزل */
export function forgive(debts, amount) {
  let left = round2(amount);
  for (const d of debts) {
    const off = Math.min(left, round2(d.amount - d.paid));
    left = round2(left - off);
    const now = round2(d.amount - off);
    if (now <= 0) run("DELETE FROM customer_debts WHERE id = ?", d.id);
    else run(`UPDATE customer_debts SET amount = ?, settled = ?, settled_at = CASE WHEN ? THEN datetime('now') END WHERE id = ?`,
      now, now <= d.paid ? 1 : 0, now <= d.paid ? 1 : 0, d.id);
  }
  return round2(amount - left);
}

/** دفعة من زبون: على دين معيّن، أو (بدون debt_id) على أقدم ديونه بالترتيب */
export function payDebt(shopId, { debt_id, customer_phone, customer_name, amount, method = "cash" }) {
  let left = round2(Number(amount));
  if (!(left > 0)) throw new Error("المبلغ لازم يكون أكبر من صفر");
  return tx(() => {
    const debts = debt_id
      ? [one("SELECT * FROM customer_debts WHERE shop_id = ? AND id = ? AND settled = 0", shopId, debt_id)].filter(Boolean)
      : normPhone(customer_phone)
        ? all("SELECT * FROM customer_debts WHERE shop_id = ? AND customer_phone = ? AND settled = 0 ORDER BY id", shopId, normPhone(customer_phone))
        : all("SELECT * FROM customer_debts WHERE shop_id = ? AND customer_phone IS NULL AND customer_name = ? AND settled = 0 ORDER BY id", shopId, customer_name ?? "");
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
    const { lastInsertRowid } = run("INSERT INTO debt_payments (shop_id, customer_name, customer_phone, amount, method, local_date) VALUES (?,?,?,?,?,?)",
      shopId, first.customer_name, first.customer_phone, total, method || "cash", localDate(getShop(shopId).timezone));
    return { id: Number(lastInsertRowid), applied, change: left > 0 ? left : 0 };
  });
}
