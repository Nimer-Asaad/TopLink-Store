import { useEffect, useState } from "react";
import { CircleCheck, CircleX, ClipboardCheck, MessageCircle, Package, RefreshCw, Search, Truck } from "lucide-react";
import { ErrorBox, Field, Modal } from "../ui";
import { call, followLink, money, type Shop } from "./catalog";

export interface SavedOrder {
  id: number;
  phone: string;
  total: number;
  at: number;
}

export interface TrackedOrder {
  id: number;
  status: "pending" | "confirmed" | "arrived" | "shipped" | "completed" | "cancelled";
  total: number;
  area: string | null;
  created_at: string;
  updated_at: string;
  items: { name: string; quantity: number }[];
  notes: { text: string; created_at: string }[];
}

const STORAGE_KEY = (shopId: number) => `tracked-orders:${shopId}`;

export function getSavedOrders(shopId: number): SavedOrder[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY(shopId)) || "[]");
    return Array.isArray(raw) ? raw.filter((o) => o && typeof o.id === "number" && typeof o.phone === "string") : [];
  } catch {
    return [];
  }
}

export function rememberOrder(shopId: number, order: SavedOrder): SavedOrder[] {
  const next = [order, ...getSavedOrders(shopId).filter((o) => o.id !== order.id)].slice(0, 5);
  try {
    localStorage.setItem(STORAGE_KEY(shopId), JSON.stringify(next));
  } catch {}
  return next;
}

const STEPS = [
  { key: "pending", label: "جديد", hint: "وصلنا طلبك وبنراجعه", Icon: ClipboardCheck },
  { key: "preparing", label: "قيد التجهيز", hint: "بنجهّز طلبك للتوصيل", Icon: Package },
  { key: "shipped", label: "بالتوصيل", hint: "طلبك بالطريق إلك", Icon: Truck },
  { key: "completed", label: "تم التسليم", hint: "وصل طلبك بالسلامة", Icon: CircleCheck },
] as const;

export function stageIndex(status: TrackedOrder["status"]): number {
  switch (status) {
    case "pending": return 0;
    case "confirmed":
    case "arrived": return 1;
    case "shipped": return 2;
    case "completed": return 3;
    default: return -1;
  }
}

export function OrderProgress({ status, compact = false }: { status: TrackedOrder["status"]; compact?: boolean }) {
  if (status === "cancelled") {
    return (
      <div className="order-track cancelled" role="status">
        <CircleX size={28} />
        <div>
          <b>الطلب ملغي</b>
          <small className="muted">تم إلغاء هذا الطلب. تواصل معنا إذا احتجت أي مساعدة.</small>
        </div>
      </div>
    );
  }
  const active = stageIndex(status);
  const progress = (active / (STEPS.length - 1)) * 100;
  const activeHint = status === "arrived" ? "طلبك وصل المحل وجاهز للتوصيل" : STEPS[active]?.hint;
  return (
    <div className={compact ? "order-track compact" : "order-track"} role="status" aria-live="polite">
      <div className="track-banner" data-stage={status}>
        <span className="track-live-dot" aria-hidden="true" />
        <div>
          <strong>{STEPS[active]?.label}</strong>
          <small>{activeHint}</small>
        </div>
      </div>
      <div className="track-rail" aria-hidden="true">
        <div className="track-fill" style={{ width: `${progress}%` }} />
      </div>
      <ol className="track-steps">
        {STEPS.map(({ key, label, Icon }, i) => {
          const state = i < active ? "done" : i === active ? "current" : "todo";
          return (
            <li key={key} className={`track-step ${state}`} data-step={key}>
              <span className="track-node">
                <Icon size={18} />
              </span>
              <span className="track-label">{label}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function OrderTrackerModal({
  shop,
  saved,
  onRemember,
  onClose,
}: {
  shop: Shop;
  saved: SavedOrder[];
  onRemember: (o: SavedOrder) => void;
  onClose: () => void;
}) {
  const [orderId, setOrderId] = useState(saved[0] ? String(saved[0].id) : "");
  const [phone, setPhone] = useState(saved[0]?.phone || "");
  const [order, setOrder] = useState<TrackedOrder | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(!saved.length);

  const lookup = async (idValue: string, phoneValue: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await call<TrackedOrder>(`extra/${shop.id}/order-status`, {
        id: Number(idValue),
        phone: phoneValue.trim(),
      });
      setOrder(data);
      setShowForm(false);
      onRemember({ id: data.id, phone: phoneValue.trim(), total: data.total, at: Date.now() });
    } catch (e) {
      setError((e as Error).message);
      setOrder(null);
      setShowForm(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (saved[0]) void lookup(String(saved[0].id), saved[0].phone);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Modal title="تتبع طلبك" onClose={onClose}>
      {saved.length > 0 && (
        <div className="track-saved-tabs">
          {saved.map((s) => (
            <button
              key={s.id}
              type="button"
              className={order?.id === s.id && !showForm ? "primary" : ""}
              onClick={() => {
                setOrderId(String(s.id));
                setPhone(s.phone);
                void lookup(String(s.id), s.phone);
              }}
            >
              طلب #{s.id}
            </button>
          ))}
          <button type="button" onClick={() => { setShowForm((v) => !v); setError(null); }}>
            <Search size={15} /> طلب آخر
          </button>
        </div>
      )}

      {showForm && (
        <form
          className="track-form"
          onSubmit={(e) => {
            e.preventDefault();
            void lookup(orderId, phone);
          }}
        >
          <Field label="رقم الطلب">
            <input required type="number" min={1} dir="ltr" placeholder="مثال: 42" value={orderId} onChange={(e) => setOrderId(e.target.value)} />
          </Field>
          <Field label="رقم الجوال المسجّل بالطلب">
            <input required type="tel" dir="ltr" placeholder="059XXXXXXX" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
          <button className="primary wide" disabled={loading}>
            {loading ? "جاري البحث..." : "اعرض حالة الطلب"}
          </button>
        </form>
      )}

      <ErrorBox error={error} />

      {order && (
        <div className="track-card">
          <div className="track-head">
            <div>
              <strong>طلب #{order.id}</strong>
              <small className="muted"> · {money(order.total, shop.currency)}{order.area ? ` · ${order.area}` : ""}</small>
            </div>
            <button
              type="button"
              className="ghost"
              disabled={loading}
              aria-label="تحديث الحالة"
              onClick={() => void lookup(String(order.id), phone)}
            >
              <RefreshCw size={16} className={loading ? "spin" : ""} /> تحديث
            </button>
          </div>
          <OrderProgress status={order.status} />
          {order.items.length > 0 && (
            <div className="track-items">
              <h4>المنتجات</h4>
              <ul>
                {order.items.map((item, i) => (
                  <li key={i}>
                    <span>{item.name}</span>
                    <b>× {item.quantity}</b>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {order.notes.length > 0 && (
            <div className="track-notes">
              <h4>تحديثات المحل</h4>
              {order.notes.map((n, i) => (
                <p key={i}>{n.text}</p>
              ))}
            </div>
          )}
          {shop.whatsapp && (
            <a
              className="ask follow"
              target="_blank"
              rel="noopener noreferrer"
              href={followLink(shop.whatsapp, order.id)}
            >
              <MessageCircle size={18} /> استفسر عن الطلب عبر واتساب
            </a>
          )}
        </div>
      )}
    </Modal>
  );
}
