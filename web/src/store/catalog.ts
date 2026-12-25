import { useCallback, useState } from "react";

/** جواب /api/public/catalog (server/src/store.js). الأسعار بالأغورة. */
export interface Item { id: string; price: number | null; image: string | null; available: boolean; choice: string[] }
export const TAGS = { new: "جديد", sale: "عرض" } as const;
export type Tag = keyof typeof TAGS;
export interface Card {
  id: string; name: string; brand: string | null; category: string; subcategory: string; description: string; keywords: string; image: string | null; tag: Tag | null; options: string[]; items: Item[];
  /** صور زيادة من صاحب المتجر */
  photos?: string[];
  /** mp4، وجنبه نفس الاسم .jpg صورة غلاف */
  video?: string;
  /** false: لازم الزبون يشوف COPY مع الاسم */
  original?: false;
}
export const COPY = "كوبي ون، مش أصلي";
export interface Offers {best:string[];free:number;category:string;sale:number;expires:number;pairA:string;pairB:string;bundle:number;coupon:boolean}
export interface Shop {
  offers?: Offers;
  banner?: { products: string[]; seconds: number; slides?: Record<string, string[]> };
  meta_pixel_id?: string | null; tiktok_pixel_id?: string | null;
  id: number; name: string; currency: string; whatsapp: string | null; contact: string | null; hours: string | null; areas: { name: string; fee: number; when: string | null }[];
}
export interface Catalog { shop: Shop; cards: Card[] }

/** "آيفون" و"ايفون"، "حماية" و"حمايه": نفس الكلمة بالبحث */
export const plain = (s: string) =>
  s.toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[\u064b-\u0652\u0640]/g, "");
/** كل الكلام اللي بنفتش فيه للكرت */
export const searchText = (c: Card) =>
  plain([c.name, c.brand, c.category, c.subcategory, c.description, c.keywords, ...c.items.flatMap((i) => i.choice)].join(" "));

export class StoreError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
export async function call<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch("/api/public/" + path, body === undefined ? undefined : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new StoreError(data.error || "تعذّر الاتصال، حاول مرة ثانية", res.status);
  return data as T;
}

export const MAX_QTY = 999;
export type Sellable = Item & { price: number };
export const canBuy = (i: Item): i is Sellable => i.available && i.price !== null;

export function coverProducts(cards: Card[], selected: string[] = []): Card[] {
  const available = cards.filter(card => card.image && card.items.some(canBuy));
  const pinned = selected.flatMap(id => available.find(card => card.id === id) ?? []);
  if (pinned.length) return pinned.slice(0, 3);
  const categories = [...new Set(cards.map(card => card.category))];
  return categories.flatMap(name => available.find(card => card.category === name) ?? []).slice(0, 3);
}

export function carouselSlides(cards: Card[], shop: Shop) {
  const tagged = [...cards.filter(card => card.tag === "sale"), ...cards.filter(card => card.tag === "new")]
    .filter(card => card.items.some(canBuy)).slice(0, 6);
  const categories = [...new Set(cards.map(card => card.category))];
  return [
    { key: "intro", title: "واجهة المتجر", products: cards },
    ...tagged.map(card => ({
      key: card.id, title: card.name, card,
      products: [card, ...tagged.filter(other => other.id !== card.id && other.tag === card.tag)],
    })),
    ...categories.map(category => ({
      key: "category-" + category, title: category, category,
      products: cards.filter(card => card.category === category),
    })),
    ...(shop.areas.length ? [{ key: "delivery", title: "التوصيل لباب بيتك", products: cards }] : []),
  ] as { key: string; title: string; products: Card[]; card?: Card; category?: string }[];
}

export function slideProducts(cards: Card[], slide: ReturnType<typeof carouselSlides>[number], selected: string[] = []) {
  if (slide.key === "intro") return coverProducts(cards, selected);
  const pinned = selected.flatMap(id => cards.find(card => card.id === id && card.image && card.items.some(canBuy)) ?? []);
  if (pinned.length) return pinned;
  const available = slide.products.filter(card => card.image && card.items.some(canBuy));
  const groups = new Set<string>();
  const varied = available.filter(card => {
    const key = card.category + ":" + card.subcategory;
    if (groups.has(key)) return false;
    groups.add(key);
    return true;
  });
  return [...new Set([...varied, ...available])].slice(0, 3);
}
export const money = (agorot: number, currency: string) =>
  `${(agorot / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })} ${currency}`;

/** أقل سعر بالكرت، وهل في أغلى منه. sold = حتى لو غير متوفر، للعرض بس */
export function priceRange(card: Card, sold = false) {
  const prices = card.items.flatMap((i) => (i.price !== null && (sold || i.available) ? [i.price] : []));
  if (!prices.length) return null;
  const from = Math.min(...prices);
  return { from, more: prices.some((p) => p > from) };
}

/** الخيارات اللي بتضل ممكنة بعد كل اختيار، مشان ما حدا يختار إشي مش موجود. المتوفر قبل النافد. */
export function pick(card: Card, chosen: string[]) {
  let left = card.items;
  const values = card.options.map((_, i) => {
    const possible = [...new Set(left.map((x) => x.choice[i]))];
    const wanted = possible.includes(chosen[i]) ? chosen[i] : (left.find(canBuy) ?? left[0]).choice[i];
    left = left.filter((x) => x.choice[i] === wanted);
    return possible;
  });
  return { item: left.find(canBuy) ?? left[0], values };
}

export interface Line { card: Card; item: Sellable; qty: number }
export const totalOf = (lines: Line[]) => lines.reduce((n, l) => n + l.item.price * l.qty, 0);

/** السلة محفوظة بمتصفح الزبون: رقم القطعة -> العدد */
export function useBasket(shopId: number) {
  const storage = "basket-" + shopId;
  const [qty, setQty] = useState<Record<string, number>>(() => {
    try { return JSON.parse(localStorage.getItem(storage) || "{}"); } catch { return {}; }
  });
  const change = useCallback((edit: (old: Record<string, number>) => Record<string, number>) => setQty((old) => {
    const next = edit(old);
    try { localStorage.setItem(storage, JSON.stringify(next)); } catch { /* المتصفح مانع الحفظ */ }
    return next;
  }), [storage]);
  const set = (id: string, n: number) => change(({ [id]: _old, ...rest }) => (n > 0 ? { ...rest, [id]: Math.min(n, MAX_QTY) } : rest));
  const add = (id: string, n: number) => change((old) => ({ ...old, [id]: Math.min((old[id] || 0) + n, MAX_QTY) }));
  /** اللي بالسلة ولسا بينباع، بأسعار اليوم */
  const linesIn = (cards: Card[]): Line[] =>
    cards.flatMap((card) => card.items.flatMap((item) => (qty[item.id] && canBuy(item) ? [{ card, item, qty: qty[item.id] }] : [])));
  return { set, add, linesIn, clear: () => change(() => ({})) };
}
export type Basket = ReturnType<typeof useBasket>;

/** البوت بيعرف الطلب من سطر "رقم الطلب"، وهيك بصير يقدر يخبّر الزبون */
export const followLink = (phone: string, id: number) =>
  `https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(`مرحبا، بدي أتابع طلبي من المتجر.\nرقم الطلب: ${id}`)}`;

/** بوت الواتساب بيقرأ سطر "العدد" وسطر "رمز المنتج" بهاد الشكل بالضبط */
export function whatsappLink(phone: string, card: Card, item: Item, qty: number) {
  const choice = item.choice.filter(Boolean).join("، ");
  const lines = [
    "مرحبا، بدي أسأل عن هذا المنتج:", card.name + (choice ? ` (${choice})` : ""),
    ...(qty > 1 ? [`العدد: ${qty}`] : []), `رمز المنتج: ${item.id}`,
  ];
  return `https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(lines.join("\n"))}`;
}

/** صورة غلاف الفيديو */
export const poster = (video: string) => video.replace(/\.mp4$/, ".jpg");
