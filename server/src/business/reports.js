// التقارير: تقرير آخر اليوم، ملخص زيارة التاجر
import { profitShare } from "./share.js";
import { one, all } from "../db.js";
import { money, round2, localDate } from "../util.js";
import { getShop } from "./shops.js";
import { inventoryValue, lowStock, salesOn, suggestedQty } from "./inventory.js";
import {
  totalSupplierDebt, supplierDebt, openInquiries, openOrders, openInquiriesForSupplier,
} from "./suppliers.js";
import { listRepairs } from "./repairs.js";
import { servicesSummary } from "./services.js";
import { totalCustomerDebt } from "./customers.js";
import { drawerForDay } from "./cash.js";

export function dailySummary(shopId, date) {
  const shop = getShop(shopId);
  const d = date || localDate(shop.timezone);
  const sales = salesOn(shopId, d);
  const revenue = round2(sales.reduce((a, s) => a + s.total, 0));
  const cost = round2(sales.reduce((a, s) => a + s.total_cost, 0));
  const collected = round2(sales.reduce((a, s) => a + s.paid, 0));
  const expenses = one("SELECT IFNULL(SUM(amount),0) AS t FROM expenses WHERE shop_id = ? AND local_date = ?", shopId, d).t;
  const supplierPayments = one(
    "SELECT IFNULL(SUM(amount),0) AS t FROM supplier_ledger WHERE shop_id = ? AND local_date = ? AND kind='payment'", shopId, d).t;
  const purchases = one(
    "SELECT IFNULL(SUM(amount),0) AS t FROM supplier_ledger WHERE shop_id = ? AND local_date = ? AND kind='purchase'", shopId, d).t;

  // أكثر القطع مبيعاً اليوم
  const top = all(
    `SELECT si.name, SUM(si.quantity) AS qty, SUM(si.quantity*(si.unit_price-si.unit_cost)) AS profit
     FROM sale_items si JOIN sales s ON s.id = si.sale_id
     WHERE s.shop_id = ? AND s.local_date = ? GROUP BY si.name ORDER BY qty DESC LIMIT 5`, shopId, d);

  const services = servicesSummary(shopId, d);
  return {
    date: d,
    share: profitShare(shopId,d,d),
    services: { count: services.count, amount: round2(services.amount), profit: round2(services.profit) },
    customer_debt_total: totalCustomerDebt(shopId),
    total_profit_incl_services: round2(revenue - cost - expenses + services.profit),
    sales_count: sales.length,
    revenue,
    cost_of_goods: cost,
    gross_profit: round2(revenue - cost),
    expenses: round2(expenses),
    net_profit: round2(revenue - cost - expenses),
    collected_cash: collected,
    unpaid_by_customers: round2(revenue - collected),
    paid_to_suppliers: round2(supplierPayments),
    goods_received_from_suppliers: round2(purchases),
    top_items: top,
    inventory: inventoryValue(shopId),
    supplier_debt_total: totalSupplierDebt(shopId),
    low_stock: lowStock(shopId).map((p) => ({ id: p.id, name: p.name, quantity: p.quantity, min: p.min_quantity, image_url:p.image_url })),
    open_repairs: listRepairs(shopId, { open: true }).length,
    ready_repairs: listRepairs(shopId, { status: "ready" }).length,
    open_inquiries: openInquiries(shopId).length,
    open_orders: openOrders(shopId).length,
    drawer: drawerForDay(shopId, d),
  };
}

export function formatDailyReport(shopId, date) {
  const shop = getShop(shopId);
  const r = dailySummary(shopId, date);
  const m = (n) => money(n, shop.currency);
  const lines = [
    `📊 تقرير يوم ${r.date} — ${shop.name}`,
    ``,
    `🧾 عدد البيعات: ${r.sales_count}`,
    `💰 المبيعات: ${m(r.revenue)}`,
    `📦 تكلفة البضاعة المباعة: ${m(r.cost_of_goods)}`,
    `✅ الربح الإجمالي: ${m(r.gross_profit)}`,
  ];
  if (r.expenses) lines.push(`💸 المصاريف: ${m(r.expenses)}`, `🟢 صافي الربح: ${m(r.net_profit)}`);
  if (r.services.count) lines.push(`📲 الخدمات (${r.services.count}): ${m(r.services.amount)} — ربح ${m(r.services.profit)}`, `💎 مجموع الربح مع الخدمات: ${m(r.total_profit_incl_services)}`);
  lines.push(`جميع الأرباح قبل المصاريف: ${m(r.share.total)}`, `حصتي (الثلث): ${m(r.share.third)}`);
  lines.push(`💵 الكاش المقبوض: ${m(r.collected_cash)}`);
  if (r.unpaid_by_customers > 0) lines.push(`⏳ باقي عند زباين: ${m(r.unpaid_by_customers)}`);
  if (r.paid_to_suppliers) lines.push(`🤝 دفعت للتجار اليوم: ${m(r.paid_to_suppliers)}`);
  if (r.goods_received_from_suppliers) lines.push(`🚚 بضاعة وصلت اليوم: ${m(r.goods_received_from_suppliers)}`);
  for (const sh of r.drawer) {
    lines.push(``, `🗄️ درج الكاش (وردية #${sh.shift_id}${sh.closed_at ? "" : " — لسا مفتوحة"}):`,
      `• أول الوردية: ${m(sh.opening_cash)} | دخل: ${m(sh.cash_in)} | طلع: ${m(sh.cash_out)}`,
      `• المتوقع بالدرج: ${m(sh.expected_cash)}`);
    if (sh.counted_cash != null) {
      const d = sh.difference;
      lines.push(`• المعدود: ${m(sh.counted_cash)} — ${Math.abs(d) < 0.01 ? "✅ مضبوط" : d > 0 ? `زيادة ${m(d)}` : `⚠️ ناقص ${m(-d)}`}`);
    }
  }
  if (r.top_items.length) {
    lines.push(``, `🔝 الأكثر مبيعاً:`);
    for (const t of r.top_items) lines.push(`• ${t.name}: ${t.qty} (ربح ${m(t.profit)})`);
  }
  lines.push(
    ``,
    `🏦 رأس المال بالبضاعة (بسعر التكلفة): ${m(r.inventory.cost_value)}`,
    `🏷️ قيمتها بسعر البيع: ${m(r.inventory.sell_value)}`,
    `📒 مجموع ديونك للتجار: ${m(r.supplier_debt_total)}`,
    `🧾 ديونك عند الزباين: ${m(r.customer_debt_total)}`,
  );
  if (r.low_stock.length) {
    lines.push(``, `⚠️ بضاعة ناقصة (${r.low_stock.length}):`);
    for (const p of r.low_stock.slice(0, 15)) lines.push(`• ${p.name}: باقي ${p.quantity} (الحد ${p.min})`);
  }
  if (r.open_repairs) lines.push(``, `🔧 تصليحات مفتوحة: ${r.open_repairs} (جاهزة للتسليم: ${r.ready_repairs})`);
  if (r.open_inquiries) lines.push(`❓ أسئلة أسعار عند التجار ما انردّت: ${r.open_inquiries}`);
  if (r.open_orders) lines.push(`🚚 طلبيات ما وصلت لسا: ${r.open_orders}`);
  return lines.join("\n");
}

/** ملخص قبل زيارة تاجر: شو ناقص منه، المخزون، الدين، أسئلة مفتوحة */
export function supplierVisitBrief(shopId, supplier) {
  const shop = getShop(shopId);
  const m = (n) => money(n, shop.currency);
  const low = lowStock(shopId, supplier.id);
  const fromHim = all(
    "SELECT * FROM products WHERE shop_id = ? AND supplier_id = ? AND active = 1 ORDER BY quantity, name LIMIT 30",
    shopId, supplier.id);
  const debt = supplierDebt(shopId, supplier.id);
  const questions = openInquiriesForSupplier(shopId, supplier.id);
  const lines = [`🚚 تذكير: التاجر ${supplier.name} جاي عليك اليوم.`];
  if (low.length) {
    lines.push(``, `📝 بتنزّل منه (الكمية المقترحة):`);
    for (const p of low) lines.push(`• ${p.name}: ${suggestedQty(p)} (عندك ${p.quantity})`);
  } else {
    lines.push(``, `✅ ما في إشي ناقص من بضاعته حسب الحد الأدنى.`);
  }
  if (fromHim.length) {
    lines.push(``, `📦 مخزونك من بضاعته:`);
    for (const p of fromHim.slice(0, 15)) lines.push(`• ${p.name}: ${p.quantity}`);
  }
  lines.push(``, debt > 0 ? `💳 مديونيتك إله: ${m(debt)} — جهّزله دفعة.` : `💳 ما عليك إله دين.`);
  if (questions.length) {
    lines.push(``, `❓ اسأله عن:`);
    for (const q of questions) lines.push(`• ${q.part_name}`);
  }
  return lines.join("\n");
}

/** البيعة اللي إجت من طلب بالموقع أو الواتساب، مش من المحل */
export const ONLINE = "source LIKE '%\\_order' ESCAPE '\\'";

/** مبيعات وأرباح كل يوم بين تاريخين (للرسم البياني). onlineOnly = طلبات الأونلاين بس، بدون بيع المحل وخدماته. */
export function salesByDay(shopId, from, to, onlineOnly = false) {
  const sales = all(`SELECT local_date AS date, COUNT(*) AS count, SUM(total) AS revenue, SUM(profit) AS profit
                     FROM sales WHERE shop_id = ? AND local_date BETWEEN ? AND ? ${onlineOnly ? `AND ${ONLINE}` : ""} GROUP BY local_date`, shopId, from, to);
  const services = onlineOnly ? [] : all(`SELECT local_date AS date, SUM(profit) AS profit FROM service_transactions
                        WHERE shop_id = ? AND status = 'done' AND local_date BETWEEN ? AND ? GROUP BY local_date`, shopId, from, to);
  const sp = Object.fromEntries(services.map((x) => [x.date, x.profit]));
  const dates=new Set(sales.map(x=>x.date));
  for (const {date} of services) if(!dates.has(date))sales.push({date,count:0,revenue:0,profit:0});
  return sales.sort((a,b)=>a.date.localeCompare(b.date)).map((x) => ({ ...x, revenue: round2(x.revenue), profit: round2(x.profit), services_profit: round2(sp[x.date] || 0) }));
}

/** ملخص المتجر الأونلاين لصفحة الإدارة ولبوت الواتساب الخارجي (بيع المحل بتقارير المحل: shop-report.js). المبالغ بالأغورة. */
export function storeReport(shopId, from, to) {
  const shop = getShop(shopId);
  const today = localDate(shop.timezone);
  from ||= today;
  to ||= from > today ? from : today;
  if (![from, to].every((s) => /^\d{4}-\d\d-\d\d$/.test(s)) || from > to) throw new Error("تأكد من فترة التقرير");
  const agorot = (n) => Math.round((n || 0) * 100);
  const days = salesByDay(shopId, from, to, true);
  const sum = (key) => agorot(days.reduce((n, d) => n + d[key], 0));
  const sold = all(
    `SELECT si.name, SUM(si.quantity) AS qty, SUM(si.quantity * (si.unit_price - si.unit_cost)) AS profit
     FROM sale_items si JOIN sales s ON s.id = si.sale_id
     WHERE s.shop_id = ? AND s.${ONLINE} AND s.local_date BETWEEN ? AND ? AND NOT (si.product_id IS NULL AND si.name LIKE 'توصيل%')
     GROUP BY si.name ORDER BY qty DESC LIMIT 10`, shopId, from, to);
  const unknown = one(
    `SELECT COUNT(*) AS n FROM sale_items si JOIN sales s ON s.id = si.sale_id
     WHERE s.shop_id = ? AND s.${ONLINE} AND s.local_date BETWEEN ? AND ? AND si.unit_cost = 0 AND NOT (si.product_id IS NULL AND si.name LIKE 'توصيل%')`, shopId, from, to).n;
  // created_at بتوقيت غرينتش، فمناخد يوم زيادة من كل جهة وبعدين منحسب اليوم المحلي
  const orders = all(
    `SELECT status, source, customer_phone, items, total, created_at FROM customer_orders
     WHERE shop_id = ? AND trial = 0 AND created_at >= date(?, '-1 day') AND created_at < date(?, '+2 days')`, shopId, from, to)
    .filter((o) => {
      const day = localDate(shop.timezone, new Date(o.created_at.replace(" ", "T") + "Z"));
      return day >= from && day <= to;
    });
  const wanted = new Map();
  for (const o of orders) for (const i of JSON.parse(o.items)) wanted.set(i.name, (wanted.get(i.name) || 0) + i.quantity);
  const count = (key, value) => orders.filter((o) => o[key] === value).length;
  return {
    from, to,
    sales: { count: days.reduce((n, d) => n + d.count, 0), revenue: sum("revenue"), profit: sum("profit"), services_profit: sum("services_profit"), without_cost: unknown },
    sold: sold.map((s) => ({ name: s.name, qty: s.qty, profit: agorot(s.profit) })),
    orders: {
      count: orders.length, customers: new Set(orders.map((o) => o.customer_phone)).size,
      total: orders.filter((o) => o.status !== "cancelled").reduce((n, o) => n + agorot(o.total), 0),
      website: count("source", "website"), whatsapp: count("source", "whatsapp"),
      pending: count("status", "pending"), confirmed: count("status", "confirmed"), arrived: count("status", "arrived"), shipped: count("status", "shipped"), completed: count("status", "completed"), cancelled: count("status", "cancelled"),
      products: [...wanted].map(([name, qty]) => ({ name, qty })).sort((a, b) => b.qty - a.qty).slice(0, 10),
    },
  };
}
