import { useState } from "react";
import { api } from "../api";
import { ErrorBox, Skeleton, toast, useLoad } from "../ui";

type Banner = { products: string[]; seconds: number };
type Settings = Banner & { options: { id: string; name: string }[] };

function BannerForm({ data }: { data: Settings }) {
  const [slots, setSlots] = useState(() => Array.from({ length: 3 }, (_, i) => data.products[i] ?? ""));
  const [seconds, setSeconds] = useState(data.seconds);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <form className="card" onSubmit={async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.post<Banner>("/store-banner", { products: slots.filter(Boolean), seconds });
      toast("انحفظ البانر");
    } catch (e) {
      setError((e as Error).message);
    } finally { setBusy(false); }
  }}>
    <p>اختَر المنتجات من الكتالوج. إذا تركت الخانات فاضية، المتجر بختار الصور تلقائياً.</p>
    <div className="form">
      {slots.map((value, index) => <label key={index}>
        المنتج {index + 1}
        <select value={value} onChange={e => setSlots(old => old.map((id, i) => i === index ? e.target.value : id))}>
          <option value="">بدون اختيار</option>
          {data.options.filter(o => o.id === value || !slots.includes(o.id)).map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </label>)}
      <label>وقت عرض الشريحة بالثواني
        <input required type="number" min={3} max={20} value={seconds} onChange={e => setSeconds(Number(e.target.value))} />
      </label>
    </div>
    <ErrorBox error={error} />
    <button className="primary" disabled={busy}>احفظ البانر</button>
  </form>;
}

export default function StoreBanner() {
  const { data, error } = useLoad(() => api.get<Settings>("/store-banner"));
  return <><h1>إدارة البانر</h1><ErrorBox error={error} />{data ? <BannerForm data={data} /> : !error && <Skeleton />}</>;
}
