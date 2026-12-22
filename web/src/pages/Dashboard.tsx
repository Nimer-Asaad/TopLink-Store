import { ShoppingCart, Wallet, ShoppingBag, Wrench, Plus, Download } from "lucide-react";
import { Trend, Profit } from "../Trend";
import { Picture } from "../Media";
import { Skeleton } from "../ui";
import { Timing } from "../Board";
import { Link } from "react-router-dom";
import { api } from "../api";
import type { Daily, DayPoint, Inquiry, Repair, SupplierOrder } from "../types";
import { ErrorBox, Stat, useLoad, useMoney } from "../ui";

interface Dash { overdue:number; summary: Daily; chart: DayPoint[]; open_repairs: Repair[]; open_orders: SupplierOrder[]; open_inquiries: Inquiry[] }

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
  if (!data) return <Skeleton/>;
  const s = data.summary;
  return (
    <>
      <div className="toolbar welcome"><h1>نظرة عامة</h1><span className="spacer"/>
        <Link className="primary" to="/pos"><Plus/> بيعة جديدة</Link>
        <Link to="/repairs?new"><Download/> استلام جهاز</Link>
      </div>
      {data.overdue>0&&<Link className="error" style={{display:"block"}} to="/repairs">تجاوز موعد الإنجاز · {data.overdue} من طلبات الصيانة ←</Link>}
      <div className="stats metrics">
        <Stat label="مبيعات اليوم" value={<><ShoppingCart/>{m(s.revenue)}</>} />
        <Stat label="الربح مع الخدمات" value={<><Wallet/><Profit amount={s.total_profit_incl_services}/></>} />
        <Stat label="عدد البيعات" value={<><ShoppingBag/>{s.sales_count}</>} />
        <Stat label="أجهزة قيد الصيانة" value={<><Wrench/>{s.open_repairs}</>} />
      </div>
      <div className="grid overview">
        <Trend points={data.chart} today={s.date}/>
        <div className="card shortages">
          <h3>نواقص المخزون ({s.low_stock.length})</h3>
          {s.low_stock.length ? (
            <table><tbody>{s.low_stock.slice(0, 10).map((p) => <tr key={p.id}><td><Picture name={p.name} url={p.image_url}/></td><td>{p.name}</td><td><span className="badge warn">متبقي {p.quantity}</span></td></tr>)}</tbody></table>
          ) : <p className="muted">كل إشي تمام ✅</p>}
        </div>
        <div className="card">
          <h3>آخر التصليحات المفتوحة</h3>
          {data.open_repairs.length ? (
            <table><thead><tr><th>الرقم</th><th>الجهاز</th><th>الزبون</th><th>المشكلة</th><th>المدة</th><th>الحالة</th></tr></thead><tbody>{data.open_repairs.map((r) => <tr key={r.id}><td>#{r.id}</td><td>{r.device} {r.model || ""}</td><td>{r.customer_name || r.customer_phone}</td><td>{r.issue}</td><td><Timing r={r}/></td><td><span className={r.status==="ready"?"badge good":r.status==="checking"?"badge":"badge warn"}>{r.status_label}</span></td></tr>)}</tbody></table>
          ) : <p className="muted">ما في</p>}
          <Link to="/repairs">كل التصليحات ←</Link>
        </div>
        <div className="card">
          <h3>طلبيات وأسئلة عند التجار</h3>
          {data.open_orders.map((o) => <div key={o.id}>طلبية #{o.id}: {o.quantity}× {o.item_name} — {o.supplier_name} {o.eta ? `(${o.eta})` : ""}</div>)}
          {data.open_inquiries.map((q) => <div key={q.id} className="muted">سؤال سعر: {q.part_name} — {q.supplier_name}</div>)}
          {!data.open_orders.length && !data.open_inquiries.length && <p className="muted">ما في إشي مفتوح</p>}
        </div>
      </div>
    <div className="stats extra"><Stat label="الخدمات" value={s.services.count+" · "+m(s.services.profit)}/><Stat label="رأس المال بالبضاعة" value={m(s.inventory.cost_value)}/><Stat label="ديون الزبائن" value={m(s.customer_debt_total)}/><Stat label="ديوننا للتجار" value={m(s.supplier_debt_total)}/><Stat label="جاهز للتسليم" value={s.ready_repairs}/></div>
    </>
  );
}
