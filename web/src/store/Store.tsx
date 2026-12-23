import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Clock, MessageCircle, Search, ShoppingCart, SlidersHorizontal, Store as StoreIcon } from "lucide-react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, getKey, sessionLogin } from "../api";
import { Picture } from "../Media";
import { ErrorBox, Skeleton, toast } from "../ui";
import { BasketDialog } from "./BasketDialog";
import { appear, Banner, Brands, flyToBasket, WhatsappButton } from "./Highlights";
import { call, canBuy, money, plain, priceRange, searchText, TAGS, useBasket, type Card, type Catalog, type StoreError } from "./catalog";
import { Pager } from "./Pager";
import { ProductDialog } from "./ProductDialog";

const PER_PAGE = 24;
type Account = { to: string; label: string } | null;
const SIGN_IN = { to: "/login", label: "تسجيل الدخول" };
const ADMIN = { to: "/", label: "حسابي" };
const NO_FILTERS = { brand: "", min: "", max: "", stock: false, sort: "" };

const CardView = memo(function CardView({ card, currency, open }: { card: Card; currency: string; open: (c: Card) => void }) {
  const out = !card.items.some(canBuy);
  const price = priceRange(card, out);
  const ref = useRef<HTMLButtonElement>(null);
  const [near, setNear] = useState(false);
  const second = card.items.find((i) => i.image && i.image !== card.image)?.image;
  useEffect(() => appear(ref.current!), []);
  return (
    <button ref={ref} className="pcard" onClick={() => open(card)} onPointerEnter={(e) => e.pointerType === "mouse" && setNear(true)}>
      <span className={out ? "shot gone" : "shot"}>
        <Picture name={card.name} url={card.image} />
        {near && second && <span className="second"><Picture url={second} /></span>}
        {card.tag && <span className={"tag " + card.tag}>{TAGS[card.tag]}</span>}
        {out && <span className="stamp">غير متوفر</span>}
      </span>
      <b className="title">{card.name}</b>
      <small className="muted">{card.subcategory}</small>
      <span className={out ? "cost gone" : "cost"}>
        {price && <strong className="price">{price.more && "من "}{money(price.from, currency)}</strong>}
        {out && <span className="state">غير متوفر</span>}
      </span>
    </button>
  );
});

function Shop({ data, reload, account }: { data: Catalog; reload: () => Promise<void>; account: Account }) {
  const { shop, cards } = data;
  const basket = useBasket(shop.id);
  const [q, setQ] = useState("");
  const wanted = useDeferredValue(q);
  // القسم والصفحة والمنتج المفتوح بالرابط: زر الرجوع بيرجّع خطوة، والرابط بينبعت لأي حدا
  const [params] = useSearchParams();
  const category = params.get("c") ?? "";
  const sub = params.get("s") ?? "";
  const code = params.get("p");
  const inside = !!useLocation().state?.inside;
  const navigate = useNavigate();
  const go = useCallback((patch: Record<string, string>, replace = false) => {
    const next = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(patch)) if (v) next.set(k, v); else next.delete(k);
    void navigate({ search: next.toString() }, { replace, state: { inside: "p" in patch } });
  }, [navigate]);
  const [filters, setFilters] = useState(NO_FILTERS);
  const [showBasket, setShowBasket] = useState(false);
  const open = useMemo(() => (code ? cards.find((c) => c.items.some((i) => i.id === code)) : undefined), [cards, code]);
  const setOpen = useCallback((c: Card) => go({ p: (c.items.find(canBuy) ?? c.items[0]).id }), [go]);
  useEffect(() => { document.title = open?.name ?? shop.name; }, [open, shop]);
  // المنتج اللي انفتح من المتجر بيرجع لمكانه، واللي انفتح من رابط بيضل بالمتجر
  const close = () => { if (inside) void navigate(-1); else go({ p: "" }, true); };

  const categories = useMemo(() => [...new Set(cards.map((c) => c.category))], [cards]);
  const subs = useMemo(() => [...new Set(cards.filter((c) => c.category === category).map((c) => c.subcategory))], [cards, category]);
  const brands = useMemo(() => [...new Set(cards.flatMap((c) => c.brand || []))], [cards]);
  const texts = useMemo(() => new Map(cards.map((c) => [c, searchText(c)])), [cards]);
  const shown = useMemo(() => {
    const words = plain(wanted).split(/\s+/).filter(Boolean);
    const { brand, min, max, stock, sort } = filters;
    const list = cards.filter((c) => {
      if ((category && c.category !== category) || (sub && c.subcategory !== sub) || (brand && c.brand !== brand)) return false;
      if (stock && !c.items.some(canBuy)) return false;
      const inRange = (p: number | null) => p !== null && (!min || p >= +min * 100) && (!max || p <= +max * 100);
      if ((min || max) && !c.items.some((i) => inRange(i.price))) return false;
      if (!words.length) return true;
      return words.every((w) => texts.get(c)!.includes(w));
    });
    const price = (c: Card) => priceRange(c)?.from ?? Infinity;
    // اللي الكلمة باسمه قبل اللي الكلمة بوصفه
    if (words.length && !sort) {
      const named = (c: Card) => Number(words.every((w) => plain(c.name).includes(w)));
      list.sort((a, b) => named(b) - named(a));
    }
    if (sort === "name") list.sort((a, b) => a.name.localeCompare(b.name, "ar"));
    // غير المتوفر بالآخر بالحالتين
    if (sort === "up") list.sort((a, b) => (price(a) === price(b) ? 0 : price(a) - price(b)));
    if (sort === "down") list.sort((a, b) => (priceRange(b)?.from ?? -1) - (priceRange(a)?.from ?? -1));
    return list;
  }, [cards, texts, wanted, category, sub, filters]);

  const pages = Math.max(1, Math.ceil(shown.length / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(params.get("page"))) || 1));
  const firstPage = () => { if (params.has("page")) go({ page: "" }, true); window.scrollTo(0, 0); };
  const turn = (n: number) => { go({ page: n > 1 ? String(n) : "" }); window.scrollTo(0, 0); };

  const lines = basket.linesIn(cards);
  const pieces = lines.reduce((n, l) => n + l.qty, 0);
  const update = (patch: Partial<typeof NO_FILTERS>) => { setFilters({ ...filters, ...patch }); firstPage(); };
  const search = (text: string) => { setQ(text); firstPage(); };
  const chips = (list: string[], on: string, choose: (c: string) => void) => (
    <div className="chips">
      {["", ...list].map((c) => <button key={c} aria-pressed={on === c} className={on === c ? "primary" : ""} onClick={() => choose(c)}>{c || "الكل"}</button>)}
    </div>
  );

  const choose = (c: string) => { go({ c, s: "", page: "" }); window.scrollTo(0, 0); };
  const browsing = !q && !category && filters === NO_FILTERS && page === 1;

  return (
    <div className="store">
      <header>
        <div className="bar">
          <StoreIcon className="logo" /><b className="name">{shop.name}</b>
          <span className="spacer" />
          {account && <Link to={account.to}>{account.label}</Link>}
          <button className="basket" aria-label={`السلة، ${pieces} قطعة`} onClick={() => setShowBasket(true)}>
            <ShoppingCart />{pieces > 0 && <span className="count">{pieces}</span>}
          </button>
        </div>
        <label className="search"><Search size={20} /><input type="search" placeholder="ابحث عن منتج" value={q} onChange={(e) => search(e.target.value)} /></label>
        {categories.length > 1 && chips(categories, category, choose)}
        {subs.length > 1 && chips(subs, sub, (s) => { go({ s, page: "" }); window.scrollTo(0, 0); })}
      </header>
      <main>
        {browsing && <Banner cards={cards} categories={categories} shop={shop} open={setOpen} choose={choose} />}
        {browsing && <Brands cards={cards} choose={search} />}
        <details className="filters">
          <summary><SlidersHorizontal size={17} /> ترتيب وتصفية <span className="muted">· {shown.length} منتج</span></summary>
          <div className="form">
            <select aria-label="الترتيب" value={filters.sort} onChange={(e) => update({ sort: e.target.value })}>
              <option value="">الترتيب العادي</option><option value="up">الأقل سعراً</option><option value="down">الأعلى سعراً</option><option value="name">الاسم</option>
            </select>
            {brands.length > 0 && (
              <select aria-label="الماركة" value={filters.brand} onChange={(e) => update({ brand: e.target.value })}>
                <option value="">كل الماركات</option>{brands.map((b) => <option key={b}>{b}</option>)}
              </select>
            )}
            <input type="number" min="0" placeholder="أقل سعر" value={filters.min} onChange={(e) => update({ min: e.target.value })} />
            <input type="number" min="0" placeholder="أعلى سعر" value={filters.max} onChange={(e) => update({ max: e.target.value })} />
            <label><input type="checkbox" checked={filters.stock} onChange={(e) => update({ stock: e.target.checked })} /> المتوفر فقط</label>
            <button onClick={() => { setFilters(NO_FILTERS); firstPage(); }}>مسح</button>
          </div>
        </details>
        <div className="shelf">{shown.slice((page - 1) * PER_PAGE, page * PER_PAGE).map((c) => <CardView key={c.id} card={c} currency={shop.currency} open={setOpen} />)}</div>
        {!shown.length && <p className="muted">لا توجد منتجات مطابقة</p>}
        <Pager page={page} pages={pages} turn={turn} />
      </main>
      {(shop.hours || shop.contact) && (
        <footer>
          {shop.hours && <span><Clock size={17} /> الدوام: {shop.hours}</span>}
          {shop.contact && <a href={"https://wa.me/" + shop.contact.replace(/\D/g, "")} target="_blank" rel="noopener noreferrer"><MessageCircle size={17} /> تواصل معنا: <bdi dir="ltr">+{shop.contact.replace(/\D/g, "")}</bdi></a>}
          {shop.areas.length > 0 && <span>التوصيل: {shop.areas.map((a) => `${a.name} ${money(a.fee, shop.currency)}`).join(" · ")}</span>}
          <span>الدفع كاش عند الاستلام</span>
        </footer>
      )}
      {open && (
        <ProductDialog key={open.id} card={open} code={code!} shop={shop} onClose={close} onAdd={(item, qty) => {
          flyToBasket();
          basket.add(item.id, qty);
          close();
          toast("✅ انضاف للسلة");
        }} />
      )}
      {shop.whatsapp && <WhatsappButton phone={shop.whatsapp} />}
      {showBasket && <BasketDialog shop={shop} lines={lines} basket={basket} reload={reload} onClose={() => setShowBasket(false)} />}
    </div>
  );
}

/** closed = شو بينعرض إذا المحل مش ناشر متجره */
export function StoreFront({ id, closed, account = SIGN_IN }: { id?: string; closed?: ReactNode; account?: Account }) {
  const [data, setData] = useState<Catalog | null>(null);
  const [error, setError] = useState<StoreError | null>(null);
  const reload = async () => {
    try {
      setData(await call<Catalog>("catalog" + (id ? "/" + id : "")));
      setError(null);
    } catch (e) {
      setError(e as StoreError);
    }
  };
  useEffect(() => { void reload(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (data) return <Shop data={data} reload={reload} account={account} />;
  if (error?.status === 404 && closed) return closed;
  if (error) return <main><ErrorBox error={error.status ? error.message : "تعذّر تحميل المنتجات. تأكد من الاتصال."} /><button onClick={() => void reload()}>حاول مرة ثانية</button></main>;
  return <main><Skeleton /></main>;
}

export function StorePage() {
  const [owner, setOwner] = useState(false);
  // صاحب المتجر بيرجع لصفحته من هون، والزبون ما بيشوف الزر
  useEffect(() => {
    if (sessionLogin || getKey()) api.get("/me").then(() => setOwner(true), () => {});
  }, []);
  return <StoreFront id={useParams().id} account={owner ? ADMIN : null} />;
}
