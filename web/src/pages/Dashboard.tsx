import { Link } from "react-router-dom";
import { api } from "../api";
import type { Daily, DayPoint, Inquiry, Repair, SupplierOrder } from "../types";
import { ErrorBox, Stat, useLoad, useMoney } from "../ui";

interface Dash { summary: Daily; chart: DayPoint[]; open_repairs: Repair[]; open_orders: SupplierOrder[]; open_inquiries: Inquiry[] }

export function Bars({ points }: { points: DayPoint[] }) {
  const max = Math.max(1, ...points.map((p) => p.revenue));
  return (
    <div className="bars">
      {points.map((p) => (
        <div key={p.date} className="bar" style={{ height: `${(p.revenue / max) * 100}%` }} title={`${p.date}\nمبيعات ${p.revenue}\nربح ${p.profit}`}>
          <i style={{ height: `${p.revenue ? (Math.max(0, p.profit) / p.revenue) * 100 : 0}%` }} />
        </div>
      ))}
    </div>
  );
}

export default function Dashboard() {
  const m = useMoney();
  const { data, error } = useLoad(() => api.get<Dash>("/dashboard"));
  if (error) return <ErrorBox error={error} />;
  if (!data) return <p className="muted">…جاري التحميل</p>;
  const s = data.summary;
  return (
    <>
      <h1>اليوم {s.date}</h1>
      <div className="stats">
        <Stat label="المبيعات" value={m(s.revenue)} />
        <Stat label="الربح (مع الخدمات)" value={m(s.total_profit_incl_services)} tone="good" />
        <Stat label="عدد البيعات" value={s.sales_count} />
        <Stat label="الخدمات" value={`${s.services.count} — ربح ${m(s.services.profit)}`} />
        <Stat label="رأس المال بالبضاعة" value={m(s.inventory.cost_value)} />
        <Stat label="ديون الزباين علينا" value={m(s.customer_debt_total)} tone={s.customer_debt_total ? "warn" : undefined} />
        <Stat label="ديوننا للتجار" value={m(s.supplier_debt_total)} tone={s.supplier_debt_total ? "bad" : undefined} />
        <Stat label="تصليحات مفتوحة" value={`${s.open_repairs} (جاهز ${s.ready_repairs})`} />
      </div>
      <div className="grid cols-2">
        <div className="card">
          <h3>آخر 30 يوم (الأزرق الغامق = الربح)</h3>
          {data.chart.length ? <Bars points={data.chart} /> : <p className="muted">ما في بيعات لسا</p>}
        </div>
        <div className="card">
          <h3>⚠️ بضاعة ناقصة ({s.low_stock.length})</h3>
          {s.low_stock.length ? (
            <table><tbody>{s.low_stock.slice(0, 10).map((p) => <tr key={p.id}><td>{p.name}</td><td>باقي {p.quantity}</td><td className="muted">الحد {p.min}</td></tr>)}</tbody></table>
          ) : <p className="muted">كل إشي تمام ✅</p>}
        </div>
        <div className="card">
          <h3>🔧 تصليحات مفتوحة</h3>
          {data.open_repairs.length ? (
            <table><tbody>{data.open_repairs.map((r) => <tr key={r.id}><td>#{r.id}</td><td>{r.device} {r.model || ""}</td><td>{r.customer_name || r.customer_phone}</td><td><span className="badge">{r.status_label}</span></td></tr>)}</tbody></table>
          ) : <p className="muted">ما في</p>}
          <Link to="/repairs">كل التصليحات ←</Link>
        </div>
        <div className="card">
          <h3>🚚 طلبيات وأسئلة عند التجار</h3>
          {data.open_orders.map((o) => <div key={o.id}>طلبية #{o.id}: {o.quantity}× {o.item_name} — {o.supplier_name} {o.eta ? `(${o.eta})` : ""}</div>)}
          {data.open_inquiries.map((q) => <div key={q.id} className="muted">سؤال سعر: {q.part_name} — {q.supplier_name}</div>)}
          {!data.open_orders.length && !data.open_inquiries.length && <p className="muted">ما في إشي مفتوح</p>}
        </div>
      </div>
    </>
  );
}
