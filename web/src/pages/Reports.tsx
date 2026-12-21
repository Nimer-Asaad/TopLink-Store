import { useState } from "react";
import { api } from "../api";
import type { Daily, DayPoint, Sale } from "../types";
import { ErrorBox, Stat, toast, useLoad, useMoney } from "../ui";
import { useShop } from "../shop";
import { printSale } from "../print";
import { Bars } from "./Dashboard";

const iso = (d: Date) => d.toISOString().slice(0, 10);

export default function Reports() {
  const m = useMoney();
  const { me } = useShop();
  const [date, setDate] = useState("");
  const [from, setFrom] = useState(iso(new Date(Date.now() - 29 * 86400000)));
  const [to, setTo] = useState(iso(new Date()));
  const daily = useLoad(() => api.get<{ data: Daily; text: string }>(`/reports/daily${date ? `?date=${date}` : ""}`), [date]);
  const sales = useLoad(() => api.get<Sale[]>(`/sales${date ? `?date=${date}` : ""}`), [date]);
  const range = useLoad(() => api.get<DayPoint[]>(`/reports/range?from=${from}&to=${to}`), [from, to]);
  const r = range.data || [];
  const d = daily.data?.data;
  return (
    <>
      <div className="toolbar"><h1>📊 التقارير</h1><span className="spacer" />
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
      <ErrorBox error={daily.error} />
      {d && (
        <div className="stats">
          <Stat label="المبيعات" value={m(d.revenue)} /><Stat label="تكلفة البضاعة" value={m(d.cost_of_goods)} />
          <Stat label="الربح الإجمالي" value={m(d.gross_profit)} tone="good" /><Stat label="المصاريف" value={m(d.expenses)} />
          <Stat label="الربح مع الخدمات" value={m(d.total_profit_incl_services)} tone="good" /><Stat label="الكاش المقبوض" value={m(d.collected_cash)} />
        </div>
      )}
      <div className="grid cols-2">
        <div className="card"><h3>نص التقرير (نفس اللي بيوصلك على واتساب/تيليغرام)</h3><pre className="report">{daily.data?.text}</pre></div>
        <div className="card">
          <h3>بيعات اليوم</h3>
          <table><tbody>{(sales.data || []).map((s) => (
            <tr key={s.id}>
              <td>#{s.id} {s.created_at.slice(11, 16)}</td>
              <td>{s.items.map((i) => `${i.quantity}× ${i.name}`).join("، ")}</td>
              <td>{m(s.total)}</td><td className="muted">ربح {m(s.profit)}</td>
              <td><button onClick={() => printSale(me!.shop, s)}>🖨️</button></td>
              <td><button className="danger" onClick={async () => {
                if (!confirm(`إلغاء البيعة #${s.id}؟ البضاعة بترجع للمخزون`)) return;
                await api.del(`/sales/${s.id}`); toast("انلغت"); sales.reload(); daily.reload();
              }}>إلغاء</button></td>
            </tr>
          ))}</tbody></table>
        </div>
      </div>
      <div className="card" style={{ marginTop: 12 }}>
        <div className="toolbar"><h3>فترة</h3><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /> → <input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        <div className="stats">
          <Stat label="المبيعات" value={m(r.reduce((a, x) => a + x.revenue, 0))} />
          <Stat label="ربح البيع" value={m(r.reduce((a, x) => a + x.profit, 0))} tone="good" />
          <Stat label="ربح الخدمات" value={m(r.reduce((a, x) => a + x.services_profit, 0))} tone="good" />
          <Stat label="عدد البيعات" value={r.reduce((a, x) => a + x.count, 0)} />
        </div>
        {r.length ? <Bars points={r} /> : <p className="muted">ما في بيانات</p>}
      </div>
    </>
  );
}
