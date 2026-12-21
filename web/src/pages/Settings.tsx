import { useState } from "react";
import { api } from "../api";
import { useShop } from "../shop";
import { ErrorBox, Field, toast, useForm } from "../ui";

export default function Settings() {
  const { me, refresh } = useShop();
  const s = me!.shop;
  const { v, bind } = useForm({
    name: s.name, owner_name: s.owner_name || "", currency: s.currency, timezone: s.timezone, info: s.info || "",
    morning_time: s.morning_time, report_time: s.report_time, telegram_chat_id: s.telegram_chat_id || "",
    wa_phone_number_id: s.wa_phone_number_id || "", wa_token: "", wa_template_name: s.wa_template_name || "", wa_template_lang: s.wa_template_lang || "",
  });
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    const body: Record<string, string | null> = { ...v };
    if (!v.wa_token) delete body.wa_token; // ما منمسح التوكن إذا الخانة فاضية
    for (const k of ["telegram_chat_id", "wa_phone_number_id", "wa_template_name", "wa_template_lang"]) if (body[k] === "") body[k] = null;
    try { await api.patch("/shop", body); await refresh(); toast("✅ انحفظت الإعدادات"); setErr(null); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <>
      <h1>⚙️ الإعدادات</h1>
      <div className="card">
        <h3>المحل</h3>
        <div className="form">
          <Field label="اسم المحل"><input {...bind("name")} /></Field>
          <Field label="اسم صاحب المحل"><input {...bind("owner_name")} /></Field>
          <Field label="رقم صاحب المحل"><input value={s.owner_phone} disabled dir="ltr" /></Field>
          <Field label="العملة"><input {...bind("currency")} /></Field>
          <Field label="المنطقة الزمنية"><input {...bind("timezone")} dir="ltr" /></Field>
          <Field label="تذكير الصبح (التجار)"><input type="time" {...bind("morning_time")} /></Field>
          <Field label="تقرير آخر اليوم"><input type="time" {...bind("report_time")} /></Field>
        </div>
        <Field label="معلومات للبوت (الدوام، العنوان، سياسات) — البوت بيجاوب الزباين منها"><textarea rows={3} {...bind("info")} /></Field>
      </div>
      <div className="card" style={{ marginTop: 12 }}>
        <h3>واتساب (Meta Cloud API) وتيليغرام</h3>
        <div className="form">
          <Field label="WhatsApp Phone Number ID"><input {...bind("wa_phone_number_id")} dir="ltr" /></Field>
          <Field label={`WhatsApp Access Token ${s.has_whatsapp_token ? "(محفوظ ✅ — اكتب جديد لتغييره)" : ""}`}><input type="password" {...bind("wa_token")} dir="ltr" /></Field>
          <Field label="اسم القالب (برّا نافذة 24 ساعة)"><input {...bind("wa_template_name")} dir="ltr" /></Field>
          <Field label="لغة القالب"><input {...bind("wa_template_lang")} dir="ltr" placeholder="ar" /></Field>
          <Field label="Telegram chat id (لإشعاراتك)"><input {...bind("telegram_chat_id")} dir="ltr" /></Field>
        </div>
      </div>
      <ErrorBox error={err} />
      <div className="actions"><button className="primary" onClick={save}>حفظ</button></div>
    </>
  );
}
