import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowRight, CalendarDays, LogOut, Mail, ShieldCheck, UserRound } from "lucide-react";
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
  const header = <header className="customer-profile-header">
    <Link to={"/store/" + shop}><img src="/mark.png" width="36" height="36" alt="" /> TopLink Store</Link>
    <Link to={"/store/" + shop}><ArrowRight size={18} /> الرجوع للمتجر</Link>
  </header>;
  // قبل ما نعرف إذا داخل أو لا، ما منعرض صفحة الدخول: كانت بترمش قدام اللي داخل
  if (!data && !error) return <div className="customer-profile">{header}<main className="customer-profile-main"><Skeleton /></main></div>;
  if (data?.account) {
    const account = data.account;
    return <div className="customer-profile">
      {header}
      <main className="customer-profile-main">
        <div className="customer-profile-heading">
          <div className="customer-profile-avatar"><UserRound size={30} /></div>
          <div><h1>حسابي</h1><p>{account.name}</p></div>
        </div>
        <ErrorBox error={message} />
        <dl className="customer-account-details">
          <div><UserRound size={22} /><div><dt>المعلومات الشخصية</dt><dd>{account.name}</dd></div></div>
          <div><Mail size={22} /><div><dt>البريد الإلكتروني</dt><dd><bdi>{account.email}</bdi></dd></div></div>
          <div><ShieldCheck size={22} /><div><dt>طريقة تسجيل الدخول</dt><dd>{account.method === "google" ? "Google" : "البريد الإلكتروني وكلمة المرور"}</dd></div></div>
          {account.created_at && <div><CalendarDays size={22} /><div><dt>تاريخ إنشاء الحساب</dt><dd><bdi>{account.created_at.slice(0, 10)}</bdi></dd></div></div>}
        </dl>
        <button type="button" className="customer-profile-logout" disabled={busy} onClick={() => void submit("logout", {})}>
          <LogOut size={18} /> تسجيل الخروج
        </button>
      </main>
    </div>;
  }
  return <main className="customer-auth">
    <section className="customer-auth-card" aria-labelledby="customer-auth-title">
    <Link className="customer-auth-back" to={"/store/" + shop}><ArrowRight size={17} /> ارجع للمتجر</Link>
    <img className="customer-auth-logo" src="/logo.webp" alt="TopLink Store" />
    <h1 id="customer-auth-title">{register ? "إنشاء حساب زبون" : "تسجيل دخول الزبائن"}</h1>
    <ErrorBox error={error || message} />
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
