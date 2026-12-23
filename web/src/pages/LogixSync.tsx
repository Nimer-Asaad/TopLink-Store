import { useState } from "react";
import { api } from "../api";
import { Field, toast } from "../ui";

export type LogixState = {
  linked: boolean;
  running: boolean;
  synced: number;
  failed: boolean;
  message: string;
  /** إكسسوارات باسم ماركة، بتستنى تأكيد إنها أصلية */
  waiting: { id: number; name: string; price: number; image: string | null }[];
  copies: string[];
};

/** تحديث Logix كل يوم الساعة 12، بحساب الجملة تاع صاحب المتجر */
export function LogixSync<T extends { logix: LogixState }>({ state, onChange }: { state: LogixState; onChange: (s: T) => void }) {
  const [phone, setPhone] = useState(""), [password, setPassword] = useState("");
  const [busy, wait] = useState(false), [err, error] = useState("");
  const post = async (path: string, body: unknown, done: string) => {
    wait(true);
    error("");
    try {
      onChange(await api.post<T>("/commerce/logix" + path, body));
      toast(done);
      return true;
    } catch (e) {
      error((e as Error).message);
      return false;
    } finally {
      wait(false);
    }
  };
  return (
    <div className="card" id="logix">
      <h2>مزامنة Logix</h2>
      <p>
        {state.linked ? "الحساب مربوط" : "الحساب غير مربوط"} · {state.running ? "التحديث جارٍ…" : state.linked ? "تحديث تلقائي كل يوم الساعة 12 بالليل" : "التحديث متوقف"}
      </p>
      <p>آخر نجاح {state.synced ? new Date(state.synced).toLocaleString("ar-EG") : "—"}</p>
      <p role="status" className={state.failed ? "error" : "muted"}>{state.message}</p>
      <p className="muted">
        تتحدث الأسعار والتوفر تلقائياً، والأسعار التي عدّلتها بنفسك لا تتغير. المنتج الجديد ينزل وحده ويصلك خبر به. أول تحديث يأخذ حوالي نصف ساعة.
      </p>
      <details key={String(!state.linked || state.failed)} open={!state.linked || state.failed}>
        <summary>{state.linked ? "تغيير حساب Logix" : "ربط حساب الجملة في Logix"}</summary>
        <form
          className="form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await post("/connect", { phone, password }, "تم ربط Logix وبدأ التحديث")) setPassword("");
          }}
        >
          <Field label="رقم الجوال في حساب الجملة">
            <input type="tel" dir="ltr" autoComplete="off" required value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
          <Field label="كلمة السر">
            <input type="password" dir="ltr" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <button className="primary" disabled={busy}>{busy ? "جارٍ التحقق…" : "ربط الحساب"}</button>
        </form>
        <p className="muted">تُحفظ على سيرفر المتجر فقط، لأنه يدخل بها كل ليلة.</p>
      </details>
      {state.linked && (
        <div className="actions">
          <button disabled={busy || state.running} onClick={() => post("/sync", {}, "بدأ التحديث")}>تحديث الآن</button>
          <button
            className="danger"
            disabled={busy}
            onClick={() => confirm("إيقاف تحديث Logix وحذف الحساب المحفوظ؟ المنتجات تبقى في المتجر.") && post("/disconnect", {}, "توقف تحديث Logix")}
          >
            إيقاف
          </button>
        </div>
      )}
      {err && <p className="error">{err}</p>}
      {!!state.waiting.length && (
        <>
          <h3>في اسمها ماركة، هل هي أصلية؟ ({state.waiting.length})</h3>
          {state.waiting.map((p) => (
            <div className="review-row ovi-new" key={p.id}>
              <p><b>{p.name}</b><br /><small className="muted">{p.price / 100} ₪</small></p>
              {p.image && <div className="ovi-photos"><img src={p.image} alt="" loading="lazy" /></div>}
              <div className="actions">
                <button className="primary" disabled={busy}
                  onClick={() => confirm("متأكد أنه أصلي من الشركة نفسها؟ سينزل في المتجر باسمه.") && post("/decide", { id: p.id, action: "approve", original: true }, "تمام، ينزل في المتجر خلال دقائق")}>أصلي، أضفه</button>
                <button disabled={busy} onClick={() => post("/decide", { id: p.id, action: "refuse" }, "تمام، لن ينزل")}>لا تضفه</button>
              </div>
            </div>
          ))}
        </>
      )}
      {!!state.copies.length && (
        <details>
          <summary>لم تنزل لأنها مكتوب عنها تقليد ({state.copies.length})</summary>
          {state.copies.map((name) => <p key={name}>{name}</p>)}
        </details>
      )}
    </div>
  );
}
