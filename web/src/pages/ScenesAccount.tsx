import { useState } from "react";
import { api } from "../api";
import { Field, toast } from "../ui";

export type ScenesState = { linked: boolean; problem: string; used: number; daily: number };

/** حساب Cloudflare المجاني اللي بيولّد صور العرض الإضافية للمنتجات */
export function ScenesAccount<T extends { scenes: ScenesState }>({ state, onChange }: { state: ScenesState; onChange: (s: T) => void }) {
  const [account, setAccount] = useState(""), [token, setToken] = useState("");
  const [busy, wait] = useState(false), [err, error] = useState("");
  const post = async (path: string, body: unknown, done: string) => {
    wait(true);
    error("");
    try {
      onChange(await api.post<T>("/commerce/scenes" + path, body));
      toast(done);
      return true;
    } catch (e) {
      error((e as Error).message);
      return false;
    } finally {
      wait(false);
    }
  };
  const open = !state.linked || !!state.problem;
  return (
    <div className="card" id="scenes">
      <h2>صور العرض (Cloudflare)</h2>
      <p>{state.linked ? `الحساب مربوط · اليوم ${state.used} من ${state.daily} محاولة` : "الحساب غير مربوط"}</p>
      {state.problem && <p role="status" className="error">{state.problem}</p>}
      <p className="muted">بعد حفظ الصورة الرئيسية، بيجيك سؤال على واتساب. اختار صورة عرض وحدة، كل الوضعيات المتاحة، أو بدون صور إضافية. التوليد بيبدأ بعد اختيارك وكل صورة بتستنى موافقتك قبل النشر.</p>
      <details key={String(open)} open={open}>
        <summary>{state.linked ? "تغيير المفتاح" : "ربط حساب Cloudflare"}</summary>
        <p>
          افتح <a href="https://dash.cloudflare.com/?to=/:account/ai/workers-ai" target="_blank" rel="noreferrer">صفحة Workers AI</a>، ثم Use REST API، ثم Create a Workers AI API Token، وانسخ المفتاح ورقم الحساب إلى هنا.
        </p>
        <form
          className="form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await post("/connect", { account, token }, "تم ربط Cloudflare")) setToken("");
          }}
        >
          <Field label="رقم الحساب (Account ID)">
            <input dir="ltr" autoComplete="off" required value={account} onChange={(e) => setAccount(e.target.value)} />
          </Field>
          <Field label="المفتاح (API Token)">
            <input type="password" dir="ltr" autoComplete="new-password" required value={token} onChange={(e) => setToken(e.target.value)} />
          </Field>
          <button className="primary" disabled={busy}>{busy ? "جارٍ التحقق…" : "ربط الحساب"}</button>
        </form>
        <p className="muted">يُحفظ المفتاح على سيرفر المتجر فقط.</p>
      </details>
      {state.linked && (
        <div className="actions">
          <button className="danger" disabled={busy} onClick={() => confirm("إيقاف توليد صور العرض وحذف المفتاح المحفوظ؟") && post("/disconnect", {}, "توقف توليد الصور")}>إيقاف</button>
        </div>
      )}
      {err && <p className="error">{err}</p>}
    </div>
  );
}
