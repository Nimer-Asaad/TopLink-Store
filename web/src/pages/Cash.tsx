import { useState } from "react";
import { api } from "../api";
import type { Shift, ShiftSummary } from "../types";
import { ErrorBox, Field, Modal, Stat, toast, useLoad, useMoney } from "../ui";

const when = (s: string | null) => {
  if (!s) return "";
  const d = new Date(s.replace(" ", "T") + "Z");
  return isNaN(+d) ? s : d.toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" });
};

function Breakdown({ s }: { s: ShiftSummary }) {
  const m = useMoney();
  const rows: [string, number, "in" | "out"][] = [
    ["بيعات كاش", s.in.sales, "in"], ["دفعات مقدمة للتصليح", s.in.repair_deposits, "in"],
    ["دفعات زباين (ديون)", s.in.debt_payments, "in"], ["خدمات (كهربا، رصيد...)", s.in.services, "in"],
    ["إيداع يدوي", s.in.manual, "in"], ["دفعات للتجار", s.out.supplier_payments, "out"],
    ["مصاريف", s.out.expenses, "out"], ["سحب يدوي", s.out.manual, "out"],
  ];
  return (
    <table><tbody>
      <tr><td>أول الوردية</td><td>{m(s.opening_cash)}</td></tr>
      {rows.filter((r) => r[1]).map(([label, v, k]) => (
        <tr key={label}><td>{k === "in" ? "➕" : "➖"} {label}</td><td className={k === "in" ? "good" : "bad"}>{m(v)}</td></tr>
      ))}
      <tr><td><b>المتوقع بالدرج</b></td><td><b>{m(s.expected_cash)}</b></td></tr>
      {s.counted_cash != null && <tr><td>المعدود</td><td>{m(s.counted_cash)}</td></tr>}
      {s.difference != null && (
        <tr><td>الفرق</td><td className={Math.abs(s.difference) < 0.01 ? "good" : s.difference > 0 ? "" : "bad"}>
          {Math.abs(s.difference) < 0.01 ? "✅ مضبوط" : s.difference > 0 ? `زيادة ${m(s.difference)}` : `ناقص ${m(-s.difference)}`}
        </td></tr>
      )}
    </tbody></table>
  );
}

export default function Cash() {
  const m = useMoney();
  const { data, reload, error } = useLoad(() => api.get<{ current: ShiftSummary | null; shifts: Shift[] }>("/cash"));
  const [opening, setOpening] = useState("");
  const [move, setMove] = useState({ kind: "out", amount: "", reason: "" });
  const [counted, setCounted] = useState("");
  const [closing, setClosing] = useState(false);
  const [view, setView] = useState<ShiftSummary | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setErr(null);
    try { await fn(); toast(ok); reload(); return true; } catch (e) { setErr((e as Error).message); return false; }
  };
  const cur = data?.current;
  return (
    <>
      <div className="toolbar"><h1>🗄️ درج الكاش</h1><span className="spacer" />
        <button onClick={reload}>تحديث</button></div>
      <ErrorBox error={error || err} />
      {data && !cur && (
        <div className="card">
          <h3>الدرج مسكّر</h3>
          <p className="muted">افتح وردية بالمبلغ الموجود بالدرج هلق (الفكة). كل بيعة كاش ودفعة ومصروف بينحسب لحاله.</p>
          <div className="row">
            <Field label="المبلغ أول الوردية"><input type="number" min={0} value={opening} onChange={(e) => setOpening(e.target.value)} autoFocus /></Field>
            <button className="primary" style={{ alignSelf: "end" }} onClick={() => act(() => api.post("/cash/open", { opening_cash: Number(opening || 0) }), "✅ انفتح الدرج").then((ok) => ok && setOpening(""))}>فتح الدرج</button>
          </div>
        </div>
      )}
      {cur && (
        <>
          <div className="stats">
            <Stat label="المتوقع بالدرج" value={m(cur.expected_cash)} tone="good" />
            <Stat label="دخل" value={m(cur.cash_in)} />
            <Stat label="طلع" value={m(cur.cash_out)} tone="bad" />
            <Stat label="مفتوح من" value={when(cur.opened_at)} />
          </div>
          <div className="grid cols-2">
            <div className="card"><h3>وردية #{cur.shift_id}</h3><Breakdown s={cur} /></div>
            <div className="card">
              <h3>سحب / إيداع يدوي</h3>
              <div className="row">
                <Field label="النوع">
                  <select value={move.kind} onChange={(e) => setMove({ ...move, kind: e.target.value })}>
                    <option value="out">سحب من الدرج</option><option value="in">إيداع بالدرج</option>
                  </select>
                </Field>
                <Field label="المبلغ"><input type="number" min={0} value={move.amount} onChange={(e) => setMove({ ...move, amount: e.target.value })} /></Field>
              </div>
              <Field label="السبب"><input value={move.reason} onChange={(e) => setMove({ ...move, reason: e.target.value })} placeholder="مثلاً: سحب لصاحب المحل، فكة..." /></Field>
              <div className="actions">
                <button disabled={!move.amount} onClick={() => act(() => api.post("/cash/move", { ...move, amount: Number(move.amount) }), "✅ انسجلت").then((ok) => ok && setMove({ kind: "out", amount: "", reason: "" }))}>سجّل</button>
              </div>
              {cur.movements.length > 0 && (
                <table><tbody>{cur.movements.map((x) => (
                  <tr key={x.id}><td>{x.kind === "in" ? "➕" : "➖"} {m(x.amount)}</td><td>{x.reason}</td><td className="muted">{when(x.created_at)}</td></tr>
                ))}</tbody></table>
              )}
              <hr />
              <button className="primary" onClick={() => setClosing(true)}>إغلاق الوردية وجرد الدرج</button>
            </div>
          </div>
        </>
      )}
      {closing && cur && (
        <Modal title="إغلاق الوردية" onClose={() => setClosing(false)}>
          <p>المتوقع بالدرج: <b>{m(cur.expected_cash)}</b></p>
          <Field label="عدّيت قديش كاش بالدرج؟"><input type="number" min={0} value={counted} onChange={(e) => setCounted(e.target.value)} autoFocus /></Field>
          {counted !== "" && (
            <p>الفرق: <b>{(() => { const d = Number(counted) - cur.expected_cash; return Math.abs(d) < 0.01 ? "✅ مضبوط" : d > 0 ? `زيادة ${m(d)}` : `ناقص ${m(-d)}`; })()}</b></p>
          )}
          <ErrorBox error={err} />
          <div className="actions">
            <button className="primary" disabled={counted === ""} onClick={async () => {
              setErr(null);
              try {
                const s = await api.post<ShiftSummary>("/cash/close", { counted_cash: Number(counted) });
                toast("✅ انسكّرت الوردية"); setClosing(false); setCounted(""); setView(s); reload();
              } catch (e) { setErr((e as Error).message); }
            }}>إغلاق</button>
          </div>
        </Modal>
      )}
      <div className="card" style={{ marginTop: 12 }}>
        <h3>الورديات السابقة</h3>
        <table>
          <thead><tr><th>#</th><th>اليوم</th><th>من</th><th>لـ</th><th>أول</th><th>المتوقع</th><th>المعدود</th><th>الفرق</th><th /></tr></thead>
          <tbody>{(data?.shifts || []).filter((s) => s.closed_at).map((s) => (
            <tr key={s.id}>
              <td>{s.id}</td><td>{s.local_date}</td><td>{when(s.opened_at)}</td><td>{when(s.closed_at)}</td>
              <td>{m(s.opening_cash)}</td><td>{m(s.expected_cash)}</td><td>{m(s.counted_cash)}</td>
              <td className={(s.difference || 0) < -0.01 ? "bad" : ""}>{m(s.difference)}</td>
              <td><button onClick={async () => setView(await api.get<ShiftSummary>(`/cash/shifts/${s.id}`))}>تفاصيل</button></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {view && <Modal title={`تسوية الوردية #${view.shift_id}`} onClose={() => setView(null)}><Breakdown s={view} /></Modal>}
    </>
  );
}
