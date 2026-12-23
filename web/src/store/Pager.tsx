import { ChevronLeft, ChevronRight } from "lucide-react";

/** الأولى والأخيرة واللي حوالين الحالية، والباقي نقط */
export function Pager({ page, pages, turn }: { page: number; pages: number; turn: (n: number) => void }) {
  if (pages < 2) return null;
  const from = Math.max(2, Math.min(page - 1, pages - 3));
  const to = Math.min(pages - 1, Math.max(page + 1, 4));
  const near = Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
  const number = (n: number) => (
    <button key={n} className={n === page ? "primary" : ""} aria-label={`صفحة ${n}`} aria-current={n === page ? "page" : undefined} onClick={() => turn(n)}>{n}</button>
  );
  return (
    <nav className="pager" aria-label="صفحات المنتجات">
      <button aria-label="الصفحة السابقة" disabled={page === 1} onClick={() => turn(page - 1)}><ChevronRight size={20} /></button>
      {number(1)}
      {from > 2 && <span>…</span>}
      {near.map(number)}
      {to < pages - 1 && <span>…</span>}
      {number(pages)}
      <button aria-label="الصفحة التالية" disabled={page === pages} onClick={() => turn(page + 1)}><ChevronLeft size={20} /></button>
    </nav>
  );
}
