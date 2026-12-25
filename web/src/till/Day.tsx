import { useState } from "react";
import { ChevronLeft, ChevronRight, HandCoins, ReceiptText, Redo2, TrendingUp, Undo2 } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "../api";
import Operations, { undoOperation } from "../pages/Operations";
import { ErrorBox, Skeleton, Stat, toast, useLoad, useMoney } from "../ui";
import { SaleDialog } from "./Invoices";
import { clock, dayBefore, useAction } from "./shared";
import type { DayRow, SaleBack, ShopDay } from "./types";

const KINDS = { sale: "بيع", repair: "صيانة", service: "خدمة", side: "دخل جانبي" };

/** سجل المحل: معاملات يوم بأرباحها، أو كل الحركات (ديون، موردين، منتجات...) */
export default function ShopHistory() {
  const [all, setAll] = useState(false);
  const tabs = <><button className={all ? "" : "primary"} onClick={() => setAll(false)}>معاملات اليوم</button><button className={all ? "primary" : ""} onClick={() => setAll(true)}>كل الحركات</button></>;
  return all ? <Operations side="shop" tabs={tabs} /> : <Day tabs={tabs} />;
}

function Day({ tabs }: { tabs: React.ReactNode }) {
  const m = useMoney();
  const [date, setDate] = useState("");
  const [show, setShow] = useState<number | null>(null);
  const { data: d, error, reload } = useLoad(() => api.get<ShopDay>("/pos/day?date=" + date), [date]);
  const { busy, error: failed, act } = useAction();
  const reverse = (x: DayRow) => confirm(`استرجاع ${x.title} بقيمة ${m(x.amount)}؟\nربحها بينزل من التقارير${x.kind === "sale" ? "، والبضاعة بترجع للمخزون" : ""}.`) && act(async () => {
    if (x.kind === "sale") toast(backMessage(await api.post<SaleBack>(`/pos/sales/${x.id}/return`, { all: true }), m));
    else {
      const { cash_back } = await api.post<{ cash_back: number }>(`/pos/services/${x.id}/reverse`);
      toast(`انلغت${cash_back ? `، ورجّع للزبون ${m(cash_back)}` : ""}`);
    }
    reload();
  });
  const line = (label: string, value: number, tone = "") => <tr className={tone}><td>{label}</td><td>{m(value)}</td></tr>;
  // اللي قيمته صفر ما بيطلع
  const extra = (label: string, value: number) => value !== 0 && line(label, value, "plus");
  return (
    <>
      <div className="toolbar"><h1>سجل العمليات</h1>{tabs}</div>
      {d && (
        <div className="toolbar day-pick">
          <button aria-label="اليوم اللي قبله" onClick={() => setDate(dayBefore(d.date, 1))}><ChevronRight size={18} /></button>
          <input type="date" aria-label="اليوم" max={d.today} value={d.date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          <button aria-label="اليوم اللي بعده" disabled={d.date >= d.today} onClick={() => setDate(dayBefore(d.date, -1))}><ChevronLeft size={18} /></button>
          {d.date !== d.today && <button onClick={() => setDate("")}>اليوم</button>}
        </div>
      )}
      <ErrorBox error={error ?? failed} />
      {!d && !error && <Skeleton />}
      {d && (
        <>
          <div className="stats metrics three">
            <Stat label="إجمالي المعاملات" value={<><ReceiptText />{d.count}</>} />
            <Stat label="إجمالي الإيرادات" value={<><HandCoins />{m(d.revenue)}</>} />
            <Stat label="إجمالي الأرباح" value={<><TrendingUp />{m(d.profit)}</>} />
          </div>
          <div className="card profits day-profits">
            <h3>تفصيل الأرباح</h3>
            <table><tbody>
              {line("إجمالي المبيعات (قبل الخصم)", d.before_discount)}
              {line("- الخصومات", -d.discount, "minus")}
              {line("= صافي المبيعات", d.net, "net-line")}
              {line("- تكلفة البضاعة", -d.cost, "minus")}
              {line("= ربح المبيعات", d.sales_profit, "net-line")}
              {extra("+ ربح الخدمات", d.services_profit)}
              {extra("+ ربح الصيانة", d.repairs)}
              {extra("+ الربح الجانبي", d.side)}
              {extra("+ خصومات الموردين", d.supplier_discounts)}
            </tbody></table>
            <div className="total-line"><span>إجمالي الربح الصافي</span><span className="total good">{m(d.profit)}</span></div>
          </div>
          <h3>المعاملات</h3>
          {!d.rows.length && <p className="muted">{d.first && d.date < d.first ? `ما في معاملات. السجل عنا بيبدأ من ${d.first}` : "ما في معاملات بهاد اليوم"}</p>}
          <div className="op-list">
            {d.rows.map((x) => (
              <div key={x.kind + x.id} className={`card op-row${x.reversed ? " undone" : ""}`}>
                <div>
                  <b>{x.title}</b><span className="badge">{KINDS[x.kind]}</span>{x.site && <span className="badge">من الموقع</span>}{x.outside && <span className="badge">برا المحل · {x.outside}</span>}{x.uncounted && <span className="badge warn">محسوبة من الموقع</span>}{x.old && <span className="badge">قديمة</span>}{x.debt && !x.reversed && <span className="badge warn">فيها دين</span>}{x.reversed && <span className="badge bad">مسترجعة</span>}
                  <div className="op-detail">{[x.detail, x.customer].filter(Boolean).join(" · ")}</div>
                  <small className="muted">{clock(x.at)}{x.discount > 0 && ` · خصم ${m(x.discount)}`}</small>
                </div>
                <div className="day-money"><b>{m(x.amount)}</b><small className={x.profit < 0 ? "bad" : "good"}>ربح {m(x.profit)}</small></div>
                <div className="day-acts">
                  {x.kind === "sale" && !x.reversed && <button className="ghost" onClick={() => setShow(Number(x.id))}>افتحها</button>}
                  {x.kind === "repair" && <Link to={`/shop/repairs?id=${x.id}`}>افتح التصليح ←</Link>}
                  {x.kind !== "repair" && !x.site && !x.reversed && <button disabled={busy} onClick={() => reverse(x)}><Undo2 size={17} /> استرجاع</button>}
                  {x.reversed && x.redo && <button disabled={busy} onClick={() => confirm(`إلغاء الاسترجاع: ${x.title}؟\nبترجع زي ما كانت، مع كل اللي انلغى معها.`) && act(() => undoOperation(x.redo!, "رجعت زي ما كانت"))}><Redo2 size={17} /> إلغاء الاسترجاع</button>}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      {show && <SaleDialog id={show} onClose={() => setShow(null)} onChange={reload} />}
    </>
  );
}

/** شو صار بعد إرجاع فاتورة أو جزء منها */
export function backMessage(r: SaleBack, m: (n: number) => string) {
  return `رجعت${r.off_debt ? `، ونزل من الدين ${m(r.off_debt)}` : ""}${r.cash ? `، ورجّع للزبون ${m(r.cash)}` : ""}${r.unknown.length ? `. عدّل كمية هدول بإيدك، ما لقيناهم بالمنتجات: ${r.unknown.join("، ")}` : ""}`;
}
