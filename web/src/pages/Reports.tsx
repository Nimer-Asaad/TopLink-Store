import { useState } from "react";
import { api } from "../api";
import type { ProfitShare, Daily, DayPoint, Sale } from "../types";
import { ErrorBox, Stat, toast, useLoad, useMoney } from "../ui";
import { useShop } from "../shop";
import { printSale } from "../print";
import { Bars } from "./Dashboard";

const shiftDate = (day: string, n: number) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);

function Share({ value }: { value: ProfitShare }) {
  const m = useMoney();
  return (
    <section className="card share-panel">
      <div className="stats">
        <Stat label="حصتي · جميع الأرباح ÷ ٣" value={m(value.third)} />
        <Stat label="جميع الأرباح قبل المصاريف" value={m(value.total)} />
      </div>
      <div className="chips">
        {(
          [
            ["البضاعة", value.goods],
            ["الصيانة", value.repairs],
            ["الخدمات", value.services],
            ["الدخل الجانبي", value.side],
            ["خصومات التجار", value.discounts],
          ] as const
        ).map(([k, v]) => (
          <span key={k}>
            {k} <b>{m(v)}</b>
          </span>
        ))}
      </div>
      <small className="muted">
        الصيانة الجاهزة والمسلّمة محسوبة مرة واحدة بتاريخ الاستلام. بنقسم المجموع قبل المصاريف وبنقرّب الحصة لأقرب أغورة.
      </small>
    </section>
  );
}

export default function Reports() {
  const m = useMoney();
  const { me } = useShop();
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: me!.shop.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format();
  const [date, setDate] = useState("");
  const [from, setFrom] = useState(today.slice(0, 8) + "01");
  const [to, setTo] = useState(today);
  const daily = useLoad(
    () => api.get<{ data: Daily; text: string }>(`/reports/daily${date ? `?date=${date}` : ""}`),
    [date],
  );
  const sales = useLoad(() => api.get<Sale[]>(`/sales${date ? `?date=${date}` : ""}`), [date]);
  const range = useLoad(() => api.get<DayPoint[]>(`/reports/range?from=${from}&to=${to}`), [from, to]);
  const share = useLoad(() => api.get<ProfitShare>(`/reports/share?from=${from}&to=${to}`), [from, to]);
  const r = range.data || [];
  const d = daily.data?.data;
  return (
    <>
      <div className="toolbar">
        <h1>📊 التقارير</h1>
        <span className="spacer" />
        <input type="date" value={date || today} onChange={(e) => setDate(e.target.value)} />
      </div>
      <ErrorBox error={daily.error} />
      {d && !daily.error && !daily.loading && <Share value={d.share} />}
      {d && (
        <div className="stats">
          <Stat label="المبيعات" value={m(d.revenue)} />
          <Stat label="تكلفة البضاعة" value={m(d.cost_of_goods)} />
          <Stat label="الربح الإجمالي" value={m(d.gross_profit)} tone="good" />
          <Stat label="المصاريف" value={m(d.expenses)} />
          <Stat label="صافي الربح بعد المصاريف مع الخدمات" value={m(d.total_profit_incl_services)} tone="good" />
          <Stat label="الكاش المقبوض" value={m(d.collected_cash)} />
        </div>
      )}
      <div className="grid cols-2">
        <div className="card">
          <h3>نص التقرير (نفس اللي بيوصلك على واتساب/تيليغرام)</h3>
          <pre className="report">{daily.data?.text}</pre>
        </div>
        <div className="card">
          <h3>بيعات اليوم</h3>
          <table>
            <tbody>
              {(sales.data || []).map((s) => (
                <tr key={s.id}>
                  <td>
                    #{s.id} {s.created_at.slice(11, 16)}
                  </td>
                  <td>{s.items.map((i) => `${i.quantity}× ${i.name}`).join("، ")}</td>
                  <td>{m(s.total)}</td>
                  <td className="muted">ربح {m(s.profit)}</td>
                  <td>
                    <button onClick={() => printSale(me!.shop, s)}>🖨️</button>
                  </td>
                  <td>
                    <button
                      className="danger"
                      onClick={async () => {
                        if (!confirm(`إلغاء البيعة #${s.id}؟ البضاعة بترجع للمخزون`)) return;
                        await api.del(`/sales/${s.id}`);
                        toast("انلغت");
                        sales.reload();
                        daily.reload();
                        range.reload();
                        share.reload();
                      }}
                    >
                      إلغاء
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card" style={{ marginTop: 12 }}>
        <div className="toolbar">
          <h3>حصة الفترة</h3>
          <button
            onClick={() => {
              setFrom(shiftDate(today, -6));
              setTo(today);
            }}
          >
            آخر ٧ أيام
          </button>
          <button
            onClick={() => {
              setFrom(today.slice(0, 8) + "01");
              setTo(today);
            }}
          >
            هذا الشهر
          </button>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /> →{" "}
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <ErrorBox error={share.error || range.error} />
        {share.data && !share.loading && !share.error && <Share value={share.data} />}
        <div className="stats">
          <Stat label="المبيعات" value={m(r.reduce((a, x) => a + x.revenue, 0))} />
          <Stat label="ربح البيع" value={m(r.reduce((a, x) => a + x.profit, 0))} tone="good" />
          <Stat
            label="ربح الخدمات مع الدخل الجانبي"
            value={m(r.reduce((a, x) => a + x.services_profit, 0))}
            tone="good"
          />
          <Stat label="عدد البيعات" value={r.reduce((a, x) => a + x.count, 0)} />
        </div>
        {r.length ? <Bars points={r} /> : <p className="muted">ما في بيانات</p>}
      </div>
    </>
  );
}
