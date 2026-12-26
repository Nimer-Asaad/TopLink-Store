// المرتجع للمورد من الواتساب: القطعة بتطلع من المخزون، ويا بتستنى بدالها (الحساب ما بيتغيّر) يا حقها بينزل من حسابه.
import { all, one, run } from "../db.js";
import { localDate, round2 } from "../util.js";
import { agorot, brief, fail, findSupplier, once, realSuppliers, text, whole } from "./bot-bills.js";
import { getProduct, logMovement } from "./inventory.js";
import { getShop } from "./shops.js";
import { returnPurchase } from "./shop-suppliers.js";
import { getSupplier, supplierDebt } from "./suppliers.js";
import { ledgerVoucher, swapVoucher } from "./vouchers.js";

const today = (shopId) => localDate(getShop(shopId).timezone);
const LEFT = "(r.quantity - r.settled)";

/** المرتجعات اللي لسا بتستنى بدالها، لمورد واحد أو للكل. الأقدم أول. */
export function openReturns(shopId, body) {
  const name = text(body?.supplier, 100), suppliers = realSuppliers(shopId);
  const supplier = suppliers.find((s) => s.id === body?.supplier_id) ?? (name ? findSupplier(suppliers, name) : null);
  if (name && !supplier) return { supplier: null, items: [] };
  const items = all(`SELECT r.id, r.supplier_id, s.name AS supplier, p.name, ${LEFT} AS quantity, r.unit_cost, r.reason, r.local_date AS date
    FROM supplier_returns r JOIN suppliers s ON s.id = r.supplier_id JOIN products p ON p.id = r.product_id
    WHERE r.shop_id = ? AND ${LEFT} > 0 AND (? IS NULL OR r.supplier_id = ?) ORDER BY s.name, r.id LIMIT 200`, shopId, supplier?.id ?? null, supplier?.id ?? null);
  return { supplier: brief(supplier) ?? null, items: items.map(({ unit_cost, ...i }) => ({ ...i, price: agorot(unit_cost) })) };
}

/** حق قطع رجعت: من فاتورة شرائها إذا لسا فيها، وإلا على الحساب لحاله. taken = المخزون نقص معها. */
function credit(shopId, supplierId, p, quantity, price, { stock }) {
  const line = stock && p.quantity >= quantity && one(`SELECT l.id, l.ledger_id FROM supplier_prices l JOIN supplier_ledger b ON b.id = l.ledger_id
    WHERE b.shop_id = ? AND b.supplier_id = ? AND b.kind = 'purchase' AND l.kind = 'purchase' AND l.product_id = ? AND ABS(l.unit_cost - ?) < 0.005
      AND l.quantity - (SELECT IFNULL(SUM(quantity),0) FROM purchase_returns WHERE line_id = l.id) >= ? ORDER BY l.id DESC`, shopId, supplierId, p.id, price / 100, quantity);
  if (line) return { id: returnPurchase(shopId, line.ledger_id, { items: [{ line_id: line.id, quantity }] }).id, taken: true };
  const { lastInsertRowid } = run("INSERT INTO supplier_ledger (shop_id, supplier_id, kind, amount, note, local_date) VALUES (?,?,'return',?,?,?)", shopId, supplierId, round2(quantity * price / 100), `\u2068${quantity}× ${p.name}\u2069`, today(shopId));
  return { id: Number(lastInsertRowid), taken: false };
}

/** way: "swap" بيستنى بدالها، "money" خصم من حسابه. إذا المكتوب بالمخزون أقل، بينقص الموجود بس. */
export function enterReturn(shopId, body) {
  const { quantity, price, way } = body ?? {}, supplier = getSupplier(shopId, body?.supplier_id), p = body?.product_id ? getProduct(shopId, body.product_id) : null;
  if (!supplier?.active) throw fail(400, "المورد");
  if (!p?.active) throw fail(400, "المنتج مش موجود");
  if (!whole(quantity, 1, 10000) || !whole(price, 0) || !["swap", "money"].includes(way) || (way === "money" && !price)) throw fail(400, "الكمية أو السعر مش مزبوطين");
  return once(shopId, body.key, "مرتجع لمورد من الواتساب", () => {
    const taken = Math.max(0, Math.min(p.quantity, quantity));
    const counted = way === "money" ? credit(shopId, supplier.id, p, quantity, price, { stock: true }) : null;
    const id = Number(run("INSERT INTO supplier_returns (shop_id, supplier_id, product_id, quantity, settled, unit_cost, reason, way, local_date) VALUES (?,?,?,?,?,?,?,?,?)",
      shopId, supplier.id, p.id, quantity, way === "money" ? quantity : 0, price / 100, text(body.reason, 200) || null, way, today(shopId)).lastInsertRowid);
    if (taken && !counted?.taken) {
      run("UPDATE products SET quantity = quantity - ? WHERE id = ?", taken, p.id);
      logMovement(shopId, p.id, -taken, "supplier_return", id);
    }
    const receipt = (counted ? ledgerVoucher(shopId, counted.id) : swapVoucher(shopId, id)).number;
    return { id, receipt, supplier: supplier.name, name: p.name, quantity, taken, stock: getProduct(shopId, p.id).quantity, debt: agorot(supplierDebt(shopId, supplier.id)) };
  });
}

/** how: "arrived" وصل بدالها فبتدخل المخزون، "money" المورد خصم حقها بدل البدل */
export function settleReturn(shopId, body) {
  const r = one("SELECT * FROM supplier_returns WHERE shop_id = ? AND id = ?", shopId, Number(body?.id) || 0), how = body?.how;
  if (!r) throw fail(404, "ما لقيت المرتجع");
  if (!["arrived", "money"].includes(how)) throw fail(400, "how");
  return once(shopId, body.key, how === "arrived" ? "وصل بدل مرتجع" : "خصم مرتجع من حساب مورد", () => {
    const left = r.quantity - r.settled, quantity = body.quantity ?? left, p = getProduct(shopId, r.product_id);
    if (!left) throw fail(409, "هاد المرتجع مسكّر من قبل");
    if (!whole(quantity, 1, left)) throw fail(400, `ضايل منه ${left} بس`);
    run("UPDATE supplier_returns SET settled = settled + ? WHERE id = ?", quantity, r.id);
    if (how === "money") {
      if (!r.unit_cost) throw fail(400, "ما إله تكلفة، فما بنعرف قديش ننزّل");
      credit(shopId, r.supplier_id, p, quantity, agorot(r.unit_cost), { stock: false });
    } else {
      run("UPDATE products SET quantity = quantity + ? WHERE id = ?", quantity, p.id);
      logMovement(shopId, p.id, quantity, "supplier_return", r.id);
    }
    return { supplier: getSupplier(shopId, r.supplier_id).name, name: p.name, quantity, left: left - quantity, stock: getProduct(shopId, p.id).quantity, debt: agorot(supplierDebt(shopId, r.supplier_id)) };
  });
}
