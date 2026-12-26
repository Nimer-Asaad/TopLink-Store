// التجار: البيانات، الدين، المشتريات، الدفعات، سؤال الأسعار، الطلبيات
import { savePrice } from "./prices.js";
import { one, all, run, tx } from "../db.js";
import { localDate, normPhone, parseVisitDays, round2 } from "../util.js";
import { getShop } from "./shops.js";
import { getProduct, addProduct } from "./inventory.js";

export function addSupplier(shopId, s) {
  if (!s.name) throw new Error("اسم التاجر مطلوب");
  const r = run("INSERT INTO suppliers (shop_id, name, phone, visit_days, notes, address) VALUES (?,?,?,?,?,?)",
    shopId, s.name, normPhone(s.phone) || null, parseVisitDays(s.visit_days).join(","), s.notes || null, s.address || null);
  return getSupplier(shopId, Number(r.lastInsertRowid));
}

export function updateSupplier(shopId, id, patch) {
  if (!getSupplier(shopId, id)) throw new Error(`ما في تاجر رقم ${id}`);
  const map = {
    name: patch.name, notes: patch.notes, active: patch.active, address: patch.address,
    phone: patch.phone !== undefined ? normPhone(patch.phone) : undefined,
    visit_days: patch.visit_days !== undefined ? parseVisitDays(patch.visit_days).join(",") : undefined,
  };
  for (const [k, v] of Object.entries(map)) {
    if (v !== undefined) run(`UPDATE suppliers SET ${k} = ? WHERE id = ?`, v, id);
  }
  return getSupplier(shopId, id);
}

export const getSupplier = (shopId, id) =>
  one("SELECT * FROM suppliers WHERE shop_id = ? AND id = ?", shopId, id);

export function listSuppliers(shopId) {
  return all("SELECT * FROM suppliers WHERE shop_id = ? AND active = 1 ORDER BY name", shopId)
    .map((s) => ({ ...s, debt: supplierDebt(shopId, s.id) }));
}

/** الدين للتاجر = المشتريات - الدفعات. adjust = تصحيح بإيد صاحب المحل، سالب أو موجب */
export function supplierDebt(shopId, supplierId) {
  const r = one(
    `SELECT IFNULL(SUM(CASE WHEN kind IN ('purchase','adjust') THEN amount ELSE -amount END),0) AS debt
     FROM supplier_ledger WHERE shop_id = ? AND supplier_id = ?`, shopId, supplierId);
  return round2(r.debt);
}

export function totalSupplierDebt(shopId) {
  const r = one(
    `SELECT IFNULL(SUM(CASE WHEN kind IN ('purchase','adjust') THEN amount ELSE -amount END),0) AS debt
     FROM supplier_ledger WHERE shop_id = ?`, shopId);
  return round2(r.debt);
}

export function supplierStatement(shopId, supplierId, limit = 20) {
  return all("SELECT * FROM supplier_ledger WHERE shop_id = ? AND supplier_id = ? ORDER BY id DESC LIMIT ?",
    shopId, supplierId, limit);
}

/**
 * بضاعة وصلت من تاجر: بتزيد المخزون، بتحدّث سعر التكلفة، وبتسجل الدين.
 * items: [{product_id} أو {name, sell_price, category, min_quantity}, quantity, unit_cost]
 * keepSupplier = شراء بدون مورد: المنتج بيضل على مورده
 */
export function recordPurchase(shopId, { supplier_id, items, paid = 0, note, discount=0, invoice_no, keepSupplier=false }) {
  const shop = getShop(shopId);
  if (!getSupplier(shopId, supplier_id)) throw new Error(`ما في تاجر رقم ${supplier_id}`);
  if (!Array.isArray(items) || !items.length) throw new Error("ما في بضاعة");
  return tx(() => {
    let total = 0;
    const lines = [];
    for (const it of items) {
      const qty = Number(it.quantity);
      const cost = Number(it.unit_cost);
      if (!Number.isSafeInteger(qty) || qty <= 0 || it.unit_cost==null || it.unit_cost==="" || !Number.isFinite(cost) || cost<0) throw new Error("كل قطعة بدها كمية وسعر تكلفة");
      let p = it.product_id ? getProduct(shopId, it.product_id) : null;
      if (it.product_id && !p) throw new Error(`ما في منتج رقم ${it.product_id}`);
      if (!p) {
        p = one("SELECT * FROM products WHERE shop_id = ? AND active = 1 AND name = ?", shopId, it.name);
      }
      if (!p) {
        p = addProduct(shopId, {
          name: it.name, category: it.category, cost_price: cost, sell_price: it.sell_price || 0,
          quantity: 0, min_quantity: it.min_quantity || 0, supplier_id: keepSupplier ? null : supplier_id, online: it.online,
        });
      }
      run("INSERT INTO stock_movements (shop_id, product_id, qty_delta, reason) VALUES (?,?,?, 'purchase')", shopId, p.id, qty);
      run(`UPDATE products SET quantity = quantity + ?, cost_price = ?, supplier_id = ?,
           sell_price = CASE WHEN ? > 0 THEN ? ELSE sell_price END, updated_at = datetime('now') WHERE id = ?`,
        qty, cost, keepSupplier ? p.supplier_id : supplier_id, Number(it.sell_price || 0), Number(it.sell_price || 0), p.id);
      total += qty * cost;
      lines.push({ product_id: p.id, name: p.name, quantity: qty, unit_cost: cost });
    }
    total = round2(total);
    const d = localDate(shop.timezone);
    const desc = note || lines.map((l) => `\u2068${l.quantity}× ${l.name}\u2069`).join("، ");
    const invoice = run("INSERT INTO supplier_ledger (shop_id, supplier_id, kind, amount, note, local_date, invoice_no) VALUES (?,?,?,?,?,?,?)",
      shopId, supplier_id, "purchase", total, desc, d, String(invoice_no ?? "").trim() || null);
    for (const line of lines) savePrice(shopId,line.product_id,supplier_id,line.unit_cost,line.quantity,"purchase",Number(invoice.lastInsertRowid));
    if (!Number.isFinite(Number(paid)) || Number(paid)<0) throw new Error("الدفعة غير صالحة");
    const invoiceId = Number(invoice.lastInsertRowid);
    saveDiscount(shopId,supplier_id,discount,total,d,"خصم شراء",invoiceId);
    if (Number(paid) > 0) {
      run("INSERT INTO supplier_ledger (shop_id, supplier_id, kind, amount, note, local_date, invoice_id) VALUES (?,?,?,?,?,?,?)",
        shopId, supplier_id, "payment", Number(paid), "دفعة مع البضاعة", d, invoiceId);
    }
    return { invoice_id: invoiceId, total, paid: Number(paid) || 0, lines, debt_now: supplierDebt(shopId, supplier_id) };
  });
}

function saveDiscount(shopId,supplierId,discount,max,date,note,invoiceId=null) {
  const value=Number(discount);
  if (!Number.isFinite(value) || value<0 || value>max) throw new Error("تحقق من مبلغ الخصم");
  if (value>0) run("INSERT INTO supplier_ledger (shop_id,supplier_id,kind,amount,note,local_date,invoice_id) VALUES (?,?,'discount',?,?,?,?)",
    shopId,supplierId,round2(value),note,date,invoiceId);
}

export function recordSupplierPayment(shopId, supplierId, amount, note, discount=0, invoiceId=null) {
  const shop = getShop(shopId);
  if (!getSupplier(shopId, supplierId)) throw new Error(`ما في تاجر رقم ${supplierId}`);
  if (!Number.isFinite(Number(amount))||!(Number(amount) > 0)) throw new Error("المبلغ لازم يكون أكبر من صفر");
  return tx(()=>{
  saveDiscount(shopId,supplierId,discount,Math.max(0,round2(supplierDebt(shopId,supplierId)-Number(amount))),localDate(shop.timezone),"خصم دفعة",invoiceId);
  const { lastInsertRowid } = run("INSERT INTO supplier_ledger (shop_id, supplier_id, kind, amount, note, local_date, invoice_id) VALUES (?,?,?,?,?,?,?)",
    shopId, supplierId, "payment", Number(amount), note || "دفعة", localDate(shop.timezone), invoiceId);
  return { id: Number(lastInsertRowid), paid: Number(amount), debt_now: supplierDebt(shopId, supplierId) };
  });
}

export function suppliersVisitingOn(shopId, weekday) {
  return all("SELECT * FROM suppliers WHERE shop_id = ? AND active = 1", shopId)
    .filter((s) => parseVisitDays(s.visit_days).includes(weekday));
}

// ---------- سؤال التجار عن سعر قطعة ----------

export function createInquiry(shopId, { supplier_id, part_name, repair_id }) {
  const r = run("INSERT INTO part_inquiries (shop_id, supplier_id, part_name, repair_id) VALUES (?,?,?,?)",
    shopId, supplier_id, part_name, repair_id || null);
  return getInquiry(shopId, Number(r.lastInsertRowid));
}

export const getInquiry = (shopId, id) =>
  one(`SELECT i.*, s.name AS supplier_name, s.phone AS supplier_phone FROM part_inquiries i
       JOIN suppliers s ON s.id = i.supplier_id WHERE i.shop_id = ? AND i.id = ?`, shopId, id);

export function answerInquiry(shopId, id, { available, price, eta, note }) {
  const inq = getInquiry(shopId, id);
  if (!inq) throw new Error(`ما في سؤال رقم ${id}`);
  run(`UPDATE part_inquiries SET status = ?, price = ?, eta = ?, reply_note = ?, updated_at = datetime('now') WHERE id = ?`,
    available === false ? "unavailable" : "answered", price ?? null, eta ?? null, note ?? null, id);
  return getInquiry(shopId, id);
}

export const openInquiriesForSupplier = (shopId, supplierId) =>
  all("SELECT * FROM part_inquiries WHERE shop_id = ? AND supplier_id = ? AND status = 'asked' ORDER BY id",
    shopId, supplierId);

export const inquiriesForRepair = (shopId, repairId) =>
  all(`SELECT i.*, s.name AS supplier_name FROM part_inquiries i JOIN suppliers s ON s.id = i.supplier_id
       WHERE i.shop_id = ? AND i.repair_id = ? ORDER BY i.id`, shopId, repairId);

export const openInquiries = (shopId) =>
  all(`SELECT i.*, s.name AS supplier_name FROM part_inquiries i JOIN suppliers s ON s.id = i.supplier_id
       WHERE i.shop_id = ? AND i.status = 'asked' ORDER BY i.id`, shopId);

// ---------- الطلبيات من التجار ----------

export function createSupplierOrder(shopId, o) {
  const r = run(
    `INSERT INTO supplier_orders (shop_id, supplier_id, repair_id, product_id, item_name, quantity, unit_cost, eta)
     VALUES (?,?,?,?,?,?,?,?)`,
    shopId, o.supplier_id, o.repair_id || null, o.product_id || null, o.item_name,
    Math.trunc(Number(o.quantity || 1)), o.unit_cost ?? null, o.eta || null);
  return getSupplierOrder(shopId, Number(r.lastInsertRowid));
}

export const getSupplierOrder = (shopId, id) =>
  one(`SELECT o.*, s.name AS supplier_name, s.phone AS supplier_phone FROM supplier_orders o
       JOIN suppliers s ON s.id = o.supplier_id WHERE o.shop_id = ? AND o.id = ?`, shopId, id);

export function updateSupplierOrder(shopId, id, patch) {
  if (!getSupplierOrder(shopId, id)) throw new Error(`ما في طلبية رقم ${id}`);
  for (const k of ["status", "eta", "unit_cost"]) {
    if (patch[k] !== undefined) run(`UPDATE supplier_orders SET ${k} = ?, updated_at = datetime('now') WHERE id = ?`, patch[k], id);
  }
  return getSupplierOrder(shopId, id);
}

export const openOrdersForSupplier = (shopId, supplierId) =>
  all("SELECT * FROM supplier_orders WHERE shop_id = ? AND supplier_id = ? AND status IN ('ordered','confirmed') ORDER BY id",
    shopId, supplierId);

export const openOrders = (shopId) =>
  all(`SELECT o.*, s.name AS supplier_name FROM supplier_orders o JOIN suppliers s ON s.id = o.supplier_id
       WHERE o.shop_id = ? AND o.status IN ('ordered','confirmed') ORDER BY o.id`, shopId);

/** قطعة وصلت لتصليح (مش للمخزون): بتسجّل الدين على التاجر بس */
export function recordSupplierCharge(shopId, supplierId, amount, note) {
  const shop = getShop(shopId);
  if (!getSupplier(shopId, supplierId)) throw new Error(`ما في تاجر رقم ${supplierId}`);
  if (!(Number(amount) > 0)) throw new Error("المبلغ لازم يكون أكبر من صفر");
  run("INSERT INTO supplier_ledger (shop_id, supplier_id, kind, amount, note, local_date) VALUES (?,?,?,?,?,?)",
    shopId, supplierId, "purchase", round2(Number(amount)), note || "قطعة تصليح", localDate(shop.timezone));
  return { charged: round2(Number(amount)), debt_now: supplierDebt(shopId, supplierId) };
}
