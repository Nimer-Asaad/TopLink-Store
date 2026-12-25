import { useEffect, useState, type DragEvent } from "react";
import { MapPin, MessageCircle, NotebookPen, Phone, Trash2, Undo2 } from "lucide-react";
import { api } from "../api";
import { ordersChanged } from "../orders";
import { useShop } from "../shop";
import { dayBefore } from "../till/shared";
import type { CustomerOrder, Told } from "../types";
import { ErrorBox, Modal, Skeleton, toast, useLoad, useMoney } from "../ui";

type Status = CustomerOrder["status"];
/** ليش انلغى: كان تجربة، أو الزبون رجّع البضاعة بعد ما تسلّمها */
type Why = { trial?: boolean; goods?: boolean };
const COLUMNS = [["pending", "جديدة"], ["confirmed", "انطلبت من مستودع الشركة"], ["arrived", "وصلت المحل"], ["shipped", "طلعت توصيل"], ["completed", "تسلّمت"]] as const;
const ACTIONS: Partial<Record<Status, string>> = { confirmed: "طلبته من مستودع الشركة", arrived: "وصل المحل", shipped: "طلع توصيل", completed: "تم التسليم والدفع" };
/** رسالة جاهزة إذا صاحب المتجر بدو يحكي مع الزبون بنفسه */
const NEWS: Partial<Record<Status, string>> = { confirmed: "تأكد وطلبناه", arrived: "وصل المحل", shipped: "طلع للتوصيل", completed: "تسلّم، شكراً إلك", cancelled: "انلغى" };
/** أقل من مهلة السيرفر (10 ثواني) */
const UNDO = 8000;
const POLL = 15000;

const time = (stamp: string) => new Date(stamp.replace(" ", "T") + "Z");
const shortTime = (stamp: string) => time(stamp).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" });

/** من وإلى لكل كبسة تاريخ */
const PERIODS: [string, (today: string) => [string, string]][] = [
  ["اليوم", (t) => [t, t]],
  ["مبارح", (t) => [dayBefore(t, 1), dayBefore(t, 1)]],
  ["آخر 7 أيام", (t) => [dayBefore(t, 6), t]],
  ["هاد الشهر", (t) => [t.slice(0, 8) + "01", t]],
  ["الشهر اللي فات", (t) => { const end = dayBefore(t.slice(0, 8) + "01", 1); return [end.slice(0, 8) + "01", end]; }],
  ["الكل", () => ["", ""]],
];

/** الموجود بالمحل بيطلع توصيل دغري */
function nextStep(o: CustomerOrder): Status | null {
  const leave = o.fulfillment === "delivery" ? "shipped" : "completed";
  if (o.status === "pending") return o.in_shop ? leave : "confirmed";
  if (o.status === "confirmed") return "arrived";
  if (o.status === "arrived") return leave;
  return o.status === "shipped" ? "completed" : null;
}

export function ToldLine({ told, phone, text }: { told: Told; phone: string; text: string }) {
  if (!told) return null;
  if (told === "yes") return <small className="muted">✓ البوت خبّر الزبون</small>;
  return (
    <small className="untold">
      {told === "never_wrote" ? "الزبون ما كتب للبوت قبل، فما وصله خبر." : "مر يوم على آخر رسالة من الزبون، فما وصله خبر."}{" "}
      <a href={`https://wa.me/${phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>احكي معه</a>
    </small>
  );
}

function StageNews({ o }: { o: CustomerOrder }) {
  if (o.status === "pending") return null;
  if (o.stage_sent === o.status) return <ToldLine told={o.customer_told} phone={o.customer_phone} text={`مرحبا، طلبك رقم ${o.id} من TopLink Store ${NEWS[o.status]}.`} />;
  if (Date.now() - time(o.updated_at).getTime() < 120_000) return null;
  return <small className="untold">الخبر لسا ما وصل للبوت</small>;
}

function Notes({ o, reload }: { o: CustomerOrder; reload: () => void }) {
  const [text, setText] = useState("");
  const [send, setSend] = useState(false);
  const [busy, setBusy] = useState(false);
  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try { await work(); reload(); } catch (e) { toast((e as Error).message); }
    setBusy(false);
  };
  return (
    <section className="notes">
      <h4>ملاحظات</h4>
      {o.notes.map((n) => (
        <div key={n.id} className="note">
          <div>{n.text}<small className="muted">{shortTime(n.created_at)} · {n.send ? "للزبون" : "إلك بس"}</small>
            <ToldLine told={n.told} phone={o.customer_phone} text={n.text} /></div>
          {!n.send && <button className="ghost" aria-label="حذف الملاحظة" disabled={busy} onClick={() => act(() => api.del("/order-notes/" + n.id))}><Trash2 size={16} /></button>}
        </div>
      ))}
      <form onSubmit={(e) => { e.preventDefault(); void act(async () => { await api.post(`/customer-orders/${o.id}/notes`, { text, send }); setText(""); setSend(false); }); }}>
        <textarea rows={2} required maxLength={1000} aria-label="ملاحظة جديدة" placeholder="اكتب ملاحظة" value={text} onChange={(e) => setText(e.target.value)} />
        <div className="toolbar">
          <label><input type="checkbox" checked={send} onChange={(e) => setSend(e.target.checked)} /> ابعثها للزبون</label>
          <span className="spacer" />
          <button className={send ? "primary" : ""} disabled={busy || !text.trim()}>{busy ? "لحظة..." : send ? "احفظ وابعث" : "احفظ"}</button>
        </div>
      </form>
    </section>
  );
}

type Item = CustomerOrder["items"][number];
/** من وين القطعة: "المحل" أو اسم المورد. فاضي = ما بنعرف */
function sourceOf(i: Item): string {
  const shop = i.own && i.shop === undefined ? i.quantity : (i.shop ?? 0), rest = i.quantity - shop, other = i.own ? "ناقص من المحل" : i.supplier;
  if (!rest) return "المحل";
  if (!shop) return other ?? "";
  return `المحل (${shop})، ${other ?? "مورد"} (${rest})`;
}

function OrderDialog({ o, move, reload, onClose }: { o: CustomerOrder; move: (o: CustomerOrder, to: Status, back?: boolean, why?: Why) => void; reload: () => void; onClose: () => void }) {
  const m = useMoney();
  const open = o.status !== "completed" && o.status !== "cancelled";
  const [cancelling, setCancelling] = useState(false);
  /** قطع المورد وصلت، فالإلغاء بيسأل وين راحت */
  const fromSupplier = (o.status === "arrived" || o.status === "shipped") && o.items.some((i) => !i.own && (i.shop ?? 0) < i.quantity);
  const [busy, setBusy] = useState(false);
  const take = async (line: number) => {
    setBusy(true);
    try { await api.post(`/customer-orders/${o.id}/from-shop`, { line }); reload(); } catch (e) { toast((e as Error).message); }
    setBusy(false);
  };
  return (
    <Modal title={`الطلب #${o.id} · ${o.customer_name || o.customer_phone}`} onClose={onClose} wide>
      <div className="order">
        <p className="muted">{shortTime(o.created_at)} · {o.source === "website" ? "من الموقع" : "من الواتساب"} · {o.status_label}</p>
        <div className="contact">
          <a href={"tel:+" + o.customer_phone}><Phone size={16} /> <bdi dir="ltr">{o.customer_phone}</bdi></a>
          <a href={"https://wa.me/" + o.customer_phone} target="_blank" rel="noopener noreferrer"><MessageCircle size={16} /> واتساب</a>
          <span><MapPin size={16} /> {o.fulfillment === "delivery" ? [o.area, o.address].filter(Boolean).join(" · ") : "استلام من المحل"}</span>
        </div>
        {o.note && <p>📝 من الزبون: {o.note}</p>}
        <table>
          <tbody>
            {o.items.map((i, n) => <tr key={n}><td>{i.name}<small className="muted from">{sourceOf(i) ? `من: ${sourceOf(i)}` : "ما كتبت من مين"}{i.shop_name && i.shop_name !== i.name && <> · اسمه عندك <bdi>{i.shop_name}</bdi></>}{i.supplier && sourceOf(i) !== "المحل" && i.supplier_code && <> · رقمه عندهم <bdi>{i.supplier_code}</bdi></>}</small>
              {i.near && <div className="near">📦 عندك منه بالمحل {i.near.quantity}: <bdi>{i.near.name}</bdi>. تأكد من اللون. <button disabled={busy} onClick={() => take(n)}>خذه من المحل</button></div>}</td><td>{i.quantity} ×</td><td>{m(i.unit_price)}</td></tr>)}
            {o.delivery_fee > 0 && <tr><td colSpan={2}>التوصيل</td><td>{m(o.delivery_fee)}</td></tr>}
            <tr><td colSpan={2}><b>المجموع</b></td><td><b>{m(o.total)}</b></td></tr>
          </tbody>
        </table>
        {open && o.in_shop && <p>📦 موجود عندك بالمحل</p>}
        {open && o.when && <p>🚚 موعد التوصيل بعد ما يصير بالمحل: {o.when}</p>}
        <StageNews o={o} />
        {open && (
          <div className="actions">
            <label className="muted">وين صار؟{" "}
              <select value={o.status} onChange={(e) => move(o, e.target.value as Status)}>{COLUMNS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select>
            </label>
            {!cancelling && <button className="danger" onClick={() => (fromSupplier ? setCancelling(true) : move(o, "cancelled"))}>إلغاء الطلب</button>}
            {cancelling && <><span className="muted">الزبون بيوصله خبر. وين صارت قطع المورد؟</span>
              <button className="danger" onClick={() => move(o, "cancelled", false, { goods: false })}>رجعت للمورد</button>
              <button className="danger" onClick={() => move(o, "cancelled", false, { goods: true })}>ضلت بالمحل</button>
              <button className="ghost" onClick={() => setCancelling(false)}>لا تلغي</button></>}
          </div>
        )}
        {o.status === "completed" && (cancelling ? (
          <div className="actions">
            <span className="muted">البيعة وربحها بينشالوا من التقارير، والزبون ما بيوصله خبر. إذا القطع ضلت بالمحل، المورد بضل إله ثمنها والمحل بيتحمّلها.</span>
            <button className="danger" onClick={() => move(o, "cancelled", false, { goods: true })}>رجّع البضاعة للمحل</button>
            <button className="danger" onClick={() => move(o, "cancelled", false, { goods: false })}>انلغى بدون بضاعة</button>
          </div>
        ) : <div className="actions"><button onClick={() => setCancelling(true)}>إلغاء بعد التسليم</button></div>)}
        {!o.trial && <button className="ghost" onClick={() => confirm(`الطلب #${o.id} كان تجربة؟ بيطلع من كل التقارير، والزبون ما بيوصله خبر.`) && move(o, "cancelled", false, { trial: true })}>كان تجربة</button>}
        {!!o.trial && <span className="badge">تجربة</span>}
        <Notes key={o.id} o={o} reload={reload} />
      </div>
    </Modal>
  );
}

export default function Orders() {
  const m = useMoney();
  const { me } = useShop();
  const [cancelled, setCancelled] = useState(false);
  const [period, setPeriod] = useState("هاد الشهر");
  const [from, to] = PERIODS.find(([label]) => label === period)![1](new Intl.DateTimeFormat("en-CA", { timeZone: me!.shop.timezone }).format());
  const { data, error, reload } = useLoad(() => api.get<CustomerOrder[]>("/customer-orders?" + (cancelled ? "status=cancelled" : "board=1") + `&from=${from}&to=${to}`), [cancelled, from, to]);
  const [tab, setTab] = useState<Status>("pending");
  const [openId, setOpenId] = useState<number | null>(null);
  const [over, setOver] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [undo, setUndo] = useState<{ o: CustomerOrder; to: Status } | null>(null);

  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) reload(); }, POLL);
    window.addEventListener("orders", reload);
    return () => { clearInterval(timer); window.removeEventListener("orders", reload); };
  }, [reload]);
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), UNDO);
    return () => clearTimeout(timer);
  }, [undo]);

  const move = async (o: CustomerOrder, to: Status, back = false, why?: Why) => {
    if ((to === o.status && !why) || busy) return;
    if (to === "completed" && !confirm(`الطلب #${o.id}: تسلّم وقبضت ${m(o.total)}؟ بتنسجل بيعة.`)) return;
    if (to === "cancelled" && !why && !confirm(`إلغاء الطلب #${o.id}؟ الزبون بيوصله خبر.`)) return;
    setBusy(true);
    try {
      const { profit } = await api.post<{ profit?: number }>(`/customer-orders/${o.id}/move`, { status: to, ...why });
      const final = to === "completed" || to === "cancelled";
      if (to === "completed") toast(`✅ انسجلت بيعة — الربح ${m(profit)}`);
      if (to === "cancelled") toast("انلغى الطلب. بتتراجع عنه من سجل العمليات");
      if (final) setOpenId(null);
      setUndo(back || final ? null : { o, to });
    } catch (e) {
      toast((e as Error).message);
    }
    setBusy(false);
    ordersChanged();
  };
  const drop = (e: DragEvent, to: Status) => {
    e.preventDefault();
    setOver(null);
    const o = data?.find((x) => String(x.id) === e.dataTransfer.getData("text/plain"));
    if (o) void move(o, to);
  };

  const card = (o: CustomerOrder) => {
    const next = nextStep(o);
    return (
      <article key={o.id} className="ticket" draggable={!!next} onDragStart={(e) => { e.dataTransfer.setData("text/plain", String(o.id)); e.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => setOver(null)}>
        <div className="open" role="button" tabIndex={0} onClick={() => setOpenId(o.id)} onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) setOpenId(o.id); }}>
          <div className="top"><b>#{o.id} · {o.customer_name || o.customer_phone}</b><b className="price">{m(o.total)}</b></div>
          <span className="what">{o.items.map((i) => (i.quantity > 1 ? `${i.quantity} × ` : "") + i.name).join("، ")}</span>
          <small className="muted">{o.area || (o.fulfillment === "delivery" ? o.address : "استلام من المحل")} · {shortTime(o.created_at)}</small>
          {o.status === "completed" && <small className="muted">تسلّم: {shortTime(o.updated_at)}</small>}
          {o.status === "cancelled" && <small className="muted">انلغى: {shortTime(o.updated_at)}</small>}
          {o.status !== "cancelled" && !(o.status === "pending" && o.in_shop) && o.items.some(sourceOf) && <small className="muted">من: {[...new Set(o.items.map((i) => sourceOf(i) || "مش مكتوب"))].join("، ")}</small>}
          {o.status === "pending" && o.in_shop && <small className="here">موجود عندك بالمحل</small>}
          {o.notes.length > 0 && <small className="last"><NotebookPen size={14} /> {o.notes.at(-1)!.text}</small>}
          <StageNews o={o} />
        </div>
        {next && <button className="primary" disabled={busy} onClick={() => move(o, next)}>{ACTIONS[next]}</button>}
      </article>
    );
  };

  const [query, setQuery] = useState("");
  const search = query.trim().toLowerCase().replace(/^#/, "");
  const visible = data?.filter((order) =>
    [String(order.id), order.customer_name, order.customer_phone]
      .some((value) => value?.toLowerCase().includes(search)),
  );
  const opened = data?.find((o) => o.id === openId);
  return (
    <>
      <div className="toolbar"><h1>الطلبات</h1><span className="spacer" />
        <input type="search" aria-label="بحث بالطلبات" placeholder="رقم الطلب، اسم الزبون، أو هاتفه" value={query} onChange={(event) => setQuery(event.target.value)} />
        <button onClick={() => { setOpenId(null); setCancelled(!cancelled); }}>{cancelled ? "رجوع للوحة" : "الطلبات الملغية"}</button>
      </div>
      <div className="chips sources" role="group" aria-label="التاريخ">
        {PERIODS.map(([label]) => <button key={label} aria-pressed={period === label} className={period === label ? "primary" : ""} onClick={() => setPeriod(label)}>{label}</button>)}
      </div>
      <p className="muted">{cancelled ? "حسب يوم الإلغاء." : "التاريخ للطلبات اللي تسلّمت. الطلبات اللي لسا ما خلصت بتضل ظاهرة كلها."}</p>
      <ErrorBox error={error} />
      {!data && !error && <Skeleton />}
      {visible && cancelled && (visible.length ? <div className="column alone">{visible.filter((o) => o.status === "cancelled").map(card)}</div> : <p className="muted">ما في طلبات ملغية مطابقة</p>)}
      {visible && !cancelled && (
        <>
          <div className="chips stages">
            {COLUMNS.map(([k, label]) => <button key={k} aria-pressed={tab === k} className={tab === k ? "primary" : ""} onClick={() => setTab(k)}>{label} {visible.filter((o) => o.status === k).length || ""}</button>)}
          </div>
          <div className="board">
            {COLUMNS.map(([k, label]) => {
              const orders = visible.filter((o) => o.status === k);
              return (
                <section key={k} aria-label={label} className={`column${tab === k ? " shown" : ""}${over === k ? " over" : ""}`}
                  onDragOver={(e) => { e.preventDefault(); if (over !== k) setOver(k); }} onDrop={(e) => drop(e, k)}>
                  <h3>{label} <span className="muted">{orders.length || ""}</span></h3>
                  {orders.map(card)}
                  {!orders.length && <p className="muted none">ما في طلبات هون</p>}
                </section>
              );
            })}
          </div>
        </>
      )}
      {opened && <OrderDialog o={opened} move={move} reload={reload} onClose={() => setOpenId(null)} />}
      {undo && (
        <div className="undo" role="status">
          <span>الطلب #{undo.o.id}: {ACTIONS[undo.to] ?? "رجع جديد"}</span>
          <button onClick={() => { void move({ ...undo.o, status: undo.to }, undo.o.status, true); }}><Undo2 size={17} /> تراجع</button>
        </div>
      )}
    </>
  );
}
