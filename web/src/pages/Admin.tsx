import { useState } from "react";
import { Bot as Robot, ShoppingBag, ShoppingCart, Users, Wallet } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { usePendingOrders } from "../orders";
import { Trend } from "../Trend";
import type { BotSummary, DayPoint, StoreReport } from "../types";
import { ErrorBox, Skeleton, Stat, useLoad, useMoney } from "../ui";

const PERIODS = [["اليوم", 0], ["آخر 7 أيام", 6], ["آخر 30 يوم", 29], ["الكل", null]] as const;

export default function Admin() {
  const m = useMoney();
  const [period, setPeriod] = useState<number | null>(0);
  const pending = usePendingOrders(true, true);
  // اليوم حسب توقيت المحل بيجي من السيرفر مع أول تقرير
  const [today, setToday] = useState("");
  const from = period === null ? "2020-01-01" : period && today ? new Date(Date.parse(today) - period * 86400000).toISOString().slice(0, 10) : "";
  const range = from ? `?from=${from}&to=${today}` : "";
  const { data, error } = useLoad(async () => {
    const r = await api.get<StoreReport & { today: string; days: DayPoint[] }>("/admin/report" + range);
    setToday(r.today);
    return r;
  }, [range]);
  const {data:sync}=useLoad(()=>api.get<{message:string;alerts:unknown[];reviews:{approved:0|1}[];rules:{sync:boolean};ovi:{failed:boolean;message:string;waiting:{brand:boolean}[]};logix:{failed:boolean;message:string;waiting:unknown[]}}>("/commerce"),[]);
  const { data: bot, error: botError } = useLoad(() => api.get<BotSummary>("/admin/bot/summary" + range), [range]);
  const list = (rows: { name: string; qty: number }[], none: string) => rows.length ? (
    <table><tbody>{rows.map((p) => <tr key={p.name}><td>{p.name}</td><td>{p.qty}</td></tr>)}</tbody></table>
  ) : <p className="muted">{none}</p>;
  return (
    <>
      <div className="toolbar welcome"><h1>نظرة عامة</h1></div>
      {sync?.rules.sync&&sync.message?.includes("فشلت")&&<Link className="notice" to="/settings#atoz">{sync.message} ← الإعدادات</Link>}
      {sync?.ovi.failed&&<Link className="notice" to="/settings#ovi">{sync.ovi.message} ← الإعدادات</Link>}
      {sync?.ovi.waiting.some(p=>!p.brand)&&<Link className="notice" to="/settings#ovi">منتجات جديدة من Ovi بانتظار موافقتك ←</Link>}
      {sync?.logix.failed&&<Link className="notice" to="/settings#logix">{sync.logix.message} ← الإعدادات</Link>}
      {!!sync?.logix.waiting.length&&<Link className="notice" to="/settings#logix">منتجات من Logix باسم ماركة، هل هي أصلية؟ ←</Link>}
      {sync?.reviews.some(r=>!r.approved)&&<Link className="notice" to="/settings#reviews">في تقييمات بانتظار موافقتك ←</Link>}
      {!!sync?.alerts.length&&<Link className="notice" to="/settings#atoz">أسعار جملة تغيّرت وتحدّثت لحالها · عرض آخر {sync.alerts.length} ←</Link>}
      {pending > 0 && <Link className="notice" to="/orders"><ShoppingBag size={20} /> عندك {pending === 1 ? "طلب جديد" : `${pending} طلبات جديدة`} بانتظار التأكيد ←</Link>}
      <div className="chips">{PERIODS.map(([label, days]) => <button key={label} className={period === days ? "primary" : ""} disabled={!today} onClick={() => setPeriod(days)}>{label}</button>)}</div>
      <ErrorBox error={error} />
      {!data && !error && <Skeleton />}
      {data && (
        <>
          <div className="stats metrics">
            <Stat label="المبيعات" value={<><ShoppingCart />{m(data.sales.revenue / 100)}</>} />
            <Stat label="الربح" value={<><Wallet />{m(data.sales.profit / 100)}</>} />
            <Stat label="الطلبات" value={<><ShoppingBag />{data.orders.count}</>} />
            <Stat label="الزبائن اللي طلبوا" value={<><Users />{data.orders.customers}</>} />
          </div>
          <p className="muted">
            مبيعات الأونلاين بس، وبيع المحل بتقاريره. المبيعات والربح للطلبات اللي تسلّمت وانقبض حقها. أجرة التوصيل محسوبة بالمبيعات مش بالربح.
            {data.sales.without_cost > 0 && ` في ${data.sales.without_cost} صنف مباع بدون سعر تكلفة، فالربح الحقيقي أقل.`}
          </p>
          <div className="grid overview">
            <Trend points={data.days} today={data.today} />
            <div className="card">
              <h3>الطلبات</h3>
              <table><tbody>
                <tr><td>بانتظار التأكيد</td><td>{data.orders.pending}</td></tr>
                <tr><td>انطلبت من مستودع الشركة</td><td>{data.orders.confirmed}</td></tr>
                <tr><td>وصلت المحل</td><td>{data.orders.arrived}</td></tr>
                <tr><td>طلعت توصيل</td><td>{data.orders.shipped}</td></tr>
                <tr><td>تسلّمت</td><td>{data.orders.completed}</td></tr>
                <tr><td>ملغية</td><td>{data.orders.cancelled}</td></tr>
                <tr><td>من الموقع / من الواتساب</td><td>{data.orders.website} / {data.orders.whatsapp}</td></tr>
                <tr><td><b>مجموعها بدون الملغي</b></td><td><b>{m(data.orders.total / 100)}</b></td></tr>
              </tbody></table>
              <Link to="/orders">كل الطلبات ←</Link>
            </div>
          </div>
          <div className="grid cols-2">
            <div className="card"><h3>أكثر المنتجات طلباً</h3>{list(data.orders.products, "ما في طلبات بهاي الفترة")}</div>
            <div className="card">
              <h3><Robot size={20} /> البوت</h3>
              <ErrorBox error={botError} />
              {bot && (
                <>
                  <table><tbody>
                    <tr><td>زبائن حكوا معه</td><td>{bot.customers}</td></tr>
                    <tr><td>رسائل الزبائن / ردود البوت</td><td>{bot.messages_in} / {bot.messages_out}</td></tr>
                    <tr><td>طلبات تأكدت عن طريقه</td><td>{bot.orders}</td></tr>
                  </tbody></table>
                  <h4>المنتجات اللي سألوا عنها</h4>
                  {list(bot.products.map((p) => ({ name: p.name, qty: p.count })), "ما حدا سأل عن منتج بهاي الفترة")}
                </>
              )}
              <Link to="/bot">المحادثات والردود ←</Link>
            </div>
          </div>
        </>
      )}
    </>
  );
}
