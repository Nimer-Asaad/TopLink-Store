import { useState } from "react";
import { Banknote, ShoppingCart } from "lucide-react";
import { api } from "../api";
import { ErrorBox, Modal, Skeleton, useLoad, useMoney } from "../ui";
import { round, when } from "./shared";

interface OldBill {
  id: number; kind: "purchase" | "payment"; supplier: string; amount: number; paid: number; discount: number; returned: number; note: string | null; created_at: string;
  lines: { name: string; quantity: number; unit_cost: number; returned: number; product_id: number | null }[];
}
const PAGE = 60;

/** سجل المشتريات من البرنامج القديم: للعرض بس، مش محسوب بالمخزون ولا بالديون */
export function OldPurchases({ q, from, to }: { q: string; from: string; to: string }) {
  const m = useMoney();
  const { data, error } = useLoad(() => api.get<OldBill[]>("/pos/old-purchases"));
  const [show, setShow] = useState<OldBill | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const has = (text: string) => words.every((w) => text.toLowerCase().includes(w));
  const hits = (b: OldBill) => b.lines.filter((l) => has(l.name));
  const shown = (data ?? []).filter((b) => (has(b.supplier) || hits(b).length > 0) && (!from || b.created_at.slice(0, 10) >= from) && (!to || b.created_at.slice(0, 10) <= to));
  const bills = shown.filter((b) => b.kind === "purchase");
  return (
    <>
      <p className="muted">هاد سجل للعرض بس، من البرنامج القديم. الديون والكميات انتقلوا لحالهم وما بيتغيروا منه.</p>
      <ErrorBox error={error} />
      {!data && !error && <Skeleton />}
      {data && !data.length && <p className="muted">السجل القديم لسا ما انتقل.</p>}
      {!!data?.length && !shown.length && <p className="muted">ما في إشي بهاد البحث.</p>}
      {bills.length > 0 && <p className="muted">{bills.length} فاتورة، مجموعها <b>{m(round(bills.reduce((n, b) => n + b.amount, 0)))}</b></p>}
      <div className="bills">{shown.slice(0, limit).map((b) => {
        const match = words.length && !has(b.supplier) ? hits(b) : [];
        return b.kind === "purchase" ? (
          <button key={b.id} className="card bill" onClick={() => setShow(b)}>
            <span className="mark"><ShoppingCart size={22} /></span>
            <span className="what-in"><b>{b.supplier}</b>
              {match.length ? match.slice(0, 3).map((l, i) => <span key={i}>{l.name}: <b>{m(l.unit_cost)}</b></span>) : <small className="muted">{b.lines.map((l) => `\u2068${l.quantity}× ${l.name}\u2069`).join("، ")}</small>}
              <small className="muted">{when(b.created_at)}</small></span>
            <span className="much"><b className="blue">{m(b.amount)}</b></span>
          </button>
        ) : (
          <div key={b.id} className="card bill">
            <span className="mark good"><Banknote size={22} /></span>
            <span className="what-in"><b>دفعة للمورد</b><span>{b.supplier}</span>{b.note && <small className="muted">{b.note}</small>}<small className="muted">{when(b.created_at)}</small></span>
            <span className="much"><b className="good">{m(b.amount)}</b>{b.discount > 0 && <small className="muted">وخصم {m(b.discount)}</small>}</span>
          </div>
        );
      })}</div>
      {shown.length > limit && <button onClick={() => setLimit(limit + PAGE)}>اعرض كمان ({shown.length - limit})</button>}
      {show && <Modal wide title={`فاتورة قديمة من ${show.supplier}`} onClose={() => setShow(null)}>
        <p className="muted">{when(show.created_at)}{show.note && ` · ${show.note}`}</p>
        <div className="table-wrap"><table>
          <thead><tr><th>الصنف</th><th>الكمية</th><th>السعر</th><th>المجموع</th></tr></thead>
          <tbody>{show.lines.map((l, i) => <tr key={i}><td className="long">{l.name}</td><td>{l.quantity}{l.returned > 0 && <small className="muted"> رجع {l.returned}</small>}</td><td>{m(l.unit_cost)}</td><td>{m(round(l.quantity * l.unit_cost))}</td></tr>)}</tbody>
        </table></div>
        <div className="card bill-sum">
          {([["الإجمالي", show.amount], ["رجع للمورد", show.returned], ["الخصم", show.discount], ["اندفع مع الفاتورة", show.paid]] as const).map(([label, value], i) => (i === 0 || value > 0) && <div key={label} className="total-line"><span>{label}</span><b>{m(value)}</b></div>)}
        </div>
      </Modal>}
    </>
  );
}
