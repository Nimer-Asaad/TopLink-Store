import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { ErrorBox, Skeleton, toast, useLoad, useMoney } from "../ui";
import { useAction } from "./shared";
import { SwapDialog, swapProduct, type Lookalike } from "./Swap";
import type { MoveItem } from "./types";

const NONE = "بدون تصنيف";

/** منتجات البرنامج القديم: صاحب المحل بيعلّم شو يدخل. بتنزل مخفية عن الأونلاين. */
export default function Move() {
  const m = useMoney();
  const { data, error, reload } = useLoad(() => api.get<MoveItem[]>("/pos/move"));
  const [state, setState] = useState<MoveItem["state"]>("waiting");
  const [category, setCategory] = useState("");
  const [q, setQ] = useState("");
  const [off, setOff] = useState<Set<number>>(new Set());
  /** نفس المنتج الموجود؟ المطابق تماماً نعم، والشبيه لأ لحد ما ينعلّم */
  const [merge, setMerge] = useState<Record<number, boolean>>({});
  const [swap, setSwap] = useState<MoveItem | null>(null);
  const { busy, error: failed, act } = useAction();
  const mine = useMemo(() => (data ?? []).filter((p) => p.state === state), [data, state]);
  const categories = [...new Set(mine.map((p) => p.category ?? NONE))];
  const shown = mine.filter((p) => (!category || (p.category ?? NONE) === category) && p.name.toLowerCase().includes(q.trim().toLowerCase()));
  const picked = shown.filter((p) => !off.has(p.id));
  const joins = (p: MoveItem) => !!p.like && (merge[p.id] ?? p.like.same);
  const flip = (id: number) => setOff((s) => { const next = new Set(s); if (!next.delete(id)) next.add(id); return next; });
  const send = (body: object, message: string) => act(async () => { await api.post("/pos/move", body); toast(message); reload(); });
  const swapInto = async (p: MoveItem, into: Lookalike) => {
    if (p.state === "added") await swapProduct(p.product_id!, into);
    else await api.post("/pos/move", { add: [{ id: p.id, product_id: into.id }] });
    setSwap(null); toast(`صار "${into.name}"`); reload();
  };
  const count = (s: MoveItem["state"]) => data?.filter((p) => p.state === s).length ?? 0;
  return (
    <>
      <div className="toolbar"><h1>منتجات البرنامج القديم</h1><span className="spacer" /><input placeholder="ابحث" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <p className="muted">شيل الصح عن اللي ما بدك ياه، وبعدها اكبس "ضيف". إذا المنتج نفسه موجود من A to Z أو Ovi أو Logix، اكبس "بدّله" واختاره، وبيضل واحد عليه كميتك. كله بينزل بالمحل بس ومخفي عن الأونلاين، وبتختار من شاشة المنتجات شو ينعرض. الكميات والصور بتعدّلها بعد ما تضيف من <Link to="/shop/count">الجرد والصور</Link>.</p>
      <div className="chips">{([["waiting", "بيستنوا"], ["added", "انضافوا"], ["skipped", "ما بدي ياهم"]] as const).map(([k, label]) => <button key={k} className={k === state ? "primary" : ""} onClick={() => { setState(k); setCategory(""); }}>{label} ({count(k)})</button>)}</div>
      {categories.length > 1 && <div className="chips"><button className={category ? "" : "primary"} onClick={() => setCategory("")}>كل التصنيفات</button>{categories.map((c) => <button key={c} className={c === category ? "primary" : ""} onClick={() => setCategory(c)}>{c}</button>)}</div>}
      <ErrorBox error={error ?? failed} />
      {!data && !error && <Skeleton />}
      {data && !shown.length && <p className="muted">ما في منتجات هون.</p>}
      {state === "waiting" && shown.length > 0 && <div className="toolbar move-bar">
        <button className="primary" disabled={busy || !picked.length} onClick={() => send({ add: picked.map((p) => ({ id: p.id, product_id: joins(p) ? p.like!.id : null })) }, `انضاف ${picked.length} منتج`)}>ضيف {picked.length} منتج</button>
        <button disabled={busy || picked.length === shown.length} onClick={() => send({ skip: shown.filter((p) => off.has(p.id)).map((p) => p.id) }, "انشالوا من القائمة")}>ما بدي الباقي ({shown.length - picked.length})</button>
        <button onClick={() => setOff((s) => new Set(picked.length ? [...s, ...shown.map((p) => p.id)] : [...s].filter((id) => !shown.some((p) => p.id === id))))}>{picked.length ? "شيل الصح عن الكل" : "علّم الكل"}</button>
      </div>}
      {shown.length > 0 && <div className="table-wrap"><table>
        <thead><tr>{state === "waiting" && <th></th>}<th>المنتج</th><th>التصنيف</th><th>الكمية</th><th>التكلفة</th><th>البيع</th><th></th></tr></thead>
        <tbody>{shown.map((p) => (
          <tr key={p.id} className={state === "waiting" && off.has(p.id) ? "off" : ""}>
            {state === "waiting" && <td><input type="checkbox" aria-label={`ضيف ${p.name}`} checked={!off.has(p.id)} onChange={() => flip(p.id)} /></td>}
            <td className="long">{p.name}{p.supplier && <small className="muted from">من: {p.supplier}</small>}
              {p.like && <label className="check like"><input type="checkbox" checked={joins(p)} onChange={(e) => setMerge({ ...merge, [p.id]: e.target.checked })} /> هو نفسه "{p.like.name}" ({p.like.site_price === null ? m(p.like.sell_price) : `بالموقع هسا ${m(p.like.site_price)}`})، زيد الكمية عليه{p.like.site_price !== null && p.price > 0 && " وبيضل سعرك"}</label>}</td>
            <td>{p.category ?? NONE}</td><td>{p.quantity}</td><td>{m(p.cost)}</td><td>{m(p.price)}</td>
            <td>{(state === "waiting" || (state === "added" && !!p.own)) && <button disabled={busy} onClick={() => setSwap(p)}>بدّله</button>}{state === "skipped" && <button disabled={busy} onClick={() => send({ restore: [p.id] }, "رجع للقائمة")}>رجّعه</button>}</td>
          </tr>
        ))}</tbody>
      </table></div>}
      {swap && <SwapDialog product={{ name: swap.name, price: swap.price, quantity: swap.quantity, id: swap.product_id ?? undefined }} onClose={() => setSwap(null)} onSwap={(into) => swapInto(swap, into)} />}
    </>
  );
}
