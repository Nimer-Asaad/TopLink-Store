import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { Picture } from "../Media";
import type { Product } from "../types";
import { ErrorBox, Field, Skeleton, toast, useForm, useLoad, useMoney } from "../ui";
import { Offers } from "./Offers";
import { useAction } from "./shared";
import type { Wanted, WantedPage } from "./types";
import { wantedChanged } from "./useWanted";

const day = (stamp: string) => `\u2066${stamp.slice(0, 10).split("-").reverse().join("/")}\u2069`;

/** شو ناقص المحل ولازم ينشرى. اللي خلص بيدخل لحاله. */
export default function WantedScreen() {
  const { data, error, reload } = useLoad(() => api.get<WantedPage>("/pos/wanted"));
  const { busy, error: failed, act } = useAction();
  const save = (work: () => Promise<unknown>) => act(async () => { await work(); reload(); wantedChanged(); });
  const wanted = data?.items.filter((w) => w.status === "wanted") ?? [], ordered = data?.items.filter((w) => w.status === "ordered") ?? [];
  const row = (w: Wanted) => <Row key={w.id} w={w} busy={busy} save={save} />;
  return (
    <>
      <div className="toolbar"><h1>النواقص</h1><span className="spacer" /><Link to="/shop/purchases">سجّل فاتورة شراء ←</Link></div>
      <p className="muted">المنتج اللي بيخلص من المحل بيدخل هون لحاله، ولما تدخل منه بضاعة بيطلع لحاله. اللي ما بدك ترجّعه اكبس "ما بلزم".</p>
      <Add onAdd={(body, done) => save(async () => { await api.post("/pos/wanted", body); toast("انضاف للنواقص"); done(); })} busy={busy} />
      <ErrorBox error={error ?? failed} />
      {!data && !error && <Skeleton />}
      {data && !data.items.length && <p className="muted">ما في نواقص.</p>}
      {!!wanted.length && <><h3>لازم نشتريهم ({wanted.length})</h3><div className="op-list">{wanted.map(row)}</div></>}
      {!!ordered.length && <><h3>انطلبوا، بنستنى يوصلوا ({ordered.length})</h3><div className="op-list">{ordered.map(row)}</div></>}
      {!!data?.empty.length && <Empty rows={data.empty} busy={busy} save={save} />}
    </>
  );
}

function Row({ w, busy, save }: { w: Wanted; busy: boolean; save: (work: () => Promise<unknown>) => void }) {
  const m = useMoney();
  const [prices, setPrices] = useState(false);
  const change = (body: object) => save(() => api.post("/pos/wanted", { id: w.id, ...body }));
  return (
    <div className={`card need-row ${w.status}`}>
      {w.image_url && <div className="mini"><Picture name={w.name} url={w.image_url} /></div>}
      <div className="need-name">
        <b>{w.name}</b>
        {w.note && <span>{w.note}</span>}
        <small className="muted">{w.auto ? `خلص ${day(w.created_at)}` : `ضفته ${day(w.created_at)}`}{w.left !== null && w.left > 0 && ` · ضايل ${w.left}`}
          {w.best && <> · أرخص سعر <b>{m(w.best.cost)}</b> عند {w.best.supplier}{w.best.bought && ` (اشتريته ${day(w.best.bought)})`}</>}</small>
        <button type="button" className="ghost need-prices" aria-expanded={prices} onClick={() => setPrices(!prices)}>{prices ? "إخفاء الأسعار" : "أسعار الموردين"}</button>
      </div>
      <label>بدنا <input key={w.quantity} className="need-qty" type="number" min="1" step="1" aria-label={`كم بدنا من ${w.name}`} defaultValue={w.quantity} disabled={busy}
        onBlur={(e) => { const n = Number(e.target.value); if (n === w.quantity) return; if (n > 0) change({ quantity: n }); else e.target.value = String(w.quantity); }} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} /></label>
      <div className="need-acts">
        <button className={w.status === "wanted" ? "primary" : ""} disabled={busy} onClick={() => change({ status: w.status === "ordered" ? "wanted" : "ordered" })}>{w.status === "ordered" ? "لسا ما انطلب" : "طلبته"}</button>
        <button disabled={busy} onClick={() => save(() => api.del("/pos/wanted/" + w.id))}>{w.product_id ? "ما بلزم" : "شيله"}</button>
      </div>
      {prices && <Offers productId={w.product_id ?? undefined} name={w.name} cost={0} empty />}
    </div>
  );
}

/** اسم جديد، أو منتج من عنا بنختاره من الاقتراحات */
function Add({ onAdd, busy }: { onAdd: (body: object, done: () => void) => void; busy: boolean }) {
  const { data: products } = useLoad(() => api.get<Product[]>("/products?limit=-1"));
  const { v, setV, bind, reset } = useForm({ name: "", quantity: "1", note: "" });
  const [picked, setPicked] = useState<Product | null>(null);
  const words = v.name.trim().toLowerCase().split(/\s+/).filter(Boolean);
  // بضاعة المحل نفسه أول
  const found = !picked && words.length ? (products ?? []).filter((p) => p.scan_code === v.name.trim() || words.every((w) => p.name.toLowerCase().includes(w)))
    .sort((a, b) => Number(a.supplied !== null) - Number(b.supplied !== null) || b.quantity - a.quantity).slice(0, 6) : [];
  return (
    <form className="card form need-add" onSubmit={(e) => { e.preventDefault(); onAdd({ ...v, product_id: picked?.id }, () => { reset(); setPicked(null); }); }}>
      <Field label="شو ناقص؟"><input required autoComplete="off" placeholder="منتج من عنا، أو أي إشي جديد" value={v.name} onChange={(e) => { setPicked(null); setV({ ...v, name: e.target.value }); }} /></Field>
      <Field label="الكمية"><input required type="number" min="1" step="1" {...bind("quantity")} /></Field>
      <Field label="ملاحظة (مش لازم)"><input placeholder="اللون، المورد، أو اسم الزبون" {...bind("note")} /></Field>
      <div className="actions"><button className="primary" disabled={busy}>ضيف</button></div>
      {found.length > 0 && <div className="suggest">{found.map((p) => (
        <button type="button" key={p.id} onClick={() => { setPicked(p); setV({ ...v, name: p.name }); }}>{p.name} <small className="muted">{p.quantity > 0 ? `عنا ${p.quantity}` : "مش عنا هسا"}</small></button>
      ))}</div>}
    </form>
  );
}

/** بضاعة المحل اللي كانت صفر من البرنامج القديم: ما بتدخل لحالها */
function Empty({ rows, busy, save }: { rows: WantedPage["empty"]; busy: boolean; save: (work: () => Promise<unknown>) => void }) {
  const [q, setQ] = useState("");
  const found = rows.filter((p) => q.trim().toLowerCase().split(/\s+/).every((w) => `${p.name} ${p.category ?? ""}`.toLowerCase().includes(w)));
  const skip = (ids: number[]) => save(() => api.post("/pos/wanted/skip", { ids }));
  return (
    <details className="need-empty">
      <summary>خلصانين من زمان، من البرنامج القديم ({rows.length})</summary>
      <div className="toolbar"><p className="muted">ضيف منهم اللي بدك ترجّعه.</p><span className="spacer" /><input placeholder="ابحث" value={q} onChange={(e) => setQ(e.target.value)} />
        <button disabled={busy || !found.length} onClick={() => confirm(`${found.length} منتج ما بلزموا؟ بينشالوا من هون بس، والمنتجات بتضل.`) && skip(found.map((p) => p.id))}>كلهم ما بلزموا ({found.length})</button></div>
      <div className="table-wrap"><table><tbody>{found.slice(0, 200).map((p) => (
        <tr key={p.id}><td>{p.name} <small className="muted">{p.category}</small></td>
          <td className="acts"><button disabled={busy} onClick={() => save(async () => { await api.post("/pos/wanted", { product_id: p.id }); toast("انضاف للنواقص"); })}>ضيفه للنواقص</button><button disabled={busy} onClick={() => skip([p.id])}>ما بلزم</button></td></tr>
      ))}</tbody></table></div>
      {found.length > 200 && <p className="muted">ظاهر 200 من {found.length}. ابحث لتلاقي الباقي.</p>}
    </details>
  );
}
