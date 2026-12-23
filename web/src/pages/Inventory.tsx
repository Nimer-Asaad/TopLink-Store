import { useMemo, useState } from "react";
import { Skeleton } from "../ui";
import { Upload, Picture } from "../Media";
import { useShop } from "../shop";
import { api } from "../api";
import type { Product } from "../types";
import { TAGS } from "../store/catalog";
import { brandOf, kindOf, tally } from "../store/facets";
import { ErrorBox, Field, Modal, num, toast, useForm, useLoad, useMoney } from "../ui";

const LIMIT = 200;
const ALL = { supplier: "", brand: "", category: "", kind: "", state: "" };
const NOBODY = "ما كتبت من مين";
const EMPTY = { brand: "", name: "", category: "", cost_price: "", sell_price: "", quantity: "", notes: "", supplier: "" };

function ProductForm({ product, onDone }: { product?: Product; onDone: () => void }) {
  const { v, bind } = useForm(product ? {
    brand:product.brand||"", name: product.name, category: product.category || "",
    cost_price: String(product.cost_price), sell_price: String(product.sell_price), quantity: String(product.quantity), notes: product.notes || "", supplier: product.supplier || "",
  } : EMPTY);
  const [image,setImage]=useState(product?.image_url||"");
  const [online,setOnline]=useState(product?.online!==0);
  const [tag,setTag]=useState(product?.tag||"");
  const [uploading,setUploading]=useState(false);
  const [err, setErr] = useState<string | null>(null);
  // بضاعة A to Z تاجرها معروف من النقل
  const imported = !!product && product.supplied !== null;
  const suppliers = useLoad(() => api.get<{ id: number; name: string }[]>("/suppliers"), []);
  const save = async () => {
    const body = {
      image_url:image||null, online:Number(online), tag:tag||null, brand:v.brand||null, name: v.name, category: v.category || null, cost_price: num(v.cost_price) ?? 0,
      sell_price: num(v.sell_price) ?? 0, quantity: num(v.quantity) ?? 0, notes: v.notes || null,
      ...(imported ? {} : { supplier: v.supplier }),
    };
    try {
      if (product) await api.patch(`/products/${product.id}`, body); else await api.post("/products", body);
      toast("✅ انحفظ"); onDone();
    } catch (e) { setErr((e as Error).message); }
  };
  return (
    <>
      <div className="form">
        <Field label="الاسم *"><input {...bind("name")} autoFocus /></Field>
        <Field label="الماركة"><input {...bind("brand")}/></Field>
        <Field label="صورة المنتج"><Upload onBusy={setUploading} onPhoto={setImage}/></Field>
        {image&&<div><Picture url={image}/><button onClick={()=>setImage("")}>إزالة الصورة</button></div>}
        <label><input type="checkbox" checked={online} onChange={e=>setOnline(e.target.checked)}/> اعرضه بالمتجر</label>
        <Field label="شارة بالمتجر (بتنحط على كل ألوان وموديلات المنتج)"><select value={tag} onChange={e=>setTag(e.target.value as typeof tag)}>
          <option value="">بدون</option>{Object.entries(TAGS).map(([k,label])=><option key={k} value={k}>{label}</option>)}
        </select></Field>
        <Field label="التصنيف"><input {...bind("category")} /></Field>
        <Field label="سعر التكلفة"><input type="number" {...bind("cost_price")} /></Field>
        <Field label="سعر البيع"><input type="number" {...bind("sell_price")} /></Field>
        <Field label={product && product.supplied !== null ? "الكمية اللي عندك (بتقدر تتركها صفر)" : "الكمية"}><input type="number" {...bind("quantity")} /></Field>
        <Field label="من مين بتجيبه؟ (ما بيظهر للزبائن)">
          <input {...bind("supplier")} disabled={imported} list="suppliers" placeholder="اسم التاجر" />
        </Field>
        <datalist id="suppliers">{suppliers.data?.map((s) => <option key={s.id} value={s.name} />)}</datalist>
        <Field label="ملاحظات"><input {...bind("notes")} /></Field>
      </div>
      <ErrorBox error={err} />
      <div className="actions"><button className="primary" onClick={save} disabled={uploading||!v.name}>حفظ</button></div>
    </>
  );
}

export default function Inventory() {
  const m = useMoney();
  const {me,refresh}=useShop();
  const link=location.origin;
  const live=!!me!.shop.catalog_enabled;
  const [q, setQ] = useState("");
  const [mine, setMine] = useState(false);
  const { data, error, reload } = useLoad(() => api.get<Product[]>(`/products?limit=-1&q=${encodeURIComponent(q)}`), [q]);
  const [out, setOut] = useState(false);
  const [marking, setMarking] = useState<Product | null>(null);
  const mark = async (p: Product, whole: boolean) => {
    const available = !!p.stopped;
    setMarking(null);
    try {
      await api.post(`/products/${p.id}/availability`, { available, whole });
      toast(available ? "✅ شلت علامة غير متوفر" : "صار غير متوفر بالمتجر");
      reload();
    } catch (e) { toast((e as Error).message); }
  };
  const [edit, setEdit] = useState<Product | "new" | null>(null);
  const [pick, setPick] = useState(ALL);
  // بضاعة Ovi تقليد، فما بتنحسب على الشركة اللي اسمها مكتوب عليها
  const facts = useMemo(() => (data || []).map((p) => ({
    p, supplier: p.supplier || NOBODY, brand: p.supplier === "Ovi Mobile" ? "" : brandOf(p), category: p.category || "", kind: kindOf(p.name),
    state: p.stopped ? "إنت علّمتها غير متوفرة" : p.quantity > 0 ? "موجودة عندك" : p.supplied ? "بمستودع الشركة" : "خلصانة",
  })), [data]);
  const keys = Object.keys(ALL) as (keyof typeof ALL)[];
  const fits = (f: (typeof facts)[number], skip?: keyof typeof ALL) => (!mine || f.p.supplied === null) && (!out || f.p.stopped === 1) && keys.every((k) => k === skip || !pick[k] || f[k] === pick[k]);
  const rows = facts.filter((f) => fits(f)).map((f) => f.p);
  // كل التجار بضلوا ظاهرين حتى لو عددهم صفر مع باقي الفلاتر
  const sources = tally(facts.map((f) => f.supplier)).map(([v]): [string, number] => [v, facts.filter((f) => f.supplier === v && fits(f, "supplier")).length]);
  const facet = (k: keyof typeof ALL, label: string, all: string) => (
    <select aria-label={label} value={pick[k]} onChange={(e) => setPick({ ...pick, [k]: e.target.value })}>
      <option value="">{all}</option>
      {pick[k] && !facts.some((f) => f[k] === pick[k] && fits(f)) && <option value={pick[k]}>{pick[k]} (0)</option>}
      {tally(facts.filter((f) => fits(f, k)).map((f) => f[k])).map(([v, n]) => <option key={v} value={v}>{v} ({n})</option>)}
    </select>
  );
  return (
    <>
      <div className="toolbar">
        <h1>📦 المنتجات</h1><span className="spacer" />
        <input placeholder="بحث بالاسم أو التصنيف" value={q} onChange={(e) => setQ(e.target.value)} />
        <label><input type="checkbox" style={{ width: "auto" }} checked={mine} onChange={(e) => setMine(e.target.checked)} /> اللي ضفتها أنا بس</label>
        <label><input type="checkbox" checked={out} onChange={(e) => setOut(e.target.checked)} /> اللي علّمتها غير متوفرة</label>
        <button className="primary" onClick={() => setEdit("new")}>+ منتج جديد</button>
      </div>
      <div className="toolbar">
        <button onClick={async()=>{
          if(!confirm(live?"إغلاق المتجر؟ الزبائن ما رح يقدروا يشوفوا المنتجات.":"فتح المتجر للزبائن؟"))return;
          try {await api.patch("/shop",{catalog_enabled:Number(!live)});await refresh()} catch(e){toast((e as Error).message)}
        }}>{live?"إغلاق المتجر":"فتح المتجر"}</button>
        {live&&<><a target="_blank" rel="noreferrer" href={"/store/"+me!.shop.id}>افتح المتجر ↗</a><button onClick={()=>navigator.clipboard.writeText(link).then(()=>toast("تم نسخ الرابط")).catch(()=>prompt("انسخ الرابط",link))}>نسخ رابط المتجر</button></>}
      </div>
      <div className="chips sources" role="group" aria-label="من وين البضاعة">
        <b>من وين:</b>
        {[["", facts.filter((f) => fits(f, "supplier")).length] as [string, number], ...sources].map(([v, n]) => (
          <button key={v} aria-pressed={pick.supplier === v} className={pick.supplier === v ? "primary" : ""} onClick={() => setPick({ ...pick, supplier: v })}>{v || "الكل"} ({n})</button>
        ))}
      </div>
      <div className="toolbar picks">
        {facet("brand", "الشركة", "كل الشركات")}
        {facet("category", "التصنيف", "كل التصنيفات")}
        {facet("kind", "النوع", "كل الأنواع")}
        {facet("state", "التوفر", "التوفر: الكل")}
        {Object.values(pick).some(Boolean) && <button onClick={() => setPick(ALL)}>مسح الفلتر</button>}
      </div>
      <p className="muted">{rows.length} صنف. كل لون أو موديل محسوب صنف لحاله.</p>
      <ErrorBox error={error} />
      {!data&&!error&&<Skeleton/>}
      <div className="table-wrap goods">
        <table>
          <thead><tr><th>الاسم</th><th>التصنيف</th><th>التوفر</th><th>التكلفة</th><th>البيع</th><th>الربح</th><th></th></tr></thead>
          <tbody>
            {rows.slice(0, LIMIT).map((p) => (
              <tr key={p.id} className="clickable" onClick={() => setEdit(p)}>
                <td>{p.image_url&&<div className="mini"><Picture name={p.name} url={p.image_url}/></div>}{p.name} {p.online===0&&<span className="badge warn">مخفي</span>}{p.tag&&<span className="badge good">{TAGS[p.tag]}</span>}<small className="muted from">{p.supplier ? `من: ${p.supplier}` : NOBODY}</small></td><td>{p.category}</td>
                <td>{p.stopped ? <span className="badge bad">غير متوفر (إنت علّمته)</span> : p.quantity > 0 ? <span className="badge good">عندك {p.quantity}</span> : p.supplied ? <span className="badge">بمستودع الشركة</span> : <span className="badge bad">غير متوفر</span>}</td>
                <td>{m(p.cost_price)}</td><td>{p.sell_price > 0 ? m(p.sell_price) : <span className="badge warn">بدون سعر</span>}</td>
                <td>{p.sell_price > 0 && p.cost_price > 0 ? m(p.sell_price - p.cost_price) : "—"}</td>
                <td className="acts"><button onClick={(e) => {
                  e.stopPropagation();
                  if (p.choices > 1) setMarking(p); else void mark(p, false);
                }}>{p.stopped ? "رجّعه متوفر" : "غير متوفر"}</button><button className="danger" onClick={async (e) => {
                  e.stopPropagation();
                  if (!confirm(`حذف "${p.name}" من المتجر؟`)) return;
                  await api.del(`/products/${p.id}`); reload();
                }}>حذف</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > LIMIT && <p className="muted">ظاهر {LIMIT} من {rows.length}. اكتب بالبحث لتلاقي الباقي.</p>}
      {marking && (
        <Modal title={marking.stopped ? "رجّعه متوفر" : "غير متوفر بالمتجر"} onClose={() => setMarking(null)}>
          <p>{marking.name}</p>
          <p className="muted">هاد المنتج إله {marking.choices} ألوان أو موديلات. على مين التغيير؟</p>
          <div className="actions">
            <button className="primary" onClick={() => mark(marking, false)}>هاد الصنف بس</button>
            <button onClick={() => mark(marking, true)}>كل الألوان والموديلات</button>
          </div>
        </Modal>
      )}
      {edit && (
        <Modal title={edit === "new" ? "منتج جديد" : `تعديل: ${edit.name}`} onClose={() => setEdit(null)}>
          <ProductForm product={edit === "new" ? undefined : edit} onDone={() => { setEdit(null); reload(); }} />
        </Modal>
      )}
    </>
  );
}
