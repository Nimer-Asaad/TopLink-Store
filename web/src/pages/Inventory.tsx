import { useState } from "react";
import { Skeleton } from "../ui";
import { Upload, Picture } from "../Media";
import { useShop } from "../shop";
import { PriceHistory } from "../PriceHistory";
import { api } from "../api";
import type { Product, Supplier } from "../types";
import { ErrorBox, Field, Modal, num, toast, useForm, useLoad, useMoney } from "../ui";

const LIMIT = 200;
const EMPTY = { brand:"", name: "", category: "", barcode: "", cost_price: "", sell_price: "", quantity: "", min_quantity: "", supplier_id: "", notes: "" };

function ProductForm({ product, suppliers, onDone }: { product?: Product; suppliers: Supplier[]; onDone: () => void }) {
  const { v, bind } = useForm(product ? {
    brand:product.brand||"", name: product.name, category: product.category || "", barcode: product.barcode || "",
    cost_price: String(product.cost_price), sell_price: String(product.sell_price), quantity: String(product.quantity),
    min_quantity: String(product.min_quantity), supplier_id: product.supplier_id ? String(product.supplier_id) : "", notes: product.notes || "",
  } : EMPTY);
  const [image,setImage]=useState(product?.image_url||"");
  const [online,setOnline]=useState(product?.online!==0);
  const [uploading,setUploading]=useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    const body = {
      image_url:image||null, online:Number(online), brand:v.brand||null, name: v.name, category: v.category || null, barcode: v.barcode || null, cost_price: num(v.cost_price) ?? 0,
      sell_price: num(v.sell_price) ?? 0, quantity: num(v.quantity) ?? 0, min_quantity: num(v.min_quantity) ?? 0,
      supplier_id: num(v.supplier_id) ?? null, notes: v.notes || null,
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
        <label><input type="checkbox" checked={online} onChange={e=>setOnline(e.target.checked)}/> اعرض بالمتجر عند تفعيله</label>
        <Field label="التصنيف"><input {...bind("category")} /></Field>
        <Field label="الباركود"><input {...bind("barcode")} dir="ltr" /></Field>
        <Field label="سعر التكلفة"><input type="number" {...bind("cost_price")} /></Field>
        <Field label="سعر البيع"><input type="number" {...bind("sell_price")} /></Field>
        <Field label="الكمية"><input type="number" {...bind("quantity")} /></Field>
        <Field label="الحد الأدنى (للتنبيه)"><input type="number" {...bind("min_quantity")} /></Field>
        <Field label="التاجر">
          <select {...bind("supplier_id")}><option value="">—</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        </Field>
        <Field label="ملاحظات"><input {...bind("notes")} /></Field>
      </div>
      {product&&<PriceHistory product={product.id} cost={v.cost_price} supplier={num(v.supplier_id)}/>}
      <ErrorBox error={err} />
      <div className="actions"><button className="primary" onClick={save} disabled={uploading||!v.name}>حفظ</button></div>
    </>
  );
}

export default function Inventory() {
  const m = useMoney();
  const {me,refresh}=useShop();
  const link=location.origin+"/store/"+me!.shop.id;
  const live=!!me!.shop.catalog_enabled;
  const [q, setQ] = useState("");
  const [onlyLow, setOnlyLow] = useState(false);
  const { data, error, reload } = useLoad(() => api.get<Product[]>(`/products?limit=-1&q=${encodeURIComponent(q)}`), [q]);
  const { data: suppliers } = useLoad(() => api.get<Supplier[]>("/suppliers"));
  const [edit, setEdit] = useState<Product | "new" | null>(null);
  const rows = (data || []).filter((p) => !onlyLow || (p.min_quantity > 0 && p.quantity <= p.min_quantity));
  const value = rows.reduce((a, p) => a + p.quantity * p.cost_price, 0);
  const supName = (id: number | null) => suppliers?.find((s) => s.id === id)?.name || "";
  return (
    <>
      <div className="toolbar">
        <h1>📦 المخزون</h1><span className="spacer" />
        <input placeholder="بحث بالاسم/التصنيف/الباركود" value={q} onChange={(e) => setQ(e.target.value)} />
        <label><input type="checkbox" style={{ width: "auto" }} checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} /> الناقص بس</label>
        <button className="primary" onClick={() => setEdit("new")}>+ منتج جديد</button>
      </div>
      <div className="toolbar">
        <button onClick={async()=>{
          if(!live&&!confirm("نشر المنتجات المحددة وأسعار البيع ورقم الفاتورة للعامة؟"))return;
          try {await api.patch("/shop",{catalog_enabled:Number(!live)});await refresh()} catch(e){toast((e as Error).message)}
        }}>{live?"إيقاف نشر المتجر":"نشر المتجر"}</button>
        {live&&<><a target="_blank" rel="noreferrer" href={link}>كل المنتجات ↗</a><button onClick={()=>navigator.clipboard.writeText(link).then(()=>toast("تم نسخ الرابط")).catch(()=>prompt("انسخ الرابط",link))}>نسخ رابط المتجر</button></>}
      </div>
      <p className="muted">{rows.length} منتج — قيمتهم بسعر التكلفة {m(value)}</p>
      <ErrorBox error={error} />
      {!data&&!error&&<Skeleton/>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>الاسم</th><th>التصنيف</th><th>الباركود</th><th>الكمية</th><th>التكلفة</th><th>البيع</th><th>التاجر</th><th></th></tr></thead>
          <tbody>
            {rows.slice(0, LIMIT).map((p) => (
              <tr key={p.id} className="clickable" onClick={() => setEdit(p)}>
                <td>{p.image_url&&<div className="mini"><Picture name={p.name} url={p.image_url}/></div>}{p.name} {p.online===0&&<small>خاص</small>}</td><td>{p.category}</td><td dir="ltr">{p.barcode}</td>
                <td>{p.min_quantity > 0 && p.quantity <= p.min_quantity ? <span className="badge bad">{p.quantity}</span> : p.quantity}</td>
                <td>{m(p.cost_price)}</td><td>{p.sell_price > 0 ? m(p.sell_price) : <span className="badge warn">بدون سعر</span>}</td>
                <td>{supName(p.supplier_id)}</td>
                <td><button className="danger" onClick={async (e) => {
                  e.stopPropagation();
                  if (!confirm(`حذف "${p.name}" من المخزون؟`)) return;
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
          <ProductForm product={edit === "new" ? undefined : edit} suppliers={suppliers || []} onDone={() => { setEdit(null); reload(); }} />
        </Modal>
      )}
    </>
  );
}
