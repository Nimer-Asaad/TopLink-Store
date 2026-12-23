import { useEffect } from "react";
import { ShieldCheck, Smartphone } from "lucide-react";
import { useParams } from "react-router-dom";
import { ErrorBox, Skeleton, useLoad } from "./ui";

async function load<T>(path: string): Promise<T> {
  const response = await fetch("/api/public/" + path, { cache: "no-store" });
  const json = await response.json();
  if (!response.ok) throw Error(json.error);
  return json;
}
interface Progress {
  id: number;
  device: string;
  model: string;
  label: string;
  name: string;
  price: number | null;
  currency: string;
  expires: string | null;
  history: { stamp: string; label: string }[];
  created_at: string;
  status: string;
}
const date = (s: string) => new Date(s.replace(" ", "T") + "Z");
export function Tracking() {
  const { token } = useParams();
  const { data: r, error, reload } = useLoad(() => load<Progress>("track/" + token), [token]);
  useEffect(() => {
    const timer = setInterval(reload, 30000);
    return () => clearInterval(timer);
  }, [reload]);
  if (error) return <ErrorBox error={error} />;
  if (!r) return <Skeleton />;
  return (
    <main className="tracking grid">
      <strong>
        {r.name} · متابعة الصيانة #{r.id}
      </strong>
      <div className="card">
        <Smartphone />
        <h1>
          {r.device} {r.model}
        </h1>
        <h2 style={{ color: "var(--primary)" }}>{r.label}</h2>
        {r.price != null && (
          <p>
            تكلفة التصليح{" "}
            <b>
              {r.price} {r.currency}
            </b>
          </p>
        )}
        {(r.history.length ? r.history : [{ stamp: r.created_at, label: "استلام الطلب" }]).map((h, i) => (
          <p key={i} className="step">
            {h.label}
            <br />
            <small className="muted">{date(h.stamp).toLocaleString("ar-EG")}</small>
          </p>
        ))}
        {!["ready", "delivered", "cancelled", "rejected"].includes(r.status) && (
          <span className="muted">الخطوة النهائية · جاهز للتسليم</span>
        )}
      </div>
      {r.expires && (
        <div className="card">
          <ShieldCheck />
          <h2>الضمان الإلكتروني</h2>
          {date(r.expires).getTime() > Date.now() ? "ساري حتى" : "انتهى في"}{" "}
          {date(r.expires).toLocaleDateString("ar-EG")}
          <p>
            {r.device} {r.model} · {r.name}
          </p>
        </div>
      )}
      <small>احتفظ بالرابط لنفسك، أي شخص معه الرابط بقدر يشوف حالة الجهاز.</small>
    </main>
  );
}
