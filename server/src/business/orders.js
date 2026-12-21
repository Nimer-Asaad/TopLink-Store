// طلبات الزباين (حجز/توصيل) — ما بتنقص المخزون إلا لما تكتمل وتصير بيعة
import { one, all, run } from "../db.js";
import { normPhone, round2 } from "../util.js";
import { getProduct, recordSale } from "./inventory.js";

export const ORDER_STATUS = { pending: "بانتظار تأكيد المحل", confirmed: "مؤكد", completed: "مكتمل", cancelled: "ملغي" };

export function createCustomerOrder(shopId, o) {
  if (!Array.isArray(o.items) || !o.items.length) throw new Error("الطلب فاضي");
  const items = o.items.map((it) => {
    const p = getProduct(shopId, it.product_id);
    if (!p || !p.active) throw new Error(`المنتج رقم ${it.product_id} مش موجود`);
    const q = Math.trunc(Number(it.quantity || 1));
    if (q <= 0) throw new Error("الكمية لازم تكون أكبر من صفر");
    if (p.quantity < q) throw new Error(`"${p.name}" موجود منه ${p.quantity} بس`);
    if (!(p.sell_price > 0)) throw new Error(`"${p.name}" ما إله سعر بيع، لازم صاحب المحل يسعّره`);
    return { product_id: p.id, name: p.name, quantity: q, unit_price: p.sell_price };
  });
  const total = round2(items.reduce((a, i) => a + i.quantity * i.unit_price, 0));
  const r = run(
    `INSERT INTO customer_orders (shop_id, customer_phone, customer_name, items, total, fulfillment, address, note)
     VALUES (?,?,?,?,?,?,?,?)`,
    shopId, normPhone(o.customer_phone), o.customer_name || null, JSON.stringify(items), total,
    o.fulfillment === "delivery" ? "delivery" : "pickup", o.address || null, o.note || null);
  return getCustomerOrder(shopId, Number(r.lastInsertRowid));
}

export function getCustomerOrder(shopId, id) {
  const o = one("SELECT * FROM customer_orders WHERE shop_id = ? AND id = ?", shopId, id);
  if (o) { o.items = JSON.parse(o.items); o.status_label = ORDER_STATUS[o.status]; }
  return o;
}

export function listCustomerOrders(shopId, { status, phone, limit = 30 } = {}) {
  let sql = "SELECT id FROM customer_orders WHERE shop_id = ?";
  const p = [shopId];
  if (status) { sql += " AND status = ?"; p.push(status); }
  if (phone) { sql += " AND customer_phone = ?"; p.push(normPhone(phone)); }
  sql += " ORDER BY id DESC LIMIT ?";
  p.push(limit);
  return all(sql, ...p).map((r) => getCustomerOrder(shopId, r.id));
}

export function setCustomerOrderStatus(shopId, id, status) {
  const o = getCustomerOrder(shopId, id);
  if (!o) throw new Error(`ما في طلب رقم ${id}`);
  if (!ORDER_STATUS[status]) throw new Error(`حالة غير معروفة: ${status}`);
  if (o.status === "completed" || o.status === "cancelled") throw new Error(`الطلب ${o.status_label} من قبل`);
  run("UPDATE customer_orders SET status = ?, updated_at = datetime('now') WHERE id = ?", status, id);
  return getCustomerOrder(shopId, id);
}

/** إكمال الطلب = تسجيل بيعة ونقص المخزون */
export function completeCustomerOrder(shopId, id, { paid, payment_method } = {}) {
  const o = getCustomerOrder(shopId, id);
  if (!o) throw new Error(`ما في طلب رقم ${id}`);
  if (o.status === "completed" || o.status === "cancelled") throw new Error(`الطلب ${o.status_label} من قبل`);
  const sale = recordSale(shopId, {
    items: o.items.map((i) => ({ product_id: i.product_id, quantity: i.quantity, unit_price: i.unit_price })),
    customer_name: o.customer_name, customer_phone: o.customer_phone,
    paid, payment_method, source: "whatsapp_order", note: `طلب واتساب #${o.id}`,
  });
  run("UPDATE customer_orders SET status = 'completed', sale_id = ?, updated_at = datetime('now') WHERE id = ?", sale.id, id);
  return { order: getCustomerOrder(shopId, id), sale };
}
