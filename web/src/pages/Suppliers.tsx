import { useState } from "react";
import { PriceHistory } from "../PriceHistory";
import { api } from "../api";
import type { Product, Supplier, SupplierOrder } from "../types";
import { ErrorBox, Field, Modal, num, toast, useForm, useLoad, useMoney } from "../ui";

const DAYS: [string, string][] = [
  ["sat", "السبت"],
  ["sun", "الأحد"],
  ["mon", "الاثنين"],
  ["tue", "الثلاثاء"],
  ["wed", "الأربعاء"],
  ["thu", "الخميس"],
  ["fri", "الجمعة"],
];

interface Account {
  supplier: Supplier;
  debt: number;
  brief: string;
  products: Product[];
  open_orders: SupplierOrder[];
  statement: { id: number; kind: string; amount: number; note: string; local_date: string }[];
}

function SupplierForm({ s, onDone }: { s?: Supplier; onDone: () => void }) {
  const { v, bind } = useForm({
    name: s?.name || "",
    phone: s?.phone || "",
    address: s?.address || "",
    notes: s?.notes || "",
  });
  const [days, setDays] = useState<string[]>(s?.visit_days ? s.visit_days.split(",") : []);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    try {
      const body = { ...v, visit_days: days.join(",") };
      if (s) await api.patch(`/suppliers/${s.id}`, body);
      else await api.post("/suppliers", body);
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <>
      <div className="form">
        <Field label="الاسم *">
          <input {...bind("name")} />
        </Field>
        <Field label="رقم واتساب (للبوت)">
          <input {...bind("phone")} dir="ltr" placeholder="9705..." />
        </Field>
        <Field label="العنوان">
          <input {...bind("address")} />
        </Field>
        <Field label="ملاحظات">
          <input {...bind("notes")} />
        </Field>
      </div>
      <p className="muted">أيام الزيارة (البوت بيذكّرك الصبح شو تنزّل منه وقديش دينه):</p>
      <div className="actions">
        {DAYS.map(([k, l]) => (
          <button
            key={k}
            className={days.includes(k) ? "primary" : ""}
            onClick={() => setDays((d) => (d.includes(k) ? d.filter((x) => x !== k) : [...d, k]))}
          >
            {l}
          </button>
        ))}
      </div>
      <ErrorBox error={err} />
      <div className="actions">
        <button className="primary" onClick={save} disabled={!v.name}>
          حفظ
        </button>
      </div>
    </>
  );
}

function SupplierAccount({ id, onChange }: { id: number; onChange: () => void }) {
  const m = useMoney();
  const { data, reload } = useLoad(() => api.get<Account>(`/suppliers/${id}`), [id]);
  const [discount, setDiscount] = useState("");
  const [rebate, setRebate] = useState("");
  const [busy, lock] = useState(false);
  const [pay, setPay] = useState("");
  const [lines, setLines] = useState([{ product_id: "", name: "", quantity: "", unit_cost: "" }]);
  const [paidNow, setPaidNow] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  if (!data) return <p className="muted">…</p>;
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    if (busy) return;
    lock(true);
    setErr(null);
    try {
      await fn();
      toast(ok);
      reload();
      onChange();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      lock(false);
    }
  };
  if (editing)
    return (
      <SupplierForm
        s={data.supplier}
        onDone={() => {
          setEditing(false);
          reload();
          onChange();
        }}
      />
    );
  return (
    <div className="grid">
      <div className="row">
        <h3>الدين إله: {m(data.debt)}</h3>
        <button style={{ flex: 0 }} onClick={() => setEditing(true)}>
          تعديل البيانات
        </button>
      </div>
      <ErrorBox error={err} />
      <div className="card">
        <h3>💳 دفعة للتاجر</h3>
        <div className="row">
          <input type="number" value={pay} onChange={(e) => setPay(e.target.value)} placeholder="المبلغ" />
          <input
            type="number"
            min="0"
            placeholder="خصم الدفعة"
            value={rebate}
            onChange={(e) => setRebate(e.target.value)}
          />
          <button
            className="primary"
            disabled={busy || !pay}
            onClick={() =>
              run(
                () =>
                  api.post(`/suppliers/${id}/payment`, { amount: Number(pay), discount: Number(rebate) }).then(() => {
                    setPay("");
                    setRebate("");
                  }),
                "✅ انسجلت الدفعة",
              )
            }
          >
            سجّل
          </button>
        </div>
      </div>
      <div className="card">
        <h3>مقارنة الأسعار وفاتورة الشراء</h3>
        <p className="muted">اختار الصنف الموجود عشان تقارن سعر القطعة قبل خصم الفاتورة. حفظ العرض ما بيسجّل شراء.</p>
        {lines.map((l, i) => (
          <div key={i}>
            <div className="row" style={{ marginBottom: 6 }}>
              <select
                value={l.product_id}
                onChange={(e) => setLines((x) => x.map((y, j) => (j === i ? { ...y, product_id: e.target.value } : y)))}
              >
                <option value="">منتج جديد ↓</option>
                {data.products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.barcode}
                  </option>
                ))}
              </select>
              {!l.product_id && (
                <input
                  placeholder="اسم المنتج الجديد"
                  value={l.name}
                  onChange={(e) => setLines((x) => x.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))}
                />
              )}
              <input
                type="number"
                placeholder="الكمية"
                value={l.quantity}
                onChange={(e) => setLines((x) => x.map((y, j) => (j === i ? { ...y, quantity: e.target.value } : y)))}
              />
              <input
                type="number"
                placeholder="سعر التكلفة"
                value={l.unit_cost}
                onChange={(e) => setLines((x) => x.map((y, j) => (j === i ? { ...y, unit_cost: e.target.value } : y)))}
              />
            </div>
            {l.product_id && (
              <PriceHistory
                key={l.product_id}
                product={Number(l.product_id)}
                cost={l.unit_cost}
                qty={l.quantity}
                supplier={id}
                saveQuote
              />
            )}
            {lines.length > 1 && <button onClick={() => setLines(lines.filter((_, j) => j !== i))}>حذف السطر</button>}
          </div>
        ))}
        <div className="actions">
          <button onClick={() => setLines((x) => [...x, { product_id: "", name: "", quantity: "", unit_cost: "" }])}>
            + سطر
          </button>
          <input
            style={{ width: 160 }}
            type="number"
            placeholder="دفعت هلق"
            value={paidNow}
            onChange={(e) => setPaidNow(e.target.value)}
          />
          <input
            style={{ width: 150 }}
            type="number"
            min="0"
            placeholder="خصم الفاتورة"
            value={discount}
            onChange={(e) => setDiscount(e.target.value)}
          />
          <b>
            بعد الخصم{" "}
            {m(lines.reduce((sum, l) => sum + Number(l.quantity) * Number(l.unit_cost), 0) - Number(discount))}
          </b>
          <button
            className="primary"
            disabled={
              busy ||
              lines.some(
                (l) =>
                  !(l.product_id || l.name.trim()) ||
                  !Number.isInteger(+l.quantity) ||
                  +l.quantity < 1 ||
                  l.unit_cost === "" ||
                  +l.unit_cost < 0,
              )
            }
            onClick={() =>
              run(
                () =>
                  api
                    .post(`/suppliers/${id}/purchase`, {
                      items: lines
                        .filter((l) => l.quantity)
                        .map((l) => ({
                          product_id: num(l.product_id),
                          name: l.name.trim() || undefined,
                          quantity: Number(l.quantity),
                          unit_cost: Number(l.unit_cost || 0),
                        })),
                      paid: num(paidNow) ?? 0,
                      discount: Number(discount),
                    })
                    .then(() => {
                      setLines([{ product_id: "", name: "", quantity: "", unit_cost: "" }]);
                      setPaidNow("");
                      setDiscount("");
                    }),
                "✅ انضافت البضاعة للمخزون",
              )
            }
          >
            سجّل الفاتورة
          </button>
        </div>
      </div>
      <div className="card">
        <h3>📝 ملخص قبل زيارته</h3>
        <pre className="report">{data.brief}</pre>
      </div>
      <div className="card">
        <h3>كشف الحساب</h3>
        <table>
          <tbody>
            {data.statement.map((t) => (
              <tr key={t.id}>
                <td>{t.local_date}</td>
                <td>
                  {t.kind === "purchase" ? (
                    <span className="badge bad">شراء</span>
                  ) : (
                    <span className="badge good">{t.kind === "discount" ? "خصم" : "دفعة"}</span>
                  )}
                </td>
                <td>{m(t.amount)}</td>
                <td className="muted">{t.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function Suppliers() {
  const m = useMoney();
  const { data, error, reload } = useLoad(() => api.get<Supplier[]>("/suppliers"));
  const [show, setShow] = useState<number | "new" | null>(null);
  const dayName = (d: string) =>
    d
      .split(",")
      .filter(Boolean)
      .map((x) => DAYS.find(([k]) => k === x)?.[1])
      .join("، ");
  return (
    <>
      <div className="toolbar">
        <h1>🚚 التجار</h1>
        <span className="spacer" />
        <button className="primary" onClick={() => setShow("new")}>
          + تاجر جديد
        </button>
      </div>
      <ErrorBox error={error} />
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>الاسم</th>
              <th>الرقم</th>
              <th>أيام الزيارة</th>
              <th>الدين إله</th>
            </tr>
          </thead>
          <tbody>
            {(data || []).map((s) => (
              <tr key={s.id} className="clickable" onClick={() => setShow(s.id)}>
                <td>{s.name}</td>
                <td dir="ltr">{s.phone}</td>
                <td>{dayName(s.visit_days)}</td>
                <td>{s.debt > 0 ? <span className="badge bad">{m(s.debt)}</span> : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {show === "new" && (
        <Modal title="تاجر جديد" onClose={() => setShow(null)}>
          <SupplierForm
            onDone={() => {
              setShow(null);
              reload();
            }}
          />
        </Modal>
      )}
      {typeof show === "number" && (
        <Modal wide title={data?.find((s) => s.id === show)?.name || "تاجر"} onClose={() => setShow(null)}>
          <SupplierAccount id={show} onChange={reload} />
        </Modal>
      )}
    </>
  );
}
