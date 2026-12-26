import { useState } from "react";
import { Pencil, Printer } from "lucide-react";
import { api } from "../api";
import { useShop } from "../shop";
import { ErrorBox, Table, Field, Modal, Skeleton, toast, useForm, useLoad, useMoney } from "../ui";
import { SaleDialog } from "./Invoices";
import { printCustomer } from "./print";
import { localPhone, useAction, useSettled, when } from "./shared";
import type { Person, Profile } from "./types";
import { VoucherDialog } from "./Voucher";

const FROM = { sale: "فاتورة", repair: "صيانة", service: "خدمة", manual: "دين" };

function CustomerDialog({ who, onClose, onChange }: { who: Person; onClose: () => void; onChange: () => void }) {
  const m = useMoney();
  const { me } = useShop();
  const [now, setNow] = useState(who);
  const { data: p, error, reload } = useLoad(() => api.get<Profile>(`/pos/customer?phone=${now.phone}&name=${encodeURIComponent(now.name ?? "")}`), [now]);
  const [amount, setAmount] = useState("");
  const [sale, setSale] = useState<number | null>(null);
  const [voucher, setVoucher] = useState<number | null>(null);
  const [edit, setEdit] = useState<{ name: string; phone: string } | null>(null);
  const { busy, error: failed, act } = useAction();
  const refresh = () => { reload(); onChange(); };
  const debt = p?.debts.reduce((n, d) => n + (d.settled ? 0 : d.remaining), 0) ?? 0;
  const pay = (body: object) => act(async () => {
    const r = await api.post<{ applied: { paid: number }[]; change: number }>("/pos/debts/pay", body);
    toast(`انسجلت دفعة ${m(r.applied.reduce((n, x) => n + x.paid, 0))}${r.change ? `، ورجّعله ${m(r.change)}` : ""}`);
    setAmount(""); refresh();
  });
  if (sale) return <SaleDialog id={sale} onClose={() => setSale(null)} onChange={refresh} />;
  return (
    <Modal wide title={p?.name ?? who.name ?? localPhone(who.phone)} onClose={onClose}>
      <ErrorBox error={error ?? failed} />
      {!p && !error && <Skeleton />}
      {p && (
        <div className="grid">
          {edit ? (
            <form className="form" onSubmit={(e) => { e.preventDefault(); void act(async () => {
              await api.patch("/pos/customer", { phone: p.phone, name: now.name ?? p.name, new_name: edit.name, new_phone: edit.phone });
              onChange(); setEdit(null); setNow({ ...now, name: edit.name.trim(), phone: edit.phone.replace(/\D/g, "") });
            }); }}>
              <Field label="الاسم"><input required value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
              <Field label="الرقم"><input dir="ltr" value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></Field>
              <div className="actions"><button className="primary" disabled={busy}>حفظ</button><button type="button" onClick={() => setEdit(null)}>تراجع</button></div>
            </form>
          ) : (
            <div className="toolbar"><bdi dir="ltr">{localPhone(p.phone) || "بدون رقم"}</bdi>
              <button onClick={() => setEdit({ name: p.name ?? "", phone: p.phone })}><Pencil size={16} /> الاسم والرقم</button>
              {debt > 0 && <button onClick={() => printCustomer(me!.shop, p)}><Printer size={16} /> كشف حساب</button>}</div>
          )}
          <div className="total-line"><span>الدين عليه</span><span className={`total ${debt > 0 ? "bad" : "good"}`}>{m(debt)}</span></div>
          {debt > 0 && (
            <form className="row paid" onSubmit={(e) => { e.preventDefault(); void pay({ customer_phone: p.phone, customer_name: now.name ?? p.name, amount }); }}>
              <input aria-label="كم دفع" type="number" step="0.01" min="0.01" placeholder="كم دفع؟ (بيسدد الأقدم أول)" value={amount} onChange={(e) => setAmount(e.target.value)} />
              <button type="button" onClick={() => setAmount(String(Math.round(debt * 100) / 100))}>كله</button>
              <button className="primary" disabled={busy || !amount}>سجّل الدفعة</button>
            </form>
          )}
          {!!p.debts.length && (
            <Table head={["التاريخ", "عن شو", "المبلغ", "الباقي", ""]}>{p.debts.map((d) => (
                <tr key={d.id}><td>{d.created_at.slice(0, 10)}</td><td className="wide">{FROM[d.source_type]} · {d.note}{d.due_date && !d.settled && <small className="muted"> · السداد {d.due_date}</small>}</td><td>{m(d.amount)}</td>
                  <td>{d.settled ? <span className="badge good">انسدّ</span> : <b>{m(d.remaining)}</b>}</td>
                  <td className="acts">{!d.settled && <button disabled={busy} onClick={() => confirm(`دفع ${m(d.remaining)} كامل؟`) && pay({ debt_id: d.id, amount: d.remaining })}>دفعه كامل</button>}
                    {d.source_type === "sale" && d.source_id && <button onClick={() => setSale(d.source_id)}>الفاتورة</button>}
                    {d.source_type === "manual" && !d.paid && <button className="danger" disabled={busy} onClick={() => confirm("حذف هاد الدين؟ للي انكتب بالغلط بس.") && act(async () => { await api.del("/pos/debts/" + d.id); refresh(); })}>حذف</button>}</td></tr>
              ))}</Table>
          )}
          {!!p.payments.length && <><h3>دفعاته</h3><div className="table-wrap"><table><tbody>{p.payments.map((x) => <tr key={x.id}><td>{when(x.created_at)}</td><td>{m(x.amount)}</td><td className="acts"><button onClick={() => setVoucher(x.id)}>السند</button></td></tr>)}</tbody></table></div></>}
          {!!p.sales.length && <><h3>مشترياته</h3><div className="table-wrap"><table><tbody>{p.sales.map((s) => <tr key={s.id} className="clickable" onClick={() => setSale(s.id)}><td>#{s.id}</td><td>{when(s.created_at)}</td><td>{m(s.total)}</td></tr>)}</tbody></table></div></>}
          {!!p.repairs.length && <><h3>تصليحاته</h3><div className="table-wrap"><table><tbody>{p.repairs.map((r) => <tr key={r.id}><td>#{r.id}</td><td>{r.device} {r.model} · {r.issue}</td><td>{m(r.price)}</td></tr>)}</tbody></table></div></>}
        </div>
      )}
      {voucher && <VoucherDialog url={`/pos/debt-payments/${voucher}/voucher`} onClose={() => setVoucher(null)} />}
    </Modal>
  );
}

function NewDebt({ onDone }: { onDone: () => void }) {
  const { v, bind } = useForm({ customer_name: "", customer_phone: "", amount: "", note: "", due_date: "" });
  const { busy, error, act } = useAction();
  return (
    <form onSubmit={(e) => { e.preventDefault(); void act(async () => { await api.post("/pos/debts", v); toast("انسجل الدين"); onDone(); }); }}>
      <div className="form">
        <Field label="اسم الزبون"><input required autoFocus {...bind("customer_name")} /></Field>
        <Field label="رقمه (مش لازم)"><input dir="ltr" {...bind("customer_phone")} /></Field>
        <Field label="المبلغ"><input required type="number" step="0.01" min="0.01" {...bind("amount")} /></Field>
        <Field label="عن شو؟"><input {...bind("note")} /></Field>
        <Field label="موعد السداد (مش لازم)"><input type="date" {...bind("due_date")} /></Field>
      </div>
      <ErrorBox error={error} />
      <div className="actions"><button className="primary" disabled={busy}>حفظ</button></div>
    </form>
  );
}

export default function Customers() {
  const m = useMoney();
  const [q, setQ] = useState("");
  const word = useSettled(q);
  const [everyone, setEveryone] = useState(false);
  const { data, error, reload } = useLoad(() => api.get<(Person & { purchases: number; repairs: number })[]>(`/pos/customers?q=${encodeURIComponent(word)}${everyone || word ? "" : "&debt=1"}`), [word, everyone]);
  const [show, setShow] = useState<Person | "new" | null>(null);
  return (
    <>
      <div className="toolbar"><h1>الزبائن والديون</h1><span className="spacer" />
        <input placeholder="ابحث بالاسم أو الرقم" value={q} onChange={(e) => setQ(e.target.value)} /><button className="primary" onClick={() => setShow("new")}>+ دين جديد</button></div>
      <div className="chips"><button className={everyone ? "" : "primary"} onClick={() => setEveryone(false)}>اللي عليهم دين</button><button className={everyone ? "primary" : ""} onClick={() => setEveryone(true)}>كل الزبائن</button></div>
      <ErrorBox error={error} />
      {!data && !error && <Skeleton />}
      {data && <p className="muted">{data.length} زبون، مجموع ديونهم <b>{m(data.reduce((n, c) => n + c.debt, 0))}</b></p>}
      {!!data?.length && (
        <Table className="two" head={["الاسم", "الرقم", "الدين", "فواتير", "تصليحات"]}>{data.map((c) => <tr key={c.phone + "|" + c.name} className="clickable" onClick={() => setShow(c)}><td className="wide">{c.name ?? "بدون اسم"}</td><td><bdi dir="ltr">{localPhone(c.phone)}</bdi></td><td>{c.debt > 0 ? <b className="bad">{m(c.debt)}</b> : "ما عليه"}</td><td>{c.purchases}</td><td>{c.repairs}</td></tr>)}</Table>
      )}
      {show === "new" && <Modal title="دين جديد" onClose={() => setShow(null)}><NewDebt onDone={() => { setShow(null); reload(); }} /></Modal>}
      {show && show !== "new" && <CustomerDialog who={show} onClose={() => setShow(null)} onChange={reload} />}
    </>
  );
}
