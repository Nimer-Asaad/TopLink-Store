import { useState } from "react";
import { api } from "../api";
import { useShop } from "../shop";
import type { Service } from "../types";
import { ErrorBox, Field, Stat, num, toast, useForm, useLoad, useMoney } from "../ui";

export default function Services() {
  const m = useMoney();
  const { me } = useShop();
  const [date, setDate] = useState("");
  const { data, error, reload } = useLoad(() => api.get<Service[]>(`/services${date ? `?date=${date}` : ""}`), [date]);
  const { v, bind, setV } = useForm({ category: "recharge", provider: "", amount: "", provider_cost: "", customer_name: "", reference: "", note: "" });
  const [err, setErr] = useState<string | null>(null);
  const done = (data || []).filter((s) => s.status === "done");
  const profit = done.reduce((a, s) => a + s.profit, 0);
  return (
    <>
      <div className="toolbar"><h1>📲 الخدمات (شحن، كهربا، محافظ...)</h1><span className="spacer" />
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
      <div className="stats">
        <Stat label="عدد العمليات" value={done.length} />
        <Stat label="المبالغ" value={m(done.reduce((a, s) => a + s.amount, 0))} />
        <Stat label="الربح" value={m(profit)} tone="good" />
      </div>
      <div className="card">
        <h3>عملية جديدة</h3>
        <div className="form">
          <Field label="النوع"><select {...bind("category")}>{Object.entries(me?.service_categories || {}).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <Field label="المزوّد"><input {...bind("provider")} placeholder="جوال، أوريدو، الكهربا..." /></Field>
          <Field label="المبلغ من الزبون *"><input type="number" {...bind("amount")} /></Field>
          <Field label="تكلفة المزوّد"><input type="number" {...bind("provider_cost")} /></Field>
          <Field label="اسم الزبون"><input {...bind("customer_name")} /></Field>
          <Field label="رقم الاشتراك/التلفون"><input {...bind("reference")} dir="ltr" /></Field>
        </div>
        <p className="muted">الربح = المبلغ - التكلفة = {m((num(v.amount) || 0) - (num(v.provider_cost) || 0))}</p>
        <ErrorBox error={err} />
        <div className="actions"><button className="primary" disabled={!v.amount} onClick={async () => {
          try {
            await api.post("/services", { ...v, amount: num(v.amount), provider_cost: num(v.provider_cost) ?? 0 });
            toast("✅ انسجلت"); setV({ ...v, amount: "", provider_cost: "", customer_name: "", reference: "", note: "" }); setErr(null); reload();
          } catch (e) { setErr((e as Error).message); }
        }}>سجّل</button></div>
      </div>
      <ErrorBox error={error} />
      <div className="table-wrap" style={{ marginTop: 12 }}><table>
        <thead><tr><th>الوقت</th><th>النوع</th><th>المزوّد</th><th>الزبون</th><th>المبلغ</th><th>الربح</th><th></th></tr></thead>
        <tbody>{(data || []).map((s) => (
          <tr key={s.id}>
            <td>{s.created_at.slice(11, 16)}</td><td>{me?.service_categories[s.category]}</td><td>{s.provider}</td>
            <td>{s.customer_name} <span className="muted" dir="ltr">{s.reference}</span></td><td>{m(s.amount)}</td><td>{m(s.profit)}</td>
            <td>{s.status === "reversed" ? <span className="badge bad">ملغاة</span> :
              <button className="danger" onClick={async () => { if (confirm("إلغاء العملية؟")) { await api.post(`/services/${s.id}/reverse`); reload(); } }}>إلغاء</button>}</td>
          </tr>
        ))}</tbody>
      </table></div>
    </>
  );
}
