import { useEffect, useState } from "react";
import { api } from "../api";
import { Field, toast } from "../ui";
import { call, type Catalog } from "../store/catalog";
import { LogixSync, type LogixState } from "./LogixSync";
import { ScenesAccount, type ScenesState } from "./ScenesAccount";
import { OviSync, type OviState } from "./OviSync";

/** وقت السيرفر (UTC) بتوقيت المتجر */
const when = (utc: string) =>
  new Date(utc.replace(" ", "T") + "Z").toLocaleString("ar-u-nu-latn", { timeZone: "Asia/Hebron", dateStyle: "short", timeStyle: "short" });

type Rules = {
  free: number;
  code: string;
  coupon: number;
  category: string;
  sale: number;
  expires: number;
  pairA: string;
  pairB: string;
  bundle: number;
  markups: Record<string, number>;
  sync: boolean;
  guard: boolean;
  margin: number;
};
type Stats = {
  linked: boolean;
  /** الحساب محفوظ، فبندخل لحالنا كل ليلة */
  saved: boolean;
  running: boolean;
  synced: number;
  message: string;
  rules: Rules;
  metrics: Record<string, { label: string; hits: number }[]>;
  reviews: { order_id: number; card: string; stars: number; body: string; approved: 0 | 1; customer_name: string | null }[];
  unseen_alerts: number;
  alerts: { id: number; name: string; previous: number; current: number; changed: string }[];
  losses: { name: string; cost_price: number; sell_price: number }[];
  ovi: OviState;
  logix: LogixState;
  scenes: ScenesState;
};
export function Commerce({ id }: { id: number }) {
  const [stats, set] = useState<Stats>(),
    [r, edit] = useState<Rules>(),
    [catalog, loaded] = useState<Catalog>(),
    [err, error] = useState(""),
    [busy, wait] = useState(false),
    // آخر تغيير كان شايفه لما فتح الصفحة، فالجديد بيضل قدامه لحد ما يطلع منها
    [lastSeen, setLastSeen] = useState<number>();
  const load = () =>
    api
      .get<Stats>("/commerce")
      .then((s) => {
        set(s);
        setLastSeen((old) => old ?? s.alerts[s.unseen_alerts]?.id ?? 0);
        edit((old) => old || s.rules);
      })
      .catch((e) => error(e.message));
  useEffect(() => {
    void load();
    void call<Catalog>("catalog/" + id)
      .then(loaded)
      .catch(() => {});
  }, [id]);
  useEffect(() => {
    if (stats && ["#atoz", "#ovi", "#logix", "#scenes", "#reviews", "#alerts"].includes(location.hash)) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: "start" });
  }, [!!stats]);
  useEffect(() => {
    const t = setInterval(load, stats?.running || stats?.ovi.running || stats?.logix.running ? 5000 : 60000);
    return () => clearInterval(t);
  }, [stats?.running, stats?.ovi.running, stats?.logix.running]);
  if (!r || !stats || lastSeen === undefined) return <p>{err || "تحميل إعدادات المتجر…"}</p>;
  const post = async (path: string, body?: unknown) => {
    wait(true);
    error("");
    try {
      const s = await api.post<Stats>("/commerce" + path, body);
      set(s);
      if (!path) edit(s.rules);
      toast(
        path === "/connect"
          ? "انحفظ حساب AtoZ"
          : path === "/disconnect"
            ? "انحذف حساب AtoZ وتوقف تحديثه"
          : path === "/reviews"
            ? "تم"
            : path
              ? "بدأت المزامنة"
              : "تم حفظ إعدادات المتجر",
      );
    } catch (e) {
      error((e as Error).message);
    } finally {
      wait(false);
    }
  };
  const change = (a: Stats["alerts"][number]) => (
    <p key={a.id}>
      {a.name} · التكلفة كانت {a.previous} وصارت {a.current} ₪ · {when(a.changed)}
    </p>
  );
  const fresh = stats.alerts.filter((a) => a.id > lastSeen);
  const cards = catalog?.cards || [],
    categories = [...new Set(cards.map((c) => c.category))];
  const number = (k: "sale" | "coupon" | "bundle" | "free" | "margin", label: string, factor = 1) => (
    <Field label={label}>
      <input
        type="number"
        min={0}
        max={factor === 1 ? 95 : 1000000}
        value={r[k] / factor || ""}
        placeholder="0"
        onChange={(e) => edit({ ...r, [k]: Math.round(+e.target.value * factor) })}
      />
    </Field>
  );
  const save = (
    <button className="primary" disabled={busy} onClick={() => post("", r)}>
      حفظ إعدادات المزامنة والعروض
    </button>
  );
  return (
    <section id="atoz" className="commerce">
      <div className="card">
        <h2>مزامنة AtoZ</h2>
        <p>
          {stats.saved ? "الحساب محفوظ" : stats.linked ? "دخول مؤقت بيخلص بعد 24 ساعة" : "الحساب غير مربوط"} ·{" "}
          {stats.running ? "المزامنة جارية…" : stats.rules.sync ? "تحديث تلقائي كل يوم الساعة 12 بالليل" : "المزامنة متوقفة"}
        </p>
        <p>آخر نجاح {stats.synced ? new Date(stats.synced).toLocaleString("ar-EG") : "—"}</p>
        <p role="status" className={stats.message?.includes("فشلت") ? "error" : "muted"}>
          {stats.message}
        </p>
        <p className="muted">
          تتحدث الأسعار والتوفر والمنتجات الجديدة تلقائياً. الأسعار المعدّلة يدوياً محفوظة. لتحديثها قبل
          الليل اضغط «مزامنة الآن».
        </p>
        {stats.linked && !stats.saved && (
          <p className="notice">اكتب رقم حساب الجملة وكلمة السر تحت مرة وحدة، وبعدها المتجر بيدخل ويتحدّث لحاله كل ليلة.</p>
        )}
        <details key={String(!stats.saved || stats.message?.includes("جدّد"))} open={!stats.saved || !!stats.message?.includes("جدّد")}>
          <summary>{stats.saved ? "تغيير حساب AtoZ" : "ربط حساب الجملة"}</summary>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = e.currentTarget;
              const values = Object.fromEntries(new FormData(f));
              f.reset();
              void post("/connect", values);
            }}
          >
            <div className="form">
              <Field label="رقم حساب الجملة">
                <input required type="tel" name="mobile" autoComplete="off" />
              </Field>
              <Field label="كلمة سر AtoZ">
                <input required type="password" name="password" autoComplete="off" />
              </Field>
            </div>
            <p>الرقم وكلمة السر بينحفظوا على سيرفر المتجر بس، مشان يدخل لحاله كل ليلة. بعد نجاح الدخول بتبدأ المزامنة إذا كانت مفعّلة.</p>
            <button disabled={busy || stats.running}>{busy ? "جارٍ التحقق…" : "تسجيل الدخول وحفظ الحساب"}</button>
          </form>
        </details>
        <label>
          <input type="checkbox" checked={r.sync} onChange={(e) => edit({ ...r, sync: e.target.checked })} /> تفعيل
          المزامنة التلقائية
        </label>
        <div className="actions">
          <button disabled={!stats.rules.sync || stats.running || busy} onClick={() => post("/sync")}>
            مزامنة الآن
          </button>
          {stats.saved && (
            <button disabled={stats.running || busy} onClick={() => confirm("إيقاف تحديث AtoZ وحذف الحساب المحفوظ؟ المنتجات تبقى في المتجر.") && post("/disconnect", {})}>
              فك الحساب
            </button>
          )}
          {save}
        </div>
        {err && <p className="error">{err}</p>}
        <details
          id="alerts"
          open={location.hash === "#alerts" || undefined}
          onToggle={(e) => {
            // بعد ما ينفتحوا بيختفي التنبيه من الرئيسية لحد ما يتغيّر سعر جديد
            if (e.currentTarget.open && stats.unseen_alerts)
              void api.post<Stats>("/commerce/alerts-seen", { last: stats.alerts[0].id }).then(set).catch(() => {});
          }}
        >
          <summary>
            أسعار جملة تغيّرت وتحدّثت لحالها{" "}
            {fresh.length ? `(${fresh.length} جديد)` : "(ما في جديد)"}
          </summary>
          {!!stats.alerts.length && (
            <p>
              <b>ما في إشي تعمله.</b> التكلفة الجديدة محفوظة عنا، وهاي القائمة للعلم بس. سعر البيع بيمشي مع سعر موقع
              التاجر، إلا السعر اللي غيّرته بإيدك بيضل زي ما هو.
            </p>
          )}
          {fresh.map(change)}
          {stats.alerts.some((a) => a.id <= lastSeen) && (
            <details>
              <summary>شفتهم قبل</summary>
              {stats.alerts.filter((a) => a.id <= lastSeen).map(change)}
            </details>
          )}
        </details>
        <details>
          <summary>منتجات تحت التكلفة ({stats.losses.length})</summary>
          {stats.losses.map((a, i) => (
            <p key={i}>
              {a.name} · التكلفة {a.cost_price} · البيع {a.sell_price}
            </p>
          ))}
        </details>
      </div>
      <OviSync<Stats> state={stats.ovi} onChange={set} />
      <LogixSync<Stats> state={stats.logix} onChange={set} />
      <ScenesAccount<Stats> state={stats.scenes} onChange={set} />
      <div className="card">
        <h2>عروض المتجر والتسعير</h2>
        <p>
          الصفر يوقف العرض. نطبّق أعلى خصم لكل قطعة دون جمع الخصومات. خصم الباقة يشمل كل وحدات المنتجين عند وجودهما معاً.
        </p>
        <div className="form">
          {number("free", "توصيل مجاني بعد الخصم ابتداءً من (₪)", 100)}
          <Field label="كود الخصم">
            <input value={r.code} onChange={(e) => edit({ ...r, code: e.target.value })} />
          </Field>
          {number("coupon", "خصم الكوبون %")}
          <Field label="تصنيف العرض">
            <select value={r.category} onChange={(e) => edit({ ...r, category: e.target.value })}>
              <option value="">كل المنتجات</option>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          {number("sale", "خصم العرض المؤقت %")}
          <Field label="نهاية العرض بالتوقيت المحلي">
            <input
              type="datetime-local"
              value={
                r.expires
                  ? new Date(r.expires - new Date(r.expires).getTimezoneOffset() * 60000).toISOString().slice(0, 16)
                  : ""
              }
              onChange={(e) => edit({ ...r, expires: Date.parse(e.target.value) || 0 })}
            />
          </Field>
          {(["pairA", "pairB"] as const).map((k, i) => (
            <Field key={k} label={"منتج الباقة " + (i + 1)}>
              <select value={r[k]} onChange={(e) => edit({ ...r, [k]: e.target.value })}>
                <option value="">اختر المنتج</option>
                {cards.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
          ))}
          {number("bundle", "خصم الباقة %")}
        </div>
        <label>
          <input type="checkbox" checked={r.guard} onChange={(e) => edit({ ...r, guard: e.target.checked })} /> منع بيع
          منتجات الموقع تحت التكلفة حتى بعد الخصم
        </label>
        {r.guard && (
          <>
            <div className="form">{number("margin", "أقل ربح يبقى بعد الخصم % من التكلفة")}</div>
            <p className="muted">
              الخصم يتوقف عند هذا الحد، مقرّباً لأعلى لأقرب شيكل، فلا يظهر سعر الجملة للزبون. مثال: التكلفة 50 والنسبة 10،
              أقل سعر بعد الخصم 55.
            </p>
          </>
        )}
        <details>
          <summary>نسبة الربح المضافة على التكلفة حسب التصنيف</summary>
          <p>تطبّق عند المزامنة القادمة. اترك الحقل فارغاً لاعتماد سعر المورّد.</p>
          <div className="form">
            {categories.map((c) => (
              <Field key={c} label={c + " %"}>
                <input
                  type="number"
                  min="0"
                  value={r.markups[c] ?? ""}
                  onChange={(e) => {
                    const markups = { ...r.markups };
                    if (e.target.value === "") delete markups[c];
                    else markups[c] = +e.target.value;
                    edit({ ...r, markups });
                  }}
                />
              </Field>
            ))}
          </div>
        </details>
        {err && <p className="error">{err}</p>}
        {save}
      </div>
      <div className="card" id="reviews">
        <h2>تقييمات الزبائن</h2>
        <p className="muted">التقييم الجديد يظهر في المتجر بعد موافقتك.</p>
        {!stats.reviews.length && <p>لا توجد تقييمات بعد</p>}
        {stats.reviews.map((v) => {
          const { order_id, card } = v;
          return (
            <div key={order_id + card} className="review-row">
              <p>
                <b>
                  ★ {v.stars}/5 · {cards.find((c) => c.id === card)?.name || card}
                </b>
                <br />
                {v.body}
                <br />
                <small className="muted">
                  {v.customer_name} · الطلب #{order_id} · {v.approved ? "ظاهر في المتجر" : "بانتظار موافقتك"}
                </small>
              </p>
              <div className="actions">
                {!v.approved && (
                  <button className="primary" disabled={busy} onClick={() => post("/reviews", { order_id, card, action: "approve" })}>
                    موافقة
                  </button>
                )}
                <button
                  className="danger"
                  disabled={busy}
                  onClick={() => confirm("حذف التقييم نهائياً؟") && post("/reviews", { order_id, card, action: "delete" })}
                >
                  حذف
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <div className="card">
        <h2>نشاط الزبائن منذ التفعيل</h2>
        {Object.entries({ view: "الأكثر مشاهدة", add: "الأكثر إضافة للسلة", miss: "بحث بدون نتائج" }).map(
          ([k, title]) => (
            <details key={k}>
              <summary>{title}</summary>
              {!stats.metrics[k]?.length && <p>لا توجد بيانات بعد</p>}
              {stats.metrics[k]?.map((row) => (
                <p key={row.label}>
                  {cards.find((c) => c.id === row.label)?.name || row.label} · {row.hits}
                </p>
              ))}
            </details>
          ),
        )}
      </div>
    </section>
  );
}
