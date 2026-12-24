import { useState } from "react";
import { Pencil, Printer } from "lucide-react";
import { api } from "../api";
import { useShop } from "../shop";
import { ErrorBox, Field, Modal, Skeleton, toast, useForm, useLoad, useMoney } from "../ui";
import { KINDS, printSupplier } from "./print";
import { NewPurchase, PurchaseDialog } from "./Purchases";
import { localPhone, useAction } from "./shared";
import type { Account, Supplier, Wanted } from "./types";

function SupplierDialog({ id, onClose, onChange, onBuy }: { id: number; onClose: () => void; onChange: () => void; onBuy: (name: string) => void }) {
  const m = useMoney();
  const { me } = useShop();
  const { data: a, error, reload } = useLoad(() => api.get<Account>("/pos/suppliers/" + id), [id]);
  const [pay, setPay] = useState({ amount: "", discount: "", note: "" });
  const [bill, setBill] = useState<number | null>(null);
  const [edit, setEdit] = useState<{ name: string; phone: string; address: string } | null>(null);
  const { busy, error: failed, act } = useAction();
  const refresh = () => { reload(); onChange(); };
  return (
    <Modal wide title={a?.supplier.name ?? "المورد"} onClose={onClose}>
      <ErrorBox error={error ?? failed} />
      {!a && !error && <Skeleton />}
      {a && (
        <div className="grid">
          {edit ? (
            <form className="form" onSubmit={(e) => { e.preventDefault(); void act(async () => { await api.patch("/pos/suppliers/" + id, edit); setEdit(null); refresh(); }); }}>
              <Field label="الاسم"><input required value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
              <Field label="الرقم"><input dir="ltr" value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></Field>
              <Field label="العنوان"><input value={edit.address} onChange={(e) => setEdit({ ...edit, address: e.target.value })} /></Field>
              <div className="actions"><button className="primary" disabled={busy}>حفظ</button><button type="button" onClick={() => setEdit(null)}>تراجع</button></div>
            </form>
          ) : (
            <div className="toolbar"><bdi dir="ltr">{localPhone(a.supplier.phone)}</bdi> {a.supplier.address}
              <button onClick={() => setEdit({ name: a.supplier.name, phone: a.supplier.phone ?? "", address: a.supplier.address ?? "" })}><Pencil size={16} /> بياناته</button>
              <button onClick={() => printSupplier(me!.shop, a)}><Printer size={16} /> كشف حساب</button><button className="primary" onClick={() => onBuy(a.supplier.name)}>+ فاتورة شراء</button></div>
          )}
          <div className="total-line"><span>{a.debt < 0 ? "إلنا عنده" : "الباقي إله"}</span><span className="total">{m(Math.abs(a.debt))}</span></div>
          <form className="form" onSubmit={(e) => { e.preventDefault(); void act(async () => { await api.post(`/pos/suppliers/${id}/payment`, { ...pay, note: pay.note || undefined }); toast("انسجلت الدفعة"); setPay({ amount: "", discount: "", note: "" }); refresh(); }); }}>
            <Field label="دفعنا"><input required type="number" min="0.01" step="0.01" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></Field>
            <Field label="خصم معها (بيدخل بالأرباح)"><input type="number" min="0" step="0.01" value={pay.discount} onChange={(e) => setPay({ ...pay, discount: e.target.value })} /></Field>
            <Field label="ملاحظة"><input value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} /></Field>
            <div className="actions"><button className="primary" disabled={busy}>سجّل الدفعة</button></div>
          </form>
          {!!a.entries.length && <div className="table-wrap"><table>
            <thead><tr><th>التاريخ</th><th>النوع</th><th>التفاصيل</th><th>المبلغ</th><th></th></tr></thead>
            <tbody>{a.entries.map((e) => (
              <tr key={e.id}><td>{e.local_date}</td><td><span className={`badge ${e.kind === "purchase" ? "warn" : "good"}`}>{KINDS[e.kind]}</span></td>
                <td>{e.invoice_no && <b>{e.invoice_no} </b>}{e.note}</td><td>{m(e.amount)}</td>
                <td className="acts">{e.lines.length > 0 && <button onClick={() => setBill(e.id)}>افتحها</button>}
                  {(e.kind === "payment" || e.kind === "discount") && <button className="danger" disabled={busy} onClick={() => confirm(`حذف ${KINDS[e.kind]} ${m(e.amount)}؟ للي انكتب بالغلط بس.`) && act(async () => { await api.del("/pos/supplier-payments/" + e.id); refresh(); })}>حذف</button>}</td></tr>
            ))}</tbody>
          </table></div>}
        </div>
      )}
      {bill && <PurchaseDialog id={bill} onClose={() => setBill(null)} onChange={refresh} />}
    </Modal>
  );
}

function WantedList() {
  const { data, error, reload } = useLoad(() => api.get<Wanted[]>("/pos/wanted"));
  const { v, bind, reset } = useForm({ name: "", quantity: "1", note: "" });
  const { busy, error: failed, act } = useAction();
  return (
    <>
      <form className="card form" onSubmit={(e) => { e.preventDefault(); void act(async () => { await api.post("/pos/wanted", v); reset(); reload(); }); }}>
        <Field label="شو ناقص؟"><input required {...bind("name")} /></Field>
        <Field label="الكمية"><input required type="number" min="1" step="1" {...bind("quantity")} /></Field>
        <Field label="ملاحظة أو اسم الزبون"><input {...bind("note")} /></Field>
        <div className="actions"><button className="primary" disabled={busy}>ضيف</button></div>
      </form>
      <ErrorBox error={error ?? failed} />
      {data && !data.length && <p className="muted">ما في نواقص.</p>}
      {!!data?.length && <div className="table-wrap" style={{ marginTop: 12 }}><table><tbody>{data.map((w) => (
        <tr key={w.id}><td>{w.name} {w.note && <small className="muted">{w.note}</small>}</td><td>{w.quantity}</td><td><span className={`badge ${w.status === "ordered" ? "good" : "warn"}`}>{w.status === "ordered" ? "انطلب" : "مطلوب"}</span></td>
          <td className="acts"><button disabled={busy} onClick={() => act(async () => { await api.post("/pos/wanted", { id: w.id, status: w.status === "ordered" ? "wanted" : "ordered" }); reload(); })}>{w.status === "ordered" ? "لسا ما انطلب" : "انطلب"}</button>
            <button disabled={busy} onClick={() => act(async () => { await api.del("/pos/wanted/" + w.id); reload(); })}>وصل، شيله</button></td></tr>
      ))}</tbody></table></div>}
    </>
  );
}

export default function Suppliers() {
  const m = useMoney();
  const { data, error, reload } = useLoad(() => api.get<Supplier[]>("/pos/suppliers"));
  const [tab, setTab] = useState<"all" | "wanted">("all");
  const [q, setQ] = useState("");
  const [show, setShow] = useState<number | null>(null);
  const [buy, setBuy] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const list = (data ?? []).filter((s) => s.name.includes(q.trim()) || localPhone(s.phone).includes(q.trim())).sort((a, b) => b.debt - a.debt);
  return (
    <>
      <div className="toolbar"><h1>الموردين</h1><span className="spacer" /><input placeholder="ابحث عن مورد" value={q} onChange={(e) => setQ(e.target.value)} />
        <button onClick={() => setAdding(true)}>+ مورد</button><button className="primary" onClick={() => setBuy("")}>+ فاتورة شراء</button></div>
      <div className="chips"><button className={tab === "all" ? "primary" : ""} onClick={() => setTab("all")}>الموردين وحساباتهم</button><button className={tab === "wanted" ? "primary" : ""} onClick={() => setTab("wanted")}>النواقص</button></div>
      {tab === "wanted" ? <WantedList /> : <>
        <ErrorBox error={error} />
        {!data && !error && <Skeleton />}
        {data && <p className="muted">مجموع اللي علينا للموردين <b>{m(data.reduce((n, s) => n + s.debt, 0))}</b></p>}
        {!!list.length && <div className="table-wrap"><table>
          <thead><tr><th>المورد</th><th>الرقم</th><th>الباقي إله</th></tr></thead>
          <tbody>{list.map((s) => <tr key={s.id} className="clickable" onClick={() => setShow(s.id)}><td>{s.name}</td><td><bdi dir="ltr">{localPhone(s.phone)}</bdi></td><td>{s.debt > 0 ? <b className="bad">{m(s.debt)}</b> : s.debt < 0 ? <span className="good">إلنا {m(-s.debt)}</span> : "ما إله إشي"}</td></tr>)}</tbody>
        </table></div>}
      </>}
      {show && <SupplierDialog id={show} onClose={() => setShow(null)} onChange={reload} onBuy={(name) => { setShow(null); setBuy(name); }} />}
      {buy !== null && <NewPurchase suppliers={data ?? []} supplier={buy} onClose={() => setBuy(null)} onDone={reload} />}
      {adding && <Modal title="مورد جديد" onClose={() => setAdding(false)}><NewSupplier onDone={() => { setAdding(false); reload(); }} /></Modal>}
    </>
  );
}

function NewSupplier({ onDone }: { onDone: () => void }) {
  const { v, bind } = useForm({ name: "", phone: "", address: "" });
  const { busy, error, act } = useAction();
  return (
    <form onSubmit={(e) => { e.preventDefault(); void act(async () => { await api.post("/pos/suppliers", v); onDone(); }); }}>
      <div className="form"><Field label="الاسم"><input required autoFocus {...bind("name")} /></Field><Field label="الرقم"><input dir="ltr" {...bind("phone")} /></Field><Field label="العنوان"><input {...bind("address")} /></Field></div>
      <ErrorBox error={error} />
      <div className="actions"><button className="primary" disabled={busy}>حفظ</button></div>
    </form>
  );
}
