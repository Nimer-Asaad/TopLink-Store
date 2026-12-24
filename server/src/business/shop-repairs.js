// صيانة المحل: أجرة شغل + قطع (من المخزون أو من برّا)، دفعة عند الاستلام، والباقي عند التسليم أو دين.
import { all, one, run, tx } from "../db.js";
import { normPhone, round2 } from "../util.js";
import { getProduct, getSale, logMovement, recordSale } from "./inventory.js";
import { getRepair, updateRepair } from "./repairs.js";
import { notOld } from "./shop-history.js";
import { agorot, amount } from "./shop-sales.js";
import { recordSupplierCharge } from "./suppliers.js";

/** الحالات اللي بتنختار باليد. التسليم والإلغاء إلهم كبساتهم. */
const STAGES = ["received", "checking", "part_ordered", "in_repair", "ready"];
/** الحالة تغيّرت: البوت بيخبّر الزبون (repair-news.js). الرجوع لورا ما بينبعث. */
function moved(id, before, after) {
  const order = [...STAGES, "delivered"];
  const back = after !== "cancelled" && order.indexOf(after) < order.indexOf(before);
  if (back) run("UPDATE repairs SET customer_told = CASE WHEN stage_sent = ? THEN customer_told END, stage_sent = ? WHERE id = ?", after, after, id);
  else if (before !== after) run("UPDATE repairs SET stage_at = datetime('now') WHERE id = ?", id);
}
const FIELDS = ["customer_name", "customer_phone", "device", "model", "imei", "issue", "due_at", "notes"];
const partsOf = (id) => all("SELECT * FROM repair_parts WHERE repair_id = ? ORDER BY id", id);

export function repairDetails(shopId, id) {
  const r = getRepair(shopId, id);
  if (!r) throw Object.assign(new Error(`ما في تصليح رقم ${id}`), { status: 404 });
  const parts = partsOf(id);
  return {
    ...r, parts, parts_total: round2(parts.reduce((n, p) => n + p.quantity * p.unit_price, 0)),
    debt: round2(one("SELECT SUM(amount - paid) AS n FROM customer_debts WHERE shop_id = ? AND settled = 0 AND source_type = 'repair' AND source_id = ?", shopId, id).n),
    paid: r.sale_id ? getSale(shopId, r.sale_id)?.paid ?? r.deposit : r.deposit,
  };
}

export function listShopRepairs(shopId, { state = "open", q = "" } = {}) {
  const word = `%${String(q).trim()}%`;
  const where = { open: "status NOT IN ('delivered','cancelled','rejected')", ready: "status = 'ready'", delivered: "status = 'delivered'", cancelled: "status IN ('cancelled','rejected')", all: "1" }[state] ?? "1";
  return all(
    `SELECT id FROM repairs WHERE shop_id = ? AND ${where} AND (CAST(id AS TEXT) = ? OR IFNULL(customer_name,'') LIKE ? OR customer_phone LIKE ?
       OR device LIKE ? OR IFNULL(model,'') LIKE ? OR IFNULL(imei,'') LIKE ?) ORDER BY id DESC LIMIT 300`,
    shopId, String(q).trim(), word, word, word, word, word).map((r) => repairDetails(shopId, r.id));
}

/** السعر = الشغل + القطع - الخصم، وتكلفة القطع معه مشان التقارير */
function reprice(shopId, id) {
  const r = getRepair(shopId, id);
  const parts = partsOf(id);
  const sum = (key) => parts.reduce((n, p) => n + agorot(p[key]) * p.quantity, 0);
  run("UPDATE repairs SET price = ?, part_cost = ?, part_name = ?, updated_at = datetime('now') WHERE id = ?",
    (agorot(r.labor) + sum("unit_price") - agorot(r.discount)) / 100, sum("unit_cost") / 100, parts.map((p) => p.name).join("، ") || null, id);
  return repairDetails(shopId, id);
}

function opened(shopId, id) {
  const r = getRepair(shopId, id);
  if (!r) throw new Error(`ما في تصليح رقم ${id}`);
  if (["delivered", "cancelled", "rejected"].includes(r.status)) throw new Error(`التصليح ${r.status_label}، ما بيتعدل`);
  return r;
}

/** جديد (بدون id) أو تعديل. التلفون مش لازم، بس بدونه ما بيقدر البوت يخبّر الزبون. */
export function saveRepair(shopId, id, body) {
  const old = id && opened(shopId, id);
  const r = { ...old, ...body };
  const text = Object.fromEntries(FIELDS.map((k) => [k, String(r[k] ?? "").trim() || null]));
  if (!text.customer_name || !text.device || !text.issue) throw new Error("لازم اسم الزبون والجهاز والمشكلة");
  text.customer_phone = normPhone(text.customer_phone);
  if (text.due_at && !Number.isFinite(Date.parse(text.due_at))) throw new Error("موعد غير صالح");
  const labor = amount(r.labor, "أجرة التصليح") / 100, deposit = amount(r.deposit, "المدفوع مقدم") / 100;
  return tx(() => {
    const rowId = id || Number(run("INSERT INTO repairs (shop_id, customer_phone, device, issue) VALUES (?,?,?,?)", shopId, text.customer_phone, text.device, text.issue).lastInsertRowid);
    if (!id) moved(rowId, null, "received");
    for (const [k, v] of Object.entries({ ...text, labor, deposit })) run(`UPDATE repairs SET ${k} = ? WHERE id = ?`, v, rowId);
    return reprice(shopId, rowId);
  });
}

export function setRepairStage(shopId, id, status) {
  const before = opened(shopId, id).status;
  if (!STAGES.includes(status)) throw new Error("حالة غير معروفة");
  updateRepair(shopId, id, { status });
  moved(id, before, status);
  return repairDetails(shopId, id);
}

/** قطعة من المخزون {product_id}، أو من برّا {name, unit_cost, supplier_id}. إلها مورد = تكلفتها بتنحسب على حسابه. */
export function addPart(shopId, id, { product_id, name, quantity = 1, unit_price, unit_cost, supplier_id }) {
  opened(shopId, id);
  const qty = Number(quantity);
  if (!Number.isSafeInteger(qty) || qty <= 0) throw new Error("الكمية غلط");
  return tx(() => {
    let part, ledger = null;
    if (product_id) {
      const p = getProduct(shopId, product_id);
      if (!p || !p.active) throw new Error("القطعة مش موجودة");
      if (p.quantity < qty) throw new Error(`"${p.name}" موجود منه ${p.quantity} بس`);
      run("UPDATE products SET quantity = quantity - ? WHERE id = ?", qty, p.id);
      logMovement(shopId, p.id, -qty, "repair_part", id);
      part = { product_id: p.id, name: p.name, price: amount(unit_price ?? p.sell_price, "سعر القطعة"), cost: agorot(p.cost_price) };
    } else {
      part = { product_id: null, name: String(name ?? "").trim(), price: amount(unit_price, "سعر القطعة"), cost: amount(unit_cost, "تكلفة القطعة") };
      if (!part.name) throw new Error("اكتب اسم القطعة");
      if (supplier_id && part.cost) {
        recordSupplierCharge(shopId, Number(supplier_id), (part.cost * qty) / 100, `قطعة لتصليح #${id}: ${part.name}`);
        ledger = one("SELECT MAX(id) AS id FROM supplier_ledger WHERE shop_id = ?", shopId).id;
      }
    }
    run("INSERT INTO repair_parts (repair_id, product_id, name, quantity, unit_price, unit_cost, ledger_id) VALUES (?,?,?,?,?,?,?)",
      id, part.product_id, part.name, qty, part.price / 100, part.cost / 100, ledger);
    return reprice(shopId, id);
  });
}

function dropPart(shopId, part) {
  if (part.product_id) {
    run("UPDATE products SET quantity = quantity + ? WHERE id = ?", part.quantity, part.product_id);
    logMovement(shopId, part.product_id, part.quantity, "repair_part_removed", part.repair_id);
  }
  run("DELETE FROM repair_parts WHERE id = ?", part.id);
  if (part.ledger_id) run("DELETE FROM supplier_ledger WHERE shop_id = ? AND id = ?", shopId, part.ledger_id);
}

export function removePart(shopId, id, partId) {
  opened(shopId, id);
  const part = one("SELECT * FROM repair_parts WHERE id = ? AND repair_id = ?", partId, id);
  if (!part) throw new Error("القطعة مش موجودة");
  return tx(() => { dropPart(shopId, part); return reprice(shopId, id); });
}

/** تسليم الجهاز: بيصير فاتورة صيانة، واللي ما اندفع دين على الزبون */
export function deliverRepair(shopId, id, { labor, discount, paid, payment_method = "cash", due_date }) {
  const r = opened(shopId, id);
  const work = amount(labor ?? r.labor, "أجرة التصليح"), off = amount(discount, "الخصم"), now = amount(paid, "المدفوع");
  return tx(() => {
    run("UPDATE repairs SET labor = ?, discount = ? WHERE id = ?", work / 100, off / 100, id);
    const ready = reprice(shopId, id);
    const total = agorot(ready.price);
    if (total < 0) throw new Error("الخصم أكبر من السعر");
    const deposit = agorot(r.deposit), given = deposit + now;
    const sale = recordSale(shopId, {
      // القطع طلعت من المخزون لما انحطت على التصليح
      items: [
        { name: `تصليح ${r.device}${r.model ? ` ${r.model}` : ""}`, quantity: 1, unit_price: work / 100 },
        ...ready.parts.map((p) => ({ name: p.name, quantity: p.quantity, unit_price: p.unit_price, unit_cost: p.unit_cost })),
      ],
      discount: off / 100, paid: Math.min(given, total) / 100, payment_method, source: "repair", repair_id: id,
      customer_name: r.customer_name, customer_phone: r.customer_phone || null, note: `تصليح #${id}: ${r.device}`,
    });
    if (due_date) run("UPDATE customer_debts SET due_date = ? WHERE shop_id = ? AND source_type = 'repair' AND source_id = ?", due_date, shopId, id);
    run("UPDATE repairs SET sale_id = ? WHERE id = ?", sale.id, id);
    updateRepair(shopId, id, { status: "delivered" });
    moved(id, r.status, "delivered");
    return { repair: repairDetails(shopId, id), change: Math.max(0, given - total) / 100, owed: Math.max(0, total - given) / 100 };
  });
}

/** تسليم بالغلط: الجهاز بيرجع "جاهز" والفاتورة ودينها بينشالوا */
export function undoDelivery(shopId, id) {
  const r = getRepair(shopId, id);
  notOld(r);
  if (r?.status !== "delivered" || !r.sale_id) throw new Error("هاد التصليح ما تسلّم من هون");
  if (one("SELECT 1 FROM customer_debts WHERE shop_id = ? AND source_type = 'repair' AND source_id = ? AND paid > 0", shopId, id)) throw new Error("الزبون دفع من دين هاد التصليح، فما بينلغى التسليم");
  return tx(() => {
    run("DELETE FROM customer_debts WHERE shop_id = ? AND source_type = 'repair' AND source_id = ?", shopId, id);
    run("DELETE FROM sale_items WHERE sale_id = ?", r.sale_id);
    run("DELETE FROM sales WHERE shop_id = ? AND id = ?", shopId, r.sale_id);
    run("UPDATE repairs SET sale_id = NULL, discount = 0 WHERE id = ?", id);
    updateRepair(shopId, id, { status: "ready" });
    moved(id, "delivered", "ready");
    return reprice(shopId, id);
  });
}

/** إلغاء: القطع بترجع للمخزون، والمدفوع مقدم بيرجع للزبون */
export function cancelRepair(shopId, id) {
  const r = opened(shopId, id);
  return tx(() => {
    for (const p of partsOf(id)) dropPart(shopId, p);
    run("UPDATE repairs SET deposit = 0 WHERE id = ?", id);
    updateRepair(shopId, id, { status: "cancelled" });
    moved(id, r.status, "cancelled");
    return { repair: reprice(shopId, id), cash_back: r.deposit };
  });
}
