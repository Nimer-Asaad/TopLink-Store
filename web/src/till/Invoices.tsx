import { useState } from "react";
import { Printer, Undo2 } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useShop } from "../shop";
import { ErrorBox, Field, Modal, Skeleton, toast, useLoad, useMoney } from "../ui";
import { backMessage } from "./Day";
import { printSale, savedReceipt } from "./print";
import { dayBefore, localPhone, METHODS, useAction, useSettled, when } from "./shared";
import type { Sale, SaleBack, SaleRow } from "./types";

const from = (s: SaleRow) => (s.online ? "أونلاين" : s.repair_id ? "صيانة" : "المحل");

export function SaleDialog({ id, onClose, onChange }: { id: number; onClose: () => void; onChange: () => void }) {
  const m = useMoney();
  const { me } = useShop();
  const { data: s, error, reload } = useLoad(() => api.get<Sale>("/pos/sales/" + id), [id]);
  const [back, setBack] = useState<Record<number, number> | null>(null);
  const { busy, error: failed, act } = useAction();
  // سطر الفاتورة القديمة بدون رقم منتج
  const goods = (i: Sale["items"][number]) => !!(i.product_id || s?.old_id);
  const gross = s?.items.reduce((n, i) => n + (goods(i) ? i.quantity * i.unit_price : 0), 0) ?? 0;
  const picked = s?.items.reduce((n, i) => n + (back?.[i.id] ?? 0) * i.unit_price, 0) ?? 0;
  const refund = s && gross ? picked - (s.discount * picked) / gross : 0;
  const giveBack = () => act(async () => {
    const r = await api.post<SaleBack>(`/pos/sales/${id}/return`, { items: Object.entries(back!).map(([item_id, quantity]) => ({ item_id, quantity })) });
    toast(backMessage(r, m));
    onChange();
    // الفاتورة اللي رجعت كلها بتنشال
    if (s!.items.every((i) => (back![i.id] ?? 0) === i.quantity)) onClose(); else { setBack(null); reload(); }
  });
  return (
    <Modal wide title={`فاتورة #${id}`} onClose={onClose}>
      <ErrorBox error={error ?? failed} />
      {!s && !error && <Skeleton />}
      {s && (
        <>
          <p className="muted">{when(s.created_at)} · {from(s)}{s.old_id && " · من البرنامج القديم"} · {METHODS[s.payment_method] ?? s.payment_method}{s.customer_name && ` · ${s.customer_name}`} <bdi dir="ltr">{localPhone(s.customer_phone)}</bdi></p>
          <div className="table-wrap"><table>
            <thead><tr><th>الصنف</th><th>الكمية</th><th>السعر</th><th>المجموع</th>{back && <th>كم رجع؟</th>}</tr></thead>
            <tbody>
              {s.items.map((i) => (
                <tr key={i.id}><td>{i.name}</td><td>{i.quantity}</td><td>{m(i.unit_price)}</td><td>{m(i.quantity * i.unit_price)}</td>
                  {back && <td>{goods(i) && <input type="number" min={0} max={i.quantity} aria-label={`كم رجع من ${i.name}`} value={back[i.id] ?? 0} onChange={(e) => setBack({ ...back, [i.id]: Math.max(0, Math.min(i.quantity, Math.trunc(Number(e.target.value)))) })} />}</td>}
                </tr>
              ))}
              {s.services.map((x) => <tr key={"s" + x.id}><td colSpan={3}>{x.provider} {x.note && <small className="muted">{x.note}</small>}</td><td>{m(x.amount)}</td>{back && <td />}</tr>)}
            </tbody>
          </table></div>
          <p className="sums">{s.discount > 0 && <>الخصم {m(s.discount)} · </>}مجموع البضاعة <b>{m(s.total)}</b> · الربح <b className="good">{m(s.profit)}</b>{s.debt + s.services_debt > 0 && <> · ضايل دين <b className="bad">{m(s.debt + s.services_debt)}</b></>}</p>
          {s.returns.map((r) => <p key={r.id} className="muted">↩ {when(r.created_at)}: رجع {r.items.map((i) => `${i.quantity}× ${i.name}`).join("، ")} بقيمة {m(r.refund)}</p>)}
          <div className="actions">
            {back ? <>
              <button className="primary" disabled={busy || !picked} onClick={giveBack}>رجّع بقيمة {m(refund)}</button><button onClick={() => setBack(null)}>تراجع</button>
            </> : <>
              <button className="primary" onClick={() => printSale(me!.shop, savedReceipt(s))}><Printer size={18} /> اطبع</button>
              {!s.repair_id && <button onClick={() => setBack({})}><Undo2 size={18} /> إرجاع</button>}
              {s.repair_id && <Link to={`/shop/repairs?id=${s.repair_id}`}>افتح التصليح #{s.repair_id} ←</Link>}
            </>}
          </div>
        </>
      )}
    </Modal>
  );
}

export default function Invoices() {
  const m = useMoney();
  const { me } = useShop();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: me!.shop.timezone }).format();
  const [range, setRange] = useState({ from: today, to: today });
  const [channel, setChannel] = useState("");
  const [q, setQ] = useState("");
  const word = useSettled(q);
  const { data, error, reload } = useLoad(() => api.get<SaleRow[]>(`/pos/sales?from=${range.from}&to=${range.to}&channel=${channel}&q=${encodeURIComponent(word)}`), [range, channel, word]);
  const [show, setShow] = useState<number | null>(null);
  const quick = [["اليوم", 0], ["أسبوع", 6], ["شهر", 29]] as const;
  return (
    <>
      <div className="toolbar"><h1>فواتير المبيعات</h1><span className="spacer" /><input placeholder="رقم الفاتورة، زبون، أو منتج" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="toolbar">
        {quick.map(([label, days]) => <button key={label} className={range.to === today && range.from === dayBefore(today, days) ? "primary" : ""} onClick={() => setRange({ from: dayBefore(today, days), to: today })}>{label}</button>)}
        <Field label="من"><input type="date" max={range.to} value={range.from} onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })} /></Field>
        <Field label="إلى"><input type="date" min={range.from} value={range.to} onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })} /></Field>
        <Field label="من وين"><select value={channel} onChange={(e) => setChannel(e.target.value)}><option value="">المحل والصيانة</option><option value="shop">المحل</option><option value="repair">صيانة</option><option value="online">أونلاين</option></select></Field>
      </div>
      <ErrorBox error={error} />
      {!data && !error && <Skeleton />}
      {data && <p className="muted">{data.length} فاتورة، مجموعها {m(data.reduce((n, s) => n + s.total, 0))}، وربحها {m(data.reduce((n, s) => n + s.profit, 0))}</p>}
      {!!data?.length && (
        <div className="table-wrap"><table>
          <thead><tr><th>رقم</th><th>الوقت</th><th>شو فيها</th><th>الزبون</th><th>المجموع</th><th>الربح</th></tr></thead>
          <tbody>{data.map((s) => (
            <tr key={s.id} className="clickable" onClick={() => setShow(s.id)}>
              <td>#{s.id} {(s.online || s.repair_id) && <span className="badge">{from(s)}</span>}{s.old_id && <span className="badge">قديمة</span>}</td><td>{when(s.created_at)}</td><td className="long">{s.summary}</td><td>{s.customer_name}</td>
              <td>{m(s.total)}{s.total - s.paid > 0.001 && <> <span className="badge warn">فيها دين</span></>}</td><td>{m(s.profit)}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {show && <SaleDialog id={show} onClose={() => setShow(null)} onChange={reload} />}
    </>
  );
}
