import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { ErrorBox, Skeleton, useLoad } from "../ui";
import { call } from "./catalog";

type Status = {
  account: { name: string; email: string; created_at: string; method: "google" | "email" } | null;
  google: boolean;
};

export function CustomerAccount() {
  const { id: shop } = useParams();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { data, error, reload } = useLoad(() => call<Status>("customer/status/" + shop));
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(params.get("google") === "error" ? "تعذّر تسجيل الدخول عبر Google. جرّب مرة ثانية." : "");
  async function submit(path: string, body: object) {
    setBusy(true);
    setMessage("");
    try {
      await call("customer/" + path, body);
      if (path === "logout") await reload();
      else void navigate("/store/" + shop, { replace: true });
    } catch (e) {
      setMessage((e as Error).message);
    } finally { setBusy(false); }
  }
  return <main className="customer-auth">
    <section className="customer-auth-card" aria-labelledby="customer-auth-title">
    <Link className="customer-auth-back" to={"/store/" + shop}><ArrowRight size={17} /> ارجع للمتجر</Link>
    <img className="customer-auth-logo" src="/logo.webp" alt="TopLink Store" />
    <h1 id="customer-auth-title">{data?.account ? "حسابي" : register ? "إنشاء حساب زبون" : "تسجيل دخول الزبائن"}</h1>
    <ErrorBox error={error || message} />
    {!data && !error && <Skeleton />}
    {data?.account && <>
      <dl className="customer-account-details">
        <div><dt>الاسم</dt><dd>{data.account.name}</dd></div>
        <div><dt>البريد الإلكتروني</dt><dd><bdi>{data.account.email}</bdi></dd></div>
        <div><dt>طريقة التسجيل</dt><dd>{data.account.method === "google" ? "Google" : "البريد الإلكتروني"}</dd></div>
        <div><dt>تاريخ إنشاء الحساب</dt><dd><bdi>{data.account.created_at.slice(0, 10)}</bdi></dd></div>
      </dl>
      <button disabled={busy} onClick={() => void submit("logout", {})}>تسجيل الخروج</button>
    </>}
    {data && !data.account && <>
      <form className="customer-auth-form" onSubmit={event => {
        event.preventDefault();
        const values = Object.fromEntries(new FormData(event.currentTarget));
        void submit((register ? "register/" : "login/") + shop, values);
      }}>
        {register && <label>اسمك <input name="name" autoComplete="name" required maxLength={80} /></label>}
        <label>البريد الإلكتروني <input name="email" type="email" autoComplete={register ? "email" : "username"} dir="ltr" placeholder="name@example.com" required maxLength={254} /></label>
        <label>كلمة المرور <input name="password" type="password" required minLength={10} maxLength={128} autoComplete={register ? "new-password" : "current-password"} /></label>
        <button className="primary" disabled={busy}>{register ? "إنشاء الحساب" : "دخول"}</button>
      </form>
      {data.google && <>
        <div className="customer-auth-divider">أو</div>
        <a className="customer-google" href={"/api/public/customer/google/start/" + shop}>المتابعة باستخدام Google</a>
      </>}
      <div className="customer-auth-switch">
        {register ? "عندك حساب؟" : "ما عندك حساب؟"}{" "}
        <button type="button" disabled={busy} onClick={() => { setRegister(!register); setMessage(""); }}>
          {register ? "سجّل دخول" : "أنشئ حساب"}
        </button>
      </div>
    </>}
    </section>
  </main>;
}
