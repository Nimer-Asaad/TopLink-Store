import { useState } from "react";
import { api } from "../api";
import { ErrorBox, Field, Skeleton, useLoad, useMoney } from "../ui";
import { dayBefore, METHODS } from "./shared";
import type { Report } from "./types";

export default function Reports() {
  const m = useMoney();
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const { data: r, error } = useLoad(() => api.get<Report>(`/pos/report${range ? `?from=${range.from}&to=${range.to}` : ""}`), [range]);
  const today = r?.today ?? "";
  const quick: [string, () => { from: string; to: string }][] = [["اليوم", () => ({ from: today, to: today })], ["أسبوع", () => ({ from: dayBefore(today, 6), to: today })], ["من أول الشهر", () => ({ from: today.slice(0, 8) + "01", to: today })], ["من أول السنة", () => ({ from: today.slice(0, 5) + "01-01", to: today })]];
  const row = (label: string, value: number, note?: string) => <tr><td>{label}{note && <small className="muted"> · {note}</small>}</td><td className={value < 0 ? "bad" : ""}>{m(value)}</td></tr>;
  return (
    <>
      <div className="toolbar"><h1>التقارير</h1></div>
      {r && <div className="toolbar">
        {quick.map(([label, make]) => { const q = make(); return <button key={label} className={q.from === r.from && q.to === r.to ? "primary" : ""} onClick={() => setRange(q)}>{label}</button>; })}
        <Field label="من"><input type="date" max={r.to} value={r.from} onChange={(e) => e.target.value && setRange({ from: e.target.value, to: r.to })} /></Field>
        <Field label="إلى"><input type="date" min={r.from} max={today} value={r.to} onChange={(e) => e.target.value && setRange({ from: r.from, to: e.target.value })} /></Field>
      </div>}
      <ErrorBox error={error} />
      {!r && !error && <Skeleton />}
      {r && (
        <>
          <div className="grid cols-2">
            <div className="card profits">
              <h3>أرباح المحل</h3>
              <table><tbody>
                {row("البضاعة", r.shop.profit, `${r.shop.count} فاتورة بقيمة ${m(r.shop.total)}`)}
                {row("الصيانة", r.repairs, "الجاهز واللي تسلّم، حسب يوم الاستلام")}
                {row("الخدمات", r.services.profit, `${r.services.count} عملية بقيمة ${m(r.services.amount)}`)}
                {row("الربح الجانبي", r.side)}
                {row("خصومات الموردين", r.supplier_discounts)}
              </tbody></table>
              <div className="total-line"><span>جميع الأرباح</span><span className="total good">{m(r.total)}</span></div>
              <div className="total-line"><span>÷ 3</span><span className="total">{m(r.third)}</span></div>
            </div>
            <div className="card profits">
              <h3>مع الأونلاين</h3>
              <table><tbody>{row("أرباح المحل", r.total)}{row("أرباح الأونلاين", r.online.profit, `${r.online.count} طلب بقيمة ${m(r.online.total)}`)}</tbody></table>
              <div className="total-line"><span>المحل والأونلاين</span><span className="total good">{m(r.total_with_online)}</span></div>
              <div className="total-line"><span>÷ 3</span><span className="total">{m(r.third_with_online)}</span></div>
            </div>
          </div>
          <div className="grid cols-2" style={{ marginTop: 12 }}>
            <div className="card"><h3>الدفع بالمحل والصيانة</h3><table><tbody>
              {Object.entries(r.methods).map(([k, n]) => <tr key={k}><td>{METHODS[k] ?? k}</td><td>{m(n)}</td></tr>)}
              {row("خصومات على الزبائن", r.shop.discount)}{row("انباع بالدين", r.shop.unpaid)}
            </tbody></table></div>
            <div className="card"><h3>الوضع هسا</h3><table><tbody>
              {row("ديون على الزبائن", r.customers_owe)}{row("علينا للموردين", r.suppliers_owed)}{row("البضاعة بسعر التكلفة", r.stock.cost_value, `${r.stock.units} قطعة`)}{row("البضاعة بسعر البيع", r.stock.sell_value)}
            </tbody></table></div>
            {!!r.providers.length && <div className="card"><h3>الخدمات حسب النوع</h3><table><tbody>{r.providers.map((p) => <tr key={p.name}><td>{p.name} <small className="muted">{p.count}</small></td><td>{m(p.amount)}</td><td className="good">{m(p.profit)}</td></tr>)}</tbody></table></div>}
            {!!r.top.length && <div className="card"><h3>الأكثر مبيعاً</h3><table><tbody>{r.top.map((p) => <tr key={p.name}><td>{p.name}</td><td>{p.quantity}</td><td className="good">{m(p.profit)}</td></tr>)}</tbody></table></div>}
          </div>
        </>
      )}
    </>
  );
}
