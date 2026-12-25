import { useEffect, useState } from "react";
import { api } from "../api";
import { ErrorBox, Field, Skeleton, toast, useLoad, useMoney } from "../ui";
import { clock, dayBefore, round, useAction } from "./shared";
import type { Balance, ServicesDay, SiteOp } from "./types";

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
      {b.site && <Site site={b.site} date={date} onUse={(n) => setClosing(String(n))} onSaved={onSaved} provider={b.balance} />}
      <input aria-label="ملاحظات" placeholder="ملاحظات" value={note} onChange={(e) => setNote(e.target.value)} />
      <ErrorBox error={error} />
      <div className="actions"><button className={saved ? "" : "primary"} disabled={busy || !!saved}>{saved ? "محفوظ" : "احفظ الجرد"}</button></div>
    </form>
  );
}

/** اللي بيقوله الموقع نفسه، جنب اللي انكتب بإيدنا */
function Site({ site: s, provider, date, onUse, onSaved }: { site: NonNullable<Balance["site"]>; provider: string; date: string; onUse: (balance: number) => void; onSaved: () => void }) {
  const m = useMoney();
  const { busy, error, act } = useAction();
  const problem = { signed_out: "طلّعك من الحساب، ادخل من جديد", closed: "الموقع مش مفتوح", error: "ما زبطت القراءة، افتح شباك الإضافة", "": "" }[s.problem];
  const toggle = () => act(async () => { await api.post("/pos/services/site-profit", { provider, on: !s.counts }); toast(s.counts ? "الربح رجع من المكتوب بالإيد" : "الربح صار من تقرير الموقع"); onSaved(); });
  return (
    <div className="site-day">
      <div className="spread"><b>من تقرير الموقع</b><small className={problem ? "bad" : "muted"}>{problem || `آخر تحديث ${s.synced_at!.slice(0, 10) === new Date().toISOString().slice(0, 10) ? "" : s.synced_at!.slice(5, 10) + " "}${clock(s.synced_at!)}`}</small></div>
      <p>{s.count} عملية · {m(s.amount)} · <span className="good">الربح {m(s.profit)}</span></p>
      <p className="muted">من أول الشهر لحد {date.slice(8)}/{date.slice(5, 7)}: {s.month.count} عملية، ربحها {m(s.month.profit)}</p>
      {!s.read ? <p className="bad">هاد اليوم لسا ما انقرأ من الموقع، فربحه من المكتوب بالإيد.</p>
        : s.missing > 0 ? <p className="bad">في {s.missing} عملية كانت بالتقرير وما طلعت بآخر قراءة. راجعها بالموقع.</p>
        : s.gaps > 0 ? <p className="bad">في {s.gaps} يوم من {s.since} ما انقرأ.</p>
        : <p className="good">✓ انقرأ كامل من {s.since}</p>}
      {s.balance !== null && <div className="spread"><span>الرصيد {m(s.balance)}</span><button type="button" onClick={() => onUse(s.balance!)}>حطه بالرصيد الحالي</button></div>}
      {s.synced_at && <div className="spread"><span>{s.counts ? "ربحه محسوب من الموقع" : "ربحه من المكتوب بالإيد"}</span><button type="button" disabled={busy} onClick={toggle}>{s.counts ? "احسبه من المكتوب" : "احسبه من الموقع"}</button></div>}
      <ErrorBox error={error} />
    </div>
  );
}

const STATUS: Record<SiteOp["status"], string> = { done: "", pending: "قيد التنفيذ", cancelled: "ملغية", failed: "فاشلة" };

function SiteOps({ ops, names, counted }: { ops: SiteOp[]; names: Record<string, string>; counted: string[] }) {
  const m = useMoney();
  const done = ops.filter((o) => o.status === "done");
  return (
    <>
      <h2 style={{ marginTop: 20 }}>من تقارير المواقع</h2>
      <p className="muted">{done.length} عملية ناجحة، ربحها {m(round(done.reduce((n, o) => n + o.profit, 0)))}. {done.every((o) => counted.includes(o.provider)) ? "محسوبة بأرباح المحل، كل عملية مرة وحدة." : "بأرباح المحل محسوب منها بس " + (counted.map((p) => names[p]).join("، ") || "ولا موقع") + "."}</p>
      <div className="table-wrap"><table>
        <thead><tr><th>الوقت</th><th>الموقع</th><th>العملية</th><th>الرقم</th><th>المبلغ</th><th>التكلفة</th><th>الربح</th></tr></thead>
        <tbody>{ops.map((o) => (
          <tr key={o.provider + o.ref} className={o.status === "done" ? "" : "off"}><td>{o.at.slice(11)}</td><td>{names[o.provider]}</td><td>{o.name} {STATUS[o.status] && <span className="badge bad">{STATUS[o.status]}</span>}</td>
            <td dir="auto">{o.phone}</td><td>{m(o.amount)}</td><td>{m(o.cost)}</td><td>{m(o.profit)}</td></tr>
        ))}</tbody>
      </table></div>
    </>
  );
}

export default function Services() {
  const m = useMoney();
  const [date, setDate] = useState("");
  const { data, error, reload } = useLoad(() => api.get<ServicesDay>(`/pos/services${date ? `?date=${date}` : ""}`), [date]);
  const { busy, error: failed, act } = useAction();
  // إضافة كروم (مجلد extension) بتعلّم الصفحة، وبتخبّرها لما يوصل تقرير
  const [extension] = useState(() => !!document.documentElement.dataset.sync);
  useEffect(() => {
    window.addEventListener("toplink-synced", reload);
    return () => window.removeEventListener("toplink-synced", reload);
  }, [reload]);
  const done = data?.services.filter((s) => s.status === "done" && s.counted) ?? [];
  return (
    <>
      <div className="toolbar"><h1>جرد الخدمات</h1><span className="spacer" />
        {extension && <button onClick={() => { window.dispatchEvent(new Event("toplink-sync")); toast("بنسحب التقارير، والمنصة بتطوّل دقيقة أو أكثر"); }}>حدّث التقارير</button>}
        {data && <><button onClick={() => setDate(dayBefore(data.date, 1))}>اليوم اللي قبله</button><input aria-label="اليوم" type="date" max={data.today} value={data.date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          {data.date !== data.today && <button onClick={() => setDate("")}>اليوم</button>}</>}</div>
      <p className="muted">تيليلينك والمنصة وفرح نت بينسحبوا لحالهم، فاكتب خدمتهم بنقطة البيع بس إذا بالدين، أو فاتورة تيليلينك. الباقي بينباع من نقطة البيع، وهون بتقارن الأرصدة آخر اليوم.</p>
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
            <tr key={s.id} className={s.status === "reversed" ? "off" : ""}><td>{clock(s.created_at)}</td><td>{s.provider} {s.note && <small className="muted">{s.note}</small>} {!s.counted && <span className="badge warn">ربحها محسوب من الموقع</span>}</td><td>{s.customer_name}</td><td>{m(s.amount)}</td><td>{m(s.profit)}</td>
              <td className="acts">{s.status === "reversed" ? <span className="badge bad">ملغية</span> : <button className="danger" disabled={busy} onClick={() => confirm(`إلغاء ${s.provider} بقيمة ${m(s.amount)}؟`) && act(async () => {
                const r = await api.post<{ cash_back: number }>(`/pos/services/${s.id}/reverse`); toast(r.cash_back ? `انلغت. رجّع للزبون ${m(r.cash_back)}` : "انلغت، وانشال دينها"); reload();
              })}>إلغاء</button>}</td></tr>
          ))}</tbody>
        </table></div>
      </>}
      {!!data?.site_ops.length && <SiteOps ops={data.site_ops} names={Object.fromEntries(data.balances.map((b) => [b.balance, b.name]))} counted={data.balances.filter((b) => b.site?.read && b.site.counts).map((b) => b.balance)} />}
    </>
  );
}
