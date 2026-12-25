import { useEffect, useRef, useState } from "react";
import { Maximize2, Play, X } from "lucide-react";
import { Picture } from "../Media";
import { canBuy, poster, type Card, type Item } from "./catalog";
import "./gallery.css";
import { howTo } from "./howto";

type ProductInfo = {
  images: string[];
  tabs: { title: string; lines: string[] }[];
  /** تقييمات A to Z؛ مش موجودة لمنتجات Ovi */
  count?: number;
  stars?: number;
  comments?: { title: string; body: string; stars: number }[];
  ratings?: Rating[];
};
/** تقييم من موقع ثاني، بينعرض مع اسم الموقع ورابطه */
type Rating = { source: string; stars: number; count?: number; date: string; note?: string; url: string };
type Extra = { images?: string[]; how?: string[]; ratings?: Rating[] };

const load = <T,>(file: string, signal: AbortSignal): Promise<Record<string, T> | null> =>
  fetch("/gallery/" + file + ".json", { signal }).then((r) => (r.ok ? r.json() : null)).catch(() => null);

export function useProductInfo(id: string, name = "") {
  const [info, setInfo] = useState<ProductInfo>();
  useEffect(() => {
    setInfo(undefined);
    const file = /^atoz-\d+$/.test(id) ? String(Number(id.slice(5)) % 50) : /^(ovi|logix)-\d+$/.exec(id)?.[1] ?? "";
    if (!file) return;
    const controller = new AbortController();
    // web.json = صور وشرح وتقييمات من النت. الكرت بيضل شغال لو ما وصل ولا ملف.
    Promise.all([load<ProductInfo>(file, controller.signal), load<Extra>("web", controller.signal)]).then(([own, web]) => {
      if (controller.signal.aborted) return;
      const base = own?.[id], more = web?.[id];
      const how = more?.how ?? (/^\d+$/.test(file) ? howTo(name) : null);
      if (!base && !more && !how) return;
      setInfo({
        ...base,
        images: [...(base?.images ?? []), ...(more?.images ?? [])],
        tabs: [...(base?.tabs ?? []), ...(how ? [{ title: "كيف تستعمله", lines: how }] : [])],
        ratings: more?.ratings,
      });
    });
    return () => controller.abort();
  }, [id, name]);
  return info;
}

export function Gallery({ card, item, info }: { card: Card; item: Item; info?: ProductInfo }) {
  const [selected, select] = useState("");
  const start=useRef(0);
  const zoom = useRef<HTMLDialogElement>(null);
  const original = item.image || card.image;
  const photos = [...new Set([original, ...(card.photos ?? []), ...(info?.images ?? [])].filter((s): s is string => !!s))];
  const preferred = card.id === "atoz-31846" && original === info?.images[0] ? photos[1] : original;
  const current = selected || preferred || photos[0] || card.video;
  const filmed = !!card.video && current === card.video;
  return (
    <div className="gallery">
      <div className={canBuy(item) ? "photo" : "photo gone"}>
        {filmed ? (
          <video className="hero-video" src={card.video} poster={poster(card.video!)} controls preload="none" playsInline aria-label={"فيديو " + card.name} />
        ) : current ? (
          <button onTouchStart={e=>start.current=e.touches[0].clientX} onTouchEnd={e=>{const dx=e.changedTouches[0].clientX-start.current;if(Math.abs(dx)>45){const n=(photos.indexOf(current)+(dx>0?1:-1)+photos.length)%photos.length;select(photos[n]);e.currentTarget.closest(".gallery")?.querySelectorAll(".photo-strip button")[n]?.scrollIntoView({block:"nearest",inline:"nearest"})}}} className="hero-photo" aria-label="تكبير الصورة" onClick={() => zoom.current?.showModal()}>
            <Picture name={card.name} url={current} />
            <span dir="ltr">
              <Maximize2 size={14} /> {photos.indexOf(current) + 1} / {photos.length}
            </span>
          </button>
        ) : (
          <Picture name={card.name} />
        )}
        {!canBuy(item) && <span className="stamp">غير متوفر</span>}
      </div>
      {(photos.length > 1 || (card.video && photos.length > 0)) && (
        <div className="photo-strip">
          {photos.map((url, i) => (
            <button key={url} aria-label={"صورة " + (i + 1)} aria-pressed={current === url} onClick={() => select(url)}>
              <img decoding="async" loading="lazy" src={url} alt="" />
            </button>
          ))}
          {card.video && (
            <button className="film" aria-label="فيديو المنتج" aria-pressed={filmed} onClick={() => select(card.video!)}>
              <img decoding="async" loading="lazy" src={poster(card.video)} alt="" />
              <Play size={20} fill="currentColor" />
            </button>
          )}
        </div>
      )}
      <dialog className="photo-zoom" ref={zoom} onClick={() => zoom.current?.close()} aria-label={card.name}>
        <button aria-label="إغلاق الصورة">
          <X />
        </button>
        {current && !filmed && <img src={current} alt={card.name} />}
      </dialog>
    </div>
  );
}

function WebRatings({ ratings }: { ratings: Rating[] }) {
  return (
    <div className="web-ratings">
      <b>تقييمه على مواقع ثانية</b>
      {ratings.map((r) => (
        <a key={r.url} href={r.url} target="_blank" rel="noopener noreferrer">
          <strong dir="ltr">★ {r.stars} / 5</strong> على <bdi>{r.source}</bdi>
          {r.count ? ` من ${r.count.toLocaleString("en-US")} تقييم` : ""}
          {r.note && <small>{r.note}</small>}
          <small className="muted">
            كما كان في <bdi>{r.date.split("-").reverse().join("/")}</bdi>
          </small>
        </a>
      ))}
    </div>
  );
}

export function ProductTabs({ info }: { info: ProductInfo }) {
  const [active, setActive] = useState(0);
  const [expanded, expand] = useState(false);
  const lines = info.tabs[active]?.lines;
  const titles = [...info.tabs.map((t) => t.title), ...(info.count === undefined ? [] : ["تقييمات AtoZ (" + info.count + ")"])];
  return (
    <div className="product-info">
      {info.ratings && <WebRatings ratings={info.ratings} />}
      <div className="info-switch">
        {titles.map((title, i) => (
          <button
            key={i}
            aria-pressed={active === i}
            onClick={() => {
              setActive(i);
              expand(false);
            }}
          >
            {title}
          </button>
        ))}
      </div>
      {lines ? (
        <>
          {lines.slice(0, expanded ? undefined : 5).map((line, i) => {
            const cut = line.indexOf(":");
            return (
              <div key={i} className="info-row">
                {cut > 0 && cut < 45 && cut < line.length - 1 ? (
                  <>
                    <b>{line.slice(0, cut)}</b>
                    <span dir="auto">
                      {line
                        .slice(cut + 1)
                        .trim()
                        .replace(/\.$/, "")}
                    </span>
                  </>
                ) : (
                  line
                )}
              </div>
            );
          })}
          {lines.length > 5 && (
            <button className="info-more" aria-expanded={expanded} onClick={() => expand(!expanded)}>
              {expanded ? "عرض أقل" : "عرض الكل (" + lines.length + ")"}
            </button>
          )}
        </>
      ) : info.count === undefined ? null : (
        <>
          <p>
            {info.count ? "تقييمات AtoZ" : "لا توجد تقييمات على AtoZ حتى الآن."}
            {!!info.count && <strong dir="ltr"> ★ {info.stars} / 5</strong>}
          </p>
          {info.comments?.map((r, i) => (
            <div key={i} className="review">
              <strong dir="ltr">★ {r.stars} / 5</strong> <bdi>{r.title}</bdi>
              {r.body && r.body !== r.title && <div dir="auto">{r.body}</div>}
            </div>
          ))}
        </>
      )}
    </div>
  );
}
