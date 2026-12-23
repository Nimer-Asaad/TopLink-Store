import { useEffect, useState } from "react";
import { CircleCheck, MessageCircle, Trash2, Truck } from "lucide-react";
import { Picture } from "../Media";
import { ErrorBox, Field, Modal, useForm } from "../ui";
import { call, COPY, followLink, money, totalOf, type Basket, type Line, type Shop, type StoreError } from "./catalog";
import { Stepper } from "./ProductDialog";

export function BasketDialog({
  shop,
  lines,
  basket,
  reload,
  onClose,
}: {
  shop: Shop;
  lines: Line[];
  basket: Basket;
  reload: () => Promise<void>;
  onClose: () => void;
}) {
  const [step, setStep] = useState<"basket" | "buyer">("basket");
  const { v, bind } = useForm({ name: "", phone: "", address: "", note: "", area: "" });
  // نفس الرقم لكل محاولة، مشان لو ضاع الجواب ما ينحفظ الطلب مرتين
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [placed, setPlaced] = useState<{ id: number; total: number } | null>(null);
  const goods = totalOf(lines);
  const area = shop.areas.find((a) => a.name === v.area);
  const [typed, typeCode] = useState(""),
    [coupon, apply] = useState("");
  const [result, quoted] = useState<{ request: string; net: number; discount: number; fee: number; total: number }>();
  const request = JSON.stringify({ coupon, area: v.area, items: lines.map((l) => ({ id: l.item.id, qty: l.qty })) });
  const [retry, retryQuote] = useState(0);
  const [issue, problem] = useState("");
  useEffect(() => {
    let live = true;
    problem("");
    if (lines.length)
      call<{ net: number; discount: number; fee: number; total: number }>(
        "extra/" + shop.id + "/quote",
        JSON.parse(request),
      )
        .then((q) => {
          if (live) {
            if (q.net + q.discount !== goods) {
              problem("تغيّرت الأسعار. حدّث السلة");
              return;
            }
            quoted({ ...q, request });
          }
        })
        .catch((e) => {
          if (live) problem(e.message);
        });
    return () => {
      live = false;
    };
  }, [request, shop.id, goods, lines.length, retry]);
  const offer = result?.request === request && result.net + result.discount === goods ? result : undefined;
  const total = offer?.total ?? goods + (area?.fee ?? 0);
  const free = shop.offers?.free || 0;
  const remaining = Math.max(0, free - (offer?.net ?? goods));

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      setPlaced(
        await call(`orders/${shop.id}`, {
          key,
          ...v,
          coupon,
          total,
          items: lines.map((l) => ({ id: l.item.id, qty: l.qty })),
        }),
      );
      try {
        for (const l of lines) localStorage.setItem("receipt:" + shop.id + ":" + l.card.id, key);
      } catch {}
      basket.clear();
    } catch (e) {
      const { status, message } = e as StoreError;
      if (status === 409) {
        retryQuote((n) => n + 1);
        quoted(undefined);
        apply("");
        await reload();
        setKey(crypto.randomUUID());
        setStep("basket");
      }
      setError(
        status === 409
          ? message + ". راجع السلة واطلب مرة ثانية."
          : status
            ? message
            : "ما انبعت الطلب. تأكد من الاتصال وحاول مرة ثانية.",
      );
    }
    setBusy(false);
  };

  if (placed) {
    return (
      <Modal title="وصلنا طلبك" onClose={onClose}>
        <CircleCheck className="success" size={64} />
        <p className="done">
          رقم الطلب <b>{placed.id}</b>، والمجموع <b>{money(placed.total, shop.currency)}</b>
          <br />
          رح نتواصل معك لتأكيد الطلب. {area?.when && <>التوصيل: {area.when}، من وقت ما يوصل طلبك المحل. </>}الدفع كاش
          عند الاستلام.
        </p>
        {shop.whatsapp && (
          <>
            <a
              className="ask follow"
              target="_blank"
              rel="noopener noreferrer"
              href={followLink(shop.whatsapp, placed.id)}
            >
              <MessageCircle size={19} /> تابع طلبك على واتساب
            </a>
            <p className="muted">ابعث الرسالة الجاهزة، وبنخبرك وين صار طلبك أول بأول.</p>
          </>
        )}
        <div className="actions">
          <button className={shop.whatsapp ? "" : "primary"} onClick={onClose}>
            رجوع للمنتجات
          </button>
        </div>
      </Modal>
    );
  }
  return (
    <Modal title={step === "basket" ? "السلة" : "معلومات التوصيل"} onClose={onClose}>
      <ErrorBox error={error || issue} />
      {issue && (
        <button
          onClick={() => {
            void reload();
            retryQuote((n) => n + 1);
          }}
        >
          تحديث السعر
        </button>
      )}
      {shop.offers?.coupon && (
        <div className="row">
          <input aria-label="كوبون" placeholder="كود الخصم" value={typed} onChange={(e) => typeCode(e.target.value)} />
          <button onClick={() => apply(typed.trim())}>تطبيق</button>
          {coupon && (
            <button
              onClick={() => {
                apply("");
                typeCode("");
              }}
            >
              إزالة
            </button>
          )}
        </div>
      )}
      {!!offer?.discount && (
        <p className="savings">وفّرت {money(offer.discount, shop.currency)} · يُطبّق الخصم الأعلى لكل قطعة</p>
      )}
      {!!free && !!lines.length && (
        <div className="savings">
          {remaining ? "باقي " + money(remaining, shop.currency) + " للتوصيل المجاني" : "التوصيل مجاني لطلبك"}
          <progress max={free} value={free - remaining} />
        </div>
      )}
      {!lines.length ? (
        <p className="muted">السلة فاضية</p>
      ) : step === "basket" ? (
        <>
          {lines.map(({ card, item, qty }) => (
            <div key={item.id} className="line">
              <Picture name={card.name} url={item.image || card.image} />
              <div>
                <b>{card.name}</b>
                {card.original === false && <small className="muted">{COPY}</small>}
                {item.choice.length > 0 && <small className="muted">{item.choice.filter(Boolean).join("، ")}</small>}
                <div className="row">
                  <Stepper qty={qty} onChange={(n) => basket.set(item.id, n)} />
                  <b className="price">{money(item.price * qty, shop.currency)}</b>
                  <button className="ghost" aria-label={"حذف " + card.name} onClick={() => basket.set(item.id, 0)}>
                    <Trash2 size={18} />
                  </button>
                </div>
              </div>
            </div>
          ))}
          <div className="sum">
            <span>المجموع{shop.areas.length > 0 && <small className="muted"> بدون التوصيل</small>}</span>
            <b className="price">{money(offer?.net ?? goods, shop.currency)}</b>
          </div>
          <button
            className="primary wide"
            disabled={!offer || !!issue}
            onClick={() => {
              setError(null);
              setStep("buyer");
            }}
          >
            متابعة الطلب
          </button>
        </>
      ) : (
        <form
          className="buyer"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <Field label="الاسم">
            <input required maxLength={100} autoComplete="name" {...bind("name")} />
          </Field>
          <Field label="رقم الهاتف">
            <input required type="tel" dir="ltr" maxLength={40} autoComplete="tel" {...bind("phone")} />
          </Field>
          {shop.areas.length > 0 && (
            <Field label="منطقة التوصيل">
              <select required {...bind("area")}>
                <option value="">اختر المنطقة</option>
                {shop.areas.map((a) => (
                  <option key={a.name} value={a.name}>
                    {a.name} — {money(a.fee, shop.currency)}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="العنوان: البلد والشارع">
            <input required maxLength={300} autoComplete="street-address" {...bind("address")} />
          </Field>
          <Field label="ملاحظة (اختياري)">
            <textarea rows={2} maxLength={500} {...bind("note")} />
          </Field>
          {area?.when && (
            <p className="arrival">
              <Truck size={18} />{" "}
              <span>
                التوصيل: <b>{area.when}</b>، من وقت ما يوصل طلبك المحل
              </span>
            </p>
          )}
          <p className="muted">الدفع كاش عند الاستلام. رح نتواصل معك لتأكيد الطلب.</p>
          {area && (
            <div className="muted">
              المنتجات {money(offer?.net ?? goods, shop.currency)} + التوصيل{" "}
              {money(offer?.fee ?? area.fee, shop.currency)}
            </div>
          )}
          <div className="sum">
            <span>المجموع</span>
            <b className="price">{money(total, shop.currency)}</b>
          </div>
          <div className="actions">
            <button type="button" disabled={busy} onClick={() => setStep("basket")}>
              رجوع
            </button>
            <button className="primary" disabled={busy || !offer || !!issue}>
              {busy ? "عم ينبعت..." : "إرسال الطلب"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
