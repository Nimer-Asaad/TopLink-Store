import { useState } from "react";
import { ChevronDown, ChevronLeft } from "lucide-react";
import { api } from "../api";
import { useLoad, useMoney } from "../ui";
import { useSettled } from "./shared";

interface Offer { supplier: string; cost: number; name: string; same: boolean; bought: string | null; available: number | null }

/** سعر المنتج عند كل مورد: مواقعهم هسا، وآخر سعر اشترينا فيه. بيخبّر إذا في أرخص من cost. */
export function Offers({ productId, name, cost, compact, empty }: { productId?: number; name: string; cost: number; compact?: boolean; empty?: boolean }) {
  const m = useMoney();
  const word = useSettled(name.trim(), 1200); // كل اسم جديد ممكن يحتاج سؤال للذكاء، فمش مع كل حرف
  const { data } = useLoad(async () => (productId || word.length > 2 ? api.get<Offer[]>(`/pos/offers?product_id=${productId ?? 0}&name=${encodeURIComponent(productId ? "" : word)}`) : []), [productId, productId ? "" : word]);
  const [open, setOpen] = useState(!compact);
  if (!data?.length) return empty && data ? <p className="muted trader-prices">ما لقينا سعره عند حدا.</p> : null;
  const cheaper = (o: Offer) => cost > 0 && o.cost > 0 && o.cost < cost && o.available !== 0;
  const best = data.filter(cheaper).sort((a, b) => Number(b.same) - Number(a.same) || a.cost - b.cost)[0];
  return (
    <div className="trader-prices">
      {best && <p className={`cheaper ${best.same ? "sure" : ""}`}>{best.same ? "أرخص" : "شبيه إله أرخص"} عند <b>{best.supplier}</b>: <b>{m(best.cost)}</b>{!best.same && <small>{best.name}</small>}</p>}
      {compact && <button type="button" className="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <ChevronDown size={15} /> : <ChevronLeft size={15} />} أسعار الموردين ({data.length})</button>}
      {open && <>
        {!compact && <b>سعره عند كل مورد</b>}
        <ul>{data.map((o, i) => (
          <li key={i} className={cheaper(o) ? "less" : ""}>
            <span className="long">{o.supplier}{!o.same && <small className="muted">شبيه: {o.name}</small>}
              <small className="muted">{o.bought ? `اشتريته \u2066${o.bought.slice(0, 10).split("-").reverse().join("/")}\u2069` : o.available ? "بموقعه هسا" : "بموقعه، مش متوفر هسا"}</small></span>
            <b>{m(o.cost)}</b>
          </li>
        ))}</ul>
      </>}
    </div>
  );
}
