// موردين المحل: كشف الحساب، تفاصيل فواتير الشراء، الإرجاع للمورد، والنواقص.
import { all, one, run, tx } from "../db.js";
import { localDate, round2 } from "../util.js";
import { getProduct, logMovement } from "./inventory.js";
import { getShop } from "./shops.js";
import { getSupplier, supplierDebt } from "./suppliers.js";

/** سطور فاتورة شراء، وكم رجع من كل سطر */
const linesOf = (invoiceId) => all(
  `SELECT l.id, l.product_id, p.name, l.quantity, l.unit_cost, (SELECT IFNULL(SUM(quantity),0) FROM purchase_returns WHERE line_id = l.id) AS returned
   FROM supplier_prices l JOIN products p ON p.id = l.product_id WHERE l.ledger_id = ? AND l.kind = 'purchase' ORDER BY l.id`, invoiceId);

export function supplierAccount(shopId, id) {
  const supplier = getSupplier(shopId, id);
  if (!supplier) throw Object.assign(new Error("ما في مورد"), { status: 404 });
  const rows = all("SELECT * FROM supplier_ledger WHERE shop_id = ? AND supplier_id = ? ORDER BY id DESC LIMIT 300", shopId, id);
  return { supplier, debt: supplierDebt(shopId, id), entries: rows.map((e) => ({ ...e, lines: e.kind === "purchase" ? linesOf(e.id) : [] })) };
}

/** items: [{line_id, quantity}]. القطع بتطلع من المخزون وحقها بينزل من حسابه. */
export function returnPurchase(shopId, invoiceId, { items, note }) {
  const invoice = one("SELECT * FROM supplier_ledger WHERE shop_id = ? AND id = ? AND kind = 'purchase'", shopId, invoiceId);
  if (!invoice) throw new Error("ما في فاتورة شراء بهاد الرقم");
  const lines = linesOf(invoiceId);
  return tx(() => {
    let total = 0;
    const back = [];
    for (const i of items ?? []) {
      const quantity = Number(i.quantity || 0);
      if (!quantity) continue;
      const line = lines.find((l) => l.id === Number(i.line_id));
      if (!line) throw new Error("القطعة مش بهاي الفاتورة");
      if (!Number.isSafeInteger(quantity) || quantity < 0 || quantity > line.quantity - line.returned) throw new Error(`"${line.name}": بيرجع منه ${line.quantity - line.returned} بس`);
      const have = getProduct(shopId, line.product_id).quantity;
      if (have < quantity) throw new Error(`"${line.name}" موجود منه ${have} بس`);
      back.push({ ...line, quantity });
      line.returned += quantity;
      total += line.unit_cost * quantity;
    }
    if (!back.length) throw new Error("اختار شو بدك ترجّع");
    const ledgerId = Number(run("INSERT INTO supplier_ledger (shop_id, supplier_id, kind, amount, note, local_date, invoice_id) VALUES (?,?,'return',?,?,?,?)",
      shopId, invoice.supplier_id, round2(total), note || back.map((b) => `\u2068${b.quantity}× ${b.name}\u2069`).join("، "), localDate(getShop(shopId).timezone), invoiceId).lastInsertRowid);
    for (const b of back) {
      run("UPDATE products SET quantity = quantity - ? WHERE id = ?", b.quantity, b.product_id);
      logMovement(shopId, b.product_id, -b.quantity, "purchase_return", ledgerId);
      run("INSERT INTO purchase_returns (line_id, ledger_id, quantity) VALUES (?,?,?)", b.id, ledgerId, b.quantity);
    }
    return { total: round2(total), debt_now: supplierDebt(shopId, invoice.supplier_id) };
  });
}

/** دفعة أو خصم انكتبوا بالغلط */
export function removePayment(shopId, id) {
  if (!run("DELETE FROM supplier_ledger WHERE shop_id = ? AND id = ? AND kind IN ('payment','discount')", shopId, id).changes) throw new Error("بس الدفعات والخصومات بتنحذف");
}

export const wantedItems = (shopId) => all("SELECT * FROM wanted_items WHERE shop_id = ? ORDER BY status DESC, id DESC", shopId);

export function saveWanted(shopId, { id, name, quantity, note, status }) {
  if (id) {
    if (!["wanted", "ordered"].includes(status)) throw new Error("حالة غير معروفة");
    run("UPDATE wanted_items SET status = ? WHERE shop_id = ? AND id = ?", status, shopId, id);
    return;
  }
  const clean = String(name ?? "").trim(), qty = Number(quantity || 1);
  if (!clean || !Number.isSafeInteger(qty) || qty <= 0) throw new Error("اكتب الاسم والكمية");
  run("INSERT INTO wanted_items (shop_id, name, quantity, note) VALUES (?,?,?,?)", shopId, clean, qty, String(note ?? "").trim() || null);
}
export const removeWanted = (shopId, id) => void run("DELETE FROM wanted_items WHERE shop_id = ? AND id = ?", shopId, id);
