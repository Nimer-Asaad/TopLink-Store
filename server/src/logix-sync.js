// تحديث منتجات Logix لحاله كل يوم الساعة 12 بالليل بتوقيت المحل.
// الجديد بينزل لحاله باسمه وشرحه من عندهم، وصاحب المتجر بيوصله خبر يشوف صوره. الإكسسوار اللي باسمه ماركة
// بيستنى يأكد إنه أصلي، واللي مكتوب عنه إنه كوبي ما بينزل.
import { describe, describeNew, heldBack, REFUSED } from "../scripts/logix-products.js";
import { combine, hasWholesale, known, PREFIX, readAll, readDetails, save, seesWholesale, signIn } from "../scripts/import-logix.js";
import { config } from "./config.js";
import { all, db, one, run } from "./db.js";
import { liveGallery } from "./gallery-refresh.js";
import { safeSave, SignInFailed, supplierSync } from "./supplier-sync.js";

// المنتجات اللي مش مكتوبة عنا. state: in = نزل لحاله، wait = بيستنى، copy = كوبي، yes/no = قرار صاحب المتجر
db.exec("CREATE TABLE IF NOT EXISTS logix_new(shop INTEGER, id INTEGER, name TEXT, price INTEGER, category TEXT, description TEXT, images TEXT, state TEXT, PRIMARY KEY(shop,id))");

/** قراءة كاملة ثم حفظ بخطوة وحدة. بيرمي خطأ قبل ما يغيّر إشي إذا القراءة ناقصة. */
export async function updateLogix(shop, cookie) {
  const mine = await readAll(cookie);
  if (!hasWholesale(mine)) throw new SignInFailed();
  const seen = await readAll();
  const keep = await known(liveGallery);
  const fresh = new Map(all("SELECT * FROM logix_new WHERE shop=?", shop).map((r) => [r.id, r]));
  const pictures = new Map(), arrived = [];
  let held = 0;
  for (const p of seen) {
    const about = describe(p.id), row = fresh.get(p.id), price = Math.max(0, ...p.variants.map((v) => v.price));
    if (REFUSED.has(p.id) || !price) continue;
    if (about ? keep[`${PREFIX}-${p.id}`]?.images.length : row) {
      if (row) run("UPDATE logix_new SET price=? WHERE shop=? AND id=?", price, shop, p.id);
      if (row) pictures.set(p.id, JSON.parse(row.images));
      continue;
    }
    const page = await readDetails(p.slug);
    const images = page.images.length ? page.images : p.variants.map((v) => v.image).filter(Boolean);
    pictures.set(p.id, about?.only ? about.only.map((i) => images[i]).filter(Boolean) : images);
    if (about) continue;
    const next = { id: p.id, name: p.name, price, category: page.category, description: page.description, images: JSON.stringify(images) };
    const why = heldBack(next);
    next.state = why === "copy" ? "copy" : why ? "wait" : "in";
    if (next.state === "wait") held++;
    if (next.state === "in") arrived.push(p.name);
    fresh.set(p.id, next);
  }
  const about = (id) => {
    if (REFUSED.has(id)) return null;
    const row = fresh.get(id);
    return describe(id) ?? (row && (row.state === "in" || row.state === "yes") ? describeNew(row) : null);
  };
  const entries = combine(seen, mine, about);
  const first = !one("SELECT 1 FROM store_items WHERE shop_id=? AND code LIKE 'logix-%'", shop);
  const write = safeSave(shop, PREFIX, entries);
  const done = await save(shop, entries, { imagesDir: config.imagesDir, galleryDir: liveGallery, saveSupplierCatalog: write, keep, picturesOf: (id) => pictures.get(id) });
  for (const r of fresh.values()) {
    run("INSERT OR IGNORE INTO logix_new(shop,id,name,price,category,description,images,state) VALUES(?,?,?,?,?,?,?,?)", shop, r.id, r.name, r.price, r.category, r.description, r.images, r.state);
  }
  return { ...done, arrived: first ? [] : arrived, held: first ? 0 : held, cards: new Set(entries.map((e) => e.card)).size, items: entries.length };
}

const sync = supplierSync({
  key: "logix", name: "Logix", login: "رقم الجوال", signIn, update: updateLogix,
  news({ arrived, held }) {
    const lines = [];
    if (arrived.length) lines.push(`نزل بالمتجر من Logix ${arrived.length === 1 ? "منتج جديد" : `منتجات جديدة (${arrived.length})`}: ${arrived.slice(0, 5).join("، ")}${arrived.length > 5 ? "..." : ""}. شوف صورهم، لأنه في صور بيكون عليها رقم Logix.`);
    if (held) lines.push(`${held === 1 ? "منتج" : `منتجات (${held})`} من Logix باسم ماركة ما نزل، وبستنى تأكد إنه أصلي من صفحة الإعدادات.`);
    return lines.join("\n") || null;
  },
});
export const logixStatus = (shop) => ({
  ...sync.status(shop),
  waiting: all("SELECT id, name, price, images FROM logix_new WHERE shop=? AND state='wait' ORDER BY id DESC", shop)
    .map((r) => ({ ...r, image: JSON.parse(r.images)[0] ? "https://logix-mobile.com" + JSON.parse(r.images)[0] : null, images: undefined })),
  copies: all("SELECT name FROM logix_new WHERE shop=? AND state='copy' ORDER BY id DESC", shop).map((r) => r.name),
});
export const { scheduled: scheduledLogix, refresh: refreshLogix, disconnect: disconnectLogix } = sync;
export const connectLogix = (shop, phone, password) => sync.connect(shop, phone, password, seesWholesale);

/** إكسسوار باسم ماركة: بينزل بس إذا صاحب المتجر أكّد إنه أصلي */
export function decideLogix(shop, { id, action, original }) {
  if (!one("SELECT 1 FROM logix_new WHERE shop=? AND id=? AND state='wait'", shop, Number(id) || 0)) throw Error("المنتج مش بالقائمة");
  if (action !== "approve" && action !== "refuse") throw Error("العملية غير معروفة");
  if (action === "approve" && original !== true) throw Error("أكّد إنه أصلي من الشركة نفسها");
  run("UPDATE logix_new SET state=? WHERE shop=? AND id=?", action === "approve" ? "yes" : "no", shop, Number(id));
  if (action === "approve" && sync.linked(shop)) void refreshLogix(shop);
}
