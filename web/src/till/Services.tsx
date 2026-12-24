import { useState } from "react";
import { api } from "../api";
import { ErrorBox, Field, Skeleton, toast, useLoad, useMoney } from "../ui";
import { clock, dayBefore, round, useAction } from "./shared";
import type { Balance, ServicesDay } from "./types";

function Count({ b, date, onSaved }: { b: Balance; date: string; onSaved: () => void }) {
  const m = useMoney();
  // أول اليوم: الافتتاحي هو إغلاق آخر يوم انجرد
  const [opening, setOpening] = useState(String(b.saved?.opening ?? b.last_closing ?? ""));
  const [closing, setClosing] = useState(String(b.saved?.closing ?? ""));
  const [note, setNote] = useState(b.saved?.note ?? "");
  const { busy, error, act } = useAction();
  const expected = round(Number(opening) - b.sales);
  const gap = closing === "" ? null : round(Number(closing) - expected);
  const saved = b.saved && String(b.saved.opening) === opening && String(b.saved.closing) === closing && (b.saved.note ?? "") === note;
  return (
    <form className="card count-card" onSubmit={(e) => { e.preventDefault(); void act(async () => { await api.post("/pos/services/count", { date, balance: b.balance, opening, closing, note }); toast(`انحفظ جرد ${b.name}`); onSaved(); }); }}>
      <div className="spread"><h3>{b.name}</h3><span className="badge good">الربح {m(b.profit)}</span></div>
      <div className="pair">
        <Field label="الرصيد الافتتاحي"><input required type="number" step="0.01" value={opening} onChange={(e) => setOpening(e.target.value)} /></Field>
        <div className="figure"><span>المبيعات</span><b>{m(b.sales)}</b></div>
        <div className="figure"><span>المتوقع يضل</span><b>{m(expected)}</b></div>
        <Field label="الرصيد الحالي"><input required type="number" step="0.01" value={closing} onChange={(e) => setClosing(e.target.value)} /></Field>
      </div>
      <p className={gap === null ? "muted" : gap === 0 ? "good" : "bad"}>{gap === null ? "اكتب الرصيد الحالي لتشوف الفرق." : gap === 0 ? "مطابق" : gap < 0 ? `عجز ${m(-gap)}` : `زيادة ${m(gap)}`}</p>
      <input aria-label="ملاحظات" placeholder="ملاحظات" value={note} onChange={(e) => setNote(e.target.value)} />
      <ErrorBox error={error} />
      <div className="actions"><button className={saved ? "" : "primary"} disabled={busy || !!saved}>{saved ? "محفوظ" : "احفظ الجرد"}</button></div>
    </form>
  );
}

export default function Services() {
  const m = useMoney();
  const [date, setDate] = useState("");
  const { data, error, reload } = useLoad(() => api.get<ServicesDay>(`/pos/services${date ? `?date=${date}` : ""}`), [date]);
  const { busy, error: failed, act } = useAction();
  const done = data?.services.filter((s) => s.status === "done") ?? [];
  return (
    <>
      <div className="toolbar"><h1>جرد الخدمات</h1><span className="spacer" />
        {data && <><button onClick={() => setDate(dayBefore(data.date, 1))}>اليوم اللي قبله</button><input aria-label="اليوم" type="date" max={data.today} value={data.date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          {data.date !== data.today && <button onClick={() => setDate("")}>اليوم</button>}</>}</div>
      <p className="muted">الخدمة بتنباع من نقطة البيع، وهون بتقارن رصيد كل برنامج آخر اليوم.</p>
      <ErrorBox error={error ?? failed} />
      {!data && !error && <Skeleton />}
      {data && <div className="counts">{data.balances.map((b) => <Count key={data.date + b.balance} b={b} date={data.date} onSaved={reload} />)}</div>}
      {data && <h2 style={{ marginTop: 20 }}>عمليات اليوم</h2>}
      {data && !data.services.length && <p className="muted">ما في خدمات بهاد اليوم.</p>}
      {!!data?.services.length && <>
        <p className="muted">{done.length} عملية بقيمة {m(done.reduce((n, s) => n + s.amount, 0))}، وربحها {m(done.reduce((n, s) => n + s.profit, 0))}</p>
        <div className="table-wrap"><table>
          <thead><tr><th>الوقت</th><th>الخدمة</th><th>الزبون</th><th>المبلغ</th><th>الربح</th><th></th></tr></thead>
          <tbody>{data.services.map((s) => (
            <tr key={s.id} className={s.status === "reversed" ? "off" : ""}><td>{clock(s.created_at)}</td><td>{s.provider} {s.note && <small className="muted">{s.note}</small>}</td><td>{s.customer_name}</td><td>{m(s.amount)}</td><td>{m(s.profit)}</td>
              <td className="acts">{s.status === "reversed" ? <span className="badge bad">ملغية</span> : s.old_id ? <span className="badge">قديمة</span> : <button className="danger" disabled={busy} onClick={() => confirm(`إلغاء ${s.provider} بقيمة ${m(s.amount)}؟`) && act(async () => {
                const r = await api.post<{ cash_back: number }>(`/pos/services/${s.id}/reverse`); toast(r.cash_back ? `انلغت. رجّع للزبون ${m(r.cash_back)}` : "انلغت، وانشال دينها"); reload();
              })}>إلغاء</button>}</td></tr>
          ))}</tbody>
        </table></div>
      </>}
    </>
  );
}
