import { useEffect, useState } from "react";
import { Heart, Scale, Share2, History } from "lucide-react";
import { Picture } from "../Media";
import { Modal } from "../ui";
import { call, plain, money, priceRange, canBuy, type Card, type Shop } from "./catalog";
import { useProductInfo } from "./Gallery";
import "./discovery.css";

export function track(id: number, kind: string, label: string) {
  void call("extra/" + id + "/track", { kind, label }).catch(() => {});
}
export function useIds(key: string) {
  const [ids, set] = useState<string[]>(() => {
    try {
      const a = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(a) ? a : [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(ids));
    } catch {}
  }, [ids, key]);
  return [ids, set] as const;
}
const aliases = [
  "ايفون iphone",
  "سامسونج samsung",
  "شاومي xiaomi",
  "ايربودز airpods",
  "شاحن charger شواحن",
  "باوربانك بوربانك powerbank",
  "سماعات سماعه headphones earbuds",
  "كفر غطاء case",
  "كابل كيبل cable",
  "ماوس فاره mouse",
  "كيبورد keyboard",
  "لابتوب laptop",
  "ليتو lito",
  "يسيدو yesido",
  "هواوي huawei",
  "بلوتوث bluetooth",
];
export function terms(q: string) {
  return plain(q)
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632))
    .replace(/(?:باور|بور) +بانك|power +bank/g, "powerbank")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => aliases.find((a) => a.split(" ").includes(w))?.split(" ") || [w]);
}
function closeWord(a: string, b: string) {
  if (a.length < 4 || /\d/.test(a) || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length)
    return (
      a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
    );
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}
export const matches = (groups: string[][], text: string, name: string) =>
  groups.every(
    (group) =>
      group.some((w) => text.includes(w)) ||
      plain(name)
        .split(/\s+/)
        .some((b) => closeWord(group[0], b)),
  );
type StripProps = { list: Card[]; shop: Shop; open: (c: Card) => void; title: string };
export function Strip({ list, shop, open, title }: StripProps) {
  return list.length ? (
    <section className="discovery">
      <h3>{title}</h3>
      <div className="rail">
        {list.map((c) => {
          const range = priceRange(c);
          return (
            <button key={c.id} onClick={() => open(c)}>
              <Picture url={c.image} name={c.name} />
              <span>{c.name}</span>
              <b>{range ? money(range.from, shop.currency) : "غير متوفر"}</b>
            </button>
          );
        })}
      </div>
    </section>
  ) : null;
}
const PAIRS: [RegExp, RegExp][] = [
  [/كفر|غطاء|جراب|\bcase\b/i, /لزق|حماية شاشة|زجاج|glass|screen|حماية كاميرا/i],
  [/لزق|حماية شاشة|زجاج|glass|screen/i, /كفر|غطاء|جراب|\bcase\b/i],
  [/شاحن|شواحن|charger|بوربانك|باوربانك|power\s?bank/i, /كيبل|كابل|cable/i],
  [/كيبل|كابل|cable/i, /شاحن|شواحن|charger|بوربانك|باوربانك|power\s?bank/i],
  [/سماعة|سماعات|ايربودز|airpods|earbuds|headphone/i, /شاحن|بوربانك|باوربانك|كفر|كيبل/i],
  [/هاتف|ايفون|آيفون|سامسونج|شاومي|موبايل|iphone|samsung|xiaomi/i, /كفر|لزق|حماية شاشة|شاحن|سماعة/i],
  [/مايك|mic|كاميرا|جيمبل|gimbal/i, /ستاند|ترايبود|كيبل|ذاكرة|ميموري|mic|مايك/i],
  [/ماوس|كيبورد|لابتوب|mouse|keyboard|laptop/i, /ماوس|كيبورد|ستاند|باد|كيبل/i],
  [/راوتر|سويتش|router/i, /كيبل شبك|كيبل انترنت|cat6|network/i],
];

const cardText = (c: Card) => plain(`${c.name} ${c.category} ${c.subcategory}`);

export function complementaryCards(targets: Card[], cards: Card[], shop: Shop, excludeIds: Set<string>, limit = 6): Card[] {
  const pool = cards.filter((c) => !excludeIds.has(c.id) && c.image && c.items.some(canBuy));
  const picked: Card[] = [];
  const seen = new Set<string>();
  const add = (list: Card[]) => {
    for (const c of list) {
      if (picked.length >= limit) break;
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      picked.push(c);
    }
  };
  // 1. قواعد العرض المزدوج من إعدادات المتجر (إن وجدت)
  const { pairA, pairB } = shop.offers ?? {};
  if (pairA && pairB) {
    const cats = new Set(targets.map((t) => t.category));
    if (cats.has(pairA)) add(pool.filter((c) => c.category === pairB));
    if (cats.has(pairB)) add(pool.filter((c) => c.category === pairA));
  }
  // 2. القواعد الذكية للمنتجات المكملة (كفر + لزقة، شاحن + كيبل، إلخ)
  for (const target of targets) {
    const text = cardText(target);
    const head = plain(target.name).split(" ")[0];
    for (const [when, want] of PAIRS) {
      if (when.test(text)) {
        add(pool.filter((c) => want.test(cardText(c)) && !plain(c.name).startsWith(head)));
      }
    }
  }
  return picked.slice(0, limit);
}

export function Related({
  card,
  cards,
  shop,
  open,
  onQuickAdd,
}: {
  card: Card;
  cards: Card[];
  shop: Shop;
  open: StripProps["open"];
  onQuickAdd?: (c: Card) => void;
}) {
  const pool = cards.filter((c) => c.id !== card.id && c.items.some(canBuy));
  const head = plain(card.name).split(" ")[0];
  const score = (c: Card) =>
    Number(c.subcategory === card.subcategory) * 2 +
    Number(plain(c.name).split(" ")[0] === head) * 4 +
    Number(!!card.brand && c.brand === card.brand);
  const similar = pool
    .filter((c) => score(c) >= 2)
    .sort((a, b) => score(b) - score(a))
    .slice(0, 6);
  const exclude = new Set([card.id, ...similar.map((c) => c.id)]);
  const extra = complementaryCards([card], cards, shop, exclude, 6);
  return (
    <>
      {extra.length > 0 && (
        <section className="discovery fbt-section">
          <h3>يُشترى معه عادةً</h3>
          <div className="rail fbt-rail">
            {extra.map((c) => {
              const range = priceRange(c);
              return (
                <article key={c.id} className="fbt-card">
                  <button type="button" className="fbt-open" onClick={() => open(c)}>
                    <Picture url={c.image} name={c.name} />
                    <span>{c.name}</span>
                    <b>{range ? money(range.from, shop.currency) : "غير متوفر"}</b>
                  </button>
                  {onQuickAdd && (
                    <button type="button" className="fbt-add" onClick={() => onQuickAdd(c)}>
                      + أضف للسلة
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}
      <Strip title="منتجات مشابهة" list={similar} shop={shop} open={open} />
    </>
  );
}
export function Tools({
  card,
  fav,
  compare,
  toggle,
  versus,
  code,
}: {
  card: Card;
  fav: boolean;
  compare: boolean;
  toggle: () => void;
  versus: () => void;
  code: string;
}) {
  const share = location.origin + location.pathname + "?p=" + encodeURIComponent(code);
  return (
    <div className="discovery-tools">
      <button aria-pressed={fav} onClick={toggle}>
        <Heart size={16} fill={fav ? "currentColor" : "none"} />
        المفضلة
      </button>
      <button aria-pressed={compare} onClick={versus}>
        <Scale size={16} />
        {compare ? "للمقارنة" : "قارن"}
      </button>
      <a href={"https://wa.me/?text=" + encodeURIComponent(card.name + "\n" + share)} target="_blank" rel="noreferrer">
        <Share2 size={16} />
        مشاركة
      </a>
    </div>
  );
}
type InstallEvent = Event & { prompt: () => Promise<void> };
let pendingInstall: InstallEvent | undefined;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  pendingInstall = e as InstallEvent;
  window.dispatchEvent(new Event("toplink-install"));
});
window.addEventListener("appinstalled", () => {
  pendingInstall = undefined;
  window.dispatchEvent(new Event("toplink-install"));
});
function Install() {
  const [ready, setReady] = useState(!!pendingInstall);
  useEffect(() => {
    const update = () => setReady(!!pendingInstall);
    update();
    window.addEventListener("toplink-install", update);
    return () => window.removeEventListener("toplink-install", update);
  }, []);
  return ready ? (
    <button
      onClick={() => {
        const prompt = pendingInstall;
        pendingInstall = undefined;
        setReady(false);
        void prompt?.prompt();
      }}
    >
      تثبيت المتجر
    </button>
  ) : null;
}
export function Library({
  fav,
  recent,
  compare,
  show,
}: {
  fav: number;
  recent: number;
  compare: number;
  show: (s: string) => void;
}) {
  return (
    <div className="discovery-tools library">
      <button onClick={() => show("المفضلة")}>
        <Heart size={16} />
        المفضلة ({fav})
      </button>
      <button onClick={() => show("شاهدت مؤخراً")}>
        <History size={16} />
        شاهدت مؤخراً ({recent})
      </button>
      <button onClick={() => show("المقارنة")}>
        <Scale size={16} />
        المقارنة ({compare}/2)
      </button>
      <Install />
    </div>
  );
}
export function Comparison({
  list,
  shop,
  open,
  onClose,
  remove,
}: Omit<StripProps, "title"> & { onClose: () => void; remove: (id: string) => void }) {
  const a = useProductInfo(list[0]?.id || ""),
    b = useProductInfo(list[1]?.id || "");
  const specs = [a, b].map(
    (p) =>
      new Map(
        p?.tabs[0]?.lines.filter((l) => l.includes(":")).map((l) => [l.split(":")[0], l.slice(l.indexOf(":") + 1)]),
      ),
  );
  return (
    <Modal title="مقارنة المنتجات" onClose={onClose} wide>
      {list.length < 2 && <p>افتح منتجين واضغط «قارن» على كل واحد.</p>}
      <div className="versus">
        {list.map((c) => (
          <div key={c.id}>
            <button onClick={() => open(c)}>
              <Picture url={c.image} />
              {c.name}
            </button>
            <p>{priceRange(c) ? money(priceRange(c)!.from, shop.currency) : "غير متوفر"}</p>
            <button onClick={() => remove(c.id)}>إزالة</button>
          </div>
        ))}
      </div>
      {list.length === 2 &&
        [...new Set(specs.flatMap((s) => [...s.keys()]))].map((k) => (
          <div className="compare-row" key={k}>
            <b>{k}</b>
            <div className="versus">
              {specs.map((s, i) => (
                <span key={i}>{s.get(k) || "—"}</span>
              ))}
            </div>
          </div>
        ))}
    </Modal>
  );
}
export function Ratings({ shop, card }: { shop: Shop; card: Card }) {
  const [rows, set] = useState<{ stars: number; body: string }[]>([]),
    [msg, say] = useState("");
  let key: string | null = null;
  try {
    key = localStorage.getItem("receipt:" + shop.id + ":" + card.id);
  } catch {}
  const load = () =>
    call<typeof rows>("extra/" + shop.id + "/reviews", { card: card.id })
      .then(set)
      .catch(() => {});
  useEffect(() => {
    void load();
  }, [card.id, shop.id]);
  return (
    <details className="local-reviews">
      <summary>تقييمات مشتري TopLink ({rows.length})</summary>
      {!rows.length && <p>لا توجد تقييمات بعد.</p>}
      {rows.map((r, i) => (
        <p key={i}>
          <b>★ {r.stars}/5 · شراء موثّق</b> {r.body}
        </p>
      ))}
      {key ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            try {
              await call("extra/" + shop.id + "/review", {
                key,
                card: card.id,
                stars: Number(data.get("stars")),
                body: data.get("body"),
              });
              say("شكراً لتقييمك. رح يظهر بعد الموافقة عليه.");
              void load();
            } catch (e) {
              say((e as Error).message);
            }
          }}
        >
          <select name="stars" aria-label="التقييم">
            {[5, 4, 3, 2, 1].map((n) => (
              <option key={n} value={n}>
                {n} ★
              </option>
            ))}
          </select>
          <input name="body" maxLength={450} placeholder="رأيك بالمنتج" />
          <button>حفظ التقييم</button>
          <p>{msg}</p>
        </form>
      ) : (
        <p>يمكنك التقييم من جهاز الطلب بعد الاستلام.</p>
      )}
    </details>
  );
}
export function Promotions({ shop, cards, open }: { shop: Shop; cards: Card[]; open: StripProps["open"] }) {
  const o = shop.offers;
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    if (!o?.sale || o.expires <= Date.now()) return;
    const t = setInterval(() => {
      tick(Date.now());
      if (Date.now() >= o.expires) clearInterval(t);
    }, 1000);
    return () => clearInterval(t);
  }, [o]);
  if (!o) return null;
  const remaining = Math.max(0, Math.floor((o.expires - now) / 1000));
  const timer = [Math.floor(remaining / 3600), Math.floor(remaining / 60) % 60, remaining % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
  return (
    <>
      {!!o.sale && !!remaining && (
        <Strip
          title={"خصم حتى " + o.sale + "% · ينتهي خلال " + timer}
          list={cards.filter((c) => (!o.category || o.category === c.category) && c.items.some(canBuy)).slice(0, 8)}
          shop={shop}
          open={open}
        />
      )}
      {!!o.bundle && (
        <Strip
          title={"باقة بخصم حتى " + o.bundle + "% عند إضافة المنتجين للسلة"}
          list={cards.filter((c) => [o.pairA, o.pairB].includes(c.id))}
          shop={shop}
          open={open}
        />
      )}
    </>
  );
}
