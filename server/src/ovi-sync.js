// تحديث منتجات Ovi لحاله كل يوم الساعة 12 بالليل بتوقيت المحل.
// اللي إله شرح عنا بيتحدث سعره وتوفره وموديلاته. المنتج الجديد بيستنى صاحب المتجر يشوف صوره ويوافق،
// لأنه اللي عليه اسم أو شعار ماركة ثانية ما بينزل. أي خطأ بالنص بيخلي المتجر زي ما كان.
import fs from "node:fs";
import path from "node:path";
import { describe, describeAs, hasBrand, KIND_NAMES, REFUSED } from "../scripts/ovi-products.js";
import { combine, firstPage, known, number, readAll, save, signIn } from "../scripts/import-ovi.js";
import { saveSupplierCatalog } from "./business/supplier-catalog.js";
import { rules } from "./commerce.js";
import { config } from "./config.js";
import { all, db, one, run, tx } from "./db.js";
import { liveGallery } from "./gallery-refresh.js";
import { signedPost } from "./order-webhook.js";
import { localDate, localTime } from "./util.js";

db.exec(`
CREATE TABLE IF NOT EXISTS ovi_sync(shop INTEGER PRIMARY KEY, day TEXT DEFAULT '', tries INTEGER DEFAULT 0, tried INTEGER DEFAULT 0, synced INTEGER DEFAULT 0, failed INTEGER DEFAULT 0, message TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS ovi_new(shop INTEGER, number INTEGER, title TEXT, price INTEGER, images TEXT, models INTEGER, state TEXT DEFAULT 'wait', name TEXT, kind TEXT, PRIMARY KEY(shop,number));
CREATE TABLE IF NOT EXISTS owner_notices(id INTEGER PRIMARY KEY AUTOINCREMENT, shop INTEGER, text TEXT, sent INTEGER DEFAULT 0, tried INTEGER DEFAULT 0, created TEXT DEFAULT CURRENT_TIMESTAMP);
`);

const TRIES = 3, PAUSE = 30 * 60_000;
const accountFile = (id) => path.join(path.dirname(config.imagesDir), ".ovi-" + id);
const running = new Set(), again = new Set();
class SignInFailed extends Error {}

const enter = async (email, password) => {
  try {
    return await signIn(email, password);
  } catch (e) {
    // الموقع نفسه واقع مش زي كلمة سر غلط
    throw e.refused ? new SignInFailed() : e;
  }
};
const tell = (shop, text) => run("INSERT INTO owner_notices(shop,text) VALUES(?,?)", shop, text);
const decided = (shop) => new Map(all("SELECT * FROM ovi_new WHERE shop=? AND state='yes'", shop).map((r) =>
  [r.number, describeAs(r.kind, r.name, JSON.parse(r.images))]));

/** قراءة كاملة ثم حفظ بخطوة وحدة. بيرمي خطأ قبل ما يغيّر إشي إذا القراءة ناقصة. */
export async function updateOvi(shop, cookie) {
  const products = await readAll();
  const approved = decided(shop);
  const about = (n) => describe(n) ?? approved.get(n) ?? null;
  const seen = products.filter((p) => about(number(p.sku)));
  const fresh = products.filter((p) => !about(number(p.sku)) && !REFUSED.has(number(p.sku)));
  const mine = await readAll(cookie, seen.map((p) => p.sku));
  if (!mine.some((p) => p.wholesale)) throw new SignInFailed();
  const entries = combine(seen, mine, about);

  const old = new Map(all(
    "SELECT s.code, s.available, p.cost_price FROM store_items s JOIN products p ON p.id=s.product_id WHERE s.shop_id=? AND s.listed=1 AND s.code LIKE 'ovi-%'", shop,
  ).map((r) => [r.code, r]));
  const live = [...old.values()].filter((r) => r.available);
  const now = new Set(entries.map((e) => e.id));
  if (!entries.length || live.filter((r) => now.has(r.code)).length < live.length * 0.9) throw new Error("incomplete");

  const { guard } = rules(shop);
  const write = (id, supplier, rows) => tx(() => {
    for (const e of rows) {
      const before = old.get(e.id)?.cost_price;
      if (before !== undefined && before !== e.cost / 100)
        run("INSERT INTO cost_alerts(shop,name,previous,current) VALUES(?,?,?,?)", id, e.name, before, e.cost / 100);
      if (guard) e.sell = Math.max(e.sell, e.cost);
    }
    const count = saveSupplierCatalog(id, supplier, rows);
    // اللي شالوه من موقعهم بيضل عنا "غير متوفر"
    run("UPDATE store_items SET listed=1, available=0 WHERE shop_id=? AND listed=0 AND code IN (SELECT value FROM json_each(?))", id, JSON.stringify([...old.keys()]));
    return count;
  });
  const done = await save(shop, entries, { imagesDir: config.imagesDir, galleryDir: liveGallery, saveSupplierCatalog: write, keep: await known(liveGallery) });

  let found = 0;
  tx(() => {
    for (const p of fresh) {
      if (!(p.price > 0)) continue;
      const n = number(p.sku);
      if (!one("SELECT 1 FROM ovi_new WHERE shop=? AND number=?", shop, n) && !hasBrand(p.title)) found++;
      run(`INSERT INTO ovi_new(shop,number,title,price,images,models) VALUES(?,?,?,?,?,?)
           ON CONFLICT(shop,number) DO UPDATE SET title=excluded.title, price=excluded.price, images=excluded.images, models=excluded.models WHERE state='wait'`,
        shop, n, p.title, p.price, JSON.stringify(p.images), p.models.length);
    }
    run("DELETE FROM ovi_new WHERE shop=? AND state='wait' AND number NOT IN (SELECT value FROM json_each(?))", shop, JSON.stringify(fresh.map((p) => number(p.sku))));
  });
  return { ...done, found, cards: new Set(entries.map((e) => e.card)).size, items: entries.length };
}

const waiting = (shop) => all("SELECT * FROM ovi_new WHERE shop=? AND state='wait' ORDER BY number DESC", shop)
  .map(({ number: n, title, price, images, models }) => ({ number: n, title, price, images: JSON.parse(images), models, brand: hasBrand(title) }));

const stateOf = (shop) => one("SELECT * FROM ovi_sync WHERE shop=?", shop) ?? { day: "", tries: 0, tried: 0, synced: 0, failed: 0, message: "" };
export function oviStatus(shop) {
  const { synced, failed, message } = stateOf(shop);
  return { linked: fs.existsSync(accountFile(shop)), running: running.has(shop), synced, failed: !!failed, message, kinds: KIND_NAMES, waiting: waiting(shop) };
}

function keepState(shop, next) {
  const s = { ...stateOf(shop), ...next };
  run(`INSERT INTO ovi_sync(shop,day,tries,tried,synced,failed,message) VALUES(?,?,?,?,?,?,?)
       ON CONFLICT(shop) DO UPDATE SET day=excluded.day,tries=excluded.tries,tried=excluded.tried,synced=excluded.synced,failed=excluded.failed,message=excluded.message`,
    shop, s.day, s.tries, s.tried, s.synced, s.failed, s.message);
}

/** day = اليوم اللي بنشتغل عنه؛ بيتسجّل لما يخلص أو لما نوقف محاولات */
export async function syncOvi(shop, day) {
  if (running.has(shop)) return void again.add(shop);
  running.add(shop);
  const tries = stateOf(shop).tries + 1;
  keepState(shop, { tries, tried: Date.now() });
  try {
    const { email, password } = JSON.parse(fs.readFileSync(accountFile(shop), "utf8"));
    const done = await updateOvi(shop, await enter(email, password));
    keepState(shop, { day, tries: 0, synced: Date.now(), failed: 0, message: `جديد ${done.added} · تغييرات ${done.changed} · مش موجود عندهم ${done.gone}` });
    if (done.found) tell(shop, done.found === 1 ? "نزل عند Ovi منتج جديد، وبستنى موافقتك بصفحة الإعدادات." : `نزل عند Ovi منتجات جديدة (${done.found})، وبتستنى موافقتك بصفحة الإعدادات.`);
  } catch (e) {
    const signedOut = e instanceof SignInFailed;
    const last = signedOut || tries >= TRIES;
    console.error("Ovi:", signedOut ? "sign-in refused" : e.message);
    const message = signedOut
      ? "فشل الدخول لحساب Ovi، فضلت الأسعار القديمة. اكتب الإيميل وكلمة السر من جديد."
      : "فشل تحديث Ovi، فضلت المنتجات والأسعار القديمة." + (last ? " بنجرب مرة ثانية الليلة الجاي." : " بنجرب مرة ثانية بعد نص ساعة.");
    keepState(shop, { ...(last ? { day, tries: 0 } : {}), failed: 1, message });
    if (last) tell(shop, message);
  } finally {
    running.delete(shop);
    if (again.delete(shop) && fs.existsSync(accountFile(shop))) void syncOvi(shop, day);
  }
}

const today = (shop, now) => localDate(one("SELECT timezone FROM shops WHERE id=?", shop).timezone, now);

/** كل دقيقة: يوم جديد بلّش (الساعة 12) ولسا ما تحدّث. إذا السيرفر كان مطفي وقتها بيتحدث لما يرجع. */
export async function scheduledOvi(now = new Date()) {
  for (const { id } of all("SELECT id FROM shops")) {
    if (running.has(id) || !fs.existsSync(accountFile(id))) continue;
    const day = today(id, now), s = stateOf(id);
    if (s.day !== day && (!s.tries || now - s.tried >= PAUSE)) await syncOvi(id, day);
  }
}

export const refreshOvi = (shop) => {
  if (!fs.existsSync(accountFile(shop))) throw Error("اربط حساب Ovi أولاً");
  return syncOvi(shop, today(shop));
};

export async function connectOvi(shop, email, password) {
  if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) throw Error("اكتب الإيميل وكلمة السر");
  let cookie, sample;
  try {
    cookie = await enter(email.trim(), password);
    sample = await readAll(cookie, [describedSku(await firstPage())]);
  } catch (e) {
    throw Error(e instanceof SignInFailed ? "Ovi ما قبل الإيميل وكلمة السر" : "ما قدرنا نوصل لموقع Ovi، جرّب بعد شوي");
  }
  if (!sample[0].wholesale) throw Error("هاد الحساب ما بيشوف أسعار الجملة عند Ovi");
  const file = accountFile(shop);
  fs.writeFileSync(file + ".tmp", JSON.stringify({ email: email.trim(), password }), { mode: 0o600 });
  fs.renameSync(file + ".tmp", file);
  void refreshOvi(shop);
}
const describedSku = (list) => list.find((sku) => describe(number(sku))) ?? list[0];

export function disconnectOvi(shop) {
  fs.rmSync(accountFile(shop), { force: true });
  keepState(shop, { failed: 0, tries: 0, message: "" });
}

/** قرار صاحب المتجر بمنتج جديد: ينزل بالصور اللي اختارها، أو ما ينزل */
export function decideOvi(shop, { number: n, action, name, kind, images, checked }) {
  const row = one("SELECT * FROM ovi_new WHERE shop=? AND number=? AND state='wait'", shop, Number(n) || 0);
  if (!row) throw Error("المنتج مش بالقائمة");
  if (action === "refuse") return void run("UPDATE ovi_new SET state='no' WHERE shop=? AND number=?", shop, row.number);
  if (action !== "approve") throw Error("العملية غير معروفة");
  if (hasBrand(row.title)) throw Error("اسمه عند Ovi فيه ماركة، فما بينزل من هون");
  const title = String(name ?? "").replace(/\s+/g, " ").trim();
  if (title.length < 3 || title.length > 80) throw Error("اكتب اسم واضح للمنتج");
  if (!Object.hasOwn(KIND_NAMES, kind)) throw Error("اختر نوع المنتج");
  const chosen = Array.isArray(images) ? JSON.parse(row.images).filter((url) => images.includes(url)) : [];
  if (!chosen.length) throw Error("اختر صورة وحدة على الأقل");
  if (checked !== true) throw Error("أكّد إنه ما عليه اسم أو شعار ماركة ثانية");
  run("UPDATE ovi_new SET state='yes', name=?, kind=?, images=? WHERE shop=? AND number=?", title, kind, JSON.stringify(chosen), shop, row.number);
  if (fs.existsSync(accountFile(shop))) void refreshOvi(shop);
}

/**
 * أخبار لصاحب المتجر عن طريق البوت، من الساعة 9 الصبح مش بنص الليل. واتساب بيرفضها إذا إله يوم ما كتب للبوت،
 * فبنجرب كل نص ساعة لمدة يوم. وبكل الأحوال الخبر ظاهر بصفحة الإدارة.
 */
export async function sendNotices(now = Date.now()) {
  if (!config.storeOrdersUrl || !config.storeBotKey) return;
  // كل الأخبار لهلأ عن Ovi، وحلها من هالصفحة
  const link = process.env.PUBLIC_APP_URL ? `\n${process.env.PUBLIC_APP_URL.trim().replace(/\/+$/, "")}/settings#ovi` : "";
  for (const { id, shop, text } of all("SELECT * FROM owner_notices WHERE sent=0 AND tried < ? AND created > datetime('now','-1 day') ORDER BY id LIMIT 5", now - PAUSE)) {
    if (localTime(one("SELECT timezone FROM shops WHERE id=?", shop).timezone, new Date(now)) < "09:00") continue;
    run("UPDATE owner_notices SET tried=? WHERE id=?", now, id);
    try {
      const res = await signedPost(config.storeOrdersUrl.replace(/\/$/, "") + "/notice", { id: `shop-${id}`, text: text + link });
      if ((await res.json()).told === true) run("UPDATE owner_notices SET sent=1 WHERE id=?", id);
    } catch (e) {
      console.error("خبر لصاحب المتجر ما وصل للبوت:", e.message);
    }
  }
}
