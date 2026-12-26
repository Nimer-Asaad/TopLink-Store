// سجل معاملات المحل ليوم واحد، زي "سجل المعاملات" بالبرنامج القديم. الأونلاين مش فيه.
import { all } from "../db.js";
import { round2, utcFrom } from "../util.js";
import { countedRepairs } from "./share.js";
import { listShopSales } from "./shop-sales.js";
import { shopReport } from "./shop-report.js";
import { BALANCES, countedOn, servicesOn } from "./services.js";
import { providerOps } from "./provider-reports.js";
import { getShop } from "./shops.js";
import { removedOn } from "./undo.js";

export function shopDay(shopId, date) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date ?? "")) throw new Error("التاريخ غلط");
  const r = shopReport(shopId, date, date), removed = removedOn(shopId, date);
  const sale = (s, detail, redo = null) => ({ kind: "sale", id: s.id, at: s.created_at, title: `فاتورة #${s.id}`, detail, customer: s.customer_name, amount: s.total, profit: s.profit, discount: s.discount, debt: s.total - s.paid > 0.001, old: !!s.old_id, reversed: redo !== null, redo });
  const service = (s, reversed, redo = null) => ({ kind: s.category === "side" ? "side" : "service", id: s.id, at: s.created_at, title: s.provider ?? "خدمة", detail: s.note, customer: s.customer_name, amount: s.amount, profit: s.profit, discount: 0, debt: s.owed > 0.001, old: !!s.old_id, reversed, redo });
  const redo = new Map(removed.filter((x) => x.tbl === "service_transactions").map((x) => [x.row.id, x]));
  const services = servicesOn(shopId, date), listed = new Set(services.map((s) => s.id));
  // يوم انحسب من تقرير الموقع: عمليات الموقع بتطلع بالسجل، والمكتوب بالإيد بيضل بدون ما ينحسب
  const counted = countedOn(shopId, date), hand = new Set(counted.map((s) => s.id)), site = new Map(counted.filter((s) => s.ref !== null).map((s) => [`${s.balance}-${s.ref}`, s]));
  const { timezone } = getShop(shopId);
  const rows = [
    ...listShopSales(shopId, { from: date, to: date, channel: "shop" }).map((s) => sale(s, s.summary)),
    ...removed.filter((x) => x.tbl === "sales" && !x.row.repair_id && !/_order$/.test(x.row.source)).map((x) => sale(x.row, x.items.map((i) => `${i.quantity}× ${i.name}`).join("، "), x.op)),
    ...services.map((s) => ({ ...service(s, s.status !== "done", s.status !== "done" ? redo.get(s.id)?.op ?? null : null), uncounted: s.status === "done" && !hand.has(s.id) })),
    ...providerOps(shopId, date).map((o) => ({ ...o, id: `${o.provider}-${o.ref}` })).filter((o) => site.has(o.id)).map((o) => ({
      kind: "service", id: o.id, at: utcFrom(timezone, o.at), title: `${BALANCES[o.provider]} · ${o.name}`, detail: o.phone, customer: null,
      amount: site.get(o.id).amount, profit: site.get(o.id).profit, outside: o.partner ? [o.partner, o.note].filter(Boolean).join("، ") : undefined, discount: 0, debt: false, old: false, reversed: false, redo: null, site: true,
    })),
    ...[...redo.values()].filter((x) => !listed.has(x.row.id)).map((x) => service(x.row, true, x.op)),
    ...countedRepairs(shopId, date, date).map((x) => ({
      kind: "repair", id: x.id, at: x.created_at, title: `تصليح #${x.id}`, detail: [x.device, x.model, x.issue === "-" ? "" : x.issue].filter(Boolean).join(" · "), customer: x.customer_name,
      amount: x.price ?? 0, profit: x.profit ?? 0, discount: x.discount, debt: false, old: !!x.old_id, reversed: false, redo: null,
    })),
  ].sort((a, b) => b.at.localeCompare(a.at) || (Number(b.id) || 0) - (Number(a.id) || 0));
  const real = rows.filter((x) => !x.reversed && !x.uncounted);
  return {
    date, count: real.length, revenue: round2(real.reduce((n, x) => n + x.amount, 0)), profit: r.total,
    before_discount: round2(r.shop.total + r.shop.discount), discount: r.shop.discount, net: r.shop.total, cost: r.shop.cost, sales_profit: r.shop.profit,
    services_profit: r.services.profit, side: r.side, repairs: r.repairs, supplier_discounts: r.supplier_discounts, rows,
    first: all("SELECT MIN(local_date) AS d FROM sales WHERE shop_id = ? AND source NOT LIKE '%order'", shopId)[0].d,
  };
}
