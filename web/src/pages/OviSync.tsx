import { useState } from "react";
import { api } from "../api";
import { Field, toast } from "../ui";

type NewProduct = { number: number; title: string; price: number; images: string[]; models: number; brand: boolean };
export type OviState = {
  linked: boolean;
  running: boolean;
  synced: number;
  failed: boolean;
  message: string;
  kinds: Record<string, string>;
  waiting: NewProduct[];
};

const small = (url: string) => url.replace("/upload/", "/upload/w_300,h_300,c_limit,q_auto,f_webp/");

/** تحديث Ovi كل يوم الساعة 12، والمنتجات الجديدة اللي بتستنى موافقة */
export function OviSync<T extends { ovi: OviState }>({ state, onChange }: { state: OviState; onChange: (s: T) => void }) {
  const [email, setEmail] = useState(""), [password, setPassword] = useState("");
  const [busy, wait] = useState(false), [err, error] = useState("");
  const post = async (path: string, body: unknown, done: string) => {
    wait(true);
    error("");
    try {
      onChange(await api.post<T>("/commerce/ovi" + path, body));
      toast(done);
      return true;
    } catch (e) {
      error((e as Error).message);
      return false;
    } finally {
      wait(false);
    }
  };
  const ready = state.waiting.filter((p) => !p.brand), branded = state.waiting.filter((p) => p.brand);
  return (
    <div className="card" id="ovi">
      <h2>مزامنة Ovi</h2>
      <p>
        {state.linked ? "الحساب مربوط" : "الحساب غير مربوط"} · {state.running ? "التحديث جارٍ…" : state.linked ? "تحديث تلقائي كل يوم الساعة 12 بالليل" : "التحديث متوقف"}
      </p>
      <p>آخر نجاح {state.synced ? new Date(state.synced).toLocaleString("ar-EG") : "—"}</p>
      <p role="status" className={state.failed ? "error" : "muted"}>{state.message}</p>
      <p className="muted">
        تتحدث الأسعار والتوفر والموديلات تلقائياً، والأسعار التي عدّلتها بنفسك لا تتغير. المنتج الجديد ينتظر موافقتك هنا قبل ظهوره في المتجر.
      </p>
      <details key={String(!state.linked || state.failed)} open={!state.linked || state.failed}>
        <summary>{state.linked ? "تغيير حساب Ovi" : "ربط حساب الجملة في Ovi"}</summary>
        <form
          className="form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await post("/connect", { email, password }, "تم ربط Ovi وبدأ التحديث")) setPassword("");
          }}
        >
          <Field label="إيميل حساب الجملة">
            <input type="email" dir="ltr" autoComplete="off" required value={email} onChange={(e) => setEmail(e.target.value)} />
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
            onClick={() => confirm("إيقاف تحديث Ovi وحذف الحساب المحفوظ؟ المنتجات تبقى في المتجر.") && post("/disconnect", {}, "توقف تحديث Ovi")}
          >
            إيقاف
          </button>
        </div>
      )}
      {err && <p className="error">{err}</p>}
      {!!ready.length && <h3>منتجات جديدة بانتظار موافقتك ({ready.length})</h3>}
      {ready.map((p) => <Waiting key={p.number} product={p} kinds={state.kinds} busy={busy} decide={(body, done) => post("/decide", { number: p.number, ...body }, done)} />)}
      {!!branded.length && (
        <details>
          <summary>لم تنزل لأن في اسمها ماركة ({branded.length})</summary>
          {branded.map((p) => <p key={p.number}>{p.title} · <bdi>OVI{p.number}</bdi></p>)}
          <p className="muted">إذا كان أحدها كفراً أو لاصقاً بدون شعار، أرسل لنا رقمه.</p>
        </details>
      )}
    </div>
  );
}

function Waiting({ product: p, kinds, busy, decide }: {
  product: NewProduct;
  kinds: Record<string, string>;
  busy: boolean;
  decide: (body: object, done: string) => Promise<boolean>;
}) {
  const [name, setName] = useState(p.title), [kind, setKind] = useState("");
  const [images, choose] = useState(p.images), [checked, check] = useState(false);
  return (
    <div className="review-row ovi-new">
      <p><b>{p.title}</b><br /><small className="muted"><bdi>OVI{p.number}</bdi> · {p.price / 100} ₪{p.models > 0 && ` · ${p.models} موديل`}</small></p>
      <p className="muted">اضغط على أي صورة عليها ماركة لإزالتها.</p>
      <div className="ovi-photos">
        {p.images.map((url, i) => (
          <button key={url} type="button" aria-pressed={images.includes(url)} aria-label={"صورة " + (i + 1)}
            onClick={() => choose(images.includes(url) ? images.filter((u) => u !== url) : [...images, url])}>
            <img src={small(url)} alt="" loading="lazy" />
          </button>
        ))}
      </div>
      <div className="form">
        <Field label="الاسم في المتجر"><input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="النوع">
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">اختر النوع</option>
            {Object.entries(kinds).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </Field>
      </div>
      <label><input type="checkbox" checked={checked} onChange={(e) => check(e.target.checked)} /> شفت الصور، وما عليه اسم ولا شعار ماركة ثانية</label>
      <div className="actions">
        <button className="primary" disabled={busy || !checked || !kind || !images.length}
          onClick={() => decide({ action: "approve", name, kind, images, checked }, "تمام، ينزل في المتجر خلال دقائق")}>إضافة للمتجر</button>
        <button disabled={busy} onClick={() => confirm("عدم إضافة هذا المنتج؟") && decide({ action: "refuse" }, "تمام، لن ينزل")}>لا تضفه</button>
      </div>
    </div>
  );
}
