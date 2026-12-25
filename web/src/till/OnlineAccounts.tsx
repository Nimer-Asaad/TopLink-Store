import { useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { api } from "../api";
import { ErrorBox, Field, Modal, Skeleton, toast, useForm, useLoad, useMoney } from "../ui";
import { useAction } from "./shared";

/** server/src/business/online-accounts.js. id = 0 المحل، وbalance بالسالب = إلنا عنده */
interface Account { id: number; name: string; balance: number; last_at: string | null }
interface Entry {
  id: number; supplier_id: number | null; kind: "charge" | "back" | "payment" | "discount"; order_id: number | null; name: string | null; quantity: number | null;
  amount: number; note: string | null; off: 0 | 1; local_date: string; customer_name: string | null;
}
const KINDS = { charge: "إله", back: "رجعت للمحل", payment: "دفعة", discount: "خصم" };

function EntryRow({ e, change }: { e: Entry; change: (work: () => Promise<unknown>) => void }) {
  const m = useMoney();
  const [edit, setEdit] = useState<string | null>(null);
  const order = e.kind === "charge" && e.order_id !== null;
  return (
    <tr>
      <td>{e.local_date}</td>
      <td><span className={`badge ${e.kind === "charge" ? "warn" : "good"}`}>{KINDS[e.kind]}</span></td>
      <td>{e.name && <>{e.quantity! > 1 && `${e.quantity} × `}<bdi>{e.name}</bdi></>}{e.note}{e.order_id && <small className="muted from">طلب #{e.order_id}{e.customer_name && ` · ${e.customer_name}`}</small>}{!!e.off && <small className="untold from">مش محسوبة بالحساب</small>}</td>
      <td>{edit === null ? <span className={e.off ? "muted" : ""}>{e.kind === "charge" ? "" : "-"}{m(e.amount)}</span> : (
        <form className="toolbar" onSubmit={(x) => { x.preventDefault(); change(async () => { await api.patch("/pos/online-entries/" + e.id, { amount: edit }); setEdit(null); }); }}>
          <input autoFocus required type="number" min="0" step="0.01" aria-label="المبلغ الصحيح" value={edit} onChange={(x) => setEdit(x.target.value)} style={{ width: "6rem" }} /><button className="primary">احفظ</button></form>)}</td>
      <td className="acts">
        {order && <button className="ghost" aria-label="عدّل المبلغ" onClick={() => setEdit(edit === null ? String(e.amount) : null)}><Pencil size={16} /></button>}
        {order && <button className="ghost" onClick={() => change(() => api.patch("/pos/online-entries/" + e.id, { off: !e.off }))}>{e.off ? "احسبها" : "لا تحسبها"}</button>}
        {!e.order_id && <button className="ghost" aria-label="حذف" onClick={() => confirm(`حذف ${m(e.amount)}؟`) && change(() => api.del("/pos/online-entries/" + e.id))}><Trash2 size={16} /></button>}
      </td>
    </tr>
  );
}

function AccountDialog({ id, onClose, onChange }: { id: number; onClose: () => void; onChange: () => void }) {
  const m = useMoney();
  const { data: a, error, reload } = useLoad(() => api.get<Account & { entries: Entry[] }>("/pos/online-accounts/" + id), [id]);
  const { v, bind, reset } = useForm({ amount: "", note: "" });
  const [kind, setKind] = useState<"payment" | "discount" | "charge">("payment");
  const { busy, error: failed, act } = useAction();
  const change = (work: () => Promise<unknown>) => void act(async () => { await work(); reload(); onChange(); });
  return (
    <Modal wide title={`حساب ${a?.name ?? ""} مع الأونلاين`} onClose={onClose}>
      <ErrorBox error={error ?? failed} />
      {!a && !error && <Skeleton />}
      {a && (
        <div className="grid">
          <div className="total-line"><span>{a.balance < 0 ? "إلنا عنده" : "الباقي إله"}</span><span className="total">{m(Math.abs(a.balance))}</span></div>
          <form className="form" onSubmit={(e) => { e.preventDefault(); change(async () => { await api.post("/pos/online-accounts/" + id, { ...v, kind }); toast("انحفظت"); reset(); }); }}>
            <Field label="شو بدك تسجّل؟"><select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}><option value="payment">دفعنا له</option>{id !== 0 && <option value="discount">خصم من المورد</option>}<option value="charge">مبلغ إله ما نزل لحاله</option></select></Field>
            <Field label="المبلغ"><input required type="number" min="0.01" step="0.01" {...bind("amount")} /></Field>
            <Field label={kind === "charge" ? "عن شو؟" : "ملاحظة"}><input required={kind === "charge"} {...bind("note")} /></Field>
            <div className="actions"><button className="primary" disabled={busy}>سجّل</button></div>
          </form>
          {kind === "discount" && <p className="muted">الخصم بينقص من الباقي إله، وبيدخل ربح الأونلاين اليوم. إذا نزّلك سعر قطعة معينة عدّل مبلغها بالجدول بدل ما تسجّل خصم، مشان ما ينحسب مرتين.</p>}
          {id === 0 && <p className="muted">الدفعة هون ما بتدخل صندوق المحل لحالها.</p>}
          {a.entries.length ? <div className="table-wrap"><table>
            <thead><tr><th>التاريخ</th><th>النوع</th><th>التفاصيل</th><th>المبلغ</th><th></th></tr></thead>
            <tbody>{a.entries.map((e) => <EntryRow key={e.id} e={e} change={change} />)}</tbody>
          </table></div> : <p className="muted">لسا ما في حركات</p>}
        </div>
      )}
    </Modal>
  );
}

/** كم إله كل مورد من طلبات الأونلاين، وكم للمحل عن قطعه */
export default function OnlineAccounts() {
  const m = useMoney();
  const { data, error, reload } = useLoad(() => api.get<Account[]>("/pos/online-accounts"));
  const [show, setShow] = useState<number | null>(null);
  return (
    <>
      <div className="toolbar"><h1>حسابات الموردين، أونلاين</h1></div>
      <p className="muted">تكلفة كل قطعة بتنزل لحالها لما الطلب ينطلب من مستودع الشركة أو يطلع توصيل، وبتنشال إذا انلغى. القطع اللي بتطلع من المحل إلها حساب "المحل"، فبيرجعله ثمنها. هاي الحسابات منفصلة عن ديون المحل وصندوقه وتقاريره، والتكلفة محسوبة من قبل بالربح، فلا تسجّل الدفعات بالمصاريف.</p>
      <ErrorBox error={error} />
      {!data && !error && <Skeleton />}
      {data && <div className="table-wrap"><table>
        <thead><tr><th>الحساب</th><th>الباقي إله</th></tr></thead>
        <tbody>{data.map((a) => <tr key={a.id} className="clickable" onClick={() => setShow(a.id)}><td><button className="ghost">{a.name}</button></td><td>{a.balance > 0 ? <b className="bad">{m(a.balance)}</b> : a.balance < 0 ? <span className="good">إلنا عنده {m(-a.balance)}</span> : "ما إله إشي"}</td></tr>)}</tbody>
      </table></div>}
      {show !== null && <AccountDialog id={show} onClose={() => setShow(null)} onChange={reload} />}
    </>
  );
}
