// تحديث بضاعة تاجر لحاله كل يوم الساعة 12 بالليل بتوقيت المحل، بحساب صاحب المتجر عنده.
// مشترك بين Ovi وLogix. كل تاجر بيعطي: كيف ندخل على حسابه، وكيف نقرأ ونحفظ (update).
import fs from "node:fs";
import path from "node:path";
import { saveSupplierCatalog } from "./business/supplier-catalog.js";
import { rules } from "./commerce.js";
import { config } from "./config.js";
import { all, db, one, run, tx } from "./db.js";
import { localDate } from "./util.js";

db.exec("CREATE TABLE IF NOT EXISTS owner_notices(id INTEGER PRIMARY KEY AUTOINCREMENT, shop INTEGER, text TEXT, sent INTEGER DEFAULT 0, tried INTEGER DEFAULT 0, created TEXT DEFAULT CURRENT_TIMESTAMP)");

const TRIES = 3;
export const PAUSE = 30 * 60_000;
export class SignInFailed extends Error {}
export const tell = (shop, text) => run("INSERT INTO owner_notices(shop,text) VALUES(?,?)", shop, text);

/**
 * حفظ آمن لقراءة كاملة. بيرمي "incomplete" إذا اختفى أكثر من عُشر البضاعة المتوفرة، لأنها غالباً قراءة ناقصة.
 * بيرجّع دالة بدل saveSupplierCatalog: بتسجّل تغيّر الجملة، وما بتخلي سعر تحت التكلفة، واللي اختفى بيضل "غير متوفر".
 */
export function safeSave(shop, prefix, entries) {
  const old = new Map(all(
    "SELECT s.code, s.available, p.cost_price FROM store_items s JOIN products p ON p.id=s.product_id WHERE s.shop_id=? AND s.listed=1 AND s.code LIKE ? || '-%'", shop, prefix,
  ).map((r) => [r.code, r]));
  const live = [...old.values()].filter((r) => r.available);
  const now = new Set(entries.map((e) => e.id));
  if (!entries.length || live.filter((r) => now.has(r.code)).length < live.length * 0.9) throw new Error("incomplete");
  const { guard } = rules(shop);
  return (id, supplier, rows) => tx(() => {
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
}

/**
 * name = اسم التاجر بالرسائل، key = بداية اسم الجدول وملف الحساب، login = شو بيكتبوا بدل كلمة "الإيميل"
 * signIn(user, password) -> cookie (بيرمي {refused:true} إذا كلمة السر غلط)
 * update(shop, cookie) -> {added, changed, gone}، وnews(done) -> خبر لصاحب المتجر أو null
 */
export function supplierSync({ key, name, login, signIn, update, news }) {
  const table = key + "_sync";
  db.exec(`CREATE TABLE IF NOT EXISTS ${table}(shop INTEGER PRIMARY KEY, day TEXT DEFAULT '', tries INTEGER DEFAULT 0, tried INTEGER DEFAULT 0, synced INTEGER DEFAULT 0, failed INTEGER DEFAULT 0, message TEXT DEFAULT '')`);
  const running = new Set(), again = new Set();
  const accountFile = (id) => path.join(path.dirname(config.imagesDir), `.${key}-${id}`);
  const linked = (shop) => fs.existsSync(accountFile(shop));
  const stateOf = (shop) => one(`SELECT * FROM ${table} WHERE shop=?`, shop) ?? { day: "", tries: 0, tried: 0, synced: 0, failed: 0, message: "" };
  const today = (shop, now) => localDate(one("SELECT timezone FROM shops WHERE id=?", shop).timezone, now);

  function keepState(shop, next) {
    const s = { ...stateOf(shop), ...next };
    run(`INSERT INTO ${table}(shop,day,tries,tried,synced,failed,message) VALUES(?,?,?,?,?,?,?)
         ON CONFLICT(shop) DO UPDATE SET day=excluded.day,tries=excluded.tries,tried=excluded.tried,synced=excluded.synced,failed=excluded.failed,message=excluded.message`,
      shop, s.day, s.tries, s.tried, s.synced, s.failed, s.message);
  }
  const enter = async (user, password) => {
    try {
      return await signIn(user, password);
    } catch (e) {
      // الموقع نفسه واقع مش زي كلمة سر غلط
      throw e.refused ? new SignInFailed() : e;
    }
  };

  /** day = اليوم اللي بنشتغل عنه؛ بيتسجّل لما يخلص أو لما نوقف محاولات */
  async function sync(shop, day) {
    if (running.has(shop)) return void again.add(shop);
    running.add(shop);
    const tries = stateOf(shop).tries + 1;
    keepState(shop, { tries, tried: Date.now() });
    try {
      // الملفات المحفوظة قبل Logix فيها email
      const { user, email, password } = JSON.parse(fs.readFileSync(accountFile(shop), "utf8"));
      const done = await update(shop, await enter(user ?? email, password));
      keepState(shop, { day, tries: 0, synced: Date.now(), failed: 0, message: `جديد ${done.added} · تغييرات ${done.changed} · مش موجود عندهم ${done.gone}` });
      const text = news(done);
      if (text) tell(shop, text);
    } catch (e) {
      const signedOut = e instanceof SignInFailed;
      const last = signedOut || tries >= TRIES;
      console.error(name + ":", signedOut ? "sign-in refused" : e.message);
      const message = signedOut
        ? `فشل الدخول لحساب ${name}، فضلت الأسعار القديمة. اكتب ${login} وكلمة السر من جديد.`
        : `فشل تحديث ${name}، فضلت المنتجات والأسعار القديمة.` + (last ? " بنجرب مرة ثانية الليلة الجاي." : " بنجرب مرة ثانية بعد نص ساعة.");
      keepState(shop, { ...(last ? { day, tries: 0 } : {}), failed: 1, message });
      if (last) tell(shop, message);
    } finally {
      running.delete(shop);
      if (again.delete(shop) && linked(shop)) void sync(shop, day);
    }
  }

  const refresh = (shop) => {
    if (!linked(shop)) throw Error(`اربط حساب ${name} أولاً`);
    return sync(shop, today(shop));
  };

  return {
    linked,
    refresh,
    status(shop) {
      const { synced, failed, message } = stateOf(shop);
      return { linked: linked(shop), running: running.has(shop), synced, failed: !!failed, message };
    },
    /** كل دقيقة: يوم جديد بلّش (الساعة 12) ولسا ما تحدّث. إذا السيرفر كان مطفي وقتها بيتحدث لما يرجع. */
    async scheduled(now = new Date()) {
      for (const { id } of all("SELECT id FROM shops")) {
        if (running.has(id) || !linked(id)) continue;
        const day = today(id, now), s = stateOf(id);
        if (s.day !== day && (!s.tries || now - s.tried >= PAUSE)) await sync(id, day);
      }
    },
    /** بيدخل على الحساب أول، وما بيحفظه إلا إذا بيشوف أسعار الجملة */
    async connect(shop, user, password, seesWholesale) {
      if (typeof user !== "string" || typeof password !== "string" || !user.trim() || !password) throw Error(`اكتب ${login} وكلمة السر`);
      let wholesale;
      try {
        wholesale = await seesWholesale(await enter(user.trim(), password));
      } catch (e) {
        throw Error(e instanceof SignInFailed ? `${name} ما قبل ${login} وكلمة السر` : `ما قدرنا نوصل لموقع ${name}، جرّب بعد شوي`);
      }
      if (!wholesale) throw Error(`هاد الحساب ما بيشوف أسعار الجملة عند ${name}`);
      const file = accountFile(shop);
      fs.writeFileSync(file + ".tmp", JSON.stringify({ user: user.trim(), password }), { mode: 0o600 });
      fs.renameSync(file + ".tmp", file);
      void refresh(shop);
    },
    disconnect(shop) {
      fs.rmSync(accountFile(shop), { force: true });
      keepState(shop, { failed: 0, tries: 0, message: "" });
    },
  };
}
