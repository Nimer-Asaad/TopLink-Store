import { useState } from "react";
import { ErrorBox, Modal, Skeleton, useLoad } from "../ui";
import { call } from "./catalog";

type Status = { account: { name: string; email: string } | null; google: boolean };

export function CustomerAccount({ shop, close, googleError }: { shop: number; close: () => void; googleError: boolean }) {
  const { data, error, reload } = useLoad(() => call<Status>("customer/status/" + shop));
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(googleError ? "تعذّر تسجيل الدخول عبر Google" : "");
  async function submit(path: string, body: object) {
    setBusy(true);
    setMessage("");
    try {
      await call("customer/" + path, body);
      await reload();
    } catch (e) {
      setMessage((e as Error).message);
    } finally { setBusy(false); }
  }
  return <Modal title={data?.account ? "حسابي" : register ? "إنشاء حساب" : "تسجيل الدخول"} onClose={close}>
    <ErrorBox error={error || message} />
    {!data && !error && <Skeleton />}
    {data?.account && <>
      <p>{data.account.name} · <bdi>{data.account.email}</bdi></p>
      <button disabled={busy} onClick={() => void submit("logout", {})}>تسجيل الخروج</button>
    </>}
    {data && !data.account && <>
      <form className="form" onSubmit={event => {
        event.preventDefault();
        const values = Object.fromEntries(new FormData(event.currentTarget));
        void submit((register ? "register/" : "login/") + shop, values);
      }}>
        {register && <label>اسمك <input name="name" autoComplete="name" required maxLength={80} /></label>}
        <label>الإيميل <input name="email" type="email" autoComplete="email" dir="ltr" required maxLength={254} /></label>
        <label>كلمة المرور <input name="password" type="password" required minLength={10} maxLength={128} autoComplete={register ? "new-password" : "current-password"} /></label>
        <button className="primary" disabled={busy}>{register ? "إنشاء الحساب" : "دخول"}</button>
      </form>
      <button type="button" disabled={busy} onClick={() => { setRegister(!register); setMessage(""); }}>
        {register ? "عندي حساب" : "إنشاء حساب جديد"}
      </button>
      {data.google && <p><a href={"/api/public/customer/google/start/" + shop}>الدخول عن طريق Google</a></p>}
    </>}
  </Modal>;
}
