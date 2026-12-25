import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowUp, Banknote, Clock, Heart, Package, Truck, MessageCircle, Search, ShoppingCart, SlidersHorizontal, UserRound } from "lucide-react";
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, getKey, sessionLogin } from "../api";
import {Modal} from "../ui";
import {Library,Strip,Comparison,Tools,Related,Ratings,Promotions,useIds,track,terms,matches} from "./Discovery";
import { Picture } from "../Media";
import { ErrorBox, Skeleton, toast } from "../ui";
import { BasketDialog } from "./BasketDialog";
import { appear, Banner, BannerProducts, Brands, flyToBasket, WhatsappButton } from "./Highlights";
import { call, canBuy, COPY, coverProducts, money, plain, priceRange, searchText, TAGS, useBasket, type Card, type Catalog, type StoreError } from "./catalog";
import { getSavedOrders, OrderTrackerModal, rememberOrder, type SavedOrder } from "./OrderTracker";
import { Pager } from "./Pager";
import { initPixels, trackPixel } from "./pixels";
import { ProductDialog } from "./ProductDialog";

const PER_PAGE = 24;
type Account = { to: string; label: string } | null;
const SIGN_IN = { to: "/login", label: "تسجيل الدخول" };
const ADMIN = { to: "/shop", label: "إدارة المحل" };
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
      {card.original === false && <small className="muted">{COPY}</small>}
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
  useEffect(() => {
    const key = `store-visit:${shop.id}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      return;
    }
    track(shop.id, "visit", "store");
  }, [shop.id]);
  useEffect(() => {
    initPixels(shop.meta_pixel_id, shop.tiktok_pixel_id);
  }, [shop.meta_pixel_id, shop.tiktok_pixel_id]);
  const [savedOrders, setSavedOrders] = useState<SavedOrder[]>(() => getSavedOrders(shop.id));
  const [showTracker, setShowTracker] = useState(false);
  const saveOrder = useCallback((order: SavedOrder) => {
    setSavedOrders(rememberOrder(shop.id, order));
  }, [shop.id]);
  const basket = useBasket(shop.id);
  const [fav,favorite]=useIds("favorites:"+shop.id),[recent,remember]=useIds("recent:"+shop.id),[compare,versus]=useIds("compare:"+shop.id);
  const [panel,show]=useState("");
  const from=(ids:string[])=>ids.flatMap(id=>cards.find(c=>c.id===id)||[]);
  const library=from(panel==="المفضلة"?fav:recent);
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
  const quickAdd = useCallback((card: Card) => {
    const buyable = card.items.filter(canBuy);
    if (buyable.length !== 1) {
      setShowBasket(false);
      setOpen(card);
      return;
    }
    const item = buyable[0];
    flyToBasket();
    track(shop.id, "add", card.id);
    trackPixel("AddToCart", { id: card.id, name: card.name, value: item.price ?? undefined, currency: shop.currency, items: 1 });
    basket.add(item.id, 1);
    toast("✅ انضاف للسلة");
  }, [basket, setOpen, shop.currency, shop.id]);
  useEffect(() => { document.title = open?.name ?? shop.name; }, [open, shop]);
  // المنتج اللي انفتح من المتجر بيرجع لمكانه، واللي انفتح من رابط بيضل بالمتجر
  const close = () => { if (inside) void navigate(-1); else go({ p: "" }, true); };

  useEffect(()=>{
   if(!open)return;
   remember(old=>[open.id,...old.filter(id=>id!==open.id)].slice(0,15));
   const price = priceRange(open)?.from;
   trackPixel("ViewContent", { id: open.id, name: open.name, value: price, currency: shop.currency });
   const t=setTimeout(()=>track(shop.id,"view",open.id),400);return()=>clearTimeout(t);
  },[open?.id,shop.id]);
  const categories = useMemo(() => [...new Set(cards.map((c) => c.category))], [cards]);
  const subs = useMemo(() => [...new Set(cards.filter((c) => c.category === category).map((c) => c.subcategory))], [cards, category]);
  const brands = useMemo(() => [...new Set(cards.flatMap((c) => c.brand || []))], [cards]);
  const texts = useMemo(() => new Map(cards.map((c) => [c, searchText(c)])), [cards]);
  const shown = useMemo(() => {
    const words = plain(wanted).split(/\s+/).filter(Boolean);
    const groups=terms(wanted);
    const { brand, min, max, stock, sort } = filters;
    const list = cards.filter((c) => {
      if ((category && c.category !== category) || (sub && c.subcategory !== sub) || (brand && c.brand !== brand)) return false;
      if (stock && !c.items.some(canBuy)) return false;
      const inRange = (p: number | null) => p !== null && (!min || p >= +min * 100) && (!max || p <= +max * 100);
      if ((min || max) && !c.items.some((i) => inRange(i.price))) return false;
      if (!words.length) return true;
      return matches(groups,texts.get(c)!,c.name);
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

  useEffect(()=>{if(wanted.trim().length<2||shown.length||category||filters!==NO_FILTERS)return;
    const t=setTimeout(()=>track(shop.id,"miss",wanted),1400);return()=>clearTimeout(t)},[wanted,shown,category,filters,shop.id]);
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
  const featured = (shop.offers?.best ?? []).flatMap((id) => {
    const card = cards.find((entry) => entry.id === id && entry.items.some(canBuy));
    return card ? [card] : [];
  }).slice(0, 4);
  const heroProducts = coverProducts(cards, shop.banner?.products);
  if (params.has("account")) {
    const target = `/store/${shop.id}`;
    return <Navigate replace to={params.get("account") === "error" ? target + "/account?google=error" : target} />;
  }

  return (
    <div className="store">
      <header>
        <div className="bar">
          <img className="logo" src="/mark.png" alt="" /><b className="name">{shop.name}</b>
          <span className="spacer" />
          <div className="store-shortcuts">
            {account?.to === ADMIN.to
              ? <Link to={account.to} aria-label={account.label} title={account.label}><UserRound size={22} /></Link>
              : <Link to={`/store/${shop.id}/account`} aria-label="حسابي" title="حسابي"><UserRound size={22} /></Link>}
            <button type="button" aria-label="تتبع طلبك" title="تتبع طلبك" onClick={() => setShowTracker(true)}><Package size={22} /></button>
            <button type="button" aria-label={`المفضلة، ${fav.length} منتج`} title="المفضلة" onClick={() => show("المفضلة")}><Heart size={22} /></button>
            <button className="basket" aria-label={`السلة، ${pieces} قطعة`} title="السلة" onClick={() => setShowBasket(true)}>
              <ShoppingCart size={22} /><span className="count" aria-hidden="true">{pieces}</span>
            </button>
          </div>
        </div>
        <label className="search"><Search size={20} /><input type="search" placeholder="ابحث عن منتج" value={q} onChange={(e) => search(e.target.value)} /></label>
        {categories.length > 1 && chips(categories, category, choose)}
        {subs.length > 1 && chips(subs, sub, (s) => { go({ s, page: "" }); window.scrollTo(0, 0); })}
      </header>
      <main>
        {savedOrders.length > 0 && (
          <button type="button" className="track-active-pill" onClick={() => setShowTracker(true)}>
            <span className="track-live-dot" aria-hidden="true" />
            <Truck size={18} />
            <span>تابع حالة طلبك <b>#{savedOrders[0].id}</b></span>
          </button>
        )}
        <Library fav={fav.length} recent={recent.length} compare={compare.length} show={show}/>
        {panel==="المقارنة"?<Comparison key={compare.join()} list={from(compare)} shop={shop} open={c=>{show("");setOpen(c)}} onClose={()=>show("")} remove={id=>versus(compare.filter(x=>x!==id))}/>:panel&&<Modal title={panel} onClose={()=>show("")} wide>{library.length?<Strip title="" list={library} shop={shop} open={c=>{show("");setOpen(c)}}/>:<p>{panel==="المفضلة"?"اضغط القلب داخل المنتج لحفظه هنا.":"المنتجات التي تفتحها تظهر هنا."}</p>}</Modal>}
        {browsing && <Banner cards={cards} shop={shop} open={setOpen} choose={choose} intro={<div className="store-hero">
          <div className="hero-copy">
            <h1>كل التكنولوجيا اللي بدك إياها، بمكان واحد</h1>
            <a className="hero-action" href="#store-catalog">تصفّح الأقسام</a>
          </div>
          <BannerProducts cards={heroProducts} open={setOpen} />
        </div>} />}
        {browsing && (
          <div className="store-benefits">
            <span><Banknote size={20} /> الدفع نقداً عند الاستلام</span>
            <button type="button" className="benefit-btn" onClick={() => setShowTracker(true)}><Package size={20} /> تتبع طلبك</button>
            {shop.areas.length > 0 && <a href="#delivery"><Truck size={20} /> مناطق التوصيل والأسعار</a>}
            {shop.whatsapp && <a href={`https://wa.me/${shop.whatsapp.replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer"><MessageCircle size={20} /> اسألنا بالواتساب</a>}
          </div>
        )}
        {browsing && <Brands cards={cards} choose={search} />}
        {browsing && featured.length > 0 && <section className="best-sellers">
          <h2>الأكثر مبيعاً</h2>
          <div className="best-grid">
            {featured.map((card) => <article key={card.id}>
              <CardView card={card} currency={shop.currency} open={setOpen} />
              <button className="primary" onClick={() => {
                const item = card.items[0];
                if (card.items.length !== 1 || !item || !canBuy(item)) {
                  setOpen(card);
                  return;
                }
                flyToBasket();
                track(shop.id, "add", card.id);
                basket.add(item.id, 1);
                toast("✅ انضاف للسلة");
              }}><ShoppingCart size={18} /> {card.items.length === 1 ? "أضف للسلة" : "اختر الخيارات"}</button>
            </article>)}
          </div>
        </section>}
        {browsing&&<Promotions shop={shop} cards={cards} open={setOpen}/>}
        <details className="filters" id="store-catalog">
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
      <footer className="store-footer">
        <div className="footer-inner">
          <div className="footer-shop">
            <strong><img src="/mark.png" width="36" height="36" alt="" />{shop.name}</strong>
            {shop.hours?.trim() && (
              <div className="footer-hours">
                <h2><Clock size={17} />أوقات دوام المحل</h2>
                <p>{shop.hours}</p>
              </div>
            )}
            {shop.contact && <a href={"https://wa.me/" + shop.contact.replace(/\D/g, "")} target="_blank" rel="noopener noreferrer">
              <MessageCircle size={18} />تواصل معنا <bdi dir="ltr">+{shop.contact.replace(/\D/g, "")}</bdi>
            </a>}
          </div>
          {shop.areas.length > 0 && <section className="footer-delivery" id="delivery">
            <h2><Truck size={21} />مناطق التوصيل والأسعار</h2>
            <dl>{shop.areas.map(a => (
              <div key={a.name}>
                <dt>{a.name}</dt>
                <dd>{a.fee ? money(a.fee, shop.currency) : "مجاناً"}</dd>
              </div>
            ))}</dl>
            {!!shop.offers?.free && <p>توصيل مجاني للطلبات من {money(shop.offers.free, shop.currency)} بعد الخصم</p>}
          </section>}
          <div className="footer-base">
            <span><Banknote size={20} />الدفع نقداً عند الاستلام</span>
            <button onClick={() => window.scrollTo({top:0,behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"})}>
              العودة للأعلى <ArrowUp size={16}/>
            </button>
          </div>
        </div>
      </footer>
      {open && (
        <ProductDialog key={open.id} card={open} code={code!} shop={shop} tools={item=><Tools card={open} code={item.id} fav={fav.includes(open.id)} compare={compare.includes(open.id)}
          toggle={()=>favorite(fav.includes(open.id)?fav.filter(x=>x!==open.id):[open.id,...fav])}
          versus={()=>{if(compare.includes(open.id)){versus(compare.filter(x=>x!==open.id));return}
           if(compare.length===2){toast("أزل أحد المنتجين من المقارنة أولاً");return}
           versus([...compare,open.id]);if(compare.length===1){go({p:""},true);show("المقارنة")}else toast("اختر منتجاً ثانياً للمقارنة")}}/>}
          extra={<><Ratings shop={shop} card={open}/><Related card={open} cards={cards} shop={shop} open={c=>go({p:(c.items.find(canBuy)??c.items[0]).id},true)} onQuickAdd={quickAdd}/></>}
          onClose={close} onAdd={(item, qty) => {
          flyToBasket();
          track(shop.id,"add",open.id);
          trackPixel("AddToCart", { id: open.id, name: open.name, value: item.price !== null ? item.price * qty : undefined, currency: shop.currency, items: qty });
          basket.add(item.id, qty);
          close();
          toast("✅ انضاف للسلة");
        }} />
      )}
      {shop.whatsapp && <WhatsappButton phone={shop.whatsapp} />}
      {showBasket && (
        <BasketDialog
          shop={shop}
          cards={cards}
          lines={lines}
          basket={basket}
          reload={reload}
          onQuickAdd={quickAdd}
          onOpenProduct={setOpen}
          onOrderPlaced={saveOrder}
          onClose={() => setShowBasket(false)}
        />
      )}
      {showTracker && (
        <OrderTrackerModal
          shop={shop}
          saved={savedOrders}
          onRemember={saveOrder}
          onClose={() => setShowTracker(false)}
        />
      )}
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
  useEffect(()=>{const t=setInterval(()=>{if(!document.hidden)void reload()},900000);return()=>clearInterval(t)},[id]);
  if (data) return <Shop key={data.shop.id} data={data} reload={reload} account={account} />;
  if (error?.status === 404 && closed) return closed;
  if (error) return <main><ErrorBox error={error.status ? error.message : "تعذّر تحميل المنتجات. تأكد من الاتصال."} /><button onClick={() => void reload()}>حاول مرة ثانية</button></main>;
  return <main><Skeleton /></main>;
}

export function StorePage() {
  const [owner, setOwner] = useState(false);
  // صاحب المتجر بيرجع لصفحته، والزائر بيفتح تسجيل الدخول
  useEffect(() => {
    if (sessionLogin || getKey()) api.get("/me").then(() => setOwner(true), () => {});
  }, []);
  return <StoreFront id={useParams().id} account={owner ? ADMIN : SIGN_IN} />;
}
