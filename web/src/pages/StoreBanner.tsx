import { useState } from "react";
import { api } from "../api";
import { Picture } from "../Media";
import { useShop } from "../shop";
import { call, canBuy, coverProducts, type Card, type Catalog } from "../store/catalog";
import { ErrorBox, Skeleton, toast, useLoad } from "../ui";

type Banner = { products: string[]; seconds: number };
type Settings = Banner & { cards: Card[] };

function BannerForm({ data }: { data: Settings }) {
  const [slots, setSlots] = useState(() => Array.from({ length: 3 }, (_, i) => data.products[i] ?? ""));
  const [seconds, setSeconds] = useState(data.seconds);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<Banner>(data);
  const available = data.cards.filter(card => card.image && card.items.some(canBuy));
  const preview = coverProducts(data.cards, slots);
  const current = coverProducts(data.cards, saved.products);
  const changed = seconds !== saved.seconds || slots.filter(Boolean).join(",") !== saved.products.join(",");
  return <form className="card" onSubmit={async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      setSaved(await api.post<Banner>("/store-banner", { products: slots.filter(Boolean), seconds }));
      toast("انحفظ البانر");
    } catch (e) {
      setError((e as Error).message);
    } finally { setBusy(false); }
  }}>
    <div className="toolbar"><h2>الظاهر الآن بأول شريحة</h2><span className="muted">{saved.products.length && current.some(card => saved.products.includes(card.id)) ? "اختيار يدوي" : "اختيار تلقائي"}</span></div>
    <BannerPreview cards={current} />
    <div className="toolbar">
      <h2>تعديل أول شريحة</h2><span className="spacer" />
      <button type="button" disabled={!current.length} onClick={() => setSlots(Array.from({ length: 3 }, (_, i) => current[i]?.id ?? ""))}>
        عدّل المنتجات الظاهرة
      </button>
      <button type="button" onClick={() => setSlots(["", "", ""])}>اختيار تلقائي</button>
    </div>
    <div className="form">
      {slots.map((value, index) => <label key={index}>
        المنتج {index + 1}
        <select value={value} onChange={e => setSlots(old => old.map((id, i) => i === index ? e.target.value : id))}>
          <option value="">بدون اختيار</option>
          {value && !available.some(card => card.id === value) && <option value={value} disabled>المنتج غير متوفر حالياً</option>}
          {available.filter(o => o.id === value || !slots.includes(o.id)).map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </label>)}
      <label>وقت عرض الشريحة بالثواني
        <input required type="number" min={3} max={20} value={seconds} onChange={e => setSeconds(Number(e.target.value))} />
      </label>
    </div>
    {changed && <><h3>المعاينة قبل الحفظ</h3><BannerPreview cards={preview} /></>}
    <ErrorBox error={error} />
    <button className="primary" disabled={busy}>احفظ البانر</button>
  </form>;
}

function BannerPreview({ cards }: { cards: Card[] }) {
  if (!cards.length) return <p className="muted">حالياً ما في منتجات متوفرة إلها صور.</p>;
  return <div className="banner-admin-preview">
    {cards.map(card => <figure key={card.id}><Picture url={card.image} /><figcaption>{card.name}</figcaption></figure>)}
  </div>;
}

export default function StoreBanner() {
  const { me } = useShop();
  const id = me?.shop.id;
  const { data, error } = useLoad(async () => {
    const catalog = await call<Catalog>("catalog/" + id);
    return { ...(catalog.shop.banner ?? { products: [], seconds: 5 }), cards: catalog.cards };
  }, [id]);
  return <><h1>إدارة البانر</h1><ErrorBox error={error} />{data ? <BannerForm data={data} /> : !error && <Skeleton />}</>;
}
