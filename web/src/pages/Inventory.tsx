import { useState } from "react";
import { Skeleton } from "../ui";
import { Upload, Picture } from "../Media";
import { useShop } from "../shop";
import { api } from "../api";
import type { Product } from "../types";
import { TAGS } from "../store/catalog";
import { ErrorBox, Field, Modal, num, toast, useForm, useLoad, useMoney } from "../ui";

const LIMIT = 200;
const EMPTY = { brand: "", name: "", category: "", cost_price: "", sell_price: "", quantity: "", notes: "" };

function ProductForm({ product, onDone }: { product?: Product; onDone: () => void }) {
  const { v, bind } = useForm(product ? {
    brand:product.brand||"", name: product.name, category: product.category || "",
    cost_price: String(product.cost_price), sell_price: String(product.sell_price), quantity: String(product.quantity), notes: product.notes || "",
  } : EMPTY);
  const [image,setImage]=useState(product?.image_url||"");
  const [online,setOnline]=useState(product?.online!==0);
  const [tag,setTag]=useState(product?.tag||"");
  const [uploading,setUploading]=useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    const body = {
      image_url:image||null, online:Number(online), tag:tag||null, brand:v.brand||null, name: v.name, category: v.category || null, cost_price: num(v.cost_price) ?? 0,
      sell_price: num(v.sell_price) ?? 0, quantity: num(v.quantity) ?? 0, notes: v.notes || null,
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
  const [edit, setEdit] = useState<Product | "new" | null>(null);
  const rows = (data || []).filter((p) => !mine || p.supplied === null);
  return (
    <>
      <div className="toolbar">
        <h1>📦 المنتجات</h1><span className="spacer" />
        <input placeholder="بحث بالاسم أو التصنيف" value={q} onChange={(e) => setQ(e.target.value)} />
        <label><input type="checkbox" style={{ width: "auto" }} checked={mine} onChange={(e) => setMine(e.target.checked)} /> اللي ضفتها أنا بس</label>
        <button className="primary" onClick={() => setEdit("new")}>+ منتج جديد</button>
      </div>
      <div className="toolbar">
        <button onClick={async()=>{
          if(!confirm(live?"إغلاق المتجر؟ الزبائن ما رح يقدروا يشوفوا المنتجات.":"فتح المتجر للزبائن؟"))return;
          try {await api.patch("/shop",{catalog_enabled:Number(!live)});await refresh()} catch(e){toast((e as Error).message)}
        }}>{live?"إغلاق المتجر":"فتح المتجر"}</button>
        {live&&<><a target="_blank" rel="noreferrer" href={"/store/"+me!.shop.id}>افتح المتجر ↗</a><button onClick={()=>navigator.clipboard.writeText(link).then(()=>toast("تم نسخ الرابط")).catch(()=>prompt("انسخ الرابط",link))}>نسخ رابط المتجر</button></>}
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
                <td>{p.image_url&&<div className="mini"><Picture name={p.name} url={p.image_url}/></div>}{p.name} {p.online===0&&<small>خاص</small>}{p.tag&&<span className="badge good">{TAGS[p.tag]}</span>}</td><td>{p.category}</td>
                <td>{p.quantity > 0 ? <span className="badge good">عندك {p.quantity}</span> : p.supplied ? <span className="badge">عند التاجر</span> : <span className="badge bad">غير متوفر</span>}</td>
                <td>{m(p.cost_price)}</td><td>{p.sell_price > 0 ? m(p.sell_price) : <span className="badge warn">بدون سعر</span>}</td>
                <td>{p.sell_price > 0 && p.cost_price > 0 ? m(p.sell_price - p.cost_price) : "—"}</td>
                <td><button className="danger" onClick={async (e) => {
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
      {edit && (
        <Modal title={edit === "new" ? "منتج جديد" : `تعديل: ${edit.name}`} onClose={() => setEdit(null)}>
          <ProductForm product={edit === "new" ? undefined : edit} onDone={() => { setEdit(null); reload(); }} />
        </Modal>
      )}
    </>
  );
}
