import { useState } from "react";
import { Board, Timing } from "../Board";
import { Upload } from "../Media";
import { Skeleton } from "../ui";
import { api } from "../api";
import { useShop } from "../shop";
import type { Inquiry, Repair, Supplier, SupplierOrder } from "../types";
import { ErrorBox, Field, Modal, num, toast, useForm, useLoad, useMoney } from "../ui";
import { printRepair } from "../print";

const TONE: Record<string, string> = { ready: "good", delivered: "", rejected: "bad", cancelled: "bad", quoted: "warn", waiting_owner_price: "warn" };

function NewRepair({ onDone }: { onDone: () => void }) {
  const { v, bind } = useForm({ serial:"",condition_notes:"",due_at:"",warranty_days:"",customer_name: "", customer_phone: "", device: "", model: "", imei: "", issue: "", deposit: "", notes: "" });
  const [photos,setPhotos]=useState<string[]>([]);
  const [saving,setSaving]=useState(false);
  const [notify, setNotify] = useState(true);
  const [doPrint, setDoPrint] = useState(true);
  const { me } = useShop();
  const [uploading,setUploading]=useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    setSaving(true);
    try {
      const r = await api.post<{ repair: Repair; customer_notified: boolean }>("/repairs", { ...v, photos, due_at:v.due_at?new Date(v.due_at).toISOString():null,warranty_days:num(v.warranty_days)??0,deposit: num(v.deposit) ?? 0, notify_customer: notify });
      toast(`✅ تصليح #${r.repair.id}${r.customer_notified ? " — انبعت للزبون" : ""}`);
      if (doPrint && me) printRepair(me.shop, r.repair);
      onDone();
    } catch (e) { setSaving(false); setErr((e as Error).message); }
  };
  return (
    <>
      <div className="form">
        <Field label="اسم الزبون"><input {...bind("customer_name")} autoFocus /></Field>
        <Field label="رقم الزبون (واتساب) *"><input {...bind("customer_phone")} dir="ltr" placeholder="9705..." /></Field>
        <Field label="الجهاز *"><input {...bind("device")} placeholder="ايفون، سامسونج..." /></Field>
        <Field label="الموديل"><input {...bind("model")} /></Field>
        <Field label="IMEI"><input {...bind("imei")} dir="ltr" /></Field>
        <Field label="السيريال"><input dir="ltr" {...bind("serial")}/></Field>
        <Field label="الخدوش وحالة الاستلام"><textarea {...bind("condition_notes")}/></Field>
        <Field label="موعد الإنجاز للتنبيه"><input type="datetime-local" {...bind("due_at")}/></Field>
        <Field label="أيام الضمان من التسليم (اختياري)"><input type="number" min="0" {...bind("warranty_days")}/></Field>
        {photos.length<4&&<Field label="تصوير الجهاز (حتى ٤ صور)"><Upload onBusy={setUploading} camera onPhoto={photo=>setPhotos(a=>[...a,photo])}/></Field>}
        {photos.map((src,i)=><button key={i} onClick={()=>setPhotos(photos.filter((_,j)=>j!==i))}><img src={src} width="110" alt="الجهاز"/> إزالة</button>)}
        <Field label="دفعة مقدمة"><input type="number" {...bind("deposit")} /></Field>
        <Field label="المشكلة *"><textarea className="full" {...bind("issue")} /></Field>
        <Field label="ملاحظات"><input {...bind("notes")} /></Field>
      </div>
      <label className="row" style={{ marginTop: 8 }}><input type="checkbox" style={{ width: "auto", flex: 0 }} checked={notify} onChange={(e) => setNotify(e.target.checked)} /> ابعت للزبون على واتساب إنه الجهاز عنا</label>
      <label className="row"><input type="checkbox" style={{ width: "auto", flex: 0 }} checked={doPrint} onChange={(e) => setDoPrint(e.target.checked)} /> اطبع وصل استلام</label>
      <ErrorBox error={err} />
      <div className="actions"><button className="primary" onClick={()=>{if(!notify||confirm("حفظ الجهاز وإرسال إشعار الاستلام للزبون؟"))void save()}} disabled={uploading||saving||!v.customer_phone || !v.device || !v.issue}>حفظ</button></div>
    </>
  );
}

function RepairDetail({ id, onChange }: { id: number; onChange: () => void }) {
  const m = useMoney();
  const { me } = useShop();
  const { data, reload, error } = useLoad(() => api.get<{ repair: Repair; inquiries: Inquiry[]; orders: SupplierOrder[] }>(`/repairs/${id}`), [id]);
  const { data: suppliers } = useLoad(() => api.get<Supplier[]>("/suppliers"));
  const [err, setErr] = useState<string | null>(null);
  const [price, setPrice] = useState("");
  const [part, setPart] = useState("");
  const [order, setOrder] = useState({ supplier_id: "", unit_cost: "", eta: "" });
  const [warranty,setWarranty]=useState("");
  const [paid, setPaid] = useState("");
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setErr(null);
    try { await fn(); toast(ok); reload(); onChange(); } catch (e) { setErr((e as Error).message); }
  };
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Skeleton/>;
  const r = data.repair;
  const link=location.origin+"/track/"+r.tracking_token;
  const remaining = (r.price || 0) - (r.deposit || 0);
  const closed = ["delivered", "cancelled", "rejected"].includes(r.status);
  return (
    <div className="grid">
      <div>
        <b>{r.device} {r.model || ""}</b> — {r.issue}<br />
        <span className="muted">{r.customer_name} · <span dir="ltr">{r.customer_phone}</span> {r.imei ? `· IMEI ${r.imei}` : ""}</span><br />
        الحالة: <span key={r.status} className={`badge ${TONE[r.status] || ""}`}>{r.status_label}</span>
        {r.price != null && <> · السعر {m(r.price)}</>}{r.deposit > 0 && <> · مقدّم {m(r.deposit)}</>}
        {r.part_name && <> · القطعة: {r.part_name}{r.part_cost != null ? ` (تكلفة ${m(r.part_cost)})` : ""}</>}
        {r.eta && <> · الموعد: {r.eta}</>}
        <p><Timing r={r}/> {r.due_at&&" · الموعد "+new Date(r.due_at).toLocaleString("ar")} {r.serial&&" · S/N "+r.serial}</p>
        {r.condition_notes&&<p>حالة الاستلام · {r.condition_notes}</p>}
        {r.photos?.map((src,i)=><details key={i}><summary>صورة الاستلام {i+1}</summary><img alt="حالة الجهاز" src={src} width="100%"/></details>)}
        <p>الضمان · {r.warranty_days} يوم من التسليم</p>
        <div className="actions">
          <a target="_blank" rel="noreferrer" href={link}>متابعة الزبون والضمان</a>
          <button onClick={()=>navigator.clipboard.writeText(link).then(()=>toast("تم نسخ الرابط")).catch(()=>prompt("انسخ الرابط",link))}>نسخ الرابط</button>
          <button onClick={() => printRepair(me!.shop, r)}>🖨️ اطبع الوصل</button></div>
      </div>
      <ErrorBox error={err} />
      {!closed && (
        <>
          <div className="card">
            <h3>تغيير الحالة</h3>
            <div className="actions">
              {["checking", "in_repair", "ready", "cancelled"].map((s) => (
                <button key={s} disabled={r.status === s} onClick={() => confirm("تحديث الحالة؟ "+(s==="checking"?"بدون إشعار":"رح ينبعت إشعار للزبون")) && run(() => api.patch(`/repairs/${r.id}`, { status: s,expected_status:r.status }), "✅ تحدّثت الحالة")}>
                  {me?.repair_statuses[s]}
                </button>
              ))}
            </div>
          </div>
          <div className="card">
            <h3>❓ اسأل التجار عن سعر القطعة</h3>
            <div className="row">
              <input placeholder="اسم القطعة بالتفصيل (مثال: شاشة A52 أصلي)" value={part} onChange={(e) => setPart(e.target.value)} />
              <button disabled={!part} onClick={() => run(() => api.post("/suppliers/ask-price", { part_name: part, repair_id: r.id }), "📨 انبعت السؤال للتجار")}>اسأل الكل</button>
            </div>
            {data.inquiries.length > 0 && (
              <table><tbody>{data.inquiries.map((q) => (
                <tr key={q.id}><td>{q.supplier_name}</td><td>{q.part_name}</td>
                  <td>{q.status === "asked" ? <span className="badge">بانتظار الرد</span> : q.status === "unavailable" ? <span className="badge bad">مش متوفرة</span> : <>{q.price != null ? m(q.price) : ""} {q.eta || ""}</>}</td>
                  <td>{q.status === "answered" && <button onClick={() => setOrder({ supplier_id: "", unit_cost: String(q.price ?? ""), eta: q.eta || "" })}>استعمل السعر</button>}</td></tr>
              ))}</tbody></table>
            )}
          </div>
          <div className="card">
            <h3>💰 ابعت السعر للزبون</h3>
            <div className="row">
              <input type="number" placeholder="السعر النهائي للزبون" value={price} onChange={(e) => setPrice(e.target.value)} />
              <button className="primary" disabled={!price} onClick={() => confirm("إرسال عرض السعر للزبون؟") && run(() => api.post(`/repairs/${r.id}/quote`, { price: Number(price) }), "📨 انبعت السعر للزبون")}>ابعت</button>
            </div>
          </div>
          <div className="card">
            <h3>🚚 اطلب القطعة من تاجر</h3>
            <div className="row">
              <select value={order.supplier_id} onChange={(e) => setOrder({ ...order, supplier_id: e.target.value })}>
                <option value="">اختار التاجر</option>{suppliers?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              <input type="number" placeholder="التكلفة" value={order.unit_cost} onChange={(e) => setOrder({ ...order, unit_cost: e.target.value })} />
              <input placeholder="موعد الوصول" value={order.eta} onChange={(e) => setOrder({ ...order, eta: e.target.value })} />
              <button disabled={!order.supplier_id} onClick={() => confirm("طلب القطعة وإشعار الزبون؟") && run(() => api.post("/supplier-orders", {
                supplier_id: Number(order.supplier_id), item_name: part || r.part_name || `قطعة لـ ${r.device}`, unit_cost: num(order.unit_cost), eta: order.eta || undefined, repair_id: r.id,
              }), "📨 انطلبت القطعة")}>اطلب</button>
            </div>
            {data.orders.map((o) => (
              <div key={o.id} className="row" style={{ marginTop: 6 }}>
                <span>#{o.id} {o.item_name} — {o.supplier_name} — {o.status === "arrived" ? "✅ وصلت" : o.eta || "بالطريق"}</span>
                {o.status !== "arrived" && o.status !== "cancelled" && <button style={{ flex: 0 }} onClick={() => confirm("تأكيد الوصول وإشعار الزبون؟") && run(() => api.post(`/supplier-orders/${o.id}/arrived`, {}), "✅ وصلت — انبعت للزبون")}>وصلت</button>}
              </div>
            ))}
          </div>
          <div className="card">
            <h3>✅ تسليم للزبون</h3>
            <Field label="مدة الضمان بالأيام من تاريخ التسليم"><input type="number" min="0" value={warranty} placeholder={String(r.warranty_days)} onChange={e=>setWarranty(e.target.value)}/></Field>
            <p className="muted">الباقي: {m(remaining)}. إذا دفع أقل، الفرق بيصير دين عليه.</p>
            <div className="row">
              <input type="number" placeholder={`المدفوع هلق (${remaining})`} value={paid} onChange={(e) => setPaid(e.target.value)} />
              <button className="primary" disabled={!r.price} onClick={() => confirm("تسجيل البيع والتسليم وإشعار الزبون؟") && run(async() => {
                if(warranty!=="")await api.patch("/repairs/"+r.id,{warranty_days:Number(warranty)});
                await api.post("/repairs/"+r.id+"/deliver", { paid: num(paid) })
              }, "✅ تسلّم وانسجلت البيعة")}>تسليم</button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default function Repairs() {
  const { me } = useShop();
  const [board,toggle]=useState(true);
  const [status, setStatus] = useState("open");
  const [q, setQ] = useState("");
  const { data, error, reload } = useLoad(() => api.get<Repair[]>(status === "open" ? "/repairs?open=1&limit=-1" : status ? `/repairs?status=${status}` : "/repairs"), [status]);
  const [show, setShow] = useState<number | "new" | null>(()=>location.search==="?new"?"new":null);
  const rows = (data || []).filter((r) => !q || `${r.customer_name} ${r.customer_phone} ${r.device} ${r.model} ${r.imei} ${r.serial}`.includes(q));
  return (
    <>
      <div className="toolbar">
        <h1>الصيانة</h1><button onClick={()=>{toggle(!board||status!=="open");setStatus("open")}}>{board&&status==="open"?"جدول":"أعمدة"}</button><span className="spacer" />
        <input placeholder="اسم، رقم، جهاز، IMEI أو سيريال" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="open">المفتوحة</option><option value="">الكل</option>
          {Object.entries(me?.repair_statuses || {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button className="primary" onClick={() => setShow("new")}>+ تصليح جديد</button>
      </div>
      <ErrorBox error={error} />
      {!data&&!error&&<Skeleton/>}
      {board&&status==="open"?<Board rows={rows} open={setShow} reload={reload}/>:<div className="table-wrap">
        <table>
          <thead><tr><th>#</th><th>الزبون</th><th>الجهاز</th><th>المشكلة</th><th>الحالة</th><th>السعر</th><th>التاريخ</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id} className="clickable" onClick={() => setShow(r.id)}>
              <td>{r.id}</td><td>{r.customer_name}<div className="muted" dir="ltr">{r.customer_phone}</div></td>
              <td>{r.device} {r.model}</td><td>{r.issue}</td><td><span className={`badge ${TONE[r.status] || ""}`}>{r.status_label}</span></td>
              <td>{r.price ?? ""}</td><td className="muted">{r.created_at.slice(0, 10)} <Timing r={r}/></td>
            </tr>
          ))}</tbody>
        </table>
      </div>}
      {show === "new" && <Modal title="تصليح جديد" onClose={() => setShow(null)}><NewRepair onDone={() => { setShow(null); reload(); }} /></Modal>}
      {typeof show === "number" && <Modal wide title={`تصليح #${show}`} onClose={() => setShow(null)}><RepairDetail id={show} onChange={reload} /></Modal>}
    </>
  );
}
