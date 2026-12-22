import { useState } from "react";
import { api } from "./api";
import { useShop } from "./shop";
import { ErrorBox, toast, useLoad, useMoney } from "./ui";

interface Price {
  id: number;
  supplier_id: number;
  supplier: string;
  quantity: number | null;
  unit_cost: number;
  kind: "purchase" | "inventory" | "quote";
  created_at: string;
  ledger_id: number | null;
}
export function PriceHistory({
  product,
  cost = "",
  qty = "",
  supplier,
  saveQuote = false,
}: {
  product: number;
  cost?: string;
  qty?: string;
  supplier?: number;
  saveQuote?: boolean;
}) {
  const m = useMoney();
  const { me } = useShop();
  const { data, error, reload } = useLoad(() => api.get<Price[]>("/products/" + product + "/prices"), [product]);
  const [busy, set] = useState(false);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <small>تحميل الأسعار…</small>;
  const purchases = data.filter((p) => p.kind === "purchase");
  const base = purchases.length ? purchases : data.filter((p) => p.kind === "inventory");
  const last = base[0],
    lowest = base.reduce<Price | undefined>((a, b) => (!a || a.unit_cost > b.unit_cost ? b : a), undefined);
  const prior = base.find((p) => p.supplier_id === supplier);
  const delta = last ? Math.round((Number(cost) - last.unit_cost) * 100) / 100 : 0;
  const valid = cost !== "" && Number(cost) >= 0;
  const when = (p: Price) =>
    new Date(p.created_at.replace(" ", "T") + "Z").toLocaleDateString("en-GB", { timeZone: me!.shop.timezone });
  return (
    <div className="prices grid">
      {last && lowest ? (
        <div>
          {purchases.length ? "آخر شراء" : "تكلفة المخزون"} ·{" "}
          <b>
            {last.supplier} — {m(last.unit_cost)}
          </b>{" "}
          ({when(last)})<br />
          أقل سعر {purchases.length ? "شراء" : "بالمخزون"} ·{" "}
          <b>
            {lowest.supplier} — {m(lowest.unit_cost)}
          </b>{" "}
          ({when(lowest)}){prior && prior.id !== last.id && <div>آخر سعر من نفس التاجر · {m(prior.unit_cost)}</div>}
          {valid && (
            <div>
              <span className={"badge " + (delta > 0 ? "bad" : "good")}>
                {delta === 0
                  ? "نفس آخر سعر"
                  : (delta > 0 ? "أغلى بـ " : "أوفر بـ ") +
                    m(Math.abs(delta)) +
                    " للقطعة" +
                    (Number.isInteger(+qty) && +qty > 1 ? " · فرق الكمية " + m(Math.abs(delta) * Number(qty)) : "")}
              </span>
            </div>
          )}
        </div>
      ) : (
        <small>لسه ما في سعر شراء مسجّل للصنف</small>
      )}
      {saveQuote && (
        <div>
          <button
            disabled={busy || !valid || +cost <= 0}
            onClick={async () => {
              set(true);
              try {
                await api.post("/products/" + product + "/quotes", { supplier_id: supplier, unit_cost: +cost });
                reload();
                toast("تم حفظ العرض بدون تغيير المخزون أو الدين");
              } catch (e) {
                toast((e as Error).message);
              } finally {
                set(false);
              }
            }}
          >
            حفظ كعرض سعر فقط
          </button>{" "}
          <small>بدون شراء أو دين</small>
        </div>
      )}
      {!!data.length && (
        <details>
          <summary>سجل الأسعار والعروض ({data.length})</summary>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>التاريخ</th>
                  <th>التاجر</th>
                  <th>المصدر</th>
                  <th>الكمية</th>
                  <th>سعر القطعة</th>
                </tr>
              </thead>
              <tbody>
                {data.map((p) => (
                  <tr key={p.id}>
                    <td>{when(p)}</td>
                    <td>{p.supplier}</td>
                    <td>
                      {p.kind === "quote" ? "عرض فقط" : p.kind === "inventory" ? "مخزون" : "شراء #" + p.ledger_id}
                    </td>
                    <td>{p.quantity ?? "—"}</td>
                    <td>{m(p.unit_cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}
