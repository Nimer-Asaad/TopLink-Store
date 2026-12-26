// طباعة: بنرسم الورقة بعنصر ‎#print-root‎ وبنفتح نافذة الطباعة. الحجم من الإعدادات: 80 ملم أو A4.
import qrcode from "qrcode-generator";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Shop } from "../types";
import { localPhone, METHODS, when } from "./shared";
import type { Account, Entry, Profile, PurchaseBill, Receipt, Repair, Sale } from "./types";

let root: Root | null = null;
type Size = "80mm" | "a4" | "sticker";

function print(node: ReactNode, size: Size) {
  let host = document.getElementById("print-root");
  if (!host) { host = document.createElement("div"); host.id = "print-root"; document.body.appendChild(host); }
  host.className = { "80mm": "fmt-80", a4: "fmt-a4", sticker: "fmt-sticker" }[size];
  root ??= createRoot(host);
  root.render(node);
  // بعد ما تنرسم بنقيس طولها: ورق الطابعة الحرارية متصل، فطول الصفحة قد الفاتورة
  setTimeout(() => {
    const style = document.getElementById("print-page-style") ?? document.head.appendChild(Object.assign(document.createElement("style"), { id: "print-page-style" }));
    if (size === "a4") style.textContent = "@page { size: A4; margin: 14mm; }";
    else if (size === "sticker") style.textContent = "@page { size: 72mm 51mm; margin: 0; }";
    else {
      host.style.cssText = "display:block;position:absolute;left:-10000px;top:0";
      style.textContent = `@page { size: 80mm ${Math.ceil((host.scrollHeight * 25.4) / 96) + 8}mm; margin: 3mm 4mm; }`;
      host.style.cssText = "";
    }
    window.print();
  }, 150);
}

const money = (n: number, shop: Shop) => `${(Math.round(n * 100) / 100).toLocaleString("en-US")} ${shop.currency}`;
const Line = ({ label, value, className = "" }: { label: string; value: ReactNode; className?: string }) => <div className={`r-row ${className}`}><span>{label}</span><span>{value}</span></div>;

function Paper({ shop, title, date, children }: { shop: Shop; title: string; date?: string; children: ReactNode }) {
  const phone = shop.receipt_phone || shop.store_contact;
  return (
    <div className="receipt">
      <div className="r-shop">{shop.name}</div>
      {shop.receipt_address && <div className="r-c">{shop.receipt_address}</div>}
      {phone && <div className="r-c" dir="ltr">{localPhone(phone)}</div>}
      <div className="r-title">{title}</div>
      {date && <div className="r-c" dir="ltr">{when(date)}</div>}
      {children}
      <div className="r-foot">{shop.receipt_footer || "شكراً لزيارتكم"}</div>
    </div>
  );
}
const Customer = ({ name, phone }: { name: string | null; phone: string | null }) => (name || phone ? <Line label="الزبون" value={<>{name} <bdi dir="ltr">{localPhone(phone)}</bdi></>} /> : null);

/** فاتورة بيع: من نقطة البيع دغري، أو من شاشة الفواتير */
export function printSale(shop: Shop, r: Pick<Receipt, "sale" | "services" | "total" | "paid" | "owed" | "customer_name" | "customer_phone"> & { change?: number }) {
  const m = (n: number) => money(n, shop);
  const size = shop.receipt_format === "a4" ? "a4" : "80mm";
  const { sale } = r;
  print(
    <Paper shop={shop} title={sale ? `فاتورة بيع #${sale.id}` : "وصل خدمة"} date={sale?.created_at ?? r.services[0]?.created_at}>
      <Customer name={r.customer_name} phone={r.customer_phone} />
      <table className="r-items">
        <thead><tr><th>الصنف</th><th>كمية</th><th>السعر</th><th>المجموع</th></tr></thead>
        <tbody>
          {sale?.items.map((i) => <tr key={i.id}><td>{i.name}</td><td>{i.quantity}</td><td>{i.unit_price}</td><td>{i.quantity * i.unit_price}</td></tr>)}
          {r.services.map((s) => <tr key={"s" + s.id}><td colSpan={3}>{s.category === "side" ? s.note || s.provider : [s.provider, s.note, s.reference].filter(Boolean).join(" · ")}</td><td>{s.amount}</td></tr>)}
        </tbody>
      </table>
      {!!sale?.discount && <Line label="الخصم" value={`-${m(sale.discount)}`} />}
      <Line className="r-total" label="المجموع" value={m(r.total)} />
      <Line label={`المدفوع (${METHODS[sale?.payment_method ?? "cash"] ?? sale?.payment_method})`} value={m(r.paid)} />
      {!!r.change && <Line label="رجع للزبون" value={m(r.change)} />}
      {r.owed > 0 && <Line className="r-debt" label="الباقي دين" value={m(r.owed)} />}
    </Paper>, size);
}
/** الفاتورة المحفوظة: المدفوع = المجموع ناقص الدين اللي ضايل */
export const savedReceipt = (sale: Sale) => {
  const services = sale.services.reduce((n, s) => n + s.amount, 0);
  const total = sale.total + services, owed = sale.debt + sale.services_debt;
  return { sale, services: sale.services, total, owed, paid: total - owed, customer_name: sale.customer_name, customer_phone: sale.customer_phone };
};

function Qr({ text }: { text: string }) {
  const qr = qrcode(0, "L");
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  return <svg viewBox={`-2 -2 ${n + 4} ${n + 4}`} shapeRendering="crispEdges"><path d={d} fill="#000" /></svg>;
}

export function printRepair(shop: Shop, r: Repair) {
  const m = (n: number) => money(n, shop);
  const delivered = r.status === "delivered";
  const total = r.price ?? 0;
  print(
    <Paper shop={shop} title={delivered ? `وصل تسليم #${r.id}` : `وصل استلام جهاز #${r.id}`} date={r.created_at}>
      <Customer name={r.customer_name} phone={r.customer_phone} />
      <Line label="الجهاز" value={`${r.device} ${r.model ?? ""}`} />
      {r.imei && <Line label="IMEI" value={<bdi dir="ltr">{r.imei}</bdi>} />}
      <Line label="المشكلة" value={r.issue} />
      {delivered && r.parts.map((p) => <Line key={p.id} label={`${p.name}${p.quantity > 1 ? ` × ${p.quantity}` : ""}`} value={m(p.quantity * p.unit_price)} />)}
      {delivered && r.labor > 0 && <Line label="أجرة التصليح" value={m(r.labor)} />}
      {r.discount > 0 && <Line label="الخصم" value={`-${m(r.discount)}`} />}
      {total > 0 && <Line className="r-total" label={delivered ? "المجموع" : "السعر المتوقع"} value={m(total)} />}
      <Line label={delivered ? "المدفوع" : "المدفوع مقدم"} value={m(delivered ? total - r.debt : r.deposit)} />
      {delivered ? r.debt > 0 && <Line className="r-debt" label="الباقي دين" value={m(r.debt)} /> : total > 0 && <Line className="r-debt" label="الباقي عند التسليم" value={m(Math.max(0, total - r.deposit))} />}
      {!delivered && r.due_at && <Line label="الموعد" value={new Date(r.due_at).toLocaleDateString("en-GB")} />}
      {!delivered && r.customer_phone && shop.store_whatsapp && <div className="r-c r-qr"><Qr text={`https://wa.me/${shop.store_whatsapp.replace(/\D/g, "")}?text=${encodeURIComponent(`رقم التصليح: ${r.id}`)}`} />صوّرها بجوالك وابعث الرسالة، بيوصلك خبر جهازك على الواتساب.</div>}
      {!delivered && <div className="r-terms">جيب هاد الوصل معك وقت الاستلام.</div>}
    </Paper>, shop.receipt_format === "a4" ? "a4" : "80mm");
}

/** سند مرسوم صورة (Voucher.tsx) */
export const printPicture = (shop: Shop, src: string) => print(<img className="r-picture" src={src} alt="" />, shop.receipt_format === "a4" ? "a4" : "80mm");

/** لزقة على الجهاز 7.2 × 5.1 سم */
export function printSticker(r: Repair) {
  print(
    <div className="sticker">
      <b>صيانة #{r.id}</b><span dir="ltr">{when(r.created_at)}</span>
      <div>{r.customer_name} <bdi dir="ltr">{localPhone(r.customer_phone)}</bdi></div>
      <div>{r.device} {r.model}</div>
      {r.imei && <div dir="ltr">{r.imei}</div>}
      <div className="issue">{r.issue}</div>
    </div>, "sticker");
}

export function printCustomer(shop: Shop, p: Profile) {
  const m = (n: number) => money(n, shop);
  const open = p.debts.filter((d) => !d.settled);
  print(
    <Paper shop={shop} title="كشف حساب زبون" date={new Date().toISOString().slice(0, 19)}>
      <Customer name={p.name} phone={p.phone} />
      <table className="r-items">
        <thead><tr><th>التاريخ</th><th>عن شو</th><th>الباقي</th></tr></thead>
        <tbody>{open.map((d) => <tr key={d.id}><td>{d.created_at.slice(0, 10)}</td><td>{d.note}</td><td>{d.remaining}</td></tr>)}</tbody>
      </table>
      <Line className="r-total" label="مجموع الدين" value={m(open.reduce((n, d) => n + d.remaining, 0))} />
    </Paper>, "a4");
}

export const KINDS: Record<Entry["kind"], string> = { purchase: "فاتورة شراء", payment: "دفعة", discount: "خصم", return: "مرتجع", adjust: "تصحيح" };
export function printSupplier(shop: Shop, a: Account) {
  const owes = (e: Entry) => e.kind === "purchase" || (e.kind === "adjust" && e.amount > 0);
  const m = (n: number) => money(n, shop);
  print(
    <Paper shop={shop} title={`كشف حساب: ${a.supplier.name}`} date={new Date().toISOString().slice(0, 19)}>
      <table className="r-items">
        <thead><tr><th>التاريخ</th><th>النوع</th><th>التفاصيل</th><th>إله</th><th>نزل من حسابه</th></tr></thead>
        <tbody>{[...a.entries].reverse().map((e) => <tr key={e.id}><td>{e.local_date}</td><td>{KINDS[e.kind]}</td><td>{e.note}</td><td>{owes(e) ? Math.abs(e.amount) : ""}</td><td>{owes(e) ? "" : Math.abs(e.amount)}</td></tr>)}</tbody>
      </table>
      <Line className="r-total" label="الباقي إله" value={m(a.debt)} />
    </Paper>, "a4");
}

export function printPurchase(shop: Shop, b: PurchaseBill) {
  const m = (n: number) => money(n, shop);
  print(
    <Paper shop={shop} title={`فاتورة شراء \u2068${b.invoice_no ?? `#${b.id}`}\u2069`} date={b.created_at}>
      <Line label="المورد" value={b.supplier} />
      <table className="r-items">
        <thead><tr><th>الصنف</th><th>كمية</th><th>السعر</th><th>المجموع</th></tr></thead>
        <tbody>{b.lines.map((l) => <tr key={l.id}><td>{l.name}</td><td>{l.quantity}</td><td>{l.unit_cost}</td><td>{Math.round(l.quantity * l.unit_cost * 100) / 100}</td></tr>)}</tbody>
      </table>
      <Line className="r-total" label="الإجمالي" value={m(b.amount)} />
      {b.returned > 0 && <Line label="رجع للمورد" value={`-${m(b.returned)}`} />}
      {b.discount > 0 && <Line label="الخصم" value={`-${m(b.discount)}`} />}
      <Line label="المدفوع" value={m(b.paid)} />
      <Line className="r-debt" label="المتبقي" value={m(b.left)} />
    </Paper>, shop.receipt_format === "a4" ? "a4" : "80mm");
}
