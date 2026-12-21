import { useState } from "react";
import { api } from "../api";
import type { Customer, Debt, Repair, Sale } from "../types";
import { ErrorBox, Field, Modal, num, toast, useForm, useLoad, useMoney } from "../ui";

interface Profile { phone: string; name: string | null; debts: Debt[]; sales: Sale[]; repairs: Repair[] }

function CustomerView({ phone, onChange }: { phone: string; onChange: () => void }) {
  const m = useMoney();
  const { data, reload } = useLoad(() => api.get<Profile>(`/customers/${encodeURIComponent(phone)}`), [phone]);
  const [amount, setAmount] = useState("");
  const [err, setErr] = useState<string | null>(null);
  if (!data) return <p className="muted">…</p>;
  const open = data.debts.filter((d) => !d.settled);
  const total = open.reduce((a, d) => a + d.remaining, 0);
  return (
    <div className="grid">
      <h3>الدين: {m(total)}</h3>
      {total > 0 && (
        <div className="row">
          <input type="number" placeholder="الزبون دفع..." value={amount} onChange={(e) => setAmount(e.target.value)} />
          <button className="primary" disabled={!amount} onClick={async () => {
            try { await api.post("/debts/pay", { customer_phone: phone, amount: Number(amount) }); toast("✅ انسجلت الدفعة"); setAmount(""); reload(); onChange(); }
            catch (e) { setErr((e as Error).message); }
          }}>سجّل دفعة</button>
        </div>
      )}
      <ErrorBox error={err} />
      <table><thead><tr><th>التاريخ</th><th>من</th><th>المبلغ</th><th>المدفوع</th><th>الباقي</th></tr></thead>
        <tbody>{data.debts.map((d) => (
          <tr key={d.id}><td>{d.created_at.slice(0, 10)}</td><td>{d.note || d.source_type}</td><td>{m(d.amount)}</td><td>{m(d.paid)}</td>
            <td>{d.settled ? <span className="badge good">مسدّد</span> : m(d.remaining)}</td></tr>
        ))}</tbody></table>
      <h3>المشتريات ({data.sales.length}) والتصليحات ({data.repairs.length})</h3>
      <table><tbody>
        {data.sales.map((s) => <tr key={`s${s.id}`}><td>{s.created_at.slice(0, 10)}</td><td>بيعة #{s.id}</td><td>{m(s.total)}</td></tr>)}
        {data.repairs.map((r) => <tr key={`r${r.id}`}><td>{r.created_at.slice(0, 10)}</td><td>تصليح {r.device}</td><td>{r.price ? m(r.price) : ""}</td></tr>)}
      </tbody></table>
    </div>
  );
}

function NewDebt({ onDone }: { onDone: () => void }) {
  const { v, bind } = useForm({ customer_name: "", customer_phone: "", amount: "", note: "", due_date: "" });
  const [err, setErr] = useState<string | null>(null);
  return (
    <>
      <div className="form">
        <Field label="اسم الزبون"><input {...bind("customer_name")} /></Field>
        <Field label="رقم الزبون"><input {...bind("customer_phone")} dir="ltr" /></Field>
        <Field label="المبلغ *"><input type="number" {...bind("amount")} /></Field>
        <Field label="تاريخ السداد"><input type="date" {...bind("due_date")} /></Field>
        <Field label="ملاحظة"><input {...bind("note")} /></Field>
      </div>
      <ErrorBox error={err} />
      <div className="actions"><button className="primary" disabled={!v.amount} onClick={async () => {
        try { await api.post("/debts", { ...v, amount: num(v.amount), due_date: v.due_date || undefined }); onDone(); } catch (e) { setErr((e as Error).message); }
      }}>حفظ</button></div>
    </>
  );
}

export default function Customers() {
  const m = useMoney();
  const [q, setQ] = useState("");
  const [debtOnly, setDebtOnly] = useState(true);
  const { data, error, reload } = useLoad(() => api.get<Customer[]>(`/customers?q=${encodeURIComponent(q)}${debtOnly ? "&debt=1" : ""}`), [q, debtOnly]);
  const [show, setShow] = useState<Customer | "new" | null>(null);
  const total = (data || []).reduce((a, c) => a + c.debt, 0);
  return (
    <>
      <div className="toolbar">
        <h1>👥 الزباين والديون</h1><span className="spacer" />
        <input placeholder="بحث بالاسم أو الرقم" value={q} onChange={(e) => setQ(e.target.value)} />
        <label><input type="checkbox" style={{ width: "auto" }} checked={debtOnly} onChange={(e) => setDebtOnly(e.target.checked)} /> اللي عليهم دين بس</label>
        <button className="primary" onClick={() => setShow("new")}>+ دين يدوي</button>
      </div>
      <p className="muted">مجموع الديون: <b>{m(total)}</b></p>
      <ErrorBox error={error} />
      <div className="table-wrap"><table>
        <thead><tr><th>الاسم</th><th>الرقم</th><th>الدين</th><th>مشتريات</th><th>تصليحات</th></tr></thead>
        <tbody>{(data || []).map((c) => (
          <tr key={c.phone || c.name || ""} className="clickable" onClick={() => c.phone && setShow(c)}>
            <td>{c.name || "—"}</td><td dir="ltr">{c.phone}</td><td>{c.debt > 0 ? <span className="badge warn">{m(c.debt)}</span> : "—"}</td><td>{c.purchases}</td><td>{c.repairs}</td>
          </tr>
        ))}</tbody>
      </table></div>
      {show === "new" && <Modal title="دين يدوي" onClose={() => setShow(null)}><NewDebt onDone={() => { setShow(null); reload(); }} /></Modal>}
      {show && show !== "new" && <Modal wide title={show.name || show.phone} onClose={() => setShow(null)}><CustomerView phone={show.phone} onChange={reload} /></Modal>}
    </>
  );
}
