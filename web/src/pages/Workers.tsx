import { useState } from "react";
import { api } from "../api";
import { useAction } from "../till/shared";
import { ErrorBox, Field, toast, useLoad } from "../ui";

interface Worker { id: number; name: string; phone: string }

/** العمال اللي بيقدروا يبلّغوا البوت عن دفعات */
export function Workers() {
  const { data, error, reload } = useLoad(() => api.get<Worker[]>("/pos/workers"));
  const { busy, error: failed, act } = useAction();
  const [name, setName] = useState(""), [phone, setPhone] = useState("");
  return (
    <form className="card" style={{ marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); void act(async () => { await api.post("/pos/workers", { name, phone }); setName(""); setPhone(""); reload(); toast(`انضاف ${name}`); }); }}>
      <h3>👷 العمال اللي بيبلّغوا البوت بالدفعات</h3>
      <p className="muted">العامل بيكتب للبوت من رقمه، أو بيحكي بفويس: "أحمد دفع 50" أو "دفعت لأبو أحمد 200". ما بينزل إشي قبل ما توافق، من الواتساب أو من الموقع. وما بيشوف حسابات ولا أرباح ولا تكاليف.</p>
      <ErrorBox error={error ?? failed} />
      {data?.map((w) => (
        <div className="reported-row" key={w.id}>
          <div><b>{w.name}</b> <span dir="ltr">{w.phone}</span></div>
          <button type="button" disabled={busy} onClick={() => void act(async () => { await api.del(`/pos/workers/${w.id}`); reload(); toast(`انشال ${w.name}`); })}>شيله</button>
        </div>
      ))}
      <div className="form">
        <Field label="اسم العامل"><input required value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="رقم الواتساب"><input required dir="ltr" inputMode="tel" placeholder="059XXXXXXX" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
      </div>
      <div className="actions"><button disabled={busy}>أضف العامل</button></div>
    </form>
  );
}
