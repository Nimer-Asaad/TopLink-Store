// سجل البيع من برنامج المحل القديم: الفواتير والخدمات والربح الجانبي والصيانة اللي تسلّمت، شهر شهر.
// النقل ما بيلمس المخزون ولا ديون الزباين ولا حساب الموردين (هدول انتقلوا بـ moveShop). الفاتورة القديمة بتنرجع زي أي فاتورة (returnSale).
import { all, run, tx } from "../db.js";
import { localDate, localToWa, round2 } from "../util.js";
import { currentShift } from "./cash.js";
import { shekels, stamp, text } from "./shop-move.js";
import { getShop } from "./shops.js";

const JOB = "move_shop_sales";
const PAY = { cash: "cash", card: "card", transfer: "transfer" };
const SERVICE = { telelink: ["recharge", "telelink"], platform: ["recharge", "platform"], farahnet: ["internet", "farahnet"], fawry: ["bill", "fawry"], electricity: ["electricity", "palpay"], mada: ["bill", "palpay"] };

/** الشهور اللي انتقل سجلها (YYYY-MM) */
export const oldMonths = (shopId) => all("SELECT run_key FROM job_runs WHERE shop_id = ? AND job = ?", shopId, JOB).map((r) => r.run_key);

/** المنتج عنا اللي صار بدل منتج البرنامج القديم (سطر الفاتورة القديمة فيه الاسم بس). اسم مكرر أو منتج انحذف = ما منعرف. */
export function oldProduct(shopId, name) {
  const found = all("SELECT DISTINCT p.id FROM move_products m JOIN products p ON p.id = m.product_id WHERE m.shop_id = ? AND m.name = ? AND m.state = 'added' AND p.active = 1", shopId, name);
  return found.length === 1 ? found[0].id : null;
}

/** دين الفاتورة القديمة انتقل لحاله (moveShop) بدون رقمها، وبنفس وقتها */
export const oldDebts = (shopId, sale) => all(`SELECT * FROM customer_debts WHERE shop_id = ? AND settled = 0 AND source_type = 'manual' AND note LIKE 'من البرنامج القديم · فاتورة%'
  AND customer_name IS ? AND ABS(strftime('%s', created_at) - strftime('%s', ?)) <= 2`, shopId, sale.customer_name, sale.created_at);

/** تصليح قديم للعرض بس */
export function notOld(row) {
  if (row?.old_id) throw new Error("هاد من سجل البرنامج القديم، للعرض بس");
}

/** old = readOld، وmonth = "2026-12" */
export function saveOldSales(shopId, old, month, { dryRun = false } = {}) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month ?? "")) throw new Error("اكتب الشهر هيك: 2026-12");
  if (oldMonths(shopId).includes(month)) throw new Error(`سجل ${month} انتقل من قبل`);
  if (currentShift(shopId)) throw new Error("سكّر وردية الكاش أول");
  const zone = getShop(shopId).timezone;
  const mine = (rows, key) => rows.map((r) => ({ ...r, at: stamp(r[key]) })).map((r) => ({ ...r, day: localDate(zone, new Date(r.at.replace(" ", "T") + "Z")) })).filter((r) => r.day.startsWith(month));
  const product = new Map(old.products.map((p) => [p.id, p])), customer = new Map(old.customers.map((c) => [c.id, c]));
  // التكلفة زي ما بيحسبها البرنامج القديم: تكلفة المنتج الحالية
  const lines = (rows, by) => Map.groupBy(rows.map((i) => ({ by: i[by], name: text(product.get(i.product_id)?.name) ?? "منتج", quantity: i.qty, price: Number(i.unit_price), cost: Number(product.get(i.product_id)?.cost_price ?? 0) })), (i) => i.by);
  const sold = lines(old.sale_items, "sale_id"), parts = lines(old.repair_parts, "repair_id");
  const sum = (items, key) => items.reduce((n, i) => n + i[key] * i.quantity, 0);
  const stats = { month, sales: 0, sales_total: 0, sales_profit: 0, services: 0, services_profit: 0, side: 0, side_profit: 0, repairs: 0, repairs_profit: 0 };
  const saveSale = (s, items, { total, discount, paid, name, phone, method = "cash", repair = null }) => {
    const cost = sum(items, "cost");
    const id = Number(run(`INSERT INTO sales (shop_id, customer_name, customer_phone, repair_id, total, total_cost, profit, paid, discount, payment_method, source, local_date, created_at, old_id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, shopId, name, phone, repair, shekels(total), shekels(cost), shekels(total - cost), shekels(paid), shekels(discount), method, repair ? "repair" : "old_shop", s.day, s.at, s.id).lastInsertRowid);
    // بدون رقم منتج: القطعة طلعت من مخزون القديم
    for (const i of items) run("INSERT INTO sale_items (sale_id, name, quantity, unit_price, unit_cost) VALUES (?,?,?,?,?)", id, i.name, i.quantity, shekels(i.price), shekels(i.cost));
    return { id, profit: shekels(total - cost) };
  };
  const undo = new Error();
  try {
    tx(() => {
      const service = (s, category, provider, balance, amount, profit, note) => run(`INSERT INTO service_transactions (shop_id, category, provider, customer_name, amount, provider_cost, profit, note, local_date, created_at, balance, old_id)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, shopId, category, provider, text(s.customer_name), shekels(amount), shekels(amount - profit), shekels(profit), note, s.day, s.at, balance, s.id);
      for (const s of mine(old.sales, "created_at").sort((a, b) => a.at.localeCompare(b.at))) {
        if (s.status !== "normal") continue;
        const c = customer.get(s.customer_id);
        const { profit } = saveSale(s, sold.get(s.id) ?? [], { total: s.total, discount: s.discount, paid: s.paid, name: text(c?.name), phone: localToWa(c?.phone) || null, method: PAY[String(s.payment_type).toLowerCase()] });
        stats.sales++; stats.sales_total += shekels(s.total); stats.sales_profit += profit;
      }
      for (const s of mine(old.service_transactions, "created_at")) {
        if (s.status !== "normal") continue;
        const [category, balance] = SERVICE[s.provider] ?? ["other", null];
        const name = (text(s.provider_label) ?? s.provider).replace("المنصة الإلكترونية", "المنصة").replace(" - ", " · ");
        service(s, category, name, balance, Number(s.amount_cents), Number(s.profit_cents ?? 0), text(s.notes));
        stats.services++; stats.services_profit += shekels(s.profit_cents);
      }
      for (const s of mine(old.side_revenue, "operated_at")) {
        if (s.status !== "normal") continue;
        service(s, "side", "دخل جانبي", null, Number(s.amount), Number(s.amount), [text(s.description), text(s.notes)].filter(Boolean).join(" · ") || null);
        stats.side++; stats.side_profit += shekels(s.amount);
      }
      for (const r of mine(old.repairs, "created_at")) {
        if (r.transaction_status !== "normal" || r.status !== "Delivered") continue;
        const c = customer.get(r.customer_id), used = parts.get(r.id) ?? [], total = r.final_cost - r.discount, labor = r.final_cost - sum(used, "price");
        const name = text(r.customer_name) ?? text(c?.name) ?? "زبون", phone = localToWa(r.customer_phone) || localToWa(c?.phone) || "", device = text(r.device) ?? "جهاز", model = text(r.model);
        // stage_sent = delivered: البوت ما بيبعث للزبون إشي عن تصليح قديم
        const id = Number(run(`INSERT INTO repairs (shop_id, customer_name, customer_phone, device, model, imei, issue, labor, discount, price, part_cost, deposit, status, stage_sent, notes, created_at, updated_at, old_id)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'delivered','delivered','من البرنامج القديم',?,?,?)`, shopId, name, phone, device, model, text(r.imei), text(r.issue) ?? "-", shekels(labor), shekels(r.discount),
          shekels(total), shekels(sum(used, "cost")), shekels(r.paid_at_receive), r.at, stamp(r.updated_at), r.id).lastInsertRowid);
        for (const p of used) run("INSERT INTO repair_parts (repair_id, name, quantity, unit_price, unit_cost) VALUES (?,?,?,?,?)", id, p.name, p.quantity, shekels(p.price), shekels(p.cost));
        const sale = saveSale(r, [{ name: `تصليح ${device}${model ? ` ${model}` : ""}`, quantity: 1, price: labor, cost: 0 }, ...used], { total, discount: r.discount, paid: r.total_paid, name, phone: phone || null, repair: id });
        run("UPDATE repairs SET sale_id = ? WHERE id = ?", sale.id, id);
        stats.repairs++; stats.repairs_profit += sale.profit;
      }
      run("INSERT INTO job_runs (shop_id, job, run_key) VALUES (?,?,?)", shopId, JOB, month);
      if (dryRun) throw undo;
    });
  } catch (e) { if (e !== undo) throw e; }
  return Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, typeof v === "number" ? round2(v) : v]));
}

/** خصومات الموردين بالشهور اللي انتقل سجلها: ربح، زي بالبرنامج القديم */
export function oldDiscounts(shopId, from, to) {
  const months = new Set(oldMonths(shopId)), zone = getShop(shopId).timezone;
  if (!months.size) return 0;
  return round2(all("SELECT discount, created_at FROM old_purchases WHERE shop_id = ? AND discount > 0", shopId).reduce((n, b) => {
    const day = localDate(zone, new Date(b.created_at.replace(" ", "T") + "Z"));
    return months.has(day.slice(0, 7)) && day >= from && day <= to ? n + b.discount : n;
  }, 0));
}
