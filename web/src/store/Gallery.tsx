import { useEffect, useRef, useState } from "react";
import { Maximize2, X } from "lucide-react";
import { Picture } from "../Media";
import { canBuy, type Card, type Item } from "./catalog";
import "./gallery.css";

type ProductInfo = {
  images: string[];
  tabs: { title: string; lines: string[] }[];
  count: number;
  stars: number;
  comments: { title: string; body: string; stars: number }[];
};

export function useProductInfo(id: string) {
  const [info, setInfo] = useState<ProductInfo>();
  useEffect(() => {
    setInfo(undefined);
    if (!/^atoz-\d+$/.test(id)) return;
    const controller = new AbortController();
    const bucket = Number(id.slice(5)) % 50;
    fetch("/gallery/" + bucket + ".json", { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!controller.signal.aborted) setInfo(data?.[id]);
      })
      .catch(() => {}); // Keep the original card usable if the extra details are offline.
    return () => controller.abort();
  }, [id]);
  return info;
}

export function Gallery({ card, item, info }: { card: Card; item: Item; info?: ProductInfo }) {
  const [selected, select] = useState("");
  const start=useRef(0);
  const zoom = useRef<HTMLDialogElement>(null);
  const original = item.image || card.image;
  const photos = [...new Set([original, ...(info?.images ?? [])].filter((s): s is string => !!s))];
  const preferred = card.id === "atoz-31846" && original === info?.images[0] ? photos[1] : original;
  const current = selected || preferred || photos[0];
  return (
    <div className="gallery">
      <div className={canBuy(item) ? "photo" : "photo gone"}>
        {current ? (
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
      {photos.length > 1 && (
        <div className="photo-strip">
          {photos.map((url, i) => (
            <button key={url} aria-label={"صورة " + (i + 1)} aria-pressed={current === url} onClick={() => select(url)}>
              <img decoding="async" loading="lazy" src={url} alt="" />
            </button>
          ))}
        </div>
      )}
      <dialog className="photo-zoom" ref={zoom} onClick={() => zoom.current?.close()} aria-label={card.name}>
        <button aria-label="إغلاق الصورة">
          <X />
        </button>
        {current && <img src={current} alt={card.name} />}
      </dialog>
    </div>
  );
}

export function ProductTabs({ info }: { info: ProductInfo }) {
  const [active, setActive] = useState(0);
  const [expanded, expand] = useState(false);
  const lines = info.tabs[active]?.lines;
  return (
    <div className="product-info">
      <div className="info-switch">
        {[...info.tabs.map((t) => t.title), "تقييمات AtoZ (" + info.count + ")"].map((title, i) => (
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
      ) : (
        <>
          <p>
            {info.count ? "تقييمات AtoZ" : "لا توجد تقييمات على AtoZ حتى الآن."}
            {!!info.count && <strong dir="ltr"> ★ {info.stars} / 5</strong>}
          </p>
          {info.comments.map((r, i) => (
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
