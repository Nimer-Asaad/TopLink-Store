import { useEffect, useState } from "react";
import { Clock, AlertTriangle } from "lucide-react";
import type { Repair } from "./types";
import { api } from "./api";
import { toast } from "./ui";

const phases = [
  ["استلام", "received"],
  ["الفحص", "checking", "waiting_quotes", "waiting_owner_price"],
  ["التسعير والقطع", "quoted", "approved", "part_ordered", "part_arrived"],
  ["قيد التصليح", "in_repair"],
  ["جاهز للتسليم", "ready"],
];
export function Timing({ r }: { r: Repair }) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => tick(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);
  const end =
    r.finished_at || (["delivered", "cancelled", "rejected", "ready"].includes(r.status) ? r.updated_at : null);
  const minutes = Math.max(
    0,
    Math.floor(((end ? Date.parse(end + "Z") : now) - Date.parse(r.created_at + "Z")) / 60000),
  );
  const late = !end && r.due_at && Date.parse(r.due_at) < now;
  return (
    <small className={late ? "badge bad" : "muted"}>
      {late ? (
        <>
          <AlertTriangle size={14} /> متأخر ·{" "}
        </>
      ) : (
        <Clock size={14} />
      )}{" "}
      {Math.floor(minutes / 60)} س {minutes % 60} د
    </small>
  );
}
export function Board({ rows, open, reload }: { rows: Repair[]; open: (id: number) => void; reload: () => void }) {
  const [hover, set] = useState("");
  const [busy, lock] = useState(false);
  async function move(id: number, status: string, title: string) {
    set("");
    const r = rows.find((r) => r.id === id);
    if (!r || busy || r.status === status) return;
    if (status === "quoted") {
      open(id);
      return;
    }
    const notify = ["in_repair", "ready"].includes(status);
    if (
      !confirm(
        "نقل " + r.device + " #" + id + " إلى " + title + "؟" + (notify ? " رح ينبعت إشعار للزبون." : " بدون إشعار."),
      )
    )
      return;
    lock(true);
    try {
      await api.patch("/repairs/" + id, { status, notify_customer: notify, expected_status: r.status });
      toast("تم تحديث الحالة");
      reload();
    } catch (e) {
      toast((e as Error).message);
      reload();
    } finally {
      lock(false);
    }
  }
  return (
    <div className="board">
      {phases.map(([title, status, ...other]) => {
        const list = rows.filter((r) => [status, ...other].includes(r.status));
        return (
          <section
            key={status}
            className={hover === status ? "over" : ""}
            onDragOver={(e) => {
              e.preventDefault();
              set(status);
            }}
            onDragLeave={() => set("")}
            onDrop={(e) => {
              e.preventDefault();
              void move(Number(e.dataTransfer.getData("text/plain")), status, title);
            }}
          >
            <h3>
              {title} · {list.length}
            </h3>
            {list.map((r) => (
              <button
                className="ticket"
                key={r.id + "-" + r.status}
                draggable={!busy}
                onDragStart={(e) => e.dataTransfer.setData("text/plain", String(r.id))}
                onDragEnd={() => set("")}
                onClick={() => open(r.id)}
              >
                <small>
                  #{r.id} · {r.customer_name || r.customer_phone}
                </small>
                <b>
                  {r.device} {r.model}
                </b>
                {r.issue}
                <span className={"badge " + (status === "ready" ? "good" : status === "quoted" ? "warn" : "")}>
                  {r.status_label}
                </span>
                <Timing r={r} />
              </button>
            ))}
            {status === "quoted" && <small className="muted">اسحب لفتح نموذج التسعير والطلب</small>}
          </section>
        );
      })}
    </div>
  );
}
