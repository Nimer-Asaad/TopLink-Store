import { useState } from "react";
import { Pencil, Printer } from "lucide-react";
import { api } from "../api";
import { useShop } from "../shop";
import { ErrorBox, Table, Field, Modal, Skeleton, toast, useForm, useLoad, useMoney } from "../ui";
import { KINDS, printPurchase, printSupplier } from "./print";
import { NewPurchase, PurchaseDialog } from "./Purchases";
import { localPhone, useAction } from "./shared";
import type { Account, PurchaseBill, Supplier } from "./types";
import { VoucherDialog } from "./Voucher";

function SupplierDialog({ id, onClose, onChange, onBuy }: { id: number; onClose: () => void; onChange: () => void; onBuy: (name: string) => void }) {
  const m = useMoney();
  const { me } = useShop();
  const { data: a, error, reload } = useLoad(() => api.get<Account>("/pos/suppliers/" + id), [id]);
  const [pay, setPay] = useState({ amount: "", discount: "", note: "" });
  const [bill, setBill] = useState<number | null>(null);
  const [voucher, setVoucher] = useState<string | null>(null);
  const [fix, setFix] = useState<{ how: "set" | "credit" | "add" | "cut"; amount: string; note: string } | null>(null);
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
          {fix ? (
            <form className="card" onSubmit={(e) => { e.preventDefault(); const n = Number(fix.amount); void act(async () => {
              await api.post(`/pos/suppliers/${id}/adjust`, { note: fix.note, ...(fix.how === "set" ? { set: n } : fix.how === "credit" ? { set: -n } : { by: fix.how === "add" ? n : -n }) });
              toast("✅ انصلح الحساب"); setFix(null); refresh();
            }); }}>
              <h3>تصحيح الحساب</h3>
              <p className="muted">بيغيّر حساب المورد بس. المخزون والجارور والأرباح ما بيتأثروا.</p>
              <div className="form">
                <Field label="شو التصحيح؟"><select value={fix.how} onChange={(e) => setFix({ ...fix, how: e.target.value as typeof fix.how })}>
                  <option value="set">الصح إنه إله عنا</option><option value="credit">الصح إنه إلنا عنده</option><option value="add">زيد على اللي إله</option><option value="cut">نقّص من اللي إله</option></select></Field>
                <Field label="المبلغ"><input required autoFocus type="number" min={fix.how === "set" ? "0" : "0.01"} step="0.01" value={fix.amount} onChange={(e) => setFix({ ...fix, amount: e.target.value })} /></Field>
                <Field label="السبب"><input required placeholder="مثلاً: بضاعة ما انكتبت عليه" value={fix.note} onChange={(e) => setFix({ ...fix, note: e.target.value })} /></Field>
              </div>
              <div className="actions"><button className="primary" disabled={busy}>صحّح</button><button type="button" onClick={() => setFix(null)}>تراجع</button></div>
            </form>
          ) : <div><button onClick={() => setFix({ how: "set", amount: "", note: "" })}>الحساب مش مزبوط؟ صحّحه</button></div>}
          <form className="form" onSubmit={(e) => { e.preventDefault(); void act(async () => { await api.post(`/pos/suppliers/${id}/payment`, { ...pay, note: pay.note || undefined }); toast("انسجلت الدفعة"); setPay({ amount: "", discount: "", note: "" }); refresh(); }); }}>
            <Field label="دفعنا"><input required type="number" min="0.01" step="0.01" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></Field>
            <Field label="خصم معها (بيدخل بالأرباح)"><input type="number" min="0" step="0.01" value={pay.discount} onChange={(e) => setPay({ ...pay, discount: e.target.value })} /></Field>
            <Field label="ملاحظة"><input value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} /></Field>
            <div className="actions"><button className="primary" disabled={busy}>سجّل الدفعة</button></div>
          </form>
          {!!a.entries.length && <Table head={["التاريخ", "النوع", "التفاصيل", "المبلغ", ""]}>{a.entries.map((e) => (
              <tr key={e.id}><td style={{ whiteSpace: "nowrap" }}>{e.local_date}</td><td><span className={`badge ${e.kind === "purchase" || (e.kind === "adjust" && e.amount > 0) ? "warn" : "good"}`}>{KINDS[e.kind]}</span></td>
                <td className="wide">{e.invoice_no && <b>{e.invoice_no} </b>}{e.note}</td><td>{e.kind === "adjust" && e.amount > 0 && "+"}{m(e.amount)}</td>
                <td className="acts">{e.lines.length > 0 && <><button onClick={() => setBill(e.id)}>افتحها</button>
                  <button disabled={busy} onClick={() => act(async () => printPurchase(me!.shop, await api.get<PurchaseBill>("/pos/purchases/" + e.id)))}>اطبع</button></>}
                  {["payment", "return"].includes(e.kind) && <button onClick={() => setVoucher(`/pos/supplier-entries/${e.id}/voucher`)}>السند</button>}
                  {["payment", "discount", "adjust"].includes(e.kind) && <button className="danger" disabled={busy} onClick={() => confirm(`حذف ${KINDS[e.kind]} ${m(e.amount)}؟ للي انكتب بالغلط بس.`) && act(async () => { await api.del("/pos/supplier-payments/" + e.id); refresh(); })}>حذف</button>}</td></tr>
            ))}</Table>}
          {!!a.swaps.length && <><h3>مرتجعات بدالها قطع</h3><Table head={["التاريخ", "القطعة", "البدل", ""]}>{a.swaps.map((s) => (
              <tr key={s.id}><td>{s.local_date}</td><td className="wide">{s.quantity}× {s.name}{s.reason && <small className="muted"> {s.reason}</small>}</td>
                <td><span className={`badge ${s.left ? "warn" : "good"}`}>{!s.left ? "خلص" : s.left < s.quantity ? `ضايل ${s.left}` : "بيستنى"}</span></td>
                <td className="acts"><button onClick={() => setVoucher(`/pos/supplier-returns/${s.id}/voucher`)}>السند</button></td></tr>
            ))}</Table></>}
        </div>
      )}
      {voucher && <VoucherDialog url={voucher} onClose={() => setVoucher(null)} />}
      {bill && <PurchaseDialog id={bill} onClose={() => setBill(null)} onChange={refresh} />}
    </Modal>
  );
}

export default function Suppliers() {
  const m = useMoney();
  const { data, error, reload } = useLoad(() => api.get<Supplier[]>("/pos/suppliers"));
  const [q, setQ] = useState("");
  const [show, setShow] = useState<number | null>(null);
  const [buy, setBuy] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const list = (data ?? []).filter((s) => s.name.includes(q.trim()) || localPhone(s.phone).includes(q.trim())).sort((a, b) => b.debt - a.debt);
  return (
    <>
      <div className="toolbar"><h1>الموردين</h1><span className="spacer" /><input placeholder="ابحث عن مورد" value={q} onChange={(e) => setQ(e.target.value)} />
        <button onClick={() => setAdding(true)}>+ مورد</button><button className="primary" onClick={() => setBuy("")}>+ فاتورة شراء</button></div>
      <ErrorBox error={error} />
      {!data && !error && <Skeleton />}
      {data && <p className="muted">مجموع اللي علينا للموردين <b>{m(data.reduce((n, s) => n + s.debt, 0))}</b></p>}
      {!!list.length && <div className="table-wrap"><table>
        <thead><tr><th>المورد</th><th>الرقم</th><th>الباقي إله</th></tr></thead>
        <tbody>{list.map((s) => <tr key={s.id} className="clickable" onClick={() => setShow(s.id)}><td>{s.name}</td><td><bdi dir="ltr">{localPhone(s.phone)}</bdi></td><td>{s.debt > 0 ? <b className="bad">{m(s.debt)}</b> : s.debt < 0 ? <span className="good">إلنا {m(-s.debt)}</span> : "ما إله إشي"}</td></tr>)}</tbody>
      </table></div>}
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
