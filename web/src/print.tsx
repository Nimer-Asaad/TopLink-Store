// طباعة الفواتير: بنرسم الفاتورة بعنصر #print-root وبنفتح نافذة الطباعة تبعت المتصفح.
// CSS الطباعة (styles.css) بيخفي كل الصفحة إلا الفاتورة، وبيختار عرض 80مم (طابعة حرارية) أو A4.
import { QRCodeSVG } from "qrcode.react";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

let root: Root | null = null;
import type { Repair, Sale, Shop } from "./types";

export type PrintFormat = "80mm" | "a4";

const money = (n: number | null | undefined, cur: string) =>
  `${(Math.round((n || 0) * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })} ${cur}`;
// التواريخ بالسيرفر UTC ("YYYY-MM-DD HH:MM:SS")
const when = (s: string) => {
  const d = new Date(s.replace(" ", "T") + "Z");
  return isNaN(+d) ? s : d.toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" });
};
const METHOD: Record<string, string> = { cash: "كاش", card: "بطاقة", transfer: "تحويل", credit: "دين" };

function Head({ shop, title, no, date }: { shop: Shop; title: string; no: number; date: string }) {
  return (
    <>
      <div className="r-shop">{shop.name}</div>
      {shop.receipt_address && <div className="r-c">{shop.receipt_address}</div>}
      <div className="r-c" dir="ltr">{shop.receipt_phone || shop.owner_phone}</div>
      <div className="r-title">{title} #{no}</div>
      <div className="r-c">{when(date)}</div>
    </>
  );
}

function Foot({ shop }: { shop: Shop }) {
  return <div className="r-foot">{shop.receipt_footer || "شكراً لزيارتكم 🌹"}</div>;
}

export function SaleReceipt({ shop, sale }: { shop: Shop; sale: Sale }) {
  const m = (n: number) => money(n, shop.currency);
  const sub = sale.items.reduce((a, i) => a + i.quantity * i.unit_price, 0);
  const remaining = Math.max(0, sale.total - sale.paid);
  return (
    <div className="receipt">
      <Head shop={shop} title="فاتورة بيع" no={sale.id} date={sale.created_at} />
      {(sale.customer_name || sale.customer_phone) && (
        <div className="r-row"><span>الزبون</span><span>{sale.customer_name || ""} <span dir="ltr">{sale.customer_phone || ""}</span></span></div>
      )}
      <table className="r-items">
        <thead><tr><th>الصنف</th><th>كمية</th><th>سعر</th><th>المجموع</th></tr></thead>
        <tbody>{sale.items.map((i) => (
          <tr key={i.id}><td>{i.name}</td><td>{i.quantity}</td><td>{m(i.unit_price)}</td><td>{m(i.quantity * i.unit_price)}</td></tr>
        ))}</tbody>
      </table>
      {sale.discount > 0 && <div className="r-row"><span>المجموع قبل الخصم</span><span>{m(sub)}</span></div>}
      {sale.discount > 0 && <div className="r-row"><span>خصم</span><span>-{m(sale.discount)}</span></div>}
      <div className="r-row r-total"><span>الإجمالي</span><span>{m(sale.total)}</span></div>
      <div className="r-row"><span>المدفوع ({METHOD[sale.payment_method] || sale.payment_method})</span><span>{m(sale.paid)}</span></div>
      {remaining > 0 && <div className="r-row r-debt"><span>الباقي (دين)</span><span>{m(remaining)}</span></div>}
      <Foot shop={shop} />
    </div>
  );
}

export function RepairReceipt({ shop, repair }: { shop: Shop; repair: Repair }) {
  const m = (n: number) => money(n, shop.currency);
  const remaining = repair.price != null ? Math.max(0, repair.price - (repair.deposit || 0)) : null;
  return (
    <div className="receipt">
      <Head shop={shop} title="وصل استلام جهاز للصيانة" no={repair.id} date={repair.created_at} />
      <div className="r-row"><span>الزبون</span><span>{repair.customer_name || ""} <span dir="ltr">{repair.customer_phone}</span></span></div>
      <div className="r-row"><span>الجهاز</span><span>{repair.device} {repair.model || ""}</span></div>
      {repair.imei && <div className="r-row"><span>IMEI</span><span dir="ltr">{repair.imei}</span></div>}
      <div className="r-row"><span>المشكلة</span><span>{repair.issue}</span></div>
      <div className="r-row"><span>الحالة</span><span>{repair.status_label}</span></div>
      {repair.price != null && <div className="r-row r-total"><span>السعر</span><span>{m(repair.price)}</span></div>}
      <div className="r-row"><span>دفعة مقدمة</span><span>{m(repair.deposit || 0)}</span></div>
      {remaining != null && <div className="r-row r-debt"><span>الباقي عند التسليم</span><span>{m(remaining)}</span></div>}
      {repair.eta && <div className="r-row"><span>الموعد المتوقع</span><span>{repair.eta}</span></div>}
      {repair.serial&&<div>السيريال {repair.serial}</div>}
      {repair.condition_notes&&<div>حالة الاستلام · {repair.condition_notes}</div>}
      {repair.warranty_days>0&&<div>الضمان {repair.warranty_days} يوم من التسليم</div>}
      {repair.tracking_token&&<div className="r-c"><QRCodeSVG size={128} marginSize={4} value={location.origin+"/track/"+repair.tracking_token}/><br/>امسح لمتابعة الصيانة والضمان</div>}
      <div className="r-terms">
        • الرجاء إحضار هذا الوصل عند الاستلام.<br />
        • المحل غير مسؤول عن الأجهزة اللي بتضل أكثر من 30 يوم بعد ما تجهز.<br />
        • المحل غير مسؤول عن البيانات — اعمل نسخة احتياطية.
      </div>
      <div className="r-sign"><span>توقيع الزبون: ..........</span></div>
      <Foot shop={shop} />
    </div>
  );
}

/** بترسم العنصر وبتفتح نافذة الطباعة */
export function printNode(node: ReactNode, format: PrintFormat) {
  let host = document.getElementById("print-root") as HTMLDivElement | null;
  if (!host) { host = document.createElement("div"); host.id = "print-root"; document.body.appendChild(host); }
  host.className = format === "a4" ? "fmt-a4" : "fmt-80";
  // نفس الـ root لكل الطباعات (الفاتورة بتضل مخفية إلا وقت الطباعة)
  if (!root) root = createRoot(host);
  root.render(node);
  // نستنى الرسم، بعدين بنقيس طول الفاتورة: الطابعة الحرارية ورقها متصل، فطول الصفحة = طول الفاتورة
  setTimeout(() => {
    let st = document.getElementById("print-page-style");
    if (!st) { st = document.createElement("style"); st.id = "print-page-style"; document.head.appendChild(st); }
    if (format === "a4") {
      st.textContent = "@page { size: A4; margin: 14mm; }";
    } else {
      host.style.cssText = "display:block;position:absolute;left:-10000px;top:0";
      const mm = Math.ceil(host.scrollHeight * 25.4 / 96) + 8;
      host.style.cssText = "";
      st.textContent = `@page { size: 80mm ${mm}mm; margin: 3mm 4mm; }`;
    }
    window.print();
  }, 150);
}

export const shopFormat = (shop: Shop): PrintFormat => (shop.receipt_format === "a4" ? "a4" : "80mm");
export const printSale = (shop: Shop, sale: Sale, format = shopFormat(shop)) => printNode(<SaleReceipt shop={shop} sale={sale} />, format);
export const printRepair = (shop: Shop, repair: Repair, format = shopFormat(shop)) => printNode(<RepairReceipt shop={shop} repair={repair} />, format);
