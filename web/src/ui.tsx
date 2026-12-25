import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useShop } from "./shop";

/** شاشة لمس: ما منفتح لوحة المفاتيح لحالها */
export const TOUCH = matchMedia("(pointer: coarse)").matches;

export function useMoney() {
  const { me } = useShop();
  const cur = me?.shop.currency || "شيكل";
  return (n: number | null | undefined) =>
    `${(Math.round((n || 0) * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })} ${cur}`;
}

/** تحميل بيانات من الـ API مع إعادة تحميل */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const sequence=useRef(0);
  const reload = useCallback(() => {
    const current=++sequence.current;
    setLoading(true);
    fn().then(d=>{if(sequence.current===current){setData(d);setError(null)}})
      .catch(e=>{if(sequence.current===current){setData(null);setError(e.message)}})
      .finally(()=>{if(sequence.current===current)setLoading(false)});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { reload(); }, [reload]);
  // بعد التراجع عن عملية: الشاشة المفتوحة بتتحدث
  useEffect(() => { window.addEventListener("undone", reload); return () => window.removeEventListener("undone", reload); }, [reload]);
  return { data, error, loading, reload, setData };
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? "wide" : ""}`}>
        <div className="modal-head"><h3>{title}</h3><button className="ghost" onClick={onClose}>✕</button></div>
        {children}
      </div>
    </div>
  );
}

/** جدول بالشاشة الكبيرة، وعالجوال كل سطر بطاقة لحاله (mobile.css). اسم العمود بيبين فوق القيمة، والخانة wide بتاخذ السطر كله */
export function Table({ head, className, children }: { head: string[]; className?: string; children: ReactNode }) {
  const labels = Object.fromEntries(head.map((h, i) => [`--c${i + 1}`, h && JSON.stringify(h)]).filter(([, h]) => h));
  return (
    <div className={`table-wrap stack ${className ?? ""}`} style={labels as CSSProperties}>
      <table><thead><tr>{head.map((h, i) => <th key={i} scope="col">{h}</th>)}</tr></thead><tbody>{children}</tbody></table>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}

export function Stat({ label, value, tone }: { label: string; value: ReactNode; tone?: "good" | "warn" | "bad" }) {
  return <div className={`stat ${tone || ""}`}><div className="stat-label">{label}</div><div className="stat-value">{value}</div></div>;
}

export function ErrorBox({ error }: { error: string | null }) {
  return error ? <div className="error">{error}</div> : null;
}

/** نموذج بسيط: قيم كنصوص، والتحويل للأرقام عند الإرسال */
export function useForm<T extends Record<string, string>>(init: T) {
  const [v, setV] = useState<T>(init);
  const bind = (k: keyof T) => ({ value: v[k], onChange: (e: { target: { value: string } }) => setV((o) => ({ ...o, [k]: e.target.value })) });
  return { v, setV, bind, reset: () => setV(init) };
}

export const num = (s: string) => (s === "" || s == null ? undefined : Number(s));
export const toast = (msg: string) => {
  let stack=document.querySelector(".toasts");
  if(!stack){stack=document.createElement("div");stack.className="toasts";stack.setAttribute("role","status");document.body.appendChild(stack)}
  const el = document.createElement("div");
  el.className = "toast"; el.textContent = msg; stack.appendChild(el);
  setTimeout(() => el.remove(), 3000);
};

export function Skeleton(){
  return <div className="grid" role="status" aria-label="جاري التحميل">{[1,2,3].map(n=><div key={n} className="skeleton"/>)}</div>
}
