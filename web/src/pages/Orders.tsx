import { useState } from "react";
import { MapPin, MessageCircle, Phone } from "lucide-react";
import { api } from "../api";
import { ordersChanged } from "../orders";
import type { CustomerOrder } from "../types";
import { ErrorBox, Skeleton, toast, useLoad, useMoney } from "../ui";

const TABS = [["pending", "جديدة"], ["confirmed", "مؤكدة"], ["completed", "مكتملة"], ["cancelled", "ملغية"]] as const;
const TONE = { pending: "warn", confirmed: "", completed: "good", cancelled: "bad" };

export default function Orders() {
  const m = useMoney();
  const [tab, setTab] = useState<CustomerOrder["status"]>("pending");
  const { data, error, reload } = useLoad(() => api.get<CustomerOrder[]>("/customer-orders?status=" + tab), [tab]);
  const [busy, setBusy] = useState(0);
  const act = async (o: CustomerOrder, action: "confirm" | "complete" | "cancel") => {
    if (action === "cancel" && !confirm(`إلغاء الطلب #${o.id}؟`)) return;
    setBusy(o.id);
    try {
      const r = await api.post<{ profit?: number }>(`/customer-orders/${o.id}/${action}`);
      toast(action === "confirm" ? "✅ تأكد الطلب" : action === "cancel" ? "انلغى الطلب" : `✅ انسجلت بيعة — الربح ${m(r.profit)}`);
      reload();
      ordersChanged();
    } catch (e) {
      toast((e as Error).message);
    }
    setBusy(0);
  };
  return (
    <>
      <div className="toolbar"><h1>🛒 الطلبات</h1></div>
      <div className="chips">
        {TABS.map(([k, label]) => <button key={k} className={tab === k ? "primary" : ""} onClick={() => setTab(k)}>{label}</button>)}
      </div>
      <ErrorBox error={error} />
      {!data && !error && <Skeleton />}
      {data && !data.length && <p className="muted">ما في طلبات هون</p>}
      <div className="grid">
        {data?.map((o) => (
          <div key={o.id} className="card order">
            <div className="toolbar">
              <h3>#{o.id} · {o.customer_name || o.customer_phone}</h3>
              <span className={"badge " + TONE[o.status]}>{o.status_label}</span>
              <span className="muted">{o.source === "website" ? "من الموقع" : "من الواتساب"}</span>
              <span className="spacer" />
              <span className="muted">{new Date(o.created_at.replace(" ", "T") + "Z").toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" })}</span>
            </div>
            <div className="contact">
              <a href={"tel:+" + o.customer_phone}><Phone size={16} /> <bdi dir="ltr">{o.customer_phone}</bdi></a>
              <a href={"https://wa.me/" + o.customer_phone} target="_blank" rel="noopener noreferrer"><MessageCircle size={16} /> واتساب</a>
              <span><MapPin size={16} /> {o.fulfillment === "delivery" ? [o.area, o.address].filter(Boolean).join(" · ") : "استلام من المحل"}</span>
            </div>
            {o.note && <p>📝 {o.note}</p>}
            <table>
              <tbody>
                {o.items.map((i, n) => <tr key={n}><td>{i.name}<small className="muted from">{i.supplier ? `من: ${i.supplier}` : "ما كتبت من مين"}{i.supplier && i.supplier_code && <> · رقمه عندهم <bdi>{i.supplier_code}</bdi></>}</small></td><td>{i.quantity} ×</td><td>{m(i.unit_price)}</td></tr>)}
                {o.delivery_fee > 0 && <tr><td colSpan={2}>التوصيل</td><td>{m(o.delivery_fee)}</td></tr>}
                <tr><td colSpan={2}><b>المجموع</b></td><td><b>{m(o.total)}</b></td></tr>
              </tbody>
            </table>
            {(o.status === "pending" || o.status === "confirmed") && (
              <div className="actions">
                {o.status === "pending"
                  ? <button className="primary" disabled={busy === o.id} onClick={() => act(o, "confirm")}>تأكيد الطلب</button>
                  : <button className="primary" disabled={busy === o.id} onClick={() => act(o, "complete")}>تم التسليم والدفع</button>}
                <button className="danger" disabled={busy === o.id} onClick={() => act(o, "cancel")}>إلغاء</button>
              </div>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
