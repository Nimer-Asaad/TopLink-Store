import { useEffect, useState } from "react";
import { Boxes, ShieldCheck, Smartphone, SlidersHorizontal } from "lucide-react";
import { useParams } from "react-router-dom";
import { ErrorBox, Modal, Skeleton, useLoad } from "./ui";
import { Picture } from "./Media";
import type { Product, Shop } from "./types";

async function load<T>(path: string): Promise<T> {
  const response = await fetch("/api/public/" + path, { cache: "no-store" });
  const json = await response.json();
  if (!response.ok) throw Error(json.error);
  return json;
}
type Item = Pick<Product, "name" | "category" | "brand" | "image_url" | "sell_price" | "id"> & { available: number };
type CatalogData = { shop: Pick<Shop, "name" | "currency" | "receipt_phone">; items: Item[] };
const empty = { q: "", category: "", brand: "", min: "", max: "", stock: false };
export function Catalog() {
  const { id } = useParams();
  const { data, error, reload } = useLoad(() => load<CatalogData>("catalog/" + id), [id]);
  const [filters, set] = useState(empty);
  const [sort, order] = useState("");
  const [page, go] = useState(1);
  const [detail, show] = useState<Item | null>(null);
  useEffect(() => {
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [reload]);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Skeleton />;
  const { shop, items } = data;
  const { q, category, brand, min, max, stock } = filters;
  const update = (patch: Partial<typeof empty>) => {
    set({ ...filters, ...patch });
    go(1);
  };
  const list = items.filter(
    (p) =>
      (!category || p.category === category) &&
      (!brand || p.brand === brand) &&
      (!stock || p.available) &&
      (!min || p.sell_price >= +min) &&
      (!max || p.sell_price <= +max) &&
      [p.name, p.brand, p.category].join(" ").toLowerCase().includes(q.trim().toLowerCase()),
  );
  if (sort)
    list.sort((a, b) =>
      sort === "name" ? a.name.localeCompare(b.name, "ar") : (a.sell_price - b.sell_price) * (sort === "up" ? 1 : -1),
    );
  const price = (p: Item) =>
    p.sell_price > 0 ? p.sell_price.toLocaleString() + " " + shop.currency : "استفسر عن السعر";
  const phone = shop.receipt_phone?.replace(/\D/g, "");
  const current = Math.min(page, Math.ceil(list.length / 25) || 1);
  return (
    <main className="catalog">
      <header className="toolbar">
        <Smartphone />
        <h2>{shop.name}</h2>
        <input placeholder="ابحث عن منتج أو ماركة" value={q} onChange={(e) => update({ q: e.target.value })} />
      </header>
      <div className="toolbar">
        <Boxes />
        <h1>كل المنتجات</h1>
        <span className="muted">{list.length} منتج</span>
        <div className="spacer" />
        <select
          value={sort}
          onChange={(e) => {
            order(e.target.value);
            go(1);
          }}
        >
          <option value="">الأحدث</option>
          <option value="up">الأقل سعراً</option>
          <option value="down">الأعلى سعراً</option>
          <option value="name">الاسم</option>
        </select>
      </div>
      <details className="card filters" open={window.innerWidth > 700}>
        <summary>
          <SlidersHorizontal size={17} /> تصفية المنتجات
        </summary>
        <div className="form">
          {(["category", "brand"] as const).map((k) => (
            <select key={k} value={filters[k]} onChange={(e) => update({ [k]: e.target.value })}>
              <option value="">{k === "category" ? "كل التصنيفات" : "كل الماركات"}</option>
              {[...new Set(items.map((p) => p[k]))].map((x) => x && <option key={x}>{x}</option>)}
            </select>
          ))}
          <div className="row">
            <input
              type="number"
              min="0"
              placeholder="أقل سعر"
              value={min}
              onChange={(e) => update({ min: e.target.value })}
            />
            <input
              type="number"
              min="0"
              placeholder="أعلى سعر"
              value={max}
              onChange={(e) => update({ max: e.target.value })}
            />
          </div>
          <label>
            <input type="checkbox" checked={stock} onChange={(e) => update({ stock: e.target.checked })} /> المتوفر فقط
          </label>
          <button onClick={() => update(empty)}>مسح الفلاتر</button>
        </div>
      </details>
      <div className="shelf">
        {list.slice((current - 1) * 25, current * 25).map((p) => (
          <button key={p.id} className="pcard" onClick={() => show(p)}>
            <Picture name={p.name} url={p.image_url} />
            <small className="muted">
              {p.brand} {p.category}
            </small>
            <b>{p.name}</b>
            <strong className="price">{price(p)}</strong>
            <span className={"badge " + (p.available ? "good" : "bad")}>{p.available ? "متوفر" : "نفدت الكمية"}</span>
          </button>
        ))}
      </div>
      {!list.length && <p>لا توجد منتجات مطابقة</p>}
      {list.length > 25 && (
        <div className="actions">
          <button disabled={current === 1} onClick={() => go(current - 1)}>
            السابق
          </button>
          {current} / {Math.ceil(list.length / 25)}
          <button disabled={current * 25 >= list.length} onClick={() => go(current + 1)}>
            التالي
          </button>
        </div>
      )}
      {detail && (
        <Modal title={detail.name} onClose={() => show(null)}>
          <Picture name={detail.name} url={detail.image_url} />
          <p>
            {detail.brand} · {detail.category} · {price(detail)}
          </p>
          {phone && (
            <a href={"https://wa.me/" + phone + "?text=" + encodeURIComponent("مرحبا، بدي أستفسر عن " + detail.name)}>
              استفسر عبر واتساب
            </a>
          )}
        </Modal>
      )}
    </main>
  );
}
interface Progress {
  id: number;
  device: string;
  model: string;
  label: string;
  name: string;
  price: number | null;
  currency: string;
  expires: string | null;
  history: { stamp: string; label: string }[];
  created_at: string;
  status: string;
}
const date = (s: string) => new Date(s.replace(" ", "T") + "Z");
export function Tracking() {
  const { token } = useParams();
  const { data: r, error, reload } = useLoad(() => load<Progress>("track/" + token), [token]);
  useEffect(() => {
    const timer = setInterval(reload, 30000);
    return () => clearInterval(timer);
  }, [reload]);
  if (error) return <ErrorBox error={error} />;
  if (!r) return <Skeleton />;
  return (
    <main className="tracking grid">
      <strong>
        {r.name} · متابعة الصيانة #{r.id}
      </strong>
      <div className="card">
        <Smartphone />
        <h1>
          {r.device} {r.model}
        </h1>
        <h2 style={{ color: "var(--primary)" }}>{r.label}</h2>
        {r.price != null && (
          <p>
            تكلفة التصليح{" "}
            <b>
              {r.price} {r.currency}
            </b>
          </p>
        )}
        {(r.history.length ? r.history : [{ stamp: r.created_at, label: "استلام الطلب" }]).map((h, i) => (
          <p key={i} className="step">
            {h.label}
            <br />
            <small className="muted">{date(h.stamp).toLocaleString("ar-EG")}</small>
          </p>
        ))}
        {!["ready", "delivered", "cancelled", "rejected"].includes(r.status) && (
          <span className="muted">الخطوة النهائية · جاهز للتسليم</span>
        )}
      </div>
      {r.expires && (
        <div className="card">
          <ShieldCheck />
          <h2>الضمان الإلكتروني</h2>
          {date(r.expires).getTime() > Date.now() ? "ساري حتى" : "انتهى في"}{" "}
          {date(r.expires).toLocaleDateString("ar-EG")}
          <p>
            {r.device} {r.model} · {r.name}
          </p>
        </div>
      )}
      <small>احتفظ بالرابط لنفسك، أي شخص معه الرابط بقدر يشوف حالة الجهاز.</small>
    </main>
  );
}
