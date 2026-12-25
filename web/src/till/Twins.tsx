import { useState } from "react";
import { api } from "../api";
import { Picture } from "../Media";
import { ErrorBox, Modal, useMoney } from "../ui";
import { useAction } from "./shared";

type Range = [number, number] | null;
/** منتج من المحل واللي زيّه عند مورد (server/src/business/twins.js). same = null لسا بتستنى جواب، وsure = الاسم بيقول إنه نفسه. hidden = الزباين بيشوفوا الثاني */
export interface Twin {
  product_id: number; card: string; model: string; same: true | null; sure: boolean;
  mine: { id: number; name: string; image_url: string | null; specs: string; cost_price: number; sell_price: number; quantity: number; online: number; hidden: boolean; online_price: number | null };
  site: { name: string; supplier: string | null; image_url: string | null; specs: string; ids: number[]; cost: Range; sell: Range; colors: number; quantity: number; ready: boolean; online: boolean; hidden: boolean };
}
const keyOf = (t: Twin) => `${t.product_id}|${t.card}|${t.model}`;

/** السطر اللي تحت المنتج. mine = تحت منتج المحل، غير هيك تحت منتج المورد */
export function TwinLine({ twin: t, mine, onOpen }: { twin: Twin; mine: boolean; onOpen: () => void }) {
  const m = useMoney();
  return (
    <button type="button" className={`twin-line${t.same ? " agreed" : ""}`} onClick={(e) => { e.stopPropagation(); onOpen(); }}>
      <span>{t.same ? "نفس" : t.sure ? "شكله نفس" : "ممكن يكون نفس"}: <b><bdi>{mine ? t.site.name : t.mine.name}</bdi></b> {mine ? <>عند <bdi>{t.site.supplier ?? "المورد"}</bdi></> : "عندك بالمحل"}{t.same && mine && t.mine.online_price !== null && <> · بالموقع {m(t.mine.online_price)}</>}</span>
      <u>{t.same ? "شوفهم" : "قارنهم"}</u>
    </button>
  );
}

/** الاثنين جنب بعض، وبعد كل جواب بيجي اللي بعده */
export function TwinDialog({ twins, first, onChange, onClose }: { twins: Twin[]; first: Twin; onChange: () => void; onClose: () => void }) {
  const m = useMoney();
  const { busy, error, act } = useAction();
  // القائمة زي ما كانت أول ما فتح، مشان ما تتحرك وهو بيجاوب
  const [list] = useState(() => (first.same ? [first] : [first, ...twins.filter((t) => t.same === null && t !== first).sort((a, b) => Number(b.product_id === first.product_id) - Number(a.product_id === first.product_id))]));
  const [at, setAt] = useState(0);
  const t = list[at];
  const range = (r: Range) => (!r ? "مش مكتوب" : r[0] === r[1] ? m(r[0]) : `${m(r[0])} - ${m(r[1])}`);
  const next = () => (at + 1 < list.length ? setAt(at + 1) : onClose());
  const [price, setPrice] = useState(first.mine.online_price ? String(first.mine.online_price) : "");
  const savePrice = () => act(async () => { await api.post("/twins/price", { product_id: t.product_id, price: Number(price) }); onChange(); onClose(); });
  const online = t.mine.online_price ?? t.site.sell?.[0] ?? 0;
  const answer = (same: boolean | null) => act(async () => {
    await api.post("/twins", { product_id: t.product_id, card: t.card, model: t.model, same });
    onChange();
    next();
  });
  const rows: [string, string, string][] = [
    ["القوة أو السعة", t.mine.specs || "مش مكتوبة بالاسم", t.site.specs || "مش مكتوبة بالاسم"],
    ["التكلفة", t.mine.cost_price > 0 ? m(t.mine.cost_price) : "مش مكتوب", range(t.site.cost)],
    ["سعر البيع", t.mine.sell_price > 0 ? m(t.mine.sell_price) : "بدون سعر", range(t.site.sell)],
    ["الكمية", t.mine.quantity > 0 ? `عندك ${t.mine.quantity}` : "خلصان من المحل", (t.site.ready ? "متوفر عنده" : "مش متوفر عنده") + (t.site.quantity > 0 ? `، وعندك منه ${t.site.quantity}` : "")],
    ["عند الزباين", t.mine.online ? (t.mine.hidden ? "الثاني هو الظاهر" : "ظاهر") : "مخفي", t.site.online ? (t.site.hidden ? "الثاني هو الظاهر" : "ظاهر") : "مخفي"],
  ];
  if (!t.mine.specs && !t.site.specs) rows.shift();
  const side = (name: string, from: string, image: string | null, extra?: string) => (
    <div><div className="mini"><Picture url={image} name={name} /></div><small className="muted">{from}</small><b><bdi>{name}</bdi></b>{extra && <small className="muted">{extra}</small>}</div>
  );
  return (
    <Modal title={t.same ? "نفس المنتج" : "هدول نفس المنتج؟"} onClose={onClose}>
      <div key={keyOf(t)} className="twins">
        {list.length > 1 && <small className="muted">{at + 1} من {list.length}{!t.sure && " · مش متأكدين من هاد، تأكد منه منيح"}</small>}
        {list.length === 1 && !t.same && !t.sure && <small className="muted">مش متأكدين من هاد، تأكد منه منيح</small>}
        <div className="swap-pair">
          {side(t.mine.name, "عندك بالمحل", t.mine.image_url)}
          {side(t.site.name, `عند ${t.site.supplier ?? "المورد"}`, t.site.image_url, t.site.colors > 1 ? `${t.site.colors} ألوان` : undefined)}
        </div>
        <table><tbody>{rows.map(([name, a, b]) => <tr key={name}><th scope="row">{name}</th><td>{a}</td><td>{b}</td></tr>)}</tbody></table>
        <p className="muted">ما في إشي بيندمج، وسعر البيع بالمحل بضل زي ما هو. إذا نفسه، الزباين بيشوفوا واحد بس وبسعر المورد، والطلب بياخد قطعة المحل أول، وإذا خلصت بينطلب من المورد.</p>
        {t.site.sell && t.mine.cost_price > online && <p className="untold">انتبه: سعر الموقع {m(online)}، وتكلفة القطعة عندك {m(t.mine.cost_price)}.</p>}
        {t.same && t.site.sell && (
          <form className="toolbar" onSubmit={(e) => { e.preventDefault(); void savePrice(); }}>
            <label>سعر الموقع <input type="number" inputMode="decimal" min="0.01" step="0.01" required dir="ltr" value={price} onChange={(e) => setPrice(e.target.value)} style={{ width: "7rem" }} /></label>
            <button disabled={busy || !(Number(price) > 0) || Number(price) === t.mine.online_price}>احفظ السعر</button>
          </form>
        )}
        <ErrorBox error={error} />
        <div className="toolbar">
          {t.same
            ? <button disabled={busy} onClick={() => answer(null)}>شيل الجواب</button>
            : <button className="primary" disabled={busy} onClick={() => answer(true)}>نفس المنتج</button>}
          <button className="danger" disabled={busy} onClick={() => answer(false)}>مش نفسه</button>
          {!t.same && <button className="ghost" disabled={busy} onClick={next}>{at + 1 < list.length ? "بعدين، اللي بعده" : "بعدين"}</button>}
        </div>
      </div>
    </Modal>
  );
}
