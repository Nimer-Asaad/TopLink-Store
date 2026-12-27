import { useMemo, useRef, useState, useEffect } from "react";
import { CircleCheck, Minus, Plus, Printer, ShoppingCart, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { Picture } from "../Media";
import { useShop } from "../shop";
import { ErrorBox, Field, Modal, Skeleton, toast, TOUCH, useLoad, useMoney } from "../ui";
import { printSale } from "./print";
import { CustomerFields, METHODS, round, useAction, useSites } from "./shared";
import type { Receipt, SiteOp, TillHome, TillProduct } from "./types";

const SHOWN = 120;
interface Line { product: TillProduct; quantity: number; price: string }
interface ServiceLine { key: number; plan: string; label: string; amount: number; note: string; profit: number; /** عملية من تقرير الموقع */ op?: SiteOp; /** اللي دفعه الزبون، وهو بينكتب */ typed?: string }
const SITES: Record<string, string> = { telelink: "تيليلينك", platform: "المنصة", farahnet: "فرح نت" };
const EMPTY = { discount: "", paid: "", method: "cash", name: "", phone: "", due: "" };

/** المزوّد -> أنواعه. نفس مفاتيح SERVICE_PLANS بالسيرفر. */
const PROVIDERS: [string, [string, string][]][] = [
  ["تيليلينك", [["tele_bills", "فواتير"], ["tele_balance", "رصيد"], ["tele_bundle", "حزم"], ["tele_roaming", "تجوال"], ["tele_games", "ألعاب"]]],
  ["المنصة", [["platform_balance", "رصيد"], ["platform_bundle", "حزم"], ["platform_roaming", "تجوال"]]],
  ["فوري", [["fawry", "فاتورة"]]],
  ["فرح نت", [["internet", "إنترنت"]]],
  ["بال باي", [["electricity", "كهرباء"], ["mada", "مدى"], ["wallet", "محفظة"], ["palpay", "غير هيك"]]],
];

function ServiceForm({ onAdd }: { onAdd: (s: Omit<ServiceLine, "key">) => void }) {
  const { me } = useShop();
  const m = useMoney();
  const [provider, setProvider] = useState(0);
  const [plan, setPlan] = useState(PROVIDERS[0][1][0][0]);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [, , rate, bonus = 0, byCost] = me!.service_plans[plan];
  const cents = Math.round(Number(amount) * 100);
  // نفس حساب السيرفر (addService)، للعرض بس
  const profit = ((byCost ? cents - Math.round((cents * (10000 - rate)) / 10000) : Math.round((cents * rate) / 10000)) + bonus) / 100;
  const [name, types] = PROVIDERS[provider];
  return (
    <form className="card service-form" onSubmit={(e) => {
      e.preventDefault();
      if (!(cents > 0)) return;
      onAdd({ plan, label: `${name} · ${types.find(([k]) => k === plan)![1]}`, amount: cents / 100, note: note.trim(), profit });
      setAmount(""); setNote("");
    }}>
      <div className="chips">{PROVIDERS.map(([label, list], i) => <button type="button" key={label} className={i === provider ? "primary" : ""} onClick={() => { setProvider(i); setPlan(list[0][0]); }}>{label}</button>)}</div>
      {types.length > 1 && <div className="chips">{types.map(([k, label]) => <button type="button" key={k} aria-pressed={k === plan} className={k === plan ? "primary" : ""} onClick={() => setPlan(k)}>{label}</button>)}</div>}
      <div className="form">
        <Field label="المبلغ من الزبون"><input type="number" step="0.01" min="0" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="رقم أو ملاحظة (مش لازم)"><input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
      <div className="actions"><button className="primary" disabled={!(cents > 0)}><Plus size={18} /> ضيف للسلة</button>{cents > 0 && <span className={profit < 1 ? "untold" : "good"}>الربح {m(profit)}</span>}</div>
    </form>
  );
}

/** عمليات اليوم ومبارح من تقارير المواقع: كبسة بتحطها بالسلة، وبينكتب قديش دفع الزبون */
function SiteList({ taken, onAdd }: { taken: Set<string>; onAdd: (o: SiteOp) => void }) {
  const m = useMoney();
  const { data, error, reload } = useLoad(() => api.get<SiteOp[]>("/pos/services/to-sell"));
  const sync = useSites(reload);
  const left = data?.filter((o) => !taken.has(o.provider + o.ref)) ?? [];
  return (
    <div className="card site-list">
      <div className="spread"><h3>من المواقع</h3>{sync && <button type="button" onClick={sync}>حدّث</button>}</div>
      <p className="muted">أخذت من الزبون زيادة أو بالدين؟ اكبس ع العملية واكتب كم دفع. الباقي محسوب بسعر الموقع لحاله.</p>
      <ErrorBox error={error} />
      {data && !left.length && <p className="muted">ما في عمليات جديدة من مبارح لليوم.</p>}
      <div className="site-rows">{left.map((o) => (
        <button type="button" key={o.provider + o.ref} onClick={() => onAdd(o)}>
          <span><b>{SITES[o.provider]}</b> · {o.name}</span><b>{m(o.amount)}</b>
          <small className="muted">{o.at.slice(8, 10)}/{o.at.slice(5, 7)} {o.at.slice(11)} · <bdi>{o.phone}</bdi></small><small className="good">الربح {m(o.profit)}</small>
        </button>
      ))}</div>
    </div>
  );
}

function SideForm({ onAdd }: { onAdd: (s: Omit<ServiceLine, "key">) => void }) {
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const value = round(Number(amount));
  return (
    <form className="card service-form" onSubmit={(e) => {
      e.preventDefault();
      if (!(value > 0) || !note.trim()) return;
      onAdd({ plan: "side", label: "ربح جانبي", amount: value, note: note.trim(), profit: value });
      setAmount(""); setNote("");
    }}>
      <p className="muted">شغلة كل مبلغها ربح، مثل نقل صور أو تنزيل برنامج.</p>
      <div className="form">
        <Field label="عن شو؟"><input autoFocus value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <Field label="المبلغ"><input type="number" step="0.01" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
      </div>
      <div className="actions"><button className="primary" disabled={!(value > 0) || !note.trim()}><Plus size={18} /> ضيف للسلة</button></div>
    </form>
  );
}

export default function Till() {
  const m = useMoney();
  const { me } = useShop();
  const { data, error: loadError, reload } = useLoad(() => api.get<TillHome>("/pos/home"));
  const [tab, setTab] = useState<"goods" | "services" | "side">("goods");
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [cart, setCart] = useState<Line[]>([]);
  const [services, setServices] = useState<ServiceLine[]>([]);
  const [pay, setPay] = useState(EMPTY);
  const [done, setDone] = useState<Receipt | null>(null);
  /** رقم المنتج المفتوحة معلوماته تحت اسمه بالسلة. سعر الجملة ما بيبان غير بهاي الكبسة */
  const [info, setInfo] = useState<number | null>(null);
  const { busy, error, act, setError } = useAction();
  const search = useRef<HTMLInputElement>(null);
  const basket = useRef<HTMLElement>(null);
  /** نفس السلة بتنحفظ مرة وحدة حتى لو النت قطع والكبسة انعادت */
  const key = useRef(crypto.randomUUID());
  const count = useRef(0);

  const products = data?.products ?? [];
  const short = !!me!.shop.sell_short;
  const categories = useMemo(() => {
    const n = new Map<string, number>();
    for (const p of products) if (p.category) n.set(p.category, (n.get(p.category) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  }, [products]);
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const rank = new Map(data?.best.map((id, i) => [id, i]));
    return products
      .filter((p) => (!category || p.category === category) && words.every((w) => `${p.name} ${p.category ?? ""} ${p.tl_code ?? ""} ${p.scan_code ?? ""} ${p.barcode ?? ""}`.toLowerCase().includes(w)))
      .sort((a, b) => Number(b.quantity > 0) - Number(a.quantity > 0) || (rank.get(a.id) ?? 1e6) - (rank.get(b.id) ?? 1e6));
  }, [products, q, category, data?.best]);

  // منتج إله كم صنف موجود: كبسة وحدة، والصنف بينختار بعدها. البحث اللي بيلاقي صنف واحد بيعرضه لحاله
  const tiles = useMemo(() => {
    const by = new Map<number, TillProduct[]>();
    for (const p of shown) by.set(p.family, [...(by.get(p.family) ?? []), p]);
    return [...by.values()];
  }, [shown]);
  const [family, setFamily] = useState<number | null>(null);
  const kinds = family === null ? [] : shown.filter((p) => p.family === family);

  const inCart = new Map(cart.map((l) => [l.product.id, l.quantity]));
  const have = (p: TillProduct) => (inCart.has(p.id) ? `بالسلة ${inCart.get(p.id)}${p.quantity > 0 ? ` من ${p.quantity}` : ""}` : p.quantity > 0 ? `عندك ${p.quantity}` : "مكتوب خلصان");
  const add = (product: TillProduct) => {
    setError(null);
    if (!short && (inCart.get(product.id) ?? 0) >= product.quantity) { toast(`ما ضل غير ${product.quantity} من "${product.name}"`); return; }
    setCart((c) => c.some((l) => l.product.id === product.id)
      ? c.map((l) => (l.product.id === product.id ? { ...l, quantity: l.quantity + 1 } : l))
      : [...c, { product, quantity: 1, price: product.sell_price > 0 ? String(product.sell_price) : "" }]);
  };
  const change = (id: number, patch: Partial<Line>) => setCart((c) => c.map((l) => (l.product.id === id ? { ...l, ...patch } : l)));
  // السكانر بيكتب الباركود وبيكبس Enter
  const enter = () => {
    const code = q.trim();
    if (!code) return;
    const hit = products.find((p) => p.scan_code === code || p.tl_code === code.toUpperCase()) ?? (!/^TL[0-9]+$/i.test(code) && shown.length === 1 ? shown[0] : null);
    if (hit) { add(hit); setQ(""); } else if (!shown.length) toast("ما في منتج بهاد الاسم أو الباركود");
  };

  const goods = cart.reduce((n, l) => n + l.quantity * Number(l.price), 0);
  const extra = services.reduce((n, s) => n + s.amount, 0);
  const total = round(Math.max(0, goods - Number(pay.discount)) + extra);
  const paid = pay.paid === "" ? total : Number(pay.paid);
  const owed = round(total - paid);
  const empty = !cart.length && !services.length;
  const clear = () => { setCart([]); setInfo(null); setServices([]); setPay(EMPTY); setError(null); key.current = crypto.randomUUID(); };

  const sell = () => act(async () => {
    const r = await api.post<Receipt>("/pos/checkout", {
      key: key.current, items: cart.map((l) => ({ product_id: l.product.id, quantity: l.quantity, unit_price: l.price })),
      services: services.map(({ plan, amount, note, op }) => (op ? { op: { provider: op.provider, ref: op.ref }, amount } : { plan, amount, note })), discount: pay.discount || 0, paid: pay.paid === "" ? null : pay.paid,
      payment_method: pay.method, customer_name: pay.name, customer_phone: pay.phone, due_date: owed > 0 ? pay.due || null : null,
    });
    clear();
    setDone(r);
    if (r.low.length) toast(`قرّب يخلص: ${r.low.map((x) => x.name).join("، ")}`);
    reload();
  });
  const next = () => { setDone(null); setTab("goods"); if (TOUCH) window.scrollTo(0, 0); else setTimeout(() => search.current?.focus()); };

  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.key === "F2") { e.preventDefault(); if (done) next(); else { setTab("goods"); setTimeout(() => search.current?.select()); } }
      if (e.key === "F9" && !done && !empty) { e.preventDefault(); void sell(); }
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  });

  return (
    <div className="pos">
      <section>
        <div className="toolbar">
          <h1>نقطة البيع</h1><span className="spacer" />
          <div className="chips tabs">{([["goods", "البضاعة"], ["services", "الخدمات"], ["side", "ربح جانبي"]] as const).map(([k, label]) => <button key={k} aria-pressed={tab === k} className={tab === k ? "primary" : ""} onClick={() => setTab(k)}>{label}</button>)}</div>
        </div>
        {!!data?.moving && <Link className="notice" to="/shop/move">{data.moving} منتج من البرنامج القديم بيستنوا اختيارك ←</Link>}
        {!!data?.short && <Link className="notice" to="/shop/count?short">{data.short === 1 ? "منتج انباع" : `${data.short} منتجات انباعوا`} أكثر من الكمية المكتوبة. عدّ الموجود واكتبه ←</Link>}
        <button className="to-cart" onClick={() => basket.current?.scrollIntoView({ behavior: "smooth" })}><ShoppingCart size={18} /> السلة: {m(total)}</button>
        {tab === "services" && <>
          <SiteList key={key.current} taken={new Set(services.flatMap((s) => (s.op ? [s.op.provider + s.op.ref] : [])))}
            onAdd={(o) => setServices((l) => [...l, { key: ++count.current, plan: "", label: `${SITES[o.provider]} · ${o.name}`, note: o.phone, amount: o.amount, typed: String(o.amount), profit: o.profit, op: o }])} />
          <ServiceForm onAdd={(s) => setServices((l) => [...l, { ...s, key: ++count.current }])} />
        </>}
        {tab === "side" && <SideForm onAdd={(s) => setServices((l) => [...l, { ...s, key: ++count.current }])} />}
        {tab === "goods" && (
          <>
            <input ref={search} autoFocus={!TOUCH} className="big-search" placeholder="اكتب اسم المنتج أو امسح الباركود" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && enter()} />
            <div className="chips"><button className={category ? "" : "primary"} onClick={() => setCategory("")}>الكل</button>{categories.map((c) => <button key={c} className={c === category ? "primary" : ""} onClick={() => setCategory(c)}>{c}</button>)}</div>
            <ErrorBox error={loadError} />
            {!data && !loadError && <Skeleton />}
            {data && !shown.length && <p className="muted">{products.length ? "ما في منتج مطابق عندك بالمحل." : "ما في بضاعة بالمحل لسا."}</p>}
            <div className="products-grid">
              {tiles.slice(0, SHOWN).map((list) => { const p = list[0]; return list.length > 1 ? (
                <button key={p.family} className={`pcard ${list.some((x) => inCart.has(x.id)) ? "picked" : ""}`} onClick={() => setFamily(p.family)}>
                  <Picture name={p.name} url={p.image_url} />
                  <span className="name">{list.find((x) => x.family_name)?.family_name ?? p.name}</span>
                  <span className="price">{list.length} أصناف</span>
                  <small className="muted">عندك {list.reduce((n, x) => n + Math.max(0, x.quantity), 0)}</small>
                </button>
              ) : (
                <button key={p.id} className={`pcard ${inCart.has(p.id) ? "picked" : ""}`} onClick={() => add(p)}>
                  <Picture name={p.name} url={p.image_url} />
                  <span className="name">{p.name}</span>
                  <span className="price">{p.sell_price > 0 ? m(p.sell_price) : "بدون سعر"}</span>
                  <small className={p.quantity <= 0 ? "untold" : p.quantity <= 3 ? "stock-low" : "muted"}>{have(p)}</small>
                </button>
              ); })}
            </div>
            {tiles.length > SHOWN && <p className="muted">ظاهر {SHOWN} من {tiles.length}، اكتب بالبحث لتلاقي الباقي.</p>}
          </>
        )}
      </section>
      <section ref={basket} className="card cart">
        <div className="toolbar"><h2><ShoppingCart size={20} /> السلة</h2><span className="spacer" />{!empty && <button className="ghost" onClick={clear}>فضّيها</button>}</div>
        {empty && <p className="muted">اكبس على منتج أو امسح باركوده.</p>}
        {cart.map((l) => (
          <div key={l.product.id} className="cart-item">
            <button className="ghost item-name" title="السعر والجملة والمتوفر" aria-expanded={info === l.product.id} onClick={() => setInfo(info === l.product.id ? null : l.product.id)}>{l.product.name}</button>
            <button className="ghost" aria-label="شيل من السلة" onClick={() => setCart((c) => c.filter((x) => x !== l))}><Trash2 size={16} /></button>
            {info === l.product.id && (
              <dl className="item-info">
                <div><dt>سعر البيع</dt><dd>{l.product.sell_price > 0 ? m(l.product.sell_price) : "بدون سعر"}</dd></div>
                <div><dt>سعر الجملة</dt><dd>{l.product.cost_price > 0 ? m(l.product.cost_price) : "مش مكتوب"}</dd></div>
                <div><dt>المتوفر</dt><dd className={l.product.quantity > 0 ? "good" : "untold"}>{l.product.quantity}</dd></div>
              </dl>
            )}
            <div className="qty">
              <button aria-label="نقّص" disabled={l.quantity <= 1} onClick={() => change(l.product.id, { quantity: l.quantity - 1 })}><Minus size={14} /></button><b>{l.quantity}</b>
              <button aria-label="زيد" disabled={!short && l.quantity >= l.product.quantity} onClick={() => change(l.product.id, { quantity: l.quantity + 1 })}><Plus size={14} /></button>
              ×<input aria-label="سعر القطعة" type="number" step="0.01" min="0" value={l.price} onChange={(e) => change(l.product.id, { price: e.target.value })} />
            </div>
            <b>{m(l.quantity * Number(l.price))}</b>
          </div>
        ))}
        {services.map((s) => (
          <div key={s.key} className="cart-item">
            <span>{s.label}{s.note && <small className="muted"> · {s.note}</small>}</span>
            <button className="ghost" aria-label="شيل من السلة" onClick={() => setServices((x) => x.filter((y) => y !== s))}><Trash2 size={16} /></button>
            {s.op ? <label className="qty">دفع الزبون <input autoFocus type="number" step="0.01" min="0" value={s.typed} onFocus={(e) => e.target.select()} onChange={(e) => setServices((l) => l.map((x) => (x === s ? { ...x, typed: e.target.value, amount: round(Number(e.target.value)) } : x)))} />
              <small className={s.amount < s.op.cost ? "bad" : "good"}>الربح {m(round(s.amount - s.op.cost))}</small></label> : <span />}<b>{m(s.amount)}</b>
          </div>
        ))}
        <div className="row">
          <Field label="خصم على البضاعة"><input type="number" step="0.01" min="0" disabled={!cart.length} value={pay.discount} onChange={(e) => setPay({ ...pay, discount: e.target.value })} /></Field>
          <Field label="طريقة الدفع"><select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>{Object.entries(METHODS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></Field>
        </div>
        <div className="total-line"><span>المجموع</span><span className="total">{m(total)}</span></div>
        <Field label="المدفوع (فاضي = كامل)">
          <div className="row paid"><input type="number" step="0.01" min="0" placeholder={String(total)} value={pay.paid} onChange={(e) => setPay({ ...pay, paid: e.target.value })} /><button disabled={empty} onClick={() => setPay({ ...pay, paid: "0" })}>كله دين</button></div>
        </Field>
        {owed < 0 && <div className="change">رجّع للزبون <b>{m(-owed)}</b></div>}
        {owed > 0 && <div className="untold">الباقي دين: <b>{m(owed)}</b></div>}
        <CustomerFields people={data?.customers ?? []} need={owed > 0} value={pay} onChange={({ name, phone }) => setPay({ ...pay, name, phone })} />
        {owed > 0 && <Field label="موعد السداد (مش لازم)"><input type="date" value={pay.due} onChange={(e) => setPay({ ...pay, due: e.target.value })} /></Field>}
        <ErrorBox error={error} />
        <button className="primary sell" disabled={empty || busy} onClick={sell}>{busy ? "لحظة..." : "بيع"} <kbd>F9</kbd></button>
      </section>
      {kinds.length > 0 && (
        <Modal title={kinds.find((p) => p.family_name)?.family_name ?? kinds[0].name} onClose={() => setFamily(null)}>
          <div className="swap-list">{kinds.map((p) => (
            <button key={p.id} onClick={() => { add(p); setFamily(null); setQ(""); if (!TOUCH) search.current?.focus(); }}>
              <span className="mini"><Picture name={p.name} url={p.image_url} /></span>
              <span className="long"><b>{p.kind ?? "عادي"}</b><small className={p.quantity > 0 ? "muted" : "untold"}>{have(p)}</small></span>
              <span>{p.sell_price > 0 ? m(p.sell_price) : "بدون سعر"}</span>
            </button>
          ))}</div>
        </Modal>
      )}
      {done && (
        <Modal title={done.sale ? `انباعت، فاتورة #${done.sale.id}` : "انسجلت الخدمة"} onClose={next}>
          <CircleCheck className="success" size={54} />
          <p className="sold">المجموع <b>{m(done.total)}</b>{done.change > 0 && <> · رجّع للزبون <b>{m(done.change)}</b></>}{done.owed > 0 && <> · دين على {done.customer_name ?? done.customer_phone} <b>{m(done.owed)}</b></>}</p>
          <div className="actions"><button className="primary" autoFocus onClick={next}>بيعة جديدة <kbd>F2</kbd></button><button onClick={() => printSale(me!.shop, done)}><Printer size={18} /> اطبع الفاتورة</button></div>
        </Modal>
      )}
    </div>
  );
}
