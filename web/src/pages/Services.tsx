import { useState } from "react";
import { api } from "../api";
import { useShop } from "../shop";
import type { Service } from "../types";
import { ErrorBox, Field, Stat, num, toast, useForm, useLoad, useMoney } from "../ui";

export default function Services() {
  const m = useMoney();
  const { me } = useShop();
  const plans = me!.service_plans;
  const [plan, choose] = useState("tele_balance");
  const [mode, change] = useState("profit");
  const [busy, lock] = useState(false);
  const [date, setDate] = useState("");
  const { data, error, reload } = useLoad(() => api.get<Service[]>(`/services${date ? `?date=${date}` : ""}`), [date]);
  const { v, bind, setV } = useForm({
    category: "recharge",
    provider: "",
    amount: "",
    provider_cost: "",
    profit: "",
    customer_name: "",
    reference: "",
    note: "",
  });
  const [err, setErr] = useState<string | null>(null);
  const done = (data || []).filter((s) => s.status === "done");
  const profit = done.reduce((a, s) => a + s.profit, 0);
  const preset = plans[plan];
  const cents = Math.round(Number(v.amount) * 100);
  const [, , rate, bonus = 0, byCost] = preset || ["", "", 0];
  const base = byCost ? cents - Math.round((cents * (10000 - rate)) / 10000) : Math.round((cents * rate) / 10000);
  const margin = preset
    ? (base + bonus) / 100
    : mode === "profit"
      ? Number(v.profit)
      : (cents - Math.round(+v.provider_cost * 100)) / 100;
  const complete = !!preset || (mode === "profit" ? v.profit !== "" : v.provider_cost !== "");
  const totals = new Map<string, number>();
  for (const s of done) {
    const provider = s.provider || me!.service_categories[s.category];
    totals.set(provider, (totals.get(provider) || 0) + s.profit);
  }
  return (
    <>
      <div className="toolbar">
        <h1>📲 الخدمات (شحن، كهربا، محافظ...)</h1>
        <span className="spacer" />
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      <div className="stats">
        <Stat label="عدد العمليات" value={done.length} />
        <Stat label="المبالغ" value={m(done.reduce((a, s) => a + s.amount, 0))} />
        <Stat label="الربح" value={m(profit)} tone="good" />
      </div>
      <div className="card">
        <div className="toolbar">
          <h3>عملية جديدة</h3>
          <button className={preset ? "primary" : ""} onClick={() => choose("tele_balance")}>
            النسب التلقائية
          </button>
          <button className={!preset ? "primary" : ""} onClick={() => choose("")}>
            إدخال الربح يدويًا
          </button>
        </div>
        <Field label="الخدمة ونسبة الربح">
          <select value={plan} onChange={(e) => choose(e.target.value)}>
            {Object.entries(plans).map(([id, [name, , bp, extra]]) => (
              <option key={id} value={id}>
                {name} · {bp / 100}٪ {extra ? "+ " + m(extra / 100) : ""}
              </option>
            ))}
            <option value="">إدخال يدوي للربح أو التكلفة</option>
          </select>
        </Field>
        <div className="form">
          {!preset && (
            <>
              <Field label="النوع">
                <select {...bind("category")}>
                  {Object.entries(me?.service_categories || {}).map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="المزوّد">
                <input {...bind("provider")} placeholder="جوال، أوريدو، الكهربا..." />
              </Field>
              <Field label="طريقة الحساب">
                <select value={mode} onChange={(e) => change(e.target.value)}>
                  <option value="profit">أدخل الربح مباشرة</option>
                  <option value="cost">أدخل تكلفة المزوّد</option>
                </select>
              </Field>
              {mode === "profit" ? (
                <Field label="الربح">
                  <input type="number" step="0.01" {...bind("profit")} />
                </Field>
              ) : (
                <Field label="تكلفة المزوّد">
                  <input type="number" {...bind("provider_cost")} />
                </Field>
              )}
            </>
          )}
          <Field label="المبلغ من الزبون *">
            <input type="number" {...bind("amount")} />
          </Field>
          <Field label="اسم الزبون">
            <input {...bind("customer_name")} />
          </Field>
          <Field label="رقم الاشتراك/التلفون">
            <input {...bind("reference")} dir="ltr" />
          </Field>
        </div>
        <div className="actions">
          {complete && cents > 0 && (
            <>
              <Stat label="ربح العملية" value={m(margin)} tone={margin < 0 ? "bad" : "good"} />
              <Stat label="تكلفة المزوّد" value={m((cents + bonus) / 100 - margin)} />
            </>
          )}
        </div>
        <ErrorBox error={err} />
        <div className="actions">
          <button
            className="primary"
            disabled={!complete || cents <= 0 || busy}
            onClick={async () => {
              lock(true);
              try {
                await api.post("/services", {
                  ...v,
                  plan,
                  amount: num(v.amount),
                  profit: margin,
                  provider_cost: undefined,
                });
                toast("✅ انسجلت");
                setV({ ...v, profit: "", amount: "", provider_cost: "", customer_name: "", reference: "", note: "" });
                setErr(null);
                setDate("");
                reload();
              } catch (e) {
                setErr((e as Error).message);
              } finally {
                lock(false);
              }
            }}
          >
            سجّل
          </button>
        </div>
      </div>
      <ErrorBox error={error} />
      {!!totals.size && (
        <>
          <h3 style={{ marginTop: 16 }}>الربح حسب الخدمة</h3>
          <div className="stats">
            {[...totals].map(([name, n]) => (
              <Stat key={name} label={name} value={m(n)} />
            ))}
          </div>
        </>
      )}
      <div className="table-wrap" style={{ marginTop: 12 }}>
        <table>
          <thead>
            <tr>
              <th>الوقت</th>
              <th>النوع</th>
              <th>المزوّد</th>
              <th>الزبون</th>
              <th>المبلغ</th>
              <th>الربح</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {(data || []).map((s) => (
              <tr key={s.id}>
                <td>
                  {new Date(s.created_at + "Z").toLocaleTimeString("ar", {
                    timeZone: me!.shop.timezone,
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </td>
                <td>{me?.service_categories[s.category]}</td>
                <td>{s.provider}</td>
                <td>
                  {s.customer_name}{" "}
                  <span className="muted" dir="ltr">
                    {s.reference}
                  </span>
                </td>
                <td>{m(s.amount)}</td>
                <td>{m(s.profit)}</td>
                <td>
                  {s.status === "reversed" ? (
                    <span className="badge bad">ملغاة</span>
                  ) : (
                    <button
                      className="danger"
                      onClick={async () => {
                        if (confirm("إلغاء العملية؟")) {
                          await api.post(`/services/${s.id}/reverse`);
                          reload();
                        }
                      }}
                    >
                      إلغاء
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
