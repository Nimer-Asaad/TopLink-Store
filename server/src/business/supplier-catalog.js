// قائمة بضاعة تاجر (مثل A to Z) -> المخزون والمتجر. الكمية بتضل صفر لحد ما المحل يشتري.
import { one, all, run, tx } from "../db.js";
import { savePrice } from "./prices.js";
import { addSupplier } from "./suppliers.js";

/**
 * كل الأسطر بخطوة وحدة: الزبون بيشوف القائمة القديمة أو الجديدة، مش نص نص.
 * prefix = بداية أرقام بضاعة هاد التاجر ("atoz" مع "atoz-123").
 * السطر: {id, name, sku, sell, cost, available, image, card, cardName, cardImage, category, subcategory, options, choice, description, keywords}
 * الأسعار بالأغورة، والصور روابط محفوظة عنا. السعر أو الصورة أو الاسم اللي غيّره المحل بنفسه ما بينلمس.
 */
export function saveSupplierCatalog(shopId, { name, prefix }, entries) {
  const count = { added: 0, changed: 0, gone: 0 };
  tx(() => {
    const mine = all(
      `SELECT s.code, s.listed, p.supplier_id FROM store_items s JOIN products p ON p.id = s.product_id WHERE s.shop_id = ? AND s.code LIKE ? || '-%'`,
      shopId, prefix);
    const supplierId = mine.find((r) => r.supplier_id)?.supplier_id
      ?? one("SELECT id FROM suppliers WHERE shop_id = ? AND name = ?", shopId, name)?.id
      ?? addSupplier(shopId, { name }).id;
    // اللي ما رجع بالقائمة بيضل على السيرفر بس ما بينعرض
    const before = new Set(mine.filter((r) => r.listed).map((r) => r.code));
    // منتج صاحب المتجر علّمه كله غير متوفر: اللون الجديد منه بينزل غير متوفر كمان
    const stopped = new Set(all(
      `SELECT s.card_id FROM store_items s JOIN products p ON p.id = s.product_id WHERE s.shop_id = ?
       GROUP BY s.card_id HAVING MIN(p.stopped) = 1`, shopId).map((r) => r.card_id));
    // والمنتج اللي حذفه كله ما بيرجع بلون جديد
    const hidden = new Set(all(
      `SELECT s.card_id FROM store_items s JOIN products p ON p.id = s.product_id WHERE s.shop_id = ? AND p.active = 1
       GROUP BY s.card_id HAVING MAX(p.online) = 0`, shopId).map((r) => r.card_id));
    const deleted = new Set(all(
      `SELECT s.card_id FROM store_items s JOIN products p ON p.id = s.product_id WHERE s.shop_id = ?
       GROUP BY s.card_id HAVING MAX(p.active) = 0`, shopId).map((r) => r.card_id));
    entries.forEach((e, position) => {
      before.delete(e.id);
      const sell = e.sell / 100, cost = e.cost / 100;
      const old = one(
        `SELECT p.id, p.sell_price, p.cost_price, p.image_url, s.list_price FROM store_items s JOIN products p ON p.id = s.product_id
         WHERE s.shop_id = ? AND s.code = ?`, shopId, e.id);
      let id = old?.id;
      if (!old) {
        count.added++;
        id = Number(run(
          `INSERT INTO products (shop_id, name, category, cost_price, sell_price, supplier_id, barcode, image_url, stopped, online, active) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
          shopId, e.name, e.subcategory, cost, sell, supplierId, e.sku, e.image, stopped.has(e.card) ? 1 : 0, hidden.has(e.card) ? 0 : 1, deleted.has(e.card) ? 0 : 1).lastInsertRowid);
      } else {
        const next = {
          sell_price: old.sell_price === old.list_price ? sell : old.sell_price,
          cost_price: cost,
          image_url: e.image && (!old.image_url || old.image_url.startsWith("/api/images/")) ? e.image : old.image_url,
        };
        if (Object.entries(next).some(([k, v]) => old[k] !== v)) {
          count.changed++;
          run("UPDATE products SET sell_price = ?, cost_price = ?, image_url = ?, updated_at = datetime('now') WHERE id = ?",
            next.sell_price, next.cost_price, next.image_url, id);
        }
      }
      // المنتج المحذوف من المخزون ما إله سجل أسعار
      if (cost > 0 && old?.cost_price !== cost && one("SELECT 1 FROM products WHERE id = ? AND active = 1", id)) {
        savePrice(shopId, id, supplierId, cost, null, "quote");
      }
      run(
        `INSERT INTO store_items (product_id, shop_id, code, card_id, card_name, card_image, category, subcategory, options, choice, position, list_price, available, description, keywords, listed)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)
         ON CONFLICT (product_id) DO UPDATE SET card_id = excluded.card_id, card_name = excluded.card_name,
           card_image = COALESCE(excluded.card_image, card_image), category = excluded.category, subcategory = excluded.subcategory,
           options = excluded.options, choice = excluded.choice, position = excluded.position, list_price = excluded.list_price,
           available = excluded.available, description = excluded.description, keywords = excluded.keywords, listed = 1`,
        id, shopId, e.id, e.card, e.cardName, e.cardImage, e.category, e.subcategory, JSON.stringify(e.options), JSON.stringify(e.choice),
        position, sell, e.available ? 1 : 0, e.description || null, e.keywords || null);
    });
    for (const code of before) run("UPDATE store_items SET listed = 0 WHERE shop_id = ? AND code = ?", shopId, code);
    count.gone = before.size;
  });
  return count;
}
