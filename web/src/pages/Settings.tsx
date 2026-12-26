import { useState } from "react";
import {Commerce} from "./Commerce";
import { api } from "../api";
import { BotReplies } from "./BotReplies";
import { Workers } from "./Workers";
import { useShop } from "../shop";
import { ErrorBox, Field, toast, useForm } from "../ui";

export default function Settings() {
  const { me, refresh } = useShop();
  const s = me!.shop;
  const { v, bind } = useForm({
    name: s.name, currency: s.currency, store_whatsapp: s.store_whatsapp || "", store_contact: s.store_contact || "",
    store_hours: s.store_hours || "", delivery_areas: s.delivery_areas || "",
    receipt_phone: s.receipt_phone || "", receipt_address: s.receipt_address || "", receipt_footer: s.receipt_footer || "", receipt_format: s.receipt_format || "80mm", partner_name: s.partner_name || "",
    meta_pixel_id: s.meta_pixel_id || "", tiktok_pixel_id: s.tiktok_pixel_id || "",
  });
  const [short, setShort] = useState(!!s.sell_short);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    try { await api.patch("/shop", { ...v, sell_short: Number(short) }); await refresh(); toast("✅ انحفظت الإعدادات"); setErr(null); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <>
      <h1>⚙️ الإعدادات</h1>
      <BotReplies />
      <div className="card" style={{ marginTop: 12 }}>
        <h3>المتجر</h3>
        <div className="form">
          <Field label="اسم المتجر"><input {...bind("name")} /></Field>
          <Field label="العملة"><input {...bind("currency")} /></Field>
        </div>
      </div>
      <div className="card" style={{ marginTop: 12 }}>
        <h3>🚚 التوصيل والتواصل</h3>
        <div className="form">
          <Field label="واتساب زر «اسأل عن المنتج» (رقم البوت)"><input {...bind("store_whatsapp")} dir="ltr" placeholder="9705XXXXXXXX" /></Field>
          <Field label="رقم التواصل مع المحل"><input {...bind("store_contact")} dir="ltr" placeholder="9705XXXXXXXX" /></Field>
          <Field label="أوقات دوام المحل">
            <input {...bind("store_hours")} placeholder="يوميًا من 5 مساءً إلى 10 مساءً" />
            <small className="muted">تظهر أسفل المتجر. عدّلها عند تغيّر الدوام الصيفي أو الشتوي، ثم اضغط حفظ.</small>
          </Field>
        </div>
        <Field label="مناطق التوصيل، كل منطقة بسطر: الاسم = السعر = متى بيوصل بعد ما يصير المنتج بالمحل"><textarea rows={4} {...bind("delivery_areas")} placeholder={"الضفة الغربية = 20 = ثاني يوم أو اللي بعده\nالقدس = 30"} /></Field>
      </div>
      <div className="card" style={{ marginTop: 12 }}>
        <h3>📣 ربط الإعلانات (Meta &amp; TikTok Pixel)</h3>
        <div className="form">
          <Field label="Meta Pixel ID (فيسبوك وإنستغرام)">
            <input {...bind("meta_pixel_id")} dir="ltr" placeholder="123456789012345" />
          </Field>
          <Field label="TikTok Pixel ID">
            <input {...bind("tiktok_pixel_id")} dir="ltr" placeholder="CXXXXXXXXXXXXXXXXX" />
          </Field>
        </div>
        <small className="muted">بعد الحفظ، يتم إرسال أحداث التصفح، عرض المنتج، الإضافة للسلة، وإتمام الطلب تلقائياً لحسابك الإعلاني.</small>
      </div>
      <div className="card" style={{ marginTop: 12 }}>
        <h3>🧾 المحل: الفاتورة والتقارير</h3>
        <div className="form">
          <Field label="نوع الورق"><select {...bind("receipt_format")}><option value="80mm">طابعة فواتير 80 ملم</option><option value="a4">ورق A4</option></select></Field>
          <Field label="الرقم على الفاتورة"><input {...bind("receipt_phone")} dir="ltr" placeholder={s.store_contact || ""} /></Field>
          <Field label="العنوان على الفاتورة"><input {...bind("receipt_address")} /></Field>
          <Field label="السطر اللي بالآخر"><input {...bind("receipt_footer")} placeholder="شكراً لزيارتكم" /></Field>
          <Field label="اسم شريكك بربح الأونلاين (بيطلع بالتقارير بس)"><input {...bind("partner_name")} /></Field>
        </div>
        <label><input type="checkbox" style={{ width: "auto" }} checked={short} onChange={(e) => setShort(e.target.checked)} /> الكاشير بيبيع حتى لو الكمية صفر <small className="muted">للمحل بس، مش للأونلاين. شغّلها لحد ما يخلص الجرد وبعدها طفّيها. اللي بينباع زيادة بيتجمع بصفحة الجرد مشان تعدّه.</small></label>
      </div>
      <ErrorBox error={err} />
      <div className="actions"><button className="primary" onClick={save}>حفظ</button></div>
      <Workers />
      <Commerce id={s.id}/>
    </>
  );
}
