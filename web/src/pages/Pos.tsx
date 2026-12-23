import { ScanBarcode, Star, ShoppingCart, CircleCheck } from "lucide-react";
import { Picture, Scanner } from "../Media";
import { Skeleton } from "../ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import type { Product, Sale } from "../types";
import { ErrorBox, Field, Modal, toast, useLoad, useMoney } from "../ui";
import { useShop } from "../shop";
import { printSale } from "../print";

interface Line { product_id?: number; name: string; quantity: number; unit_price: number; max?: number }
const LIMIT = 200;
interface SaleResult { sale_id: number; total: number; profit: number; low_stock_now: { name: string; quantity: number }[] }

export default function Pos() {
  const m = useMoney();
  const [q, setQ] = useState("");
  const { data: products, reload, error } = useLoad(() => api.get<Product[]>("/products?limit=-1"));
  const [cart, setCart] = useState<Line[]>([]);
  const [discount, setDiscount] = useState("");
  const [paid, setPaid] = useState("");
  const [method, setMethod] = useState("cash");
  const [cust, setCust] = useState({ name: "", phone: "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const { me } = useShop();
  const [done, setDone] = useState<Sale | null>(null);

  const {data:best,reload:rank}=useLoad(()=>api.get<{product_id:number}[]>("/best-sellers"));
  const [scan,setScan]=useState(false);
  const [filter,select]=useState("");
  const storage="stars-"+me!.shop.id;
  const [stars,save]=useState<number[]>(()=>JSON.parse(localStorage.getItem(storage)||"[]"));
  const cartRef=useRef<HTMLElement>(null);
  const audio=useRef<AudioContext|null>(null);
  const shown = useMemo(() => {
    const w = q.trim().toLowerCase();
    const ids=best?.map(b=>b.product_id)||[];
    const rows=(products||[]).filter(p=>!filter||(filter==="*" ? stars.includes(p.id):filter==="#"?ids.includes(p.id):p.category===filter));
    if(filter==="#")rows.sort((a,b)=>ids.indexOf(a.id)-ids.indexOf(b.id));
    const found=rows.filter((p) => !w || p.name.toLowerCase().includes(w) || (p.category || "").toLowerCase().includes(w) || p.barcode?.toLowerCase() === w);
    // الموجود بالمحل أول، وبعده بضاعة التجار اللي كميتها صفر
    return [...found.filter(p=>p.quantity>0),...found.filter(p=>p.quantity<=0)];
  }, [products, q,filter,stars,best]);

  const add = (p: Product, source?:HTMLElement) => {
    if(p.quantity<1)return toast("المنتج غير متوفر");
    if(source&&cartRef.current&&!matchMedia("(prefers-reduced-motion: reduce)").matches){
      const a=source.getBoundingClientRect(),b=cartRef.current.getBoundingClientRect();
      const flyer=source.cloneNode(true) as HTMLElement;
      flyer.style.cssText="pointer-events:none;position:fixed;z-index:55;top:"+a.top+"px;left:"+a.left+"px;width:"+a.width+"px";
      document.body.append(flyer);
      const x=b.left+b.width/2-a.left-a.width/2,y=Math.min(innerHeight-60,b.top)-a.top;
      flyer.animate([{transform:"none"},{transform:"translate("+x+"px,"+y+"px) scale(.12)",opacity:.2}],{duration:430,easing:"ease-in"}).onfinish=()=>flyer.remove()
    }
    if (!(p.sell_price > 0)) { setErr(`"${p.name}" ما إله سعر بيع — حدده من المخزون أو اكتب السعر بالسلة`); }
    setCart((c) => {
      const i = c.findIndex((l) => l.product_id === p.id);
      if (i >= 0) return c.map((l, j) => (j === i ? { ...l, quantity: l.quantity + 1 } : l));
      return [...c, { product_id: p.id, name: p.name, quantity: 1, unit_price: p.sell_price, max: p.quantity }];
    });
  };
  // سكانر الباركود بيكتب الرقم وبيضغط Enter
  const onSearchEnter = async () => {
    const code = q.trim(); if (!code) return;
    const exact = (products || []).find((p) => p.barcode === code);
    if (exact) { add(exact); setQ(""); return; }
    if (shown.length === 1) { add(shown[0]); setQ(""); }
  };

  const subtotal = cart.reduce((a, l) => a + l.quantity * l.unit_price, 0);
  const total = Math.max(0, subtotal - Number(discount || 0));
  const paidNum = paid === "" ? total : Number(paid);

  const checkout = async () => {
    if(busy||!cart.length)return;
    setErr(null); setBusy(true);
    try { audio.current??=new AudioContext(); void audio.current.resume() }catch{/* الصوت اختياري */}
    try {
      const r = await api.post<SaleResult>("/sales", {
        items: cart.map((l) => ({ product_id: l.product_id, name: l.product_id ? undefined : l.name, quantity: l.quantity, unit_price: l.unit_price })),
        discount: Number(discount || 0) || undefined, paid: Math.min(paidNum, total), payment_method: method,
        customer_name: cust.name || undefined, customer_phone: cust.phone || undefined,
      });
      toast(`✅ بيعة #${r.sale_id}: ${m(r.total)} — ربح ${m(r.profit)}`);
      try {
        const audioCtx=audio.current!;
        [660,880].forEach((freq,i)=>{
          const osc=audioCtx.createOscillator(), gain=audioCtx.createGain(), at=audioCtx.currentTime+i*.1;
          osc.frequency.value=freq; gain.gain.setValueAtTime(.065,at); gain.gain.exponentialRampToValueAtTime(.001,at+.22);
          osc.connect(gain).connect(audioCtx.destination);osc.start(at);osc.stop(at+.23)
        })
      }catch{/* أجهزة بدون صوت */}
      rank();
      if (r.low_stock_now.length) toast(`⚠️ قرّب يخلص: ${r.low_stock_now.map((x) => x.name).join("، ")}`);
      api.get<Sale>(`/sales/${r.sale_id}`).then(setDone).catch(() => {});
      setCart([]); setDiscount(""); setPaid(""); setCust({ name: "", phone: "" }); reload();
      searchRef.current?.focus();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };

  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(scan||e.repeat)return;
      if(e.key==="F2"&&!done){e.preventDefault();searchRef.current?.select()}
      if(e.key==="F9"&&!done&&!busy&&cart.length){e.preventDefault();void checkout()}
      if(done&&(e.ctrlKey||e.metaKey)&&e.code==="KeyP"){e.preventDefault();printSale(me!.shop,done)}
    };
    window.addEventListener("keydown",key);return ()=>window.removeEventListener("keydown",key)
  });
  useEffect(()=>()=>{void audio.current?.close()},[]);
  return (
    <div className="pos">
      <section>
        <p className="muted">F2 بحث · F9 إتمام البيع · Ctrl + P طباعة بعد البيع</p>
        <ErrorBox error={error}/>
        {scan&&<Scanner close={()=>setScan(false)} scan={code=>{
          setScan(false);
          const p=products?.find(p=>p.barcode===code);
          if(p)add(p);else{setQ(code);select("");toast("باركود غير مسجّل")}
        }}/>}
        <button className="mobile-cart" onClick={()=>cartRef.current?.scrollIntoView()}><ShoppingCart/> {cart.length} · {m(total)}</button>
        <div className="toolbar">
          <input ref={searchRef} autoFocus placeholder="🔍 ابحث أو امسح الباركود..." value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && onSearchEnter()} />
          <button disabled={!products} onClick={()=>setScan(true)}><ScanBarcode/> الكاميرا</button>
          <button onClick={() => setCart((c) => [...c, { name: "قطعة/خدمة", quantity: 1, unit_price: 0 }])}>+ صنف يدوي</button>
        </div>
        <div className="chips">{[["","الكل"],["*","المفضلة"],["#","الأكثر مبيعاً"],...Array.from(new Set(products?.map(p=>p.category).filter(Boolean))).map(c=>[c!,c!])].map(([k,l])=><button key={k} className={filter===k?"primary":""} onClick={()=>select(k)}>{l}</button>)}</div>
        {!products&&!error&&<Skeleton/>}
        {products&&!shown.length&&<p>ما في منتجات مطابقة</p>}
        <div className="products-grid">
          {shown.slice(0,LIMIT).map((p) => (
            <div className="tile product" key={p.id}>
            <button className="star" aria-label="المفضلة" aria-pressed={stars.includes(p.id)} onClick={()=>{
              const next=stars.includes(p.id)?stars.filter(id=>id!==p.id):[...stars,p.id];save(next);localStorage.setItem(storage,JSON.stringify(next))
            }}><Star size={18} fill={stars.includes(p.id)?"#ffb525":"none"}/></button>
            <button className={`pcard ${p.quantity <= 0 ? "out" : ""}`} onClick={e => add(p,e.currentTarget)} disabled={p.quantity <= 0}>
              <Picture name={p.name} url={p.image_url}/><span className="name">{p.name}</span>
              <span className="price">{p.sell_price > 0 ? m(p.sell_price) : "بدون سعر"}</span>
              <span className="muted">موجود: {p.quantity}</span>
            </button></div>
          ))}
        </div>
        {shown.length>LIMIT&&<p className="muted">ظاهر {LIMIT} من {shown.length}. اكتب بالبحث لتلاقي الباقي.</p>}
      </section>
      <section ref={cartRef} className="card cart">
        <h2><ShoppingCart/> السلة</h2>
        {!cart.length && <p className="muted">اضغط على منتج أو امسح باركود</p>}
        {cart.map((l, i) => (
          <div key={i} className="cart-line">
            {l.product_id ? <span>{l.name}</span> : <input value={l.name} onChange={(e) => setCart((c) => c.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />}
            <input type="number" min={1} max={l.max} value={l.quantity} onChange={(e) => setCart((c) => c.map((x, j) => (j === i ? { ...x, quantity: Math.max(1, Number(e.target.value)) } : x)))} />
            <input type="number" min={0} value={l.unit_price} onChange={(e) => setCart((c) => c.map((x, j) => (j === i ? { ...x, unit_price: Number(e.target.value) } : x)))} />
            <button className="ghost" onClick={() => setCart((c) => c.filter((_, j) => j !== i))}>✕</button>
          </div>
        ))}
        <div className="row">
          <Field label="خصم"><input type="number" value={discount} onChange={(e) => setDiscount(e.target.value)} /></Field>
          <Field label="طريقة الدفع">
            <select value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="cash">كاش</option><option value="card">بطاقة</option><option value="transfer">تحويل</option>
            </select>
          </Field>
        </div>
        <div className="total">{m(total)}</div>
        <Field label="المدفوع (فاضي = كامل؛ أقل = الباقي دين على الزبون)"><input type="number" value={paid} onChange={(e) => setPaid(e.target.value)} placeholder={String(total)} /></Field>
        {paid !== "" && paidNum > total && <div className="muted">الباقي للزبون: {m(paidNum - total)}</div>}
        <div className="row">
          <Field label="اسم الزبون"><input value={cust.name} onChange={(e) => setCust({ ...cust, name: e.target.value })} /></Field>
          <Field label="رقم الزبون"><input value={cust.phone} onChange={(e) => setCust({ ...cust, phone: e.target.value })} dir="ltr" /></Field>
        </div>
        <ErrorBox error={err} />
        <button className="primary" disabled={!cart.length || busy} onClick={checkout}>إتمام البيع</button>
      </section>
      {done && (
        <Modal title={`✅ بيعة #${done.id}`} onClose={() => { setDone(null); searchRef.current?.focus(); }}>
          <CircleCheck className="success" size={54}/><p>الإجمالي: <b>{m(done.total)}</b> — المدفوع: {m(done.paid)}{done.total - done.paid > 0.001 ? ` — الباقي دين: ${m(done.total - done.paid)}` : ""}</p>
          <div className="actions">
            <button className="primary" autoFocus onClick={() => printSale(me!.shop, done)}>🖨️ اطبع الفاتورة</button>
            <button onClick={() => printSale(me!.shop, done, me!.shop.receipt_format === "a4" ? "80mm" : "a4")}>اطبع {me!.shop.receipt_format === "a4" ? "80مم" : "A4"}</button>
            <button className="ghost" onClick={() => { setDone(null); searchRef.current?.focus(); }}>بيعة جديدة</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
