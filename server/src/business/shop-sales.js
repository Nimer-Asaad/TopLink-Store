// البيع جوّا المحل: سلة فيها بضاعة وخدمات، وإرجاع الفواتير. الحسابات بالأغورة مشان ما تطلع كسور.
import { all, one, run, tx } from "../db.js";
import { localDate, normPhone, round2 } from "../util.js";
import { forgive, forgiveDebt } from "./customers.js";
import { getProduct, getSale, logMovement, recordSale } from "./inventory.js";
import { ONLINE } from "./reports.js";
import { addService } from "./services.js";
import { getShop } from "./shops.js";
import { oldDebts, oldProduct } from "./shop-history.js";

export const agorot = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100);
export const amount = (value, what) => {
  const n = agorot(value);
  if (!Number.isSafeInteger(n) || n < 0) throw new Error(`${what}: رقم غلط`);
  return n;
};
const METHODS = ["cash", "card", "transfer"];

/** أول قطعة سعرها بعد حصتها من الخصم بيصير تحت التكلفة. اللي سعرها الأصلي تحت التكلفة بتنباع بسعرها. */
function belowCost(lines, discount) {
  const subtotal = lines.reduce((n, l) => n + l.price * l.quantity, 0);
  for (const l of lines) {
    const gross = l.price * l.quantity;
    const net = Math.trunc((gross - (subtotal ? Math.round((discount * gross) / subtotal) : 0)) / l.quantity);
    const floor = l.listed > 0 ? Math.min(l.cost, l.listed) : l.cost;
    if (net < floor) return { name: l.name, gap: floor - net };
  }
  return null;
}

/**
 * بيع من نقطة البيع. items: [{product_id, quantity, unit_price}]، services: [{plan, amount, reference, note}]،
 * أو {op: {provider, ref}, amount} لعملية من تقرير الموقع، والربح = اللي دفعه الزبون ناقص تكلفتها.
 * paid = اللي دفعه الزبون (فاضي = كامل). بيسدد البضاعة أول وبعدها الخدمات، والباقي دين.
 */
export function checkout(shopId, { items = [], services = [], discount, paid, payment_method = "cash", customer_name, customer_phone, due_date, key }) {
  if (!Array.isArray(items) || !Array.isArray(services) || !(items.length + services.length)) throw new Error("السلة فاضية");
  if (!METHODS.includes(payment_method)) throw new Error("طريقة الدفع غير معروفة");
  const customer = { customer_name: String(customer_name ?? "").trim() || null, customer_phone: normPhone(customer_phone) || null };
  const lines = items.map((i) => {
    const p = getProduct(shopId, i.product_id);
    if (!p || !p.active) throw new Error("في منتج بالسلة انحذف، شيله وجرّب");
    const quantity = Number(i.quantity);
    if (!Number.isSafeInteger(quantity) || quantity <= 0) throw new Error(`"${p.name}": الكمية غلط`);
    const price = amount(i.unit_price ?? p.sell_price, `سعر "${p.name}"`);
    if (!price) throw new Error(`"${p.name}" بدون سعر، اكتب سعره`);
    return { product_id: p.id, name: p.name, quantity, price, listed: agorot(p.sell_price), cost: agorot(p.cost_price) };
  });
  const off = amount(discount, "الخصم");
  const subtotal = lines.reduce((n, l) => n + l.price * l.quantity, 0);
  if (off > subtotal) throw new Error(lines.length ? "الخصم أكبر من مجموع البضاعة" : "الخصم على البضاعة بس، مش على الخدمات");
  const bad = belowCost(lines, off);
  if (bad) throw new Error(`السعر نازل كثير: "${bad.name}" بصير تحت التكلفة بـ ${bad.gap / 100} شيكل للقطعة`);

  return tx(() => {
    if (key) {
      // كبستين على نفس السلة = بيعة وحدة
      if (one("SELECT 1 FROM job_runs WHERE shop_id = ? AND job = 'checkout' AND run_key = ?", shopId, String(key))) throw new Error("هاي البيعة انحفظت من قبل، شوفها بالفواتير");
      run("INSERT INTO job_runs (shop_id, job, run_key) VALUES (?, 'checkout', ?)", shopId, String(key));
    }
    const goods = subtotal - off;
    const done = { sale: null, services: [] };
    const servicesTotal = services.reduce((n, s) => n + amount(s.amount, "مبلغ الخدمة"), 0);
    const total = goods + servicesTotal;
    const given = paid == null || paid === "" ? total : amount(paid, "المدفوع");
    if (given < total && !customer.customer_name && !customer.customer_phone) throw new Error("مش مدفوع كامل: اكتب اسم الزبون مشان نسجّل الدين");
    let left = Math.min(given, total);
    if (lines.length) {
      const now = Math.min(left, goods);
      left -= now;
      const sale = recordSale(shopId, {
        items: lines.map((l) => ({ product_id: l.product_id, quantity: l.quantity, unit_price: l.price / 100 })),
        discount: off / 100, paid: now / 100, payment_method, source: "shop", short: !!getShop(shopId).sell_short, ...customer,
      });
      done.sale = sale;
      if (due_date) run("UPDATE customer_debts SET due_date = ? WHERE shop_id = ? AND source_type = 'sale' AND source_id = ?", due_date, shopId, sale.id);
    }
    for (const s of services) {
      if (!s.plan && !s.op) throw new Error("اختار نوع الخدمة");
      const saved = addService(shopId, { plan: s.plan, op: s.op, amount: s.amount, reference: s.reference, note: s.note, customer_name: customer.customer_name, sale_id: done.sale?.id });
      const cents = agorot(saved.amount);
      const now = Math.min(left, cents);
      left -= now;
      if (now < cents)
        run(`INSERT INTO customer_debts (shop_id, customer_name, customer_phone, source_type, source_id, amount, note, due_date) VALUES (?,?,?,'service',?,?,?,?)`,
          shopId, customer.customer_name, customer.customer_phone, saved.id, (cents - now) / 100, [saved.provider, saved.note].filter(Boolean).join(" · "), due_date || null);
      done.services.push(saved);
    }
    return {
      sale: done.sale && shopSale(shopId, done.sale.id), services: done.services, total: total / 100, paid: Math.min(given, total) / 100,
      change: Math.max(0, given - total) / 100, owed: Math.max(0, total - given) / 100, ...customer,
      low: (done.sale?.low_stock_after ?? []).map((p) => ({ name: p.name, quantity: p.quantity })),
    };
  });
}

/** الفاتورة مع خدماتها، وشو رجع منها، وقديش ضايل دين */
export function shopSale(shopId, id) {
  const sale = getSale(shopId, id);
  if (!sale) throw Object.assign(new Error(`ما في فاتورة رقم ${id}`), { status: 404 });
  return {
    ...sale, online: /_order$/.test(sale.source),
    services: all("SELECT * FROM service_transactions WHERE shop_id = ? AND sale_id = ? AND status = 'done' ORDER BY id", shopId, id),
    returns: all("SELECT * FROM sale_returns WHERE shop_id = ? AND sale_id = ? ORDER BY id", shopId, id).map((r) => ({ ...r, items: JSON.parse(r.items) })),
    debt: round2(one("SELECT SUM(amount - paid) AS n FROM customer_debts WHERE shop_id = ? AND settled = 0 AND source_type = ? AND source_id = ?",
      shopId, sale.repair_id ? "repair" : "sale", sale.repair_id ?? id).n),
    services_debt: round2(one(`SELECT SUM(amount - paid) AS n FROM customer_debts WHERE shop_id = ? AND settled = 0 AND source_type = 'service'
      AND source_id IN (SELECT id FROM service_transactions WHERE shop_id = ? AND sale_id = ? AND status = 'done')`, shopId, shopId, id).n),
  };
}

export function listShopSales(shopId, { from, to, q = "", channel = "" }) {
  const word = `%${String(q).trim()}%`;
  return all(
    `SELECT s.*, (SELECT group_concat(char(8296) || quantity || '× ' || name || char(8297), '، ') FROM sale_items WHERE sale_id = s.id) AS summary FROM sales s
     WHERE shop_id = ? AND local_date BETWEEN ? AND ?
       ${channel === "online" ? `AND ${ONLINE}` : channel === "shop" ? `AND NOT ${ONLINE} AND repair_id IS NULL` : channel === "repair" ? "AND repair_id IS NOT NULL" : `AND NOT ${ONLINE}`}
       AND (CAST(id AS TEXT) = ? OR IFNULL(customer_name,'') LIKE ? OR IFNULL(customer_phone,'') LIKE ?
         OR EXISTS (SELECT 1 FROM sale_items WHERE sale_id = s.id AND name LIKE ?))
     ORDER BY created_at DESC, id DESC LIMIT 500`, shopId, from, to, String(q).trim(), word, word, word)
    .map((s) => ({ ...s, online: /_order$/.test(s.source) }));
}

/**
 * إرجاع قطع من فاتورة: items = [{item_id, quantity}]. القطعة بترجع للمخزون، والمبلغ بعد حصتها من الخصم
 * بينزل من دين الفاتورة أول، والباقي كاش للزبون. فاتورة ما ضل فيها إشي بتنشال. items = "all" = الفاتورة كلها.
 * unknown = قطع من فاتورة قديمة ما لقينا منتجها، فكميتها ما زادت.
 */
export function returnSale(shopId, saleId, items) {
  const sale = getSale(shopId, saleId);
  if (!sale) throw new Error(`ما في فاتورة رقم ${saleId}`);
  if (sale.repair_id) throw new Error("فاتورة الصيانة بتنلغى من شاشة الصيانة");
  // سطر الفاتورة القديمة بدون رقم منتج
  const goods = (l) => l.product_id || sale.old_id;
  const wanted = new Map();
  for (const i of items === "all" ? sale.items.filter(goods).map((l) => ({ item_id: l.id, quantity: l.quantity })) : items ?? []) if (Number(i.quantity)) wanted.set(Number(i.item_id), (wanted.get(Number(i.item_id)) ?? 0) + Number(i.quantity));
  if (!wanted.size) throw new Error("اختار شو رجع");
  const back = [...wanted].map(([id, quantity]) => {
    const line = sale.items.find((x) => x.id === id);
    if (!line) throw new Error("القطعة مش بهاي الفاتورة");
    if (!goods(line)) throw new Error(`"${line.name}" ما بترجع`);
    if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > line.quantity) throw new Error(`"${line.name}": الفاتورة فيها ${line.quantity} بس`);
    return { line, quantity };
  });
  return tx(() => {
    const gross = back.reduce((n, b) => n + agorot(b.line.unit_price) * b.quantity, 0);
    const cost = back.reduce((n, b) => n + agorot(b.line.unit_cost) * b.quantity, 0);
    // الخصم على البضاعة بس، فأجرة التوصيل ما بتدخل بالحصة
    const before = sale.items.reduce((n, l) => n + (goods(l) ? agorot(l.unit_price) * l.quantity : 0), 0);
    const discount = before ? Math.round((agorot(sale.discount) * gross) / before) : 0;
    const refund = gross - discount;
    const unknown = [];
    for (const { line, quantity } of back) {
      if (quantity === line.quantity) run("DELETE FROM sale_items WHERE id = ?", line.id);
      else run("UPDATE sale_items SET quantity = quantity - ? WHERE id = ?", quantity, line.id);
      const product = line.product_id ?? oldProduct(shopId, line.name);
      if (!product) { unknown.push(line.name); continue; }
      run("UPDATE products SET quantity = quantity + ? WHERE id = ?", quantity, product);
      logMovement(shopId, product, quantity, "sale_return", saleId);
    }
    const offDebt = agorot(sale.old_id ? forgive(oldDebts(shopId, sale), refund / 100) : forgiveDebt(shopId, "sale", saleId, refund / 100));
    const cash = refund - offDebt;
    const total = agorot(sale.total) - refund, totalCost = agorot(sale.total_cost) - cost;
    if (one("SELECT 1 FROM sale_items WHERE sale_id = ?", saleId)) {
      // دين اندفع بعدين ما بينحسب بالمدفوع، فاللي رجع ممكن يكون أكثر منه
      run("UPDATE sales SET total = ?, total_cost = ?, profit = ?, discount = ?, paid = ? WHERE id = ?", total / 100, totalCost / 100, (total - totalCost) / 100,
        (agorot(sale.discount) - discount) / 100, Math.max(0, agorot(sale.paid) - cash) / 100, saleId);
    } else run("DELETE FROM sales WHERE id = ?", saleId);
    run("INSERT INTO sale_returns (shop_id, sale_id, items, refund, cash, local_date) VALUES (?,?,?,?,?,?)", shopId, saleId,
      JSON.stringify(back.map((b) => ({ name: b.line.name, quantity: b.quantity, unit_price: b.line.unit_price }))), refund / 100, cash / 100, localDate(getShop(shopId).timezone));
    return { refund: refund / 100, off_debt: offDebt / 100, cash: cash / 100, unknown };
  });
}
