import { useState, useEffect } from "react";
import type { DayPoint } from "./types";
import { useMoney } from "./ui";

export function Profit({ amount }: { amount: number }) {
  const money = useMoney();
  const [n, set] = useState(0);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      set(amount);
      return;
    }
    let frame = 0;
    const start = performance.now();
    function step(t: number) {
      const f = Math.min(1, (t - start) / 760);
      set(amount * (1 - (1 - f) ** 3));
      if (f < 1) frame = requestAnimationFrame(step);
    }
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [amount]);
  return <>{money(n)}</>;
}
export function Trend({ points, today }: { points: DayPoint[]; today: string }) {
  const [days, set] = useState(7);
  const [hover, mark] = useState<number | null>(null);
  const money = useMoney();
  const series = Array.from({ length: days }, (_, i) => {
    const date = new Date(Date.parse(today) - (days - 1 - i) * 86400000).toISOString().slice(0, 10);
    return points.find((p) => p.date === date) || { date, revenue: 0, profit: 0 };
  });
  const values = series.flatMap((p) => [p.revenue, p.profit]);
  const max = Math.max(1, ...values),
    min = Math.min(0, ...values);
  const x = (i: number) => (i * 600) / (days - 1),
    y = (v: number) => 172 - (160 * (v - min)) / (max - min);
  const active = series[hover ?? days - 1];
  return (
    <div className="card trend">
      <div className="toolbar">
        <h3>المبيعات والأرباح</h3>
        <span className="spacer" />
        <select
          value={days}
          onChange={(e) => {
            set(+e.target.value);
            mark(null);
          }}
        >
          <option value={7}>آخر 7 أيام</option>
          <option value={30}>آخر 30 يوم</option>
        </select>
      </div>
      <div className="legend">
        <span>المبيعات {money(active.revenue)}</span> · <span>الربح {money(active.profit)}</span> · {active.date}
      </div>
      <svg
        viewBox="0 0 610 185"
        width="100%"
        onPointerLeave={() => mark(null)}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          mark(Math.round(Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)) * (days - 1)));
        }}
      >
        <g transform="translate(5 0)">
          {[12, 52, 92, 132, 172].map((v) => (
            <path key={v} d={"M0 " + v + "h600"} stroke="var(--line)" />
          ))}
          {(["revenue", "profit"] as const).map((k) => {
            const color = k === "profit" ? "var(--good)" : "var(--primary)";
            let d = "M0 " + y(series[0][k]);
            series.slice(1).forEach((p, i) => {
              const mid = (x(i) + x(i + 1)) / 2;
              d += " C" + mid + " " + y(series[i][k]) + " " + mid + " " + y(p[k]) + " " + x(i + 1) + " " + y(p[k]);
            });
            return (
              <g key={k}>
                <defs>
                  <linearGradient id={k} x2="0" y2="1">
                    <stop stopColor={color} stopOpacity=".48" />
                    <stop offset="100%" stopColor={color} stopOpacity=".02" />
                  </linearGradient>
                </defs>
                <path fill={"url(#" + k + ")"} d={d + " L600 " + y(0) + " H0Z"} />
                <path d={d} stroke={color} strokeWidth="3" fill="none" />
                {series.map((p, i) => (
                  <circle
                    key={i}
                    cx={x(i)}
                    cy={y(p[k])}
                    r={i === hover ? 6 : days === 7 ? 3.5 : 1}
                    fill="var(--card)"
                    stroke={color}
                    strokeWidth="2"
                  />
                ))}
              </g>
            );
          })}
        </g>
      </svg>
      <div dir="ltr" className="dates">
        {series.map(
          (p, i) =>
            (days === 7 || i % 5 === 0 || i === 29) && (
              <small key={i}>
                {new Date(p.date).toLocaleDateString("ar", {
                  timeZone: "UTC",
                  ...(days === 7 ? { weekday: "short" } : { day: "numeric", month: "numeric" }),
                })}
              </small>
            ),
        )}
      </div>
    </div>
  );
}
