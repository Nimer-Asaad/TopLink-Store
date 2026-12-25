import { useState } from "react";
import { Printer, Trash2 } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { api } from "../api";
import { ToldLine } from "../pages/Orders";
import { useShop } from "../shop";
import { ErrorBox, Field, Modal, Skeleton, toast, useForm, useLoad, useMoney } from "../ui";
import { printRepair, printSticker } from "./print";
import { CustomerFields, localPhone, METHODS, round, useAction, useSettled, when } from "./shared";
import type { Repair, TillHome } from "./types";

const STAGES: [string, string][] = [["received", "استلمناه"], ["checking", "قيد الفحص"], ["part_ordered", "بانتظار قطعة"], ["in_repair", "قيد التصليح"], ["ready", "جاهز"]];
const LABEL: Record<string, string> = { ...Object.fromEntries(STAGES), delivered: "تسلّم", cancelled: "ملغي", rejected: "ملغي" };
const TONE: Record<string, string> = { ready: "good", part_ordered: "warn", cancelled: "bad", rejected: "bad" };
/** نص جاهز للزبون لما البوت ما بيقدر يكتبله */
const NEWS: Record<string, string> = { received: "استلمناه", checking: "قيد الفحص", part_ordered: "بنستنى قطعته", in_repair: "قيد التصليح", ready: "جاهز، بتقدر تيجي تاخده", delivered: "تسلّم، ويعطيك العافية", cancelled: "انلغى تصليحه" };
const FILTERS = [["open", "عندنا هسا"], ["ready", "جاهزة"], ["delivered", "تسلّمت"], ["cancelled", "ملغية"], ["all", "الكل"]] as const;

function RepairForm({ r, home, onDone }: { r?: Repair; home: TillHome | null; onDone: (r: Repair) => void }) {
  const { me } = useShop();
  const { v, bind } = useForm({
    device: r?.device ?? "", model: r?.model ?? "", imei: r?.imei ?? "", issue: r?.issue ?? "", labor: r?.labor ? String(r.labor) : "", deposit: r?.deposit ? String(r.deposit) : "",
    due_at: r?.due_at ?? "", notes: r?.notes ?? "",
  });
  const [who, setWho] = useState({ name: r?.customer_name ?? "", phone: localPhone(r?.customer_phone ?? "") });
  const [paper, setPaper] = useState(!r);
  const { busy, error, act } = useAction();
  return (
    <form onSubmit={(e) => { e.preventDefault(); void act(async () => {
      const body = { ...v, customer_name: who.name, customer_phone: who.phone };
      const saved = r ? await api.patch<Repair>("/pos/repairs/" + r.id, body) : await api.post<Repair>("/pos/repairs", body);
      toast(r ? "انحفظ" : `انسجل، تصليح #${saved.id}`);
      if (paper) printRepair(me!.shop, saved);
      onDone(saved);
    }); }}>
      <CustomerFields people={home?.customers ?? []} value={who} onChange={setWho} need={!who.name.trim()} />
      <div className="form" style={{ marginTop: 10 }}>
        <Field label="الجهاز"><input required placeholder="آيفون، سامسونج..." {...bind("device")} /></Field>
        <Field label="الموديل"><input {...bind("model")} /></Field>
        <Field label="شو المشكلة؟ (الزبون بيشوفها)"><input required {...bind("issue")} /></Field>
        <Field label="IMEI (مش لازم)"><input dir="ltr" {...bind("imei")} /></Field>
        <Field label="أجرة التصليح المتوقعة، بدون القطع"><input type="number" min="0" step="0.01" {...bind("labor")} /></Field>
        <Field label="دفع مقدم"><input type="number" min="0" step="0.01" {...bind("deposit")} /></Field>
        <Field label="الموعد (مش لازم)"><input type="date" {...bind("due_at")} /></Field>
        <Field label="ملاحظات"><input {...bind("notes")} /></Field>
      </div>
      {!r && <label className="check"><input type="checkbox" checked={paper} onChange={(e) => setPaper(e.target.checked)} /> اطبع وصل استلام</label>}
      <ErrorBox error={error} />
      <div className="actions"><button className="primary" disabled={busy}>حفظ</button></div>
    </form>
  );
}

function AddPart({ r, home, onDone }: { r: Repair; home: TillHome | null; onDone: () => void }) {
  const [outside, setOutside] = useState(false);
  const [q, setQ] = useState("");
  const { v, bind, reset } = useForm({ name: "", unit_price: "", unit_cost: "", supplier: "" });
  const { busy, error, act } = useAction();
  const { data: suppliers } = useLoad(() => api.get<{ id: number; name: string }[]>("/pos/suppliers"));
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length ? (home?.products ?? []).filter((p) => p.quantity > 0 && (p.scan_code === q.trim() || words.every((w) => `${p.name} ${p.category ?? ""}`.toLowerCase().includes(w)))).slice(0, 8) : [];
  const save = (body: object) => act(async () => { await api.post(`/pos/repairs/${r.id}/parts`, body); setQ(""); reset(); onDone(); });
  return (
    <div className="card">
      <div className="chips"><button className={outside ? "" : "primary"} onClick={() => setOutside(false)}>قطعة من المخزون</button><button className={outside ? "primary" : ""} onClick={() => setOutside(true)}>قطعة من برّا</button></div>
      {outside ? (
        <form className="form" onSubmit={(e) => { e.preventDefault(); void save(v); }}>
          <Field label="القطعة"><input required {...bind("name")} /></Field>
          <Field label="علينا بكم؟"><input required type="number" min="0" step="0.01" {...bind("unit_cost")} /></Field>
          <Field label="للزبون بكم؟"><input required type="number" min="0" step="0.01" {...bind("unit_price")} /></Field>
          <Field label="على حساب مورد؟ (فاضي = اندفعت كاش)"><input list="repair-suppliers" {...bind("supplier")} /></Field>
          <datalist id="repair-suppliers">{suppliers?.map((s) => <option key={s.id} value={s.name} />)}</datalist>
          <div className="actions"><button className="primary" disabled={busy}>ضيفها</button></div>
        </form>
      ) : (
        <div className="who">
          <input placeholder="ابحث عن القطعة" value={q} onChange={(e) => setQ(e.target.value)} />
          {found.length > 0 && <div className="suggest inline">{found.map((p) => <button key={p.id} disabled={busy} onClick={() => save({ product_id: p.id })}>{p.name} <small className="muted">عندك {p.quantity}</small> <b>{p.sell_price}</b></button>)}</div>}
          {q.trim() && !found.length && <p className="muted">ما في قطعة بهاد الاسم بالمخزون.</p>}
        </div>
      )}
      <ErrorBox error={error} />
    </div>
  );
}

function Deliver({ r, onDone }: { r: Repair; onDone: () => void }) {
  const m = useMoney();
  const { me } = useShop();
  const [v, setV] = useState({ labor: String(r.labor || ""), discount: "", paid: "", method: "cash", due: "" });
  const { busy, error, act } = useAction();
  const total = round(Number(v.labor) + r.parts_total - Number(v.discount));
  const rest = round(total - r.deposit);
  const paid = v.paid === "" ? Math.max(0, rest) : Number(v.paid);
  const owed = round(rest - paid);
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); void act(async () => {
      const done = await api.post<{ repair: Repair }>(`/pos/repairs/${r.id}/deliver`, { labor: v.labor || 0, discount: v.discount || 0, paid, payment_method: v.method, due_date: owed > 0 ? v.due || null : null });
      toast("تسلّم الجهاز"); printRepair(me!.shop, done.repair); onDone();
    }); }}>
      <h3>تسليم الجهاز</h3>
      <div className="form">
        <Field label="أجرة التصليح"><input type="number" min="0" step="0.01" value={v.labor} onChange={(e) => setV({ ...v, labor: e.target.value })} /></Field>
        <Field label="خصم"><input type="number" min="0" step="0.01" value={v.discount} onChange={(e) => setV({ ...v, discount: e.target.value })} /></Field>
        <Field label="دفع هسا (فاضي = كامل)"><input type="number" min="0" step="0.01" placeholder={String(Math.max(0, rest))} value={v.paid} onChange={(e) => setV({ ...v, paid: e.target.value })} /></Field>
        <Field label="طريقة الدفع"><select value={v.method} onChange={(e) => setV({ ...v, method: e.target.value })}>{Object.entries(METHODS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        {owed > 0 && <Field label="موعد سداد الدين (مش لازم)"><input type="date" value={v.due} onChange={(e) => setV({ ...v, due: e.target.value })} /></Field>}
      </div>
      <p className="sums">المجموع <b>{m(total)}</b>{r.deposit > 0 && <> · دافع مقدم {m(r.deposit)}</>}{owed > 0 && <> · بيضل دين <b className="bad">{m(owed)}</b></>}{owed < 0 && <> · رجّعله <b>{m(-owed)}</b></>}</p>
      <ErrorBox error={error} />
      <button className="primary" disabled={busy || total < 0}>سلّم واطبع الوصل</button>
    </form>
  );
}

function RepairDialog({ id, home, onClose, onChange }: { id: number; home: TillHome | null; onClose: () => void; onChange: () => void }) {
  const m = useMoney();
  const { me } = useShop();
  const { data: r, error, reload } = useLoad(() => api.get<Repair>("/pos/repairs/" + id), [id]);
  const [mode, setMode] = useState<"edit" | "deliver" | null>(null);
  const { busy, error: failed, act } = useAction();
  const refresh = () => { reload(); onChange(); };
  const open = r && !["delivered", "cancelled", "rejected"].includes(r.status);
  return (
    <Modal wide title={`تصليح #${id}`} onClose={onClose}>
      <ErrorBox error={error ?? failed} />
      {!r && !error && <Skeleton />}
      {r && mode === "edit" && <RepairForm r={r} home={home} onDone={() => { setMode(null); refresh(); }} />}
      {r && mode !== "edit" && (
        <div className="grid">
          <div>
            <h3>{r.device} {r.model}</h3>
            <p>{r.issue}{r.notes && <span className="muted"> · {r.notes}</span>}</p>
            <p className="muted">{r.customer_name} <bdi dir="ltr">{localPhone(r.customer_phone)}</bdi> · استلمناه {when(r.created_at)}{r.due_at && ` · الموعد ${r.due_at.slice(0, 10)}`}{r.imei && <> · IMEI <bdi dir="ltr">{r.imei}</bdi></>}</p>
          </div>
          {open ? <div className="chips">{STAGES.map(([k, label]) => <button key={k} aria-pressed={r.status === k} className={r.status === k ? "primary" : ""} disabled={busy} onClick={() => act(async () => { await api.post(`/pos/repairs/${id}/stage`, { status: k }); refresh(); })}>{label}</button>)}</div>
            : <p><span className={`badge ${TONE[r.status] ?? ""}`}>{LABEL[r.status]}</span></p>}
          {r.stage_sent === r.status && r.customer_phone && <ToldLine told={r.customer_told} phone={r.customer_phone} text={`مرحبا، جهازك ${r.device} ${r.model ?? ""} (تصليح رقم ${r.id}) ${NEWS[r.status]}.`} />}
          <div className="table-wrap"><table><tbody>
            {r.parts.map((p) => <tr key={p.id}><td>{p.name}{!p.product_id && <small className="muted"> · مش من المخزون</small>}</td><td>{p.quantity} × {m(p.unit_price)}</td><td className="acts">{open && <button className="ghost" aria-label={`شيل ${p.name}`} disabled={busy} onClick={() => act(async () => { await api.del(`/pos/repairs/${id}/parts/${p.id}`); refresh(); })}><Trash2 size={16} /></button>}</td></tr>)}
            <tr><td>أجرة التصليح</td><td>{m(r.labor)}</td><td /></tr>
            {r.discount > 0 && <tr><td>الخصم</td><td>-{m(r.discount)}</td><td /></tr>}
            <tr><td><b>المجموع</b></td><td><b>{m(r.price)}</b></td><td /></tr>
            {!r.old_id && <tr><td>{open ? "دفع مقدم" : "المدفوع"}</td><td>{m(open ? r.deposit : r.status === "delivered" ? (r.price ?? 0) - r.debt : 0)}</td><td /></tr>}
            {r.debt > 0 && <tr><td>الباقي دين</td><td><b className="bad">{m(r.debt)}</b></td><td /></tr>}
          </tbody></table></div>
          {open && mode !== "deliver" && <AddPart r={r} home={home} onDone={refresh} />}
          {open && mode === "deliver" && <Deliver r={r} onDone={() => { setMode(null); refresh(); }} />}
          <div className="actions">
            {open && mode !== "deliver" && <button className="primary" onClick={() => setMode("deliver")}>تسليم الجهاز</button>}
            <button onClick={() => printRepair(me!.shop, r)}><Printer size={16} /> {r.status === "delivered" ? "وصل التسليم" : "وصل الاستلام"}</button>
            <button onClick={() => printSticker(r)}><Printer size={16} /> لزقة للجهاز</button>
            {open && <button onClick={() => setMode("edit")}>تعديل</button>}
            {open && <button className="danger" disabled={busy} onClick={() => confirm("إلغاء التصليح؟ القطع بترجع للمخزون.") && act(async () => {
              const done = await api.post<{ cash_back: number }>(`/pos/repairs/${id}/cancel`);
              toast(done.cash_back ? `انلغى. رجّع للزبون ${m(done.cash_back)}` : "انلغى"); refresh();
            })}>إلغاء التصليح</button>}
            {r.status === "delivered" && r.sale_id && !r.old_id && <button disabled={busy} onClick={() => confirm("التسليم كان بالغلط؟ بيرجع \"جاهز\" وفاتورته بتنشال.") && act(async () => { await api.post(`/pos/repairs/${id}/undo`); refresh(); })}>تراجع عن التسليم</button>}
          </div>
        </div>
      )}
    </Modal>
  );
}

export default function Repairs() {
  const m = useMoney();
  const [params, setParams] = useSearchParams();
  const [state, setState] = useState<string>("open");
  const [q, setQ] = useState("");
  const word = useSettled(q);
  const { data, error, reload } = useLoad(() => api.get<Repair[]>(`/pos/repairs?state=${word ? "all" : state}&q=${encodeURIComponent(word)}`), [state, word]);
  const { data: home, reload: again } = useLoad(() => api.get<TillHome>("/pos/home"));
  const show = params.get("id");
  const open = (id: string | number | null) => setParams(id ? { id: String(id) } : {}, { replace: true });
  const refresh = () => { reload(); again(); };
  return (
    <>
      <div className="toolbar"><h1>الصيانة</h1><span className="spacer" /><input placeholder="رقم، زبون، جهاز، أو IMEI" value={q} onChange={(e) => setQ(e.target.value)} /><button className="primary" onClick={() => open("new")}>+ جهاز جديد</button></div>
      <div className="chips">{FILTERS.map(([k, label]) => <button key={k} className={k === state && !word ? "primary" : ""} onClick={() => { setQ(""); setState(k); }}>{label}</button>)}</div>
      <ErrorBox error={error} />
      {!data && !error && <Skeleton />}
      {data && !data.length && <p className="muted">ما في أجهزة هون.</p>}
      <div className="tickets">
        {data?.map((r) => (
          <button key={r.id} className="card job" onClick={() => open(r.id)}>
            <span className="spread"><b>{r.device} {r.model}</b><span className={`badge ${TONE[r.status] ?? ""}`}>{LABEL[r.status]}</span></span>
            <span>{r.issue}</span>
            <span className="muted">#{r.id} · {r.customer_name} · {r.created_at.slice(0, 10)}</span>
            <span className="spread"><b>{r.price ? m(r.price) : "بدون سعر"}</b>{r.debt > 0 ? <span className="bad">دين {m(r.debt)}</span> : r.deposit > 0 && r.status !== "delivered" && <span className="muted">دافع {m(r.deposit)}</span>}</span>
          </button>
        ))}
      </div>
      {show === "new" && <Modal wide title="استلام جهاز" onClose={() => open(null)}><RepairForm home={home} onDone={(r) => { refresh(); open(r.id); }} /></Modal>}
      {show && show !== "new" && <RepairDialog key={show} id={Number(show)} home={home} onClose={() => open(null)} onChange={refresh} />}
    </>
  );
}
