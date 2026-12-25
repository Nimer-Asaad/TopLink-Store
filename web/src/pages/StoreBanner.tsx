import { useState } from "react";
import { ChevronLeft, ChevronRight, ImagePlus } from "lucide-react";
import { api } from "../api";
import { Picture } from "../Media";
import { useShop } from "../shop";
import { call, canBuy, carouselSlides, plain, slideProducts, type Card, type Catalog } from "../store/catalog";
import { ErrorBox, Modal, Skeleton, toast, useLoad } from "../ui";

type Banner = NonNullable<Catalog["shop"]["banner"]>;

function BannerForm({ data }: { data: Catalog }) {
  const settings = data.shop.banner ?? { products: [], seconds: 5 };
  const [seconds, setSeconds] = useState(settings.seconds);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<Banner>(settings);
  const [index, setIndex] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, string[]>>({});
  const [picking, setPicking] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(24);
  const slides = carouselSlides(data.cards, data.shop);
  const slide = slides[index] ?? slides[0];
  const selected = slide.key === "intro" ? saved.products : saved.slides?.[slide.key] ?? [];
  const available = data.cards.filter(card => card.image && card.items.some(canBuy));
  const current = slideProducts(data.cards, slide, selected);
  const draft = drafts[slide.key];
  const editing = draft ?? current.map(card => card.id);
  const slots = Array.from({ length: 3 }, (_, i) => editing[i] || "");
  const preview = slideProducts(data.cards, slide, draft ?? selected);
  const found = available.filter(card => plain(card.name).includes(plain(search.trim())));
  const move = (delta: number) => { setIndex((index + delta + slides.length) % slides.length); setError(""); };
  const edit = (ids: string[]) => setDrafts(old => ({ ...old, [slide.key]: ids }));
  return <form className="card" onSubmit={async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      setSaved(await api.post<Banner>("/store-banner", { slide: slide.key, products: draft?.filter(Boolean) ?? selected, seconds }));
      setDrafts(old => Object.fromEntries(Object.entries(old).filter(([key]) => key !== slide.key)));
      toast("انحفظت الشريحة");
    } catch (e) {
      setError((e as Error).message);
    } finally { setBusy(false); }
  }}>
    <div className="toolbar">
      <button type="button" aria-label="الشريحة السابقة" disabled={busy || slides.length < 2} onClick={() => move(-1)}><ChevronRight size={20} /></button>
      <select aria-label="اختر الشريحة" value={index} disabled={busy} onChange={event => { setIndex(Number(event.target.value)); setError(""); }}>
        {slides.map((entry, i) => <option key={entry.key} value={i}>{i + 1} / {slides.length} · {entry.title}</option>)}
      </select>
      <button type="button" aria-label="الشريحة التالية" disabled={busy || slides.length < 2} onClick={() => move(1)}><ChevronLeft size={20} /></button>
      <span className="spacer" />
      <button type="button" disabled={busy} onClick={() => edit([])}>اختيار تلقائي</button>
    </div>
    <h2>{draft ? "معاينة قبل الحفظ" : "المنتجات الظاهرة حالياً"}</h2>
    <BannerPreview cards={preview} />
    <div className="banner-product-picker">
      {slots.map((value, slot) => {
        const card = available.find(item => item.id === value);
        return <button type="button" disabled={busy} key={slot} onClick={() => { setSearch(""); setLimit(24); setPicking(slot); }}>
          {card ? <Picture url={card.image} /> : <ImagePlus size={28} />}
          <span>{card ? "بدّل المنتج " + (slot + 1) : "اختَر المنتج " + (slot + 1)}</span>
        </button>;
      })}
    </div>
    <div className="toolbar">
      <label>وقت عرض الشريحة بالثواني{" "}
        <input required type="number" min={3} max={20} value={seconds} onChange={e => setSeconds(Number(e.target.value))} />
      </label>
    </div>
    <ErrorBox error={error} />
    <button className="primary" disabled={busy}>احفظ الشريحة</button>
    {picking !== null && <Modal title={"اختَر المنتج " + (picking + 1)} onClose={() => setPicking(null)} wide>
      <input type="search" aria-label="بحث عن منتج" placeholder="ابحث عن منتج بالاسم" value={search} onChange={event => { setSearch(event.target.value); setLimit(24); }} />
      <div className="banner-product-picker">
        {found.filter(card => !slots.includes(card.id) || slots[picking] === card.id).slice(0, limit).map(card => (
          <button key={card.id} type="button" onClick={() => {
            edit(slots.map((value, slot) => slot === picking ? card.id : value));
            setPicking(null);
          }}><Picture url={card.image} /><span>{card.name}</span></button>
        ))}
      </div>
      {!found.length && <p className="muted">ما في منتجات مطابقة.</p>}
      {found.length > limit && <button type="button" onClick={() => setLimit(limit + 24)}>عرض المزيد</button>}
      {slots[picking] && <button type="button" onClick={() => {
        edit(slots.map((value, slot) => slot === picking ? "" : value)); setPicking(null);
      }}>أزل المنتج من هذه الخانة</button>}
    </Modal>}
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
  const { data, error } = useLoad(() => call<Catalog>("catalog/" + id), [id]);
  return <><h1>إدارة البانر</h1><ErrorBox error={error} />{data ? <BannerForm data={data} /> : !error && <Skeleton />}</>;
}
