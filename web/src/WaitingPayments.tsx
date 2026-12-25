import { useEffect, useState } from "react";
import { ApiError, api } from "./api";
import { useAction } from "./till/shared";
import { ErrorBox, toast, useMoney } from "./ui";

interface Reported { id: number; worker: string; kind: "customer" | "supplier"; name: string; amount: number; discount: number; debt: number; created_at: string }
const when = (stamp: string) => new Date(stamp.replace(" ", "T") + "Z").toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" }).replace(",", "");

/** دفعات بلّغ عنها العمال للبوت. نفسها بتوصل واتساب صاحب المحل، وهون بتبان بكل الصفحات لحد ما يقرر. */
export function WaitingPayments() {
  const [rows, setRows] = useState<Reported[]>([]);
  const { busy, error, act } = useAction();
  const load = () => api.get<Reported[]>("/pos/reported-payments").then(setRows, () => { /* المحاولة الجاية */ });
  useEffect(() => {
    void load();
    const timer = setInterval(load, 30000);
    return () => clearInterval(timer);
  }, []);
  const m = useMoney();
  const decide = (r: Reported, yes: boolean, again = false): Promise<unknown> => act(async () => {
    try {
      await api.post(`/pos/reported-payments/${r.id}`, { yes, again });
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 409) || again) throw e;
      if (!confirm(`في دفعة بنفس المبلغ لنفس الاسم من يوم أو يومين. أسجّل هاي كمان؟`)) return;
      await api.post(`/pos/reported-payments/${r.id}`, { yes, again: true });
    }
    toast(yes ? "✅ انسجلت الدفعة" : "انرفضت، وما انسجل إشي");
    window.dispatchEvent(new Event("undone"));
  }).then(load);
  if (!rows.length) return null;
  return (
    <section className="card reported" aria-label="دفعات بتستنى موافقتك">
      <h3>💵 دفعات بتستنى موافقتك ({rows.length})</h3>
      <ErrorBox error={error} />
      {rows.map((r) => {
        const after = r.debt - r.amount - r.discount;
        return (
          <div className="reported-row" key={r.id}>
            <div>
              <b>{r.kind === "customer" ? `قبضنا من الزبون ${r.name}` : `دفعنا للتاجر ${r.name}`}: {m(r.amount / 100)}</b>{!!r.discount && ` وخصم ${m(r.discount / 100)}`}
              <small className="muted">بلّغ عنها {r.worker} · {when(r.created_at)} · {r.kind === "customer" && after < 0 ? `عليه ${m(r.debt / 100)} بس` : `الحساب ${m(r.debt / 100)}، بيصير ${m(after / 100)}`}</small>
            </div>
            <button className="primary" disabled={busy} onClick={() => void decide(r, true)}>موافق</button>
            <button disabled={busy} onClick={() => void decide(r, false)}>لا</button>
          </div>
        );
      })}
    </section>
  );
}
