import { useEffect, useState } from "react";
import { api } from "../api";
import { Picture } from "../Media";
import { ErrorBox, Modal, Skeleton, useMoney } from "../ui";
import { useAction } from "./shared";

export interface Lookalike {
  id: number; name: string; image_url: string | null; sell_price: number; cost_price: number; quantity: number; supplier: string | null; supplied: number | null; site_price: number | null;
}
export interface Swappable { name: string; price: number; quantity: number; image_url?: string | null; id?: number }

const from = (p: Lookalike) => p.supplied === null ? "من منتجات المحل" : p.supplier ?? "بدون مورد";

/** منتج المحل نفس منتج موجود: بنختاره، وبيضل واحد عليه كمية المحل */
export function SwapDialog({ product, onSwap, onClose }: { product: Swappable; onSwap: (into: Lookalike) => Promise<unknown>; onClose: () => void }) {
  const m = useMoney();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Lookalike[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [into, setInto] = useState<Lookalike | null>(null);
  const { busy, error, act } = useAction();
  useEffect(() => {
    let live = true;
    const wait = setTimeout(() => {
      api.get<Lookalike[]>(`/pos/lookalikes?${new URLSearchParams({ q: q.trim(), name: product.name, except: String(product.id ?? 0) })}`)
        .then((list) => { if (live) { setFound(list); setFailed(null); } }, (e: Error) => { if (live) setFailed(e.message); });
    }, q ? 250 : 0);
    return () => { live = false; clearTimeout(wait); };
  }, [q, product.name, product.id]);
  const price = into?.site_price != null && product.price > 0 ? product.price : into?.sell_price ?? 0;

  if (into) return (
    <Modal title="تأكيد التبديل" onClose={onClose}>
      <div className="swap-pair">
        <div><div className="mini"><Picture url={product.image_url} name={product.name} /></div><small className="muted">بينشال</small><b>{product.name}</b><span>عندك {product.quantity}</span></div>
        <div className="stays"><div className="mini"><Picture url={into.image_url} name={into.name} /></div><small className="muted">بيضل ({from(into)})</small><b>{into.name}</b><span>بيصير عندك {into.quantity + product.quantity}</span></div>
      </div>
      <p className="swap-price">سعر البيع بيضل <b>{m(price)}</b>{into.site_price !== null && into.site_price !== price && <small className="muted">سعره بموقع {into.supplier ?? "المورد"} هسا {m(into.site_price)}</small>}</p>
      <p className="muted">التكلفة بتضل {m(into.cost_price)}. إذا غلطت بتتراجع من سجل العمليات.</p>
      <ErrorBox error={error} />
      <div className="toolbar"><button className="primary" disabled={busy} onClick={() => act(() => onSwap(into))}>{busy ? "لحظة..." : "بدّله"}</button><button disabled={busy} onClick={() => setInto(null)}>اختار غيره</button></div>
    </Modal>
  );
  return (
    <Modal title={`بدّل: ${product.name}`} onClose={onClose}>
      <input autoFocus className="swap-find" placeholder="ابحث بالاسم أو امسح الباركود" value={q} onChange={(e) => setQ(e.target.value)} />
      <p className="muted">{q.trim() ? "اكبس على المنتج اللي هو نفسه:" : "هدول الأقرب للاسم. إذا مش منهم، ابحث فوق:"}</p>
      <ErrorBox error={failed} />
      {!found && !failed && <Skeleton />}
      {found && !found.length && <p className="muted">ما لقينا إشي. جرّب كلمة وحدة من الاسم.</p>}
      <div className="swap-list">{found?.map((p) => (
        <button key={p.id} onClick={() => setInto(p)}>
          <span className="mini"><Picture url={p.image_url} name={p.name} /></span>
          <span className="long"><b>{p.name}</b><small className="muted">{from(p)}{p.quantity > 0 && ` · عندك ${p.quantity}`}</small></span>
          <span>{m(p.sell_price)}</span>
        </button>
      ))}</div>
    </Modal>
  );
}

/** منتج انضاف على المتجر وطلع نفس واحد ثاني */
export const swapProduct = (id: number, into: Lookalike) =>
  api.post<{ id: number; quantity: number; image_url: string | null }>(`/pos/products/${id}/join`, { into: into.id });
