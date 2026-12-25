// الإشعارات: لصاحب المحل (بيعة، نقص مخزون، تقرير اليوم، تذكير التاجر) وللزباين (حالة التصليح).
import { run, all } from "./db.js";
import { notifyOwner, sendText, emitEvent } from "./messaging.js";
import { localDate, localWeekday, money } from "./util.js";
import { formatDailyReport, supplierVisitBrief } from "./business/reports.js";
import { suppliersVisitingOn } from "./business/suppliers.js";
import { listRepairs } from "./business/repairs.js";

/** بيرجع true أول مرة بس لنفس (المحل، الشغلة، المفتاح) — مشان ما نبعت نفس الإشعار مرتين */
export function runOnce(shopId, job, key) {
  const r = run("INSERT OR IGNORE INTO job_runs (shop_id, job, run_key) VALUES (?,?,?)", shopId, job, String(key));
  return Number(r.changes) > 0;
}

// ---------- صاحب المحل ----------

/** إشعار بيعة: القطع، السعر، الربح */
export async function notifySale(shop, sale, { by } = {}) {
  const m = (n) => money(n, shop.currency);
  const lines = [`🧾 بيعة جديدة #${sale.id}${by ? ` (سجّلها ${by})` : ""}`];
  for (const it of sale.items || []) {
    lines.push(`• ${it.name} × ${it.quantity} بـ ${m(it.unit_price)}`);
  }
  lines.push(`💰 المجموع: ${m(sale.total)}`, `✅ الربح: ${m(sale.profit)}`);
  if (sale.paid < sale.total) lines.push(`⏳ مدفوع ${m(sale.paid)}، باقي ${m(sale.total - sale.paid)}`);
  if (sale.customer_name || sale.customer_phone) lines.push(`👤 ${sale.customer_name || ""} ${sale.customer_phone || ""}`.trim());
  await notifyOwner(shop, lines.join("\n"));
  emitEvent(shop, "sale.created", sale);
}

/** طلب جديد من زبون (واتساب أو الموقع) */
export async function notifyOrder(shop, o) {
  await notifyOwner(shop, [
    `🛒 طلب جديد #${o.id}${o.source === "website" ? " من الموقع" : ""} من ${o.customer_name || ""} ${o.customer_phone}`,
    ...o.items.map((x) => `• ${x.quantity}× ${x.name}${x.shop >= x.quantity ? " (من المحل)" : ""}`),
    `💰 ${money(o.total, shop.currency)} — ${o.fulfillment === "delivery" ? `توصيل${o.delivery_fee ? ` ${o.area} (${money(o.delivery_fee, shop.currency)})` : ""}: ${o.address || "?"}` : "استلام من المحل"}`,
    ...(o.note ? [`📝 ${o.note}`] : []),
  ].join("\n"));
  emitEvent(shop, "order.created", o);
}

/** تنبيه نقص مخزون — مرة وحدة باليوم لكل منتج */
export async function notifyLowStock(shop, products) {
  const today = localDate(shop.timezone);
  const fresh = (products || []).filter((p) => runOnce(shop.id, "low_stock", `${today}:${p.id}`));
  if (!fresh.length) return 0;
  const lines = ["⚠️ تنبيه: بضاعة قرّبت تخلص"];
  for (const p of fresh) lines.push(`• ${p.name}: باقي ${p.quantity} (الحد الأدنى ${p.min_quantity})`);
  await notifyOwner(shop, lines.join("\n"));
  emitEvent(shop, "stock.low", fresh);
  return fresh.length;
}

/** بعد أي بيعة: إشعار البيعة (إذا مش صاحب المحل هو اللي سجّلها) + نقص المخزون */
export async function afterSale(shop, sale, { actorPhone, actorName } = {}) {
  const byOwner = actorPhone && actorPhone === shop.owner_phone;
  if (!byOwner) await notifySale(shop, sale, { by: actorName });
  if (sale.low_stock_after?.length && !byOwner) await notifyLowStock(shop, sale.low_stock_after);
  else if (sale.low_stock_after?.length) {
    // صاحب المحل شاف النقص بالرد؛ بس منسجّل إنه انبعت مشان ما يتكرر اليوم
    const today = localDate(shop.timezone);
    for (const p of sale.low_stock_after) runOnce(shop.id, "low_stock", `${today}:${p.id}`);
  }
}

/** تقرير آخر اليوم: المبيعات، الربح، رأس المال بالبضاعة، الديون، النواقص */
export async function sendDailySummary(shop, date) {
  const text = formatDailyReport(shop.id, date);
  await notifyOwner(shop, text);
  emitEvent(shop, "report.daily", { date: date || localDate(shop.timezone) });
  return text;
}

/** تذكير الصبح: التجار اللي جايين اليوم (شو ننزّل، المخزون، الدين) + تصليحات جاهزة */
export async function sendMorningBrief(shop, d = new Date()) {
  const wd = localWeekday(shop.timezone, d);
  const suppliers = suppliersVisitingOn(shop.id, wd);
  const sent = [];
  for (const s of suppliers) {
    const text = supplierVisitBrief(shop.id, s);
    await notifyOwner(shop, text);
    sent.push(text);
  }
  const ready = listRepairs(shop.id, { status: "ready" });
  if (ready.length) {
    const lines = [`🔧 تصليحات جاهزة ولسا ما تسلّمت (${ready.length}):`];
    for (const r of ready.slice(0, 15)) lines.push(`• #${r.id} ${r.device} — ${r.customer_name || r.customer_phone}`);
    const text = lines.join("\n");
    await notifyOwner(shop, text);
    sent.push(text);
  }
  return sent;
}

// ---------- الزباين (التصليح) ----------

/**
 * رسالة للزبون حسب حدث التصليح.
 * event: received | in_repair | part_ordered | part_arrived | quoted | ready | delivered | rejected | cancelled
 */
export function repairMessage(shop, repair, event) {
  const m = (n) => money(n, shop.currency);
  const name = repair.customer_name ? ` ${repair.customer_name}` : "";
  const dev = repair.device;
  const ref = `(رقم الطلب #${repair.id})`;
  switch (event) {
    case "received":
      return `أهلين${name} 👋 استلمنا جهازك ${dev} بمحل ${shop.name}، وهو هلق عنا تحت الفحص والتصليح. رح نحكيلك أول بأول ${ref}`;
    case "in_repair":
      return `مرحبا${name}، جهازك ${dev} هلق قيد التصليح 🔧 ${ref}`;
    case "part_ordered":
      return `مرحبا${name}، طلبنا القطعة لجهازك ${dev}${repair.eta ? ` ومتوقع توصل ${repair.eta}` : ""}. أول ما توصل منحكيلك ${ref}`;
    case "part_arrived":
      return `مرحبا${name}، القطعة تبعت جهازك ${dev} وصلت ✅ وهلق رح نبلّش نركّبها ${ref}`;
    case "quoted":
      return `مرحبا${name}، سعر تصليح جهازك ${dev}${repair.part_name ? ` (${repair.part_name})` : ""} هو ${m(repair.price)}${repair.eta ? `، والمدة المتوقعة ${repair.eta}` : ""}. بتوافق نكمّل؟ ردّ علينا بـ "موافق" أو "لا" ${ref}`;
    case "ready":
      return `بشرى${name} 🎉 جهازك ${dev} جاهز وبتقدر تستلمه من ${shop.name}${repair.price ? `. المبلغ: ${m(repair.price)}` : ""} ${ref}`;
    case "delivered":
      return `شكراً إنك اخترت ${shop.name}${name} 🙏 إذا صار أي إشي بالجهاز احكينا ${ref}`;
    case "rejected":
      return `تمام${name}، ما رح نكمّل التصليح. بتقدر تمر تاخد جهازك ${dev} بأي وقت ${ref}`;
    case "cancelled":
      return `مرحبا${name}، طلب تصليح جهازك ${dev} انلغى. إذا في أي سؤال احكينا ${ref}`;
    default:
      return null;
  }
}

export async function notifyRepairCustomer(shop, repair, event, extraNote) {
  let text = repairMessage(shop, repair, event);
  if (!text) return null;
  if (extraNote) text += `\n${extraNote}`;
  const base = process.env.PUBLIC_APP_URL?.trim().replace(/\/+$/, "");
  if (base?.startsWith("https://") && repair.tracking_token && ["received","ready","delivered"].includes(event)) {
    text += "\nمتابعة الصيانة والضمان: " + base + "/track/" + repair.tracking_token;
  }
  await sendText(shop, repair.customer_phone, text, { role: "customer" });
  const { tracking_token, ...eventData } = repair;
  emitEvent(shop, `repair.${event}`, eventData);
  return text;
}

/** الحالات اللي بنبعت فيها رسالة للزبون تلقائياً لما الحالة تتغير */
export const AUTO_NOTIFY_STATUSES = ["in_repair", "part_ordered", "part_arrived", "quoted", "ready", "delivered", "cancelled"];

// ---------- مساعد للمجدول ----------
export const allShops = () => all("SELECT * FROM shops ORDER BY id");
