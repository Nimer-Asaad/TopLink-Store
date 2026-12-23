// طلبات الزباين (حجز/توصيل) — ما بتنقص المخزون إلا لما تكتمل وتصير بيعة
import { one, all, run, tx } from "../db.js";
import { normPhone, round2 } from "../util.js";
import { atSupplier, getProduct, logMovement, recordSale } from "./inventory.js";

export const ORDER_STATUS = { pending: "بانتظار تأكيد المحل", confirmed: "انطلب من مستودع الشركة", arrived: "وصل المحل", shipped: "طلع توصيل", completed: "مكتمل", cancelled: "ملغي" };

/** "الضفة = 20 = ثاني يوم" بكل سطر -> [{name, fee, when}] بالشيكل. when = متى بيوصل بعد ما يصير المنتج بالمحل، ومش لازم. */
export function parseAreas(text) {
  return String(text || "").split("\n").map((l) => l.trim()).filter(Boolean).map((line) => {
    const [, name, fee, when] = line.match(/^(.+?)\s*=\s*(\d+(?:\.\d{1,2})?)(?:\s*=\s*(.+))?$/) ?? [];
    if (!name) throw new Error(`مناطق التوصيل: السطر "${line}" لازم يكون هيك: المنطقة = السعر = موعد التوصيل`);
    return { name, fee: Number(fee), when: when ?? null };
  });
}

/** بيحفظ الطلب زي ما هو. items: [{product_id, name, quantity, unit_price}] */
export function saveCustomerOrder(shopId, o) {
  const fee = Number(o.delivery_fee || 0);
  const r = run(
    `INSERT INTO customer_orders (shop_id, customer_phone, customer_name, items, total, fulfillment, address, area, delivery_fee, note, source, client_key)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    shopId, normPhone(o.customer_phone), o.customer_name || null, JSON.stringify(o.items),
    round2(o.items.reduce((a, i) => a + i.quantity * i.unit_price, 0) + fee),
    o.fulfillment === "delivery" ? "delivery" : "pickup", o.address || null, o.area || null, fee,
    o.note || null, o.source || "whatsapp", o.client_key || null);
  return getCustomerOrder(shopId, Number(r.lastInsertRowid));
}

export function createCustomerOrder(shopId, o) {
  if (!Array.isArray(o.items) || !o.items.length) throw new Error("الطلب فاضي");
  const items = o.items.map((it) => {
    const p = getProduct(shopId, it.product_id);
    if (!p || !p.active) throw new Error(`المنتج رقم ${it.product_id} مش موجود`);
    const q = Math.trunc(Number(it.quantity || 1));
    if (q <= 0) throw new Error("الكمية لازم تكون أكبر من صفر");
    if (p.quantity < q && !atSupplier(p.id)) throw new Error(`"${p.name}" موجود منه ${p.quantity} بس`);
    if (!(p.sell_price > 0)) throw new Error(`"${p.name}" ما إله سعر بيع، لازم صاحب المحل يسعّره`);
    return { product_id: p.id, name: p.name, quantity: q, unit_price: p.sell_price };
  });
  return saveCustomerOrder(shopId, { ...o, items });
}

export function getCustomerOrder(shopId, id) {
  const o = one("SELECT * FROM customer_orders WHERE shop_id = ? AND id = ?", shopId, id);
  if (o) { o.items = JSON.parse(o.items); o.status_label = ORDER_STATUS[o.status]; }
  return o;
}

/** كل المنتجات موجودة بالمحل، فما في داعي نطلبها من التاجر */
export const allInShop = (shopId, order) =>
  order.items.every((i) => i.product_id && getProduct(shopId, i.product_id)?.quantity >= i.quantity);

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

/** إكمال الطلب = تسجيل بيعة ونقص المخزون. اللي ناقص من بضاعة التاجر بيدخل المخزون أول، كأنه وصل هلق. */
export function completeCustomerOrder(shopId, id, { paid, payment_method } = {}) {
  const o = getCustomerOrder(shopId, id);
  if (!o) throw new Error(`ما في طلب رقم ${id}`);
  if (o.status === "completed" || o.status === "cancelled") throw new Error(`الطلب ${o.status_label} من قبل`);
  return tx(() => {
    for (const i of o.items) {
      const p = i.product_id && getProduct(shopId, i.product_id);
      if (!p) continue;
      const missing = i.quantity - p.quantity;
      if (missing <= 0 || !one("SELECT 1 FROM store_items WHERE product_id = ?", i.product_id)) continue;
      run("UPDATE products SET quantity = quantity + ? WHERE id = ?", missing, i.product_id);
      logMovement(shopId, i.product_id, missing, "purchase");
    }
    const sale = recordSale(shopId, {
      items: [
        ...o.items.map((i) => ({ product_id: i.product_id, name: i.name, quantity: i.quantity, unit_price: i.unit_price })),
        // أجرة التوصيل بتروح للي بيوصّل، فما بتنحسب ربح
        ...(o.delivery_fee > 0 ? [{ name: `توصيل${o.area ? ` (${o.area})` : ""}`, quantity: 1, unit_price: o.delivery_fee, unit_cost: o.delivery_fee }] : []),
      ],
      customer_name: o.customer_name, customer_phone: o.customer_phone,
      paid, payment_method, source: `${o.source}_order`, note: `طلب ${o.source === "website" ? "من الموقع" : "واتساب"} #${o.id}`,
    });
    run("UPDATE customer_orders SET status = 'completed', sale_id = ?, updated_at = datetime('now') WHERE id = ?", sale.id, id);
    return { order: getCustomerOrder(shopId, id), sale };
  });
}
