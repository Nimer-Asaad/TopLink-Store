// أدوات صغيرة: الوقت المحلي، الأرقام، أرقام التلفون.

/** التاريخ المحلي YYYY-MM-DD بتوقيت المحل */
export function localDate(tz, d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(d);
}

/** وقت المحل "YYYY-MM-DD HH:MM" لتوقيت غرينتش زي created_at */
export function utcFrom(tz, local) {
  const guess = new Date(local.replace(" ", "T") + ":00Z");
  const shown = new Date(`${localDate(tz, guess)}T${localTime(tz, guess)}:00Z`);
  return new Date(2 * guess - shown).toISOString().slice(0, 19).replace("T", " ");
}

/** الساعة المحلية HH:MM */
export function localTime(tz, d = new Date()) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(d);
}

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
export const WEEKDAY_AR = {
  sun: "الأحد", mon: "الاثنين", tue: "الثلاثاء", wed: "الأربعاء",
  thu: "الخميس", fri: "الجمعة", sat: "السبت",
};

/** اليوم المحلي: sun..sat */
export function localWeekday(tz, d = new Date()) {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" })
    .format(d).toLowerCase().slice(0, 3);
  return WEEKDAYS.includes(name) ? name : "sun";
}

/** وصف كامل للوقت الحالي، بينحط برسالة المستخدم (مش بالـ system prompt) مشان الكاش */
export function nowLabel(tz, d = new Date()) {
  const wd = WEEKDAY_AR[localWeekday(tz, d)];
  return `${wd} ${localDate(tz, d)} الساعة ${localTime(tz, d)}`;
}

export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export function money(n, currency = "شيكل") {
  const v = round2(n || 0);
  return `${v.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${currency}`;
}

/** توحيد رقم التلفون: أرقام بس، بدون + أو أصفار دولية */
export function normPhone(p) {
  if (!p) return "";
  let s = String(p).replace(/[^\d]/g, "");
  if (s.startsWith("00")) s = s.slice(2);
  return s;
}

export function parseVisitDays(s) {
  if (!s) return [];
  return String(s).toLowerCase().split(/[\s,،]+/).map((x) => x.slice(0, 3))
    .filter((x) => WEEKDAYS.includes(x));
}

/** رقم كتبه الزبون بالموقع -> رقم دولي أرقام بس، أو null إذا مش رقم تلفون */
export function customerPhone(p) {
  const s = normPhone(String(p ?? "").replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  if (/^05[69]\d{7}$/.test(s)) return "970" + s.slice(1);
  if (/^05\d{8}$/.test(s)) return "972" + s.slice(1);
  return /^\d{9,15}$/.test(s) ? s : null;
}

/** رقم انكتب بالمحل: 0599... بيصير زي رقم الواتساب، مشان يكون نفس الزبون. الغريب بيضل زي ما هو. */
export const localToWa = (p) => customerPhone(p) ?? normPhone(p);
