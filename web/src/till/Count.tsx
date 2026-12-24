import { useMemo, useRef, useState } from "react";
import { api } from "../api";
import { CleanSwitch, Picture, Upload, useClean } from "../Media";
import type { Product } from "../types";
import { ErrorBox, Skeleton, toast, useLoad } from "../ui";

const PAGE = 60;
const SHOW: Record<string, [string, (p: Product) => boolean]> = {
  all: ["الكل", () => true],
  empty: ["كميته صفر", (p) => p.quantity <= 0],
  bare: ["بدون صورة", (p) => !p.image_url],
};

/** تصحيح الكميات ورفع الصور بسرعة: كل سطر بينحفظ لحاله */
export default function Count() {
  const { data, error } = useLoad(() => api.get<Product[]>("/products?limit=-1"));
  const [saved, setSaved] = useState<Record<number, Product>>({});
  const [show, setShow] = useState("all");
  const [category, setCategory] = useState("");
  const [q, setQ] = useState("");
  const clean = useClean();
  const [limit, setLimit] = useState(PAGE);
  // الفلتر على البيانات زي ما كانت لما فتحتها، مشان السطر ما يختفي وإنت بتعدّله
  const goods = useMemo(() => (data ?? []).filter((p) => p.supplied === null || p.quantity > 0), [data]);
  const now = (p: Product) => saved[p.id] ?? p;
  const find = q.trim().toLowerCase();
  const shown = goods.filter((p) => SHOW[show][1](p) && (!category || p.category === category) && (!find || p.name.toLowerCase().includes(find) || p.scan_code === q.trim()));
  const categories = [...new Set(goods.map((p) => p.category).filter((c): c is string => !!c))].sort();
  const pick = (change: () => void) => { change(); setLimit(PAGE); };
  const save = async (p: Product, patch: Partial<Product>) => {
    const fresh = await api.patch<Product>(`/products/${p.id}`, patch);
    setSaved((all) => ({ ...all, [p.id]: { ...now(p), ...all[p.id], quantity: fresh.quantity, image_url: fresh.image_url } }));
  };
  return (
    <>
      <div className="toolbar"><h1>الجرد والصور</h1><span className="spacer" /><input placeholder="ابحث أو امسح الباركود" value={q} onChange={(e) => pick(() => setQ(e.target.value))} /></div>
      <p className="muted">اكتب العدد اللي على الرف واكبس Enter، بينحفظ وبتنزل على اللي بعده. واكبس على الصورة لترفع أو تصوّر وحدة.</p>
      <div className="chips">
        {Object.entries(SHOW).map(([k, [label, fits]]) => <button key={k} aria-pressed={k === show} className={k === show ? "primary" : ""} onClick={() => pick(() => setShow(k))}>{label} ({goods.filter(fits).length})</button>)}
        {categories.length > 1 && <select aria-label="التصنيف" value={category} onChange={(e) => pick(() => setCategory(e.target.value))}><option value="">كل التصنيفات</option>{categories.map((c) => <option key={c}>{c}</option>)}</select>}
      </div>
      <CleanSwitch {...clean} />
      <ErrorBox error={error} />
      {!data && !error && <Skeleton />}
      {data && !shown.length && <p className="muted">ما في منتجات هون.</p>}
      <div className="count-list">{shown.slice(0, limit).map((p) => <Line key={p.id} clean={clean.on} product={now(p)} save={(patch) => save(p, patch)} />)}</div>
      {shown.length > limit && <button onClick={() => setLimit(limit + PAGE)}>اعرض كمان ({shown.length - limit})</button>}
    </>
  );
}

function Line({ product: p, clean, save }: { product: Product; clean: boolean; save: (patch: Partial<Product>) => Promise<void> }) {
  const [text, setText] = useState(String(p.quantity));
  const [state, setState] = useState<"" | "busy" | "done" | "failed">("");
  // كل عدد انكتب بينحفظ، حتى لو زي المعروض: ممكن انباع منه وإنت بتعدّ
  const typed = useRef(false);
  const queue = useRef(Promise.resolve());
  const send = (patch: Partial<Product>) => {
    setState("busy");
    queue.current = queue.current.then(() => save(patch)).then(() => setState("done"), (e: Error) => { setState("failed"); toast("⚠️ " + e.message); });
  };
  const keep = () => {
    if (!/^\d+$/.test(text)) { typed.current = false; return setText(String(p.quantity)); }
    if (typed.current) send({ quantity: Number(text) });
    typed.current = false;
  };
  return (
    <div className="count-line">
      <label className="shot" title="صورة المنتج"><Picture url={p.image_url} name={p.name} /><Upload clean={clean} onBusy={(on) => setState(on ? "busy" : "")} onPhoto={(image_url) => send({ image_url })} /><span>{p.image_url ? "غيّر" : "+ صورة"}</span></label>
      <div className="long"><b>{p.name}</b><small className="muted">{[p.category, p.held > 0 && `غيرها ${p.held} محجوز لطلبات`].filter(Boolean).join(" · ")}</small></div>
      <span className="kept" role="status">{{ "": "", busy: "...", done: "✓ انحفظ", failed: "ما انحفظ" }[state]}</span>
      <input aria-label={`كمية ${p.name}`} inputMode="numeric" value={text} onFocus={(e) => e.target.select()} onChange={(e) => { typed.current = true; setText(e.target.value.trim()); }} onBlur={keep}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          const boxes = [...document.querySelectorAll<HTMLInputElement>(".count-line > input")];
          (boxes[boxes.indexOf(e.currentTarget) + 1] ?? e.currentTarget).focus();
          e.currentTarget.blur();
        }} />
    </div>
  );
}
