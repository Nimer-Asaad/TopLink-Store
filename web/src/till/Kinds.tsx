import { useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { api } from "../api";
import { Picture, Upload, useClean } from "../Media";
import type { Product } from "../types";
import { ErrorBox, Modal, toast } from "../ui";
import { useAction } from "./shared";

interface Row { key: number; name: string; quantity: string; sell_price: string; cost_price: string; scan_code: string; image_url: string | null }

/** أصناف تحت منتج واحد من المحل: لزقة لكل موديل، أو كفر لكل شكل. stock = كم قطعة من المنتج الأصلي لسا بدون صنف */
export function KindsDialog({ product, stock, onDone, onClose }: { product: Product; stock: number; onDone: () => void; onClose: () => void }) {
  const count = useRef(0);
  const blank = (like?: Row): Row => ({ key: ++count.current, name: "", quantity: "", sell_price: like?.sell_price ?? String(product.sell_price || ""), cost_price: like?.cost_price ?? String(product.cost_price || ""), scan_code: "", image_url: null });
  const [rows, setRows] = useState<Row[]>(() => [blank()]);
  const [split, setSplit] = useState(stock > 0);
  const [uploading, setUploading] = useState(0);
  const clean = useClean();
  const { busy, error, act } = useAction();
  const change = (key: number, patch: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const ready = rows.filter((r) => r.name.trim());
  const left = stock - ready.reduce((n, r) => n + (Number(r.quantity) || 0), 0);
  const save = () => act(async () => {
    await api.post(`/products/${product.id}/kinds`, { from_stock: split, kinds: ready.map(({ key: _key, ...r }) => r) });
    toast(`✅ انضاف ${ready.length === 1 ? "الصنف" : `${ready.length} أصناف`}`);
    onDone();
  });
  const field = (r: Row, k: "quantity" | "sell_price" | "cost_price", label: string) => (
    <label className="field"><span>{label}</span><input type="number" min="0" step={k === "quantity" ? "1" : "0.01"} inputMode="decimal" value={r[k]} onChange={(e) => change(r.key, { [k]: e.target.value })} /></label>
  );
  return (
    <Modal title={`أصناف: ${product.card_name}`} onClose={onClose} wide>
      <form className="kinds" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <p className="muted">كل صنف إله كمية وسعر وصورة وباركود، والزبون بيشوف منتج واحد وبيختار منه.</p>
        {rows.map((r, i) => (
          <fieldset key={r.key} className="kind-row">
            <label className="count-photo" title="صورة الصنف"><Picture url={r.image_url ?? product.image_url} name={r.name} /><Upload clean={clean.on} onBusy={(on) => setUploading((n) => n + (on ? 1 : -1))}
              onPhoto={async (photo) => { const { url } = await api.post<{ url: string }>("/photos", { photo }); change(r.key, { image_url: url }); }} /><span>{r.image_url ? "غيّر" : "+ صورة"}</span></label>
            <label className="field name"><span>اسم الصنف</span><input autoFocus={i === rows.length - 1} placeholder="مثلاً: iPhone 15 برايفسي" value={r.name} onChange={(e) => change(r.key, { name: e.target.value })} /></label>
            {field(r, "quantity", "الكمية")}{field(r, "sell_price", "سعر البيع")}{field(r, "cost_price", "التكلفة")}
            <label className="field"><span>الباركود</span><input dir="ltr" value={r.scan_code} onChange={(e) => change(r.key, { scan_code: e.target.value })} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} /></label>
            {rows.length > 1 && <button type="button" className="ghost" aria-label="شيل الصنف" onClick={() => setRows(rows.filter((x) => x !== r))}><Trash2 size={16} /></button>}
          </fieldset>
        ))}
        <button type="button" onClick={() => setRows([...rows, blank(rows.at(-1))])}><Plus size={16} /> صنف كمان</button>
        {stock > 0 && <label><input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} /> هاي القطع من الـ{stock} الموجودات عندك <small className={split && left < 0 ? "untold" : "muted"}>{split ? (left < 0 ? `ناقص ${-left}، صغّر الكميات` : `بيضل ${left} بدون صنف`) : "بضاعة جديدة بتنضاف على الموجود"}</small></label>}
        <ErrorBox error={error} />
        <div className="actions"><button className="primary" disabled={busy || uploading > 0 || !ready.length || (split && left < 0)}>{busy ? "لحظة..." : uploading > 0 ? "بجهّز الصورة..." : "احفظ الأصناف"}</button></div>
      </form>
    </Modal>
  );
}
