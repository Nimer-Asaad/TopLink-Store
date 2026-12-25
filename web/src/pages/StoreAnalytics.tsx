import { useState } from "react";
import { CalendarDays, Eye, Globe, SearchX, ShoppingBag, ShoppingCart } from "lucide-react";
import { api } from "../api";
import { ErrorBox, Skeleton, useLoad } from "../ui";

type Day = { day: string; visits: number; views: number; adds: number; misses: number; orders: number };
const columns = [
  ["visits", "جلسات المتجر", Globe],
  ["views", "مشاهدات المنتجات", Eye],
  ["adds", "إضافات للسلة", ShoppingCart],
  ["orders", "طلبات الموقع", ShoppingBag],
  ["misses", "عمليات بحث بلا نتائج", SearchX],
] as const;
const periods = [[1, "اليوم"], [7, "آخر ٧ أيام"], [30, "آخر ٣٠ يوم"]] as const;
const number = new Intl.NumberFormat("ar-PS");
const shortDate = (day: string) => day.slice(5).split("-").reverse().join("/");

export default function StoreAnalytics() {
  const { data, error } = useLoad(() => api.get<{ days: Day[] }>("/store-analytics"));
  const [period, setPeriod] = useState<(typeof periods)[number][0]>(30);
  const [metric, setMetric] = useState<(typeof columns)[number][0]>("visits");
  const days = data?.days.slice(0, period) ?? [];
  const points = [...days].reverse();
  const maximum = Math.max(0, ...points.map(day => day[metric]));
  const title = columns.find(([key]) => key === metric)?.[1];
  return <>
    <div className="toolbar"><h1>إحصائيات المتجر</h1><span className="spacer" />
      <div className="chips" role="group" aria-label="فترة الإحصائيات">
        {periods.map(([days, label]) => <button key={days} type="button" className={period === days ? "primary" : ""} aria-pressed={period === days} onClick={() => setPeriod(days)}>{label}</button>)}
      </div>
    </div>
    <ErrorBox error={error} />
    {!data && !error && <Skeleton />}
    {data && <>
      <div className="analytics-summary" role="group" aria-label="اختر رقماً لعرضه على الرسم">
        {columns.map(([key, label, Icon]) => <button key={key} type="button" aria-pressed={metric === key} onClick={() => setMetric(key)}>
          <Icon size={21} />
          <span>{label}</span>
          <strong>{number.format(days.reduce((sum, day) => sum + day[key], 0))}</strong>
        </button>)}
      </div>
      <section className="card analytics-trend">
        <h2>{title} حسب اليوم</h2>
        {!!maximum ? <div className="analytics-chart" aria-hidden="true">
          {points.map((day, index) => <div className="analytics-point" key={day.day} title={shortDate(day.day) + " · " + number.format(day[metric])}>
            <div className="analytics-plot"><span style={{ height: (day[metric] / maximum * 100) + "%" }} /></div>
            <small>{points.length <= 7 || index % 7 === 0 || index === points.length - 1 ? shortDate(day.day) : "\u00a0"}</small>
          </div>)}
        </div> : <p className="muted">ما في نشاط لهذا المؤشر خلال الفترة المختارة.</p>}
      </section>
      <h2 className="analytics-daily"><CalendarDays size={21} /> التفاصيل اليومية</h2>
      <p className="muted">نشاط المتصفح يبدأ من يوم تفعيل الإحصائيات. الأيام محسوبة بتوقيت UTC.</p>
      <div className="table-wrap">
        <table>
          <thead><tr><th scope="col">التاريخ</th>{columns.map(([key, label]) => <th key={key} scope="col">{label}</th>)}</tr></thead>
          <tbody>
            {days.map((day) => <tr key={day.day}><th scope="row"><bdi>{day.day}</bdi></th>{columns.map(([key]) => <td key={key}>{number.format(day[key])}</td>)}</tr>)}
          </tbody>
        </table>
      </div>
    </>}
  </>;
}
