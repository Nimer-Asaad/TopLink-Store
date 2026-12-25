import { api } from "../api";
import { ErrorBox, Skeleton, useLoad } from "../ui";

type Day = { day: string; visits: number; views: number; adds: number; misses: number; orders: number };
const columns = [
  ["visits", "جلسات المتجر"],
  ["views", "مشاهدات المنتجات"],
  ["adds", "إضافات للسلة"],
  ["orders", "طلبات الموقع"],
  ["misses", "عمليات بحث بلا نتائج"],
] as const;

export default function StoreAnalytics() {
  const { data, error } = useLoad(() => api.get<{ days: Day[] }>("/store-analytics"));
  return <>
    <div className="toolbar"><h1>إحصائيات المتجر</h1></div>
    <ErrorBox error={error} />
    {!data && !error && <Skeleton />}
    {data && <>
      <h2>آخر 30 يوم</h2>
      <p className="muted">نشاط المتصفح يبدأ من يوم تفعيل الإحصائيات. الأيام محسوبة بتوقيت UTC.</p>
      <div className="table-wrap">
        <table>
          <thead><tr><th scope="col">التاريخ</th>{columns.map(([key, label]) => <th key={key} scope="col">{label}</th>)}</tr></thead>
          <tbody>
            <tr><th scope="row">المجموع</th>{columns.map(([key]) => <td key={key}>{data.days.reduce((sum, day) => sum + day[key], 0)}</td>)}</tr>
            {data.days.map((day) => <tr key={day.day}><th scope="row"><bdi>{day.day}</bdi></th>{columns.map(([key]) => <td key={key}>{day[key]}</td>)}</tr>)}
          </tbody>
        </table>
      </div>
    </>}
  </>;
}
