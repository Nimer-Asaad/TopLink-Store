import { Field, useMoney } from "../ui";
import { dayBefore } from "./shared";
import type { Report } from "./types";

export interface Range { from: string; to: string }
/** فترة التقرير: كبسات جاهزة أو من يوم ليوم */
export function Period({ r, onPick }: { r: Range & { today: string }; onPick: (range: Range) => void }) {
  const { today } = r;
  const quick: [string, string][] = [["اليوم", today], ["آخر 7 أيام", dayBefore(today, 6)], ["هذا الشهر", today.slice(0, 8) + "01"], ["هاي السنة", today.slice(0, 5) + "01-01"]];
  return (
    <div className="toolbar">
      {quick.map(([label, from]) => <button key={label} className={from === r.from && today === r.to ? "primary" : ""} onClick={() => onPick({ from, to: today })}>{label}</button>)}
      <div className="from-to"><Field label="من"><input type="date" max={r.to} value={r.from} onChange={(e) => e.target.value && onPick({ from: e.target.value, to: r.to })} /></Field>
      <Field label="إلى"><input type="date" min={r.from} max={today} value={r.to} onChange={(e) => e.target.value && onPick({ from: r.from, to: e.target.value })} /></Field></div>
    </div>
  );
}

export function TopSold({ rows }: { rows: Report["top"] }) {
  const m = useMoney();
  if (!rows.length) return null;
  return <div className="card"><h3>الأكثر مبيعاً</h3><table><tbody>{rows.map((p) => <tr key={p.name}><td>{p.name}</td><td>{p.quantity}</td><td className="good">{m(p.profit)}</td></tr>)}</tbody></table></div>;
}
