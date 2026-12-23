// تحديث منتجات Ovi لحاله كل يوم الساعة 12 بالليل بتوقيت المحل.
// اللي إله شرح عنا بيتحدث سعره وتوفره وموديلاته. المنتج الجديد بيستنى صاحب المتجر يشوف صوره ويوافق،
// لأنه اللي عليه اسم أو شعار ماركة ثانية ما بينزل. أي خطأ بالنص بيخلي المتجر زي ما كان.
import { describe, describeAs, hasBrand, KIND_NAMES, REFUSED } from "../scripts/ovi-products.js";
import { combine, firstPage, known, number, readAll, save, signIn } from "../scripts/import-ovi.js";
import { config } from "./config.js";
import { all, db, one, run, tx } from "./db.js";
import { liveGallery } from "./gallery-refresh.js";
import { safeSave, SignInFailed, supplierSync } from "./supplier-sync.js";

db.exec("CREATE TABLE IF NOT EXISTS ovi_new(shop INTEGER, number INTEGER, title TEXT, price INTEGER, images TEXT, models INTEGER, state TEXT DEFAULT 'wait', name TEXT, kind TEXT, PRIMARY KEY(shop,number))");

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

  const write = safeSave(shop, "ovi", entries);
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

const sync = supplierSync({
  key: "ovi", name: "Ovi", login: "الإيميل", signIn, update: updateOvi,
  news: ({ found }) => !found ? null
    : found === 1 ? "نزل عند Ovi منتج جديد، وبستنى موافقتك بصفحة الإعدادات."
      : `نزل عند Ovi منتجات جديدة (${found})، وبتستنى موافقتك بصفحة الإعدادات.`,
});
export const oviStatus = (shop) => ({ ...sync.status(shop), kinds: KIND_NAMES, waiting: waiting(shop) });
export const { scheduled: scheduledOvi, refresh: refreshOvi, disconnect: disconnectOvi } = sync;

const describedSku = (list) => list.find((sku) => describe(number(sku))) ?? list[0];
export const connectOvi = (shop, email, password) => sync.connect(shop, email, password,
  async (cookie) => (await readAll(cookie, [describedSku(await firstPage())]))[0].wholesale);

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
  if (sync.linked(shop)) void refreshOvi(shop);
}
