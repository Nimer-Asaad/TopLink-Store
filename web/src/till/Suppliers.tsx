import { useState } from "react";
import { Pencil, Printer, Trash2, Undo2 } from "lucide-react";
import { api } from "../api";
import { useShop } from "../shop";
import type { Product } from "../types";
import { ErrorBox, Field, Modal, Skeleton, toast, useForm, useLoad, useMoney } from "../ui";
import { KINDS, printSupplier } from "./print";
import { localPhone, round, useAction } from "./shared";
import type { Account, Entry, Supplier, Wanted } from "./types";

interface Bought { name: string; product_id: number | null; quantity: string; unit_cost: string; sell_price: string; category: string }
const BLANK: Bought = { name: "", product_id: null, quantity: "1", unit_cost: "", sell_price: "", category: "" };

function Purchase({ suppliers, supplier, onDone }: { suppliers: Supplier[]; supplier?: string; onDone: () => void }) {
  const m = useMoney();
  const { data: products } = useLoad(() => api.get<Product[]>("/products?limit=-1"));
  const [name, setName] = useState(supplier ?? "");
  const [lines, setLines] = useState<Bought[]>([BLANK]);
  const [pay, setPay] = useState({ paid: "", discount: "", note: "" });
  const [typing, setTyping] = useState<number | null>(null);
  const { busy, error, act } = useAction();
  const set = (i: number, patch: Partial<Bought>) => setLines((l) => l.map((x, n) => (n === i ? { ...x, ...patch } : x)));
  const total = round(lines.reduce((n, l) => n + Number(l.quantity) * Number(l.unit_cost), 0));
  const find = (text: string) => {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    // المنتج الموجود بالمحل أول
    return (products ?? []).filter((p) => p.scan_code === text.trim() || words.every((w) => p.name.toLowerCase().includes(w))).sort((a, b) => b.quantity - a.quantity).slice(0, 6);
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); void act(async () => {
      const r = await api.post<{ debt_now: number }>("/pos/purchases", { supplier: name, ...pay, items: lines.filter((l) => l.name.trim()).map((l) => ({ ...l, name: l.name.trim(), sell_price: l.sell_price || 0 })) });
      toast(`دخلت البضاعة للمخزون. الباقي إله ${m(r.debt_now)}`); onDone();
    }); }}>
      <Field label="المورد (إذا جديد بينضاف)"><input required list="shop-suppliers" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <datalist id="shop-suppliers">{suppliers.map((s) => <option key={s.id} value={s.name} />)}</datalist>
      {lines.map((l, i) => (
        <div key={i} className="bought" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setTyping(null); }}>
          <div className="who">
            <Field label={l.product_id ? "المنتج (موجود عندك)" : l.name ? "المنتج (جديد، بينزل مخفي عن الأونلاين)" : "المنتج"}><input required autoComplete="off" value={l.name} onChange={(e) => { setTyping(i); set(i, { name: e.target.value, product_id: null }); }} /></Field>
            {typing === i && !l.product_id && find(l.name).length > 0 && <div className="suggest">{find(l.name).map((p) => (
              <button type="button" key={p.id} onClick={() => { set(i, { name: p.name, product_id: p.id, unit_cost: String(p.cost_price || ""), sell_price: String(p.sell_price || "") }); setTyping(null); }}>{p.name} <small className="muted">عندك {p.quantity}</small></button>
            ))}</div>}
          </div>
          <Field label="الكمية"><input required type="number" min="1" step="1" value={l.quantity} onChange={(e) => set(i, { quantity: e.target.value })} /></Field>
          <Field label="تكلفة القطعة"><input required type="number" min="0" step="0.01" value={l.unit_cost} onChange={(e) => set(i, { unit_cost: e.target.value })} /></Field>
          <Field label="سعر البيع"><input type="number" min="0" step="0.01" value={l.sell_price} onChange={(e) => set(i, { sell_price: e.target.value })} /></Field>
          {l.name && !l.product_id ? <Field label="التصنيف"><input list="shop-categories" value={l.category} onChange={(e) => set(i, { category: e.target.value })} /></Field> : <span />}
          <button type="button" className="ghost" aria-label="شيل السطر" disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, n) => n !== i))}><Trash2 size={16} /></button>
        </div>
      ))}
      <datalist id="shop-categories">{[...new Set(products?.map((p) => p.category))].map((c) => c && <option key={c} value={c} />)}</datalist>
      <button type="button" onClick={() => setLines([...lines, BLANK])}>+ منتج ثاني</button>
      <div className="form" style={{ marginTop: 12 }}>
        <Field label="خصم على الفاتورة"><input type="number" min="0" step="0.01" value={pay.discount} onChange={(e) => setPay({ ...pay, discount: e.target.value })} /></Field>
        <Field label="كم دفعنا هسا؟"><input type="number" min="0" step="0.01" value={pay.paid} onChange={(e) => setPay({ ...pay, paid: e.target.value })} /></Field>
        <Field label="رقم الفاتورة أو ملاحظة"><input value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} /></Field>
      </div>
      <p className="sums">المجموع <b>{m(total)}</b> · بيضل إله <b>{m(round(total - Number(pay.discount) - Number(pay.paid)))}</b></p>
      <ErrorBox error={error} />
      <div className="actions"><button className="primary" disabled={busy}>احفظ الفاتورة</button></div>
    </form>
  );
}

function Invoice({ e, onReturned }: { e: Entry; onReturned: () => void }) {
  const m = useMoney();
  const [back, setBack] = useState<Record<number, string> | null>(null);
  const { busy, error, act } = useAction();
  if (!e.lines.length) return <p className="muted">بدون تفاصيل</p>;
  return (
    <>
      <table><tbody>{e.lines.map((l) => (
        <tr key={l.id}><td>{l.name}</td><td>{l.quantity} × {m(l.unit_cost)}{l.returned > 0 && <small className="muted"> · رجع {l.returned}</small>}</td>
          {back && <td><input type="number" min="0" max={l.quantity - l.returned} aria-label={`كم بدك ترجّع من ${l.name}`} value={back[l.id] ?? ""} placeholder="0" onChange={(x) => setBack({ ...back, [l.id]: x.target.value })} /></td>}</tr>
      ))}</tbody></table>
      <ErrorBox error={error} />
      <div className="actions">{back ? <>
        <button className="primary" disabled={busy || !Object.values(back).some(Number)} onClick={() => act(async () => {
          const r = await api.post<{ total: number }>(`/pos/purchases/${e.id}/return`, { items: Object.entries(back).map(([line_id, quantity]) => ({ line_id, quantity })) });
          toast(`رجعت للمورد بقيمة ${m(r.total)}`); setBack(null); onReturned();
        })}>رجّع للمورد</button><button onClick={() => setBack(null)}>تراجع</button></>
        : <button onClick={() => setBack({})}><Undo2 size={16} /> إرجاع للمورد</button>}</div>
    </>
  );
}

function SupplierDialog({ id, onClose, onChange, onBuy }: { id: number; onClose: () => void; onChange: () => void; onBuy: (name: string) => void }) {
  const m = useMoney();
  const { me } = useShop();
  const { data: a, error, reload } = useLoad(() => api.get<Account>("/pos/suppliers/" + id), [id]);
  const [pay, setPay] = useState({ amount: "", discount: "", note: "" });
  const [open, setOpen] = useState<number | null>(null);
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
                <td>{e.note}{open === e.id && <Invoice e={e} onReturned={refresh} />}</td><td>{m(e.amount)}</td>
                <td className="acts">{e.lines.length > 0 && <button onClick={() => setOpen(open === e.id ? null : e.id)}>{open === e.id ? "سكّر" : "القطع"}</button>}
                  {(e.kind === "payment" || e.kind === "discount") && <button className="danger" disabled={busy} onClick={() => confirm(`حذف ${KINDS[e.kind]} ${m(e.amount)}؟ للي انكتب بالغلط بس.`) && act(async () => { await api.del("/pos/supplier-payments/" + e.id); refresh(); })}>حذف</button>}</td></tr>
            ))}</tbody>
          </table></div>}
        </div>
      )}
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
      {buy !== null && <Modal wide title="فاتورة شراء" onClose={() => setBuy(null)}><Purchase suppliers={data ?? []} supplier={buy} onDone={() => { setBuy(null); reload(); }} /></Modal>}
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
