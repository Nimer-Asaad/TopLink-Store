// النواقص: شو لازم نشتري. منتج خلص من المحل بيدخل لحاله، ولما ترجع كميته بيطلع لحاله، وصاحب المحل بيضيف اللي بده إياه.
import { all, one, run, tx } from "../db.js";
import { cheapest } from "./offers.js";

/** بيقارن الكميات مع آخر مرة. بضاعة المورد اللي ما دخلت المحل كميتها دايماً صفر، فما بتدخل هون. */
function refresh(shopId) {
  tx(() => {
    run(`INSERT INTO wanted_items (shop_id, name, product_id, auto) SELECT p.shop_id, p.name, p.id, 1 FROM shop_stock k JOIN products p ON p.id = k.product_id
      WHERE k.shop_id = ? AND p.active = 1 AND p.quantity <= 0 AND NOT EXISTS (SELECT 1 FROM wanted_items w WHERE w.shop_id = p.shop_id AND w.product_id = p.id)`, shopId);
    run("DELETE FROM shop_stock WHERE shop_id = ? AND product_id IN (SELECT id FROM products WHERE shop_id = ? AND (quantity <= 0 OR active = 0))", shopId, shopId);
    run("INSERT OR IGNORE INTO shop_stock (product_id, shop_id) SELECT id, shop_id FROM products WHERE shop_id = ? AND active = 1 AND quantity > 0", shopId);
    // وصل: اللي كان خلصان صار في منه، واللي كان قليل زاد قد المطلوب
    run(`DELETE FROM wanted_items WHERE shop_id = ? AND id IN (SELECT w.id FROM wanted_items w JOIN products p ON p.id = w.product_id
      WHERE p.active = 0 OR p.quantity >= w.had + CASE WHEN w.had > 0 THEN w.quantity ELSE 1 END)`, shopId);
  });
}

/** اللي لسا ما انطلب */
export function wantedCount(shopId) {
  refresh(shopId);
  return one("SELECT COUNT(*) AS n FROM wanted_items WHERE shop_id = ? AND status = 'wanted'", shopId).n;
}

/** items = القائمة، وempty = بضاعة المحل اللي كميتها صفر وما دخلت لحالها (من البرنامج القديم)، صاحب المحل بيختار منها */
export function wantedList(shopId) {
  refresh(shopId);
  const items = all(`SELECT w.*, COALESCE(p.name, w.name) AS name, p.quantity AS left, p.image_url FROM wanted_items w LEFT JOIN products p ON p.id = w.product_id
    WHERE w.shop_id = ? AND w.status <> 'gone' ORDER BY w.status DESC, w.id DESC`, shopId);
  const best = cheapest(shopId, items);
  return {
    items: items.map((w, i) => ({ ...w, best: best[i] })),
    empty: all(`SELECT id, name, category FROM products p WHERE shop_id = ? AND active = 1 AND quantity <= 0 AND NOT EXISTS (SELECT 1 FROM store_items WHERE product_id = p.id)
      AND (p.kind IS NOT NULL OR NOT EXISTS (SELECT 1 FROM products k WHERE k.parent_id = p.id AND k.active = 1))
      AND NOT EXISTS (SELECT 1 FROM wanted_items w WHERE w.shop_id = p.shop_id AND w.product_id = p.id) ORDER BY name`, shopId),
  };
}

const count = (n) => {
  const q = Number(n);
  if (!Number.isSafeInteger(q) || q <= 0) throw new Error("الكمية رقم صحيح أكبر من صفر");
  return q;
};
const text = (s) => String(s ?? "").trim() || null;

/** بدون id = جديد: اسم، أو product_id لمنتج من عنا. مع id = تعديل الحالة أو الكمية أو الملاحظة. */
export function saveWanted(shopId, { id, product_id, name, quantity, note, status }) {
  if (id) {
    const w = one("SELECT * FROM wanted_items WHERE shop_id = ? AND id = ?", shopId, id);
    if (!w) throw new Error("انشال من النواقص");
    if (!["wanted", "ordered"].includes(status ?? w.status)) throw new Error("حالة غير معروفة");
    run("UPDATE wanted_items SET status = ?, quantity = ?, note = ? WHERE id = ?", status ?? w.status, count(quantity ?? w.quantity), note === undefined ? w.note : text(note), id);
    return;
  }
  refresh(shopId);
  const p = product_id ? one("SELECT id, name, quantity FROM products WHERE shop_id = ? AND id = ? AND active = 1", shopId, product_id) : null;
  if (product_id && !p) throw new Error("المنتج مش موجود");
  const clean = p?.name ?? text(name), qty = count(quantity || 1);
  if (!clean) throw new Error("اكتب شو ناقص");
  if (p) run("DELETE FROM wanted_items WHERE shop_id = ? AND product_id = ? AND status = 'gone'", shopId, p.id);
  if (one("SELECT 1 FROM wanted_items WHERE shop_id = ? AND (product_id = ? OR (product_id IS NULL AND name = ?))", shopId, p?.id ?? null, clean)) throw new Error(`"${clean}" موجود بالنواقص`);
  run("INSERT INTO wanted_items (shop_id, name, quantity, note, product_id, had) VALUES (?,?,?,?,?,?)", shopId, clean, qty, text(note), p?.id ?? null, Math.max(0, p?.quantity ?? 0));
}

/** منتج خلصان وما بده يرجّعه (موديل انتهى): بيضل مخفي لحد ما يدخل منه بضاعة أو يضيفه بإيده */
export function removeWanted(shopId, id) {
  const w = one("SELECT w.id, p.quantity FROM wanted_items w LEFT JOIN products p ON p.id = w.product_id WHERE w.shop_id = ? AND w.id = ?", shopId, id);
  if (!w) return;
  if (w.quantity === null || w.quantity > 0) run("DELETE FROM wanted_items WHERE id = ?", id);
  else run("UPDATE wanted_items SET status = 'gone', had = 0 WHERE id = ?", id);
}

/** نفس الإشي لمنتجات من empty */
export function skipWanted(shopId, { ids }) {
  if (!Array.isArray(ids) || !ids.length) throw new Error("اختار شو ما بلزم");
  tx(() => {
    for (const id of ids) run(`INSERT INTO wanted_items (shop_id, name, product_id, status) SELECT shop_id, name, id, 'gone' FROM products p WHERE shop_id = ? AND id = ? AND active = 1 AND quantity <= 0
      AND NOT EXISTS (SELECT 1 FROM wanted_items w WHERE w.shop_id = p.shop_id AND w.product_id = p.id)`, shopId, Number(id));
  });
}
