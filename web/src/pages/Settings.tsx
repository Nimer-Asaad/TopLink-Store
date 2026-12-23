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
    store_whatsapp: s.store_whatsapp || "", store_contact: s.store_contact || "", store_hours: s.store_hours || "", delivery_areas: s.delivery_areas || "", receipt_phone: s.receipt_phone || "", receipt_address: s.receipt_address || "", receipt_footer: s.receipt_footer || "", receipt_format: s.receipt_format || "80mm",
  });
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    const body: Record<string, string | null> = { ...v };
    if (!v.wa_token) delete body.wa_token; // ما منمسح التوكن إذا الخانة فاضية
    for (const k of ["telegram_chat_id", "wa_phone_number_id", "wa_template_name", "wa_template_lang", "store_whatsapp", "store_contact", "store_hours", "delivery_areas", "receipt_phone", "receipt_address", "receipt_footer"]) if (body[k] === "") body[k] = null;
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
        <h3>🛒 المتجر على الإنترنت</h3>
        <div className="form">
          <Field label="واتساب زر «اسأل عن المنتج» (رقم البوت)"><input {...bind("store_whatsapp")} dir="ltr" placeholder="9705XXXXXXXX" /></Field>
          <Field label="رقم التواصل مع المحل"><input {...bind("store_contact")} dir="ltr" placeholder="9705XXXXXXXX" /></Field>
          <Field label="الدوام"><input {...bind("store_hours")} placeholder="كل يوم من 5 لـ 10 المسا" /></Field>
        </div>
        <Field label="مناطق التوصيل وأسعارها، كل منطقة بسطر"><textarea rows={4} {...bind("delivery_areas")} placeholder={"الضفة الغربية = 20\nالقدس = 30"} /></Field>
      </div>
      <div className="card" style={{ marginTop: 12 }}>
        <h3>🖨️ الفاتورة المطبوعة</h3>
        <div className="form">
          <Field label="حجم الورق">
            <select {...bind("receipt_format")}><option value="80mm">طابعة فواتير حرارية 80مم</option><option value="a4">ورقة A4</option></select>
          </Field>
          <Field label="رقم التلفون على الفاتورة"><input {...bind("receipt_phone")} dir="ltr" placeholder={s.owner_phone} /></Field>
          <Field label="العنوان"><input {...bind("receipt_address")} placeholder="نابلس - شارع ..." /></Field>
          <Field label="سطر آخر الفاتورة"><input {...bind("receipt_footer")} placeholder="شكراً لزيارتكم 🌹" /></Field>
        </div>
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
