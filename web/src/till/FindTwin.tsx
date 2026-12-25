import { useState } from "react";
import { api } from "../api";
import { Picture } from "../Media";
import { ErrorBox, Modal, Skeleton, toast, useLoad, useMoney } from "../ui";
import { useAction, useSettled } from "./shared";

/** منتج عند مورد، كل ألوانه سوا (findTwins بالسيرفر). photo = صورة منتج المحل مأخوذة منه */
interface Found { card: string; model: string; name: string; supplier: string | null; photo: boolean; image_url: string | null; sell: [number, number] | null; ready: boolean }

/** صاحب المحل بيختار بإيده المنتج اللي زي منتجه عند المورد */
export function FindTwin({ product, onDone, onClose }: { product: { id: number; name: string }; onDone: () => void; onClose: () => void }) {
  const m = useMoney();
  const [q, setQ] = useState("");
  const find = useSettled(q.trim());
  const { data, error: failed } = useLoad(() => api.get<Found[]>(`/twins/find?${new URLSearchParams({ product: String(product.id), q: find })}`), [find]);
  const { busy, error, act } = useAction();
  const choose = (f: Found) => act(async () => {
    await api.post("/twins", { product_id: product.id, card: f.card, model: f.model, same: true });
    toast(`✅ انربط مع "${f.name}"`);
    onDone();
  });
  return (
    <Modal title={`زيّه عند المورد: ${product.name}`} onClose={onClose}>
      <input autoFocus className="swap-find" placeholder="ابحث باسمه عند المورد" value={q} onChange={(e) => setQ(e.target.value)} />
      <p className="muted">{q.trim() ? "اكبس على اللي هو نفسه:" : "هدول الأقرب. إذا مش منهم، ابحث فوق:"}</p>
      <ErrorBox error={failed ?? error} />
      {!data && !failed && <Skeleton />}
      {data && !data.length && <p className="muted">ما لقينا إشي. جرّب كلمة وحدة من الاسم.</p>}
      <div className="swap-list">{data?.map((f) => (
        <button key={`${f.card}|${f.model}`} disabled={busy} onClick={() => choose(f)}>
          <span className="mini"><Picture url={f.image_url} name={f.name} /></span>
          <span className="long"><b><bdi>{f.name}</bdi></b><small className="muted">عند {f.supplier ?? "المورد"}{!f.ready && " · مش متوفر عنده"}{f.photo && " · نفس الصورة"}</small></span>
          {f.sell && <span>{m(f.sell[0])}</span>}
        </button>
      ))}</div>
    </Modal>
  );
}
