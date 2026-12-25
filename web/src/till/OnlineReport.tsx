import { useState } from "react";
import { HandCoins, ReceiptText, ShoppingCart, Trash2, Wallet } from "lucide-react";
import { api } from "../api";
import { useShop } from "../shop";
import { ErrorBox, Field, Skeleton, Stat, useForm, useLoad, useMoney } from "../ui";
import { Period, TopSold, type Range } from "./Period";
import { useAction } from "./shared";
import type { OnlineSales } from "./types";

/** ربح الأونلاين ناقص مصاريفه، والباقي بالنص مع الشريك */
function Share({ r, onChange }: { r: OnlineSales; onChange: () => void }) {
  const m = useMoney();
  const partner = useShop().me!.shop.partner_name;
  const { v, bind, reset } = useForm({ name: "", amount: "" });
  const [date, setDate] = useState("");
  const { busy, error, act } = useAction();
  return (
    <div className="card profits">
      <h3>الربح والقسمة</h3>
      <table><tbody>
        <tr><td>الربح<small className="muted"> · {r.count} طلب بقيمة {m(r.total)}</small></td><td>{m(r.profit - r.discounts)}</td><td /></tr>
        {r.discounts > 0 && <tr><td>خصومات من الموردين</td><td>{m(r.discounts)}</td><td /></tr>}
        {r.expenses.map((e) => <tr key={e.id}><td>{e.name}<small className="muted"> · {e.local_date}</small></td><td className="bad">-{m(e.amount)}</td>
          <td><button className="ghost" aria-label={`احذف مصروف ${e.name}`} disabled={busy} onClick={() => confirm(`حذف مصروف ${e.name}؟`) && act(async () => { await api.del("/pos/online-expenses/" + e.id); onChange(); })}><Trash2 size={16} /></button></td></tr>)}
      </tbody></table>
      <div className="total-line"><span>الباقي بعد المصاريف</span><span className={`total ${r.net < 0 ? "bad" : "good"}`}>{m(r.net)}</span></div>
      <div className="total-line"><span>÷ 2، {partner ? `إلك ولـ${partner}، كل واحد` : "لكل واحد"}</span><span className="total">{m(r.half)}</span></div>
      <form className="form expense" onSubmit={(e) => { e.preventDefault(); void act(async () => { await api.post("/pos/online-expenses", { ...v, date: date || r.to }); reset(); onChange(); }); }}>
        <Field label="مصروف جديد، عن شو؟"><input required placeholder="إعلان، تغليف..." {...bind("name")} /></Field>
        <Field label="المبلغ"><input required type="number" min="0.01" step="0.01" {...bind("amount")} /></Field>
        <Field label="التاريخ"><input type="date" max={r.today} value={date || r.to} onChange={(e) => setDate(e.target.value)} /></Field>
        <div className="actions"><button className="primary" disabled={busy}>ضيف</button></div>
      </form>
      <ErrorBox error={error} />
    </div>
  );
}

/** تقارير الأونلاين: طلبات الموقع والبوت بس، بدون أي إشي من المحل */
export default function OnlineReport() {
  const m = useMoney();
  const [range, setRange] = useState<Range | null>(null);
  const { data: r, error, reload } = useLoad(() => api.get<OnlineSales>(`/pos/online-report${range ? `?from=${range.from}&to=${range.to}` : ""}`), [range]);
  return (
    <>
      <div className="toolbar"><h1>تقارير الأونلاين</h1></div>
      {r && <Period r={r} onPick={setRange} />}
      <ErrorBox error={error} />
      {!r && !error && <Skeleton />}
      {r && (
        <>
          <div className="stats metrics">
            <Stat label="المبيعات" value={<><ShoppingCart />{m(r.total)}</>} />
            <Stat label="الربح" value={<><Wallet />{m(r.profit)}</>} />
            <Stat label="المصاريف" value={<><ReceiptText />{m(r.spent)}</>} />
            <Stat label="الباقي ÷ 2" value={<><HandCoins />{m(r.half)}</>} />
          </div>
          <div className="grid cols-2">
            <Share r={r} onChange={reload} />
            <TopSold rows={r.top} />
          </div>
        </>
      )}
    </>
  );
}
