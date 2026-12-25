// حسابات الأونلاين: لكل مورد حساب لحاله (غير حسابه بالمحل)، وحساب "المحل" للقطع اللي طلعت منه، لأنه ربح الأونلاين مشترك وبضاعة المحل لصاحبه.
// ما بتلمس صندوق المحل ولا ديونه ولا تقاريره. supplier_id فاضي = المحل.
// charge = تكلفة قطعة لطلب، back = قطعة مورد رجعت من الزبون وضلت بالمحل (المحل بيتحمّلها)، payment = دفعة، discount = خصم من المورد (بيدخل ربح الأونلاين بيومه، business/shop-report.js). off = ما بينحسب بالحساب، وبيضل بتكلفة البيعة.
import { all, one, run, tx } from "../db.js";
import { localDate, round2 } from "../util.js";
import { getShop } from "./shops.js";
import { getProduct, getSale } from "./inventory.js";

const day = (shopId) => localDate(getShop(shopId).timezone);
const add = (shopId, r) => run(`INSERT INTO online_ledger (shop_id, supplier_id, kind, order_id, product_id, name, quantity, amount, note, local_date) VALUES (?,?,?,?,?,?,?,?,?,?)`,
  shopId, r.supplier_id ?? null, r.kind, r.order_id ?? null, r.product_id ?? null, r.name ?? null, r.quantity ?? null, round2(r.amount), r.note || null, day(shopId));
const chargesOf = (orderId) => all("SELECT * FROM online_ledger WHERE order_id = ? AND kind = 'charge' ORDER BY id", orderId);

/** كل منتج بالطلب: كم قطعة من المحل وكم من المورد. منتج المحل نفسه كله من المحل. */
function partsOf(shopId, order) {
  const parts = new Map();
  for (const i of order.items) {
    const p = i.product_id && getProduct(shopId, i.product_id);
    if (!p) continue;
    const site = one("SELECT 1 FROM store_items WHERE product_id = ?", p.id) && p.supplier_id, shop = site ? Math.min(i.shop ?? 0, i.quantity) : i.quantity;
    for (const [supplier_id, quantity] of [[null, shop], [site || null, i.quantity - shop]]) {
      if (!quantity) continue;
      const key = `${p.id}|${supplier_id}`, part = parts.get(key) ?? { supplier_id, product_id: p.id, name: p.name, cost: p.cost_price, quantity: 0 };
      part.quantity += quantity;
      parts.set(key, part);
    }
  }
  return [...parts.values()];
}

/**
 * بعد كل حركة للطلب. من لحظة ما ينطلب أو يطلع بتنزل تكلفته مرة وحدة، بسعر هداك الوقت. رجع جديد أو انلغى: بتنشال.
 * goods = انلغى وقطع المورد ضلت بالمحل: المورد بضل إله ثمنها، والمحل أخذها فبتنقص من اللي إله.
 */
export function chargeOrder(shopId, order, { goods = false } = {}) {
  const old = chargesOf(order.id);
  if (order.status === "pending" || order.status === "cancelled") {
    const kept = goods ? old.filter((c) => c.supplier_id) : [];
    run("DELETE FROM online_ledger WHERE order_id = ? AND id NOT IN (SELECT value FROM json_each(?))", order.id, JSON.stringify(kept.map((c) => c.id)));
    for (const c of kept) add(shopId, { ...c, supplier_id: null, kind: "back" });
    return kept;
  }
  for (const p of partsOf(shopId, order)) {
    if (!old.some((c) => c.product_id === p.product_id && c.supplier_id === p.supplier_id)) add(shopId, { ...p, kind: "charge", order_id: order.id, amount: p.cost * p.quantity });
  }
  if (order.sale_id) costSale(shopId, order.sale_id, order.id);
  return chargesOf(order.id);
}

/** ربح البيعة من نفس التكلفة اللي نزلت بالحسابات، مشان القسمة والحسابات يضلوا متطابقين */
function costSale(shopId, saleId, orderId) {
  const sale = getSale(shopId, saleId);
  if (!sale) return;
  for (const [id, list] of Map.groupBy(chargesOf(orderId), (c) => c.product_id)) {
    const cost = list.reduce((n, c) => n + c.amount, 0) / list.reduce((n, c) => n + c.quantity, 0);
    run("UPDATE sale_items SET unit_cost = ? WHERE sale_id = ? AND product_id = ?", cost, saleId, id);
  }
  const total = round2(one("SELECT IFNULL(SUM(quantity * unit_cost), 0) AS n FROM sale_items WHERE sale_id = ?", saleId).n);
  if (Math.abs(total - sale.total_cost) > 0.001) run("UPDATE sales SET total_cost = ?, profit = ? WHERE id = ?", total, round2(sale.total - total), saleId);
}

const SUM = "SUM(CASE WHEN off = 1 THEN 0 WHEN kind = 'charge' THEN amount ELSE -amount END)";
/** المحل أول، وبعده كل مورد إله منتجات بالمتجر أو إله حركة. balance = الباقي إله، وبالسالب إلنا عنده */
export function onlineAccounts(shopId) {
  const sums = new Map(all(`SELECT supplier_id, ROUND(${SUM}, 2) AS balance, MAX(created_at) AS last_at FROM online_ledger WHERE shop_id = ? GROUP BY supplier_id`, shopId).map((r) => [r.supplier_id, r]));
  const suppliers = all(`SELECT id, name FROM suppliers WHERE shop_id = ? AND (id IN (SELECT p.supplier_id FROM store_items t JOIN products p ON p.id = t.product_id WHERE t.shop_id = ?)
    OR id IN (SELECT supplier_id FROM online_ledger WHERE shop_id = ?)) ORDER BY name`, shopId, shopId, shopId);
  return [{ id: null, name: "المحل" }, ...suppliers].map((s) => ({ id: s.id ?? 0, name: s.name, balance: sums.get(s.id)?.balance ?? 0, last_at: sums.get(s.id)?.last_at ?? null }));
}

/** id = 0 للمحل */
export function onlineAccount(shopId, id) {
  const account = onlineAccounts(shopId).find((a) => a.id === id);
  if (!account) throw new Error("الحساب مش موجود");
  return { ...account, entries: all(`SELECT l.*, o.customer_name FROM online_ledger l LEFT JOIN customer_orders o ON o.id = l.order_id
    WHERE l.shop_id = ? AND l.supplier_id IS ? ORDER BY l.id DESC LIMIT 500`, shopId, id || null) };
}

const money = (v, min = 0.01) => {
  const n = v === "" || v == null ? NaN : Number(v);
  if (!Number.isFinite(n) || n < min || n > 1e7) throw new Error("اكتب مبلغ صحيح");
  return round2(n);
};
/** kind: payment دفعة، discount خصم من المورد، charge مبلغ إله ما نزل لحاله */
export function addOnlineEntry(shopId, id, { kind = "payment", amount, note } = {}) {
  onlineAccount(shopId, id);
  if (!["payment", "discount", "charge"].includes(kind)) throw new Error("نوع الحركة مش معروف");
  if (kind === "discount" && !id) throw new Error("الخصم من المورد بس، بضاعة المحل بترجعله بتكلفتها");
  const text = String(note ?? "").trim().slice(0, 300);
  if (kind === "charge" && !text) throw new Error("اكتب عن شو المبلغ");
  add(shopId, { supplier_id: id || null, kind, amount: money(amount), note: text });
}

const entry = (shopId, id) => one("SELECT * FROM online_ledger WHERE shop_id = ? AND id = ?", shopId, id) ?? (() => { throw new Error("الحركة مش موجودة"); })();
/** تصحيح تكلفة نزلت من طلب: المبلغ، أو ما بتنحسب بالحساب (off). ربح الطلب بيتصحح مع المبلغ. */
export function editOnlineEntry(shopId, id, { amount, off } = {}) {
  const e = entry(shopId, id);
  if (e.kind !== "charge" || !e.order_id) throw new Error("هاي الحركة بتنحذف وبتنكتب من جديد");
  tx(() => {
    run("UPDATE online_ledger SET amount = ?, off = ? WHERE id = ?", amount === undefined ? e.amount : money(amount, 0), off === undefined ? e.off : off ? 1 : 0, id);
    const saleId = one("SELECT sale_id FROM customer_orders WHERE id = ?", e.order_id)?.sale_id;
    if (saleId) costSale(shopId, saleId, e.order_id);
  });
}
/** الدفعات واللي انكتب باليد بس. تكلفة الطلب بتنشال من الطلب نفسه أو بـoff */
export function removeOnlineEntry(shopId, id) {
  if (entry(shopId, id).order_id) throw new Error("هاي من طلب، شيلها من الحساب بدل ما تحذفها");
  run("DELETE FROM online_ledger WHERE id = ?", id);
}
