import { useEffect, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, MessageCircle } from "lucide-react";
import { Picture } from "../Media";
import { canBuy, money, priceRange, TAGS, type Card, type Shop } from "./catalog";

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

interface Slide { key: string; image?: ReactNode; label?: string; title: string; text: string; fees?: Shop["areas"]; action: string; go: () => void }

export function BannerProducts({ cards, open }: { cards: Card[]; open: (card: Card) => void }) {
  const visible = cards.filter((card) => card.image && card.items.some(canBuy));
  const groups = new Set<string>();
  const varied = visible.filter((card) => {
    const key = card.category + ":" + card.subcategory;
    if (groups.has(key)) return false;
    groups.add(key);
    return true;
  });
  const selected = [...new Set([...varied, ...visible])].slice(0, 3);
  if (!selected.length) return null;
  return <div className="banner-products">
    {selected.map((card) => <button key={card.id} type="button" aria-label={card.name} onClick={() => open(card)}>
      <Picture url={card.image} />
    </button>)}
  </div>;
}

/** المنتجات اللي عليها شارة أول، وبعدها الأقسام والتوصيل. ما في عروض من عنا: العرض بس اللي حطه صاحب المتجر. */
export function Banner({ cards, categories, shop, open, choose, intro }: { cards: Card[]; categories: string[]; shop: Shop; open: (c: Card) => void; choose: (category: string) => void; intro: ReactNode }) {
  const [at, setAt] = useState(0);
  const [held, setHeld] = useState(false);
  const [touch, setTouch] = useState(0);
  const tagged = [...cards.filter((c) => c.tag === "sale"), ...cards.filter((c) => c.tag === "new")].filter((c) => c.items.some(canBuy)).slice(0, 6);
  const slides: Slide[] = [
    ...tagged.map((c) => {
      const price = priceRange(c);
      return {
        key: c.id, image: <BannerProducts cards={[c, ...tagged.filter((item) => item.id !== c.id && item.tag === c.tag)]} open={open} />, label: TAGS[c.tag!], title: c.name,
        text: price ? (price.more ? "من " : "") + money(price.from, shop.currency) : c.subcategory, action: "شوف المنتج", go: () => open(c),
      };
    }),
    ...categories.slice(0, 6).map((name) => {
      const inside = cards.filter((c) => c.category === name);
      return {
        key: "category-" + name, image: <BannerProducts cards={inside} open={open} />, title: name,
        text: `${inside.length} منتج`, action: "تصفّح القسم", go: () => choose(name),
      };
    }),
    ...(shop.areas.length ? [{
      key: "delivery", image: <BannerProducts cards={cards} open={open} />, title: "التوصيل لباب بيتك",
      text: "الدفع كاش عند الاستلام", fees: shop.areas, action: "ابدأ التسوق", go: () => document.querySelector(".shelf")?.scrollIntoView({ behavior: calm() ? "auto" : "smooth" }),
    }] : []),
  ];
  const count = slides.length + 1;
  const now = at % count;
  const cadence = (shop.banner?.seconds ?? 5) * 1000;
  useEffect(() => {
    if (held || count < 2 || calm()) return;
    const timer = setInterval(() => { if (!document.hidden) setAt((n) => (n + 1) % count); }, cadence);
    return () => clearInterval(timer);
  }, [held, count, at, cadence]);
  const slide = slides[now - 1];
  const move = (by: number) => setAt((now + by + count) % count);
  return (
    <section className="banner" aria-label="مختارات المتجر" onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}
      onTouchStart={(e) => setTouch(e.touches[0].clientX)}
      onTouchEnd={(e) => { const by = e.changedTouches[0].clientX - touch; if (Math.abs(by) > 45) move(by > 0 ? 1 : -1); }}>
      {slide ? <div className={slide.fees ? "slide listed" : "slide"} key={slide.key}>
        <div className="words">
          {slide.label && <span className="label">{slide.label}</span>}
          <h2>{slide.title}</h2>
          <p>{slide.text}</p>
          {slide.fees && <ul className="fees">{slide.fees.map((a) => <li key={a.name}>{a.name} <b>{money(a.fee, shop.currency)}</b></li>)}</ul>}
          <button onClick={slide.go}>{slide.action}</button>
        </div>
        {slide.image}
      </div> : intro}
      {count > 1 && (
        <div className="turns">
          <button aria-label="السابق" onClick={() => move(-1)}><ChevronRight size={20} /></button>
          <button className="dot" aria-label="واجهة المتجر" aria-current={now === 0} onClick={() => setAt(0)} />
          {slides.map((s, i) => <button key={s.key} className="dot" aria-label={s.title} aria-current={i + 1 === now} onClick={() => setAt(i + 1)} />)}
          <button aria-label="التالي" onClick={() => move(1)}><ChevronLeft size={20} /></button>
        </div>
      )}
    </section>
  );
}

/** ماركات منعرفها بأسماء منتجات A to Z، لأن موقعهم ما بيعطي الماركة لحالها */
const KNOWN = ["YESIDO", "FANTECH", "EARLDOM", "LITO", "X-SCOOT", "ONIKUMA", "Blackview", "MECHANIC", "JBL", "SING-E", "HyperX", "WUW", "ADATA", "TP-Link", "Mercusys", "DJI", "Xiaomi", "eufy", "OtterBox", "RELIFE", "SUNSHINE", "LDNIO"];

export function Brands({ cards, choose }: { cards: Card[]; choose: (brand: string) => void }) {
  const [names] = useState(() => KNOWN.filter((b) => {
    const word = new RegExp(`(^|[^a-z0-9])${b}([^a-z0-9]|$)`, "i");
    return cards.some((c) => word.test(c.name));
  }));
  if (names.length < 6) return null;
  // نسختين ورا بعض: لما تخلص الأولى بتكون الثانية مكانها، فالحركة ما بتقطع
  return (
    <div className="brands" aria-label="الماركات">
      {[false, true].map((copy) => (
        <div key={String(copy)} aria-hidden={copy}>
          {names.map((b) => <button key={b} dir="ltr" tabIndex={copy ? -1 : 0} onClick={() => choose(b)}>{b}</button>)}
        </div>
      ))}
    </div>
  );
}

export function WhatsappButton({ phone }: { phone: string }) {
  return (
    <a className="float" target="_blank" rel="noopener noreferrer" aria-label="اسألنا بالواتساب" title="اسألنا بالواتساب"
      href={`https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent("مرحبا، بدي أسأل عن منتج")}`}><MessageCircle size={28} /></a>
  );
}

/** صورة المنتج بتطير من مكانها للسلة */
export function flyToBasket() {
  const from = document.querySelector<HTMLElement>(".details .picture");
  const to = document.querySelector<HTMLElement>(".store .basket");
  if (!from || !to || calm()) return;
  const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
  const size = Math.min(a.width, a.height, 220);
  const left = a.left + (a.width - size) / 2, top = a.top + (a.height - size) / 2;
  const copy = from.cloneNode(true) as HTMLElement;
  copy.classList.add("flying");
  Object.assign(copy.style, { left: left + "px", top: top + "px", width: size + "px", height: size + "px" });
  document.body.appendChild(copy);
  const x = b.left + b.width / 2 - left - size / 2, y = b.top + b.height / 2 - top - size / 2;
  const flight = copy.animate([
    { transform: "none", opacity: 1 },
    { transform: `translate(${x * 0.5}px, ${y * 0.5 - 60}px) scale(.55) rotate(-8deg)`, opacity: 1, offset: 0.5 },
    { transform: `translate(${x}px, ${y}px) scale(.08)`, opacity: 0.4 },
  ], { duration: 750, easing: "cubic-bezier(.45,.05,.4,1)" });
  const land = () => {
    copy.remove();
    to.animate([{ transform: "scale(1)" }, { transform: "scale(1.22)" }, { transform: "scale(1)" }], { duration: 320 });
  };
  flight.onfinish = land;
  flight.oncancel = () => copy.remove();
}

/** مراقب واحد لكل الكروت، أخف من مراقب لكل كرت */
let watcher: IntersectionObserver | undefined;
export function appear(el: Element) {
  watcher ??= new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add("seen"); watcher!.unobserve(e.target); }
  }, { rootMargin: "0px 0px -5% 0px" });
  watcher.observe(el);
  return () => watcher!.unobserve(el);
}
