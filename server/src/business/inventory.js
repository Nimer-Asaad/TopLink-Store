// المخزون والمبيعات والمصاريف
import { savePrice } from "./prices.js";
import { one, all, run, tx } from "../db.js";
import { localDate, round2, normPhone } from "../util.js";
import { getShop } from "./shops.js";
import { checkVideo } from "../videos.js";
import { notOld } from "./shop-history.js";

// ---------- المنتجات ----------

export function getProduct(shopId, id) {
  return one("SELECT * FROM products WHERE shop_id = ? AND id = ?", shopId, id);
}

/** المنتج موجود عند التاجر هلق، فبنقدر نبيعه أونلاين حتى لو كميته بالمحل صفر */
export const atSupplier = (productId) =>
  !!one("SELECT 1 FROM store_items WHERE product_id = ? AND listed = 1 AND available = 1", productId);

/** بحث مرن: كل كلمة لازم تكون موجودة بالاسم أو التصنيف أو الملاحظات */
export function searchProducts(shopId, query = "", { limit = 25, inStockOnly = false, localOnly = false } = {}) {
  const words = String(query).trim().split(/\s+/).filter(Boolean).slice(0, 6);
  // supplied: null = بضاعة المحل نفسه، 1/0 = موجود عند التاجر أو لأ
  let sql = "SELECT *, (SELECT 'TL'||number FROM tl_codes WHERE product_id=products.id) AS tl_code, (SELECT listed AND available FROM store_items WHERE product_id = products.id) AS supplied, (SELECT list_price FROM store_items WHERE product_id = products.id) AS site_price FROM products WHERE shop_id = ? AND active = 1";
  const params = [shopId];
  for (const w of words) {
    if (/^TL[0-9]+$/i.test(w)) {
      sql += " AND id = (SELECT product_id FROM tl_codes WHERE number=?)";
      params.push(w.slice(2));
      continue;
    }
    sql += " AND (name LIKE ? OR IFNULL(category,'') LIKE ? OR IFNULL(notes,'') LIKE ? OR barcode = ? OR scan_code = ?)";
    params.push(`%${w}%`, `%${w}%`, `%${w}%`, w, w);
  }
  if (localOnly) sql += " AND NOT EXISTS (SELECT 1 FROM store_items WHERE product_id=products.id)";
  if (inStockOnly) sql += " AND quantity > 0";
  sql += " ORDER BY name LIMIT ?";
  params.push(limit);
  return all(sql, ...params);
}

export function addProduct(shopId, p) {
  if (!p.name) throw new Error("اسم المنتج مطلوب");
  const dup = one("SELECT id FROM products WHERE shop_id = ? AND active = 1 AND name = ?", shopId, p.name.trim());
  if (dup) throw new Error(`في منتج بنفس الاسم (رقم ${dup.id}). عدّله بدل ما تضيف واحد جديد.`);
  const r = run(
    `INSERT INTO products (shop_id, name, category, cost_price, sell_price, quantity, min_quantity, supplier_id, notes)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    shopId, p.name.trim(), p.category || null, Number(p.cost_price || 0), Number(p.sell_price || 0),
    Math.trunc(Number(p.quantity || 0)), Math.trunc(Number(p.min_quantity || 0)), p.supplier_id || null, p.notes || null,
  );
  const id = Number(r.lastInsertRowid);
  run("UPDATE products SET online=?, brand=?, about=? WHERE id=?", p.online === 0 ? 0 : 1, p.brand || null, p.about || null, id);
  if (p.tag) setTag(shopId, id, p.tag);
  if (p.photos) setPhotos(shopId, id, p.photos);
  if (p.video) updateCard(shopId, id, "video", checkVideo(shopId, p.video));
  if (p.scan_code) setScanCode(shopId, id, p.scan_code);
  if (p.barcode || p.track_imei || p.image_url) {
    run("UPDATE products SET barcode = ?, track_imei = ?, image_url = ? WHERE id = ?",
      p.barcode || null, p.track_imei ? 1 : 0, p.image_url || null, id);
  }
  if (p.supplier_id && Number(p.quantity)>0 && Number(p.cost_price)>0)
    savePrice(shopId,id,p.supplier_id,p.cost_price,Math.trunc(Number(p.quantity)),"inventory");
  if (Number(p.quantity) > 0) logMovement(shopId, id, Math.trunc(Number(p.quantity)), "adjust");
  return getProduct(shopId, id);
}

/** الباركود لازم يكون لمنتج واحد، وإلا الكاشير ما بيعرف أي واحد */
function setScanCode(shopId, id, code) {
  const clean = String(code ?? "").trim() || null;
  if (clean && /^TL[0-9]+$/i.test(clean)) throw new Error("رمز TL محجوز لرقم المنتج التلقائي");
  const other = clean && one("SELECT name FROM products WHERE shop_id = ? AND active = 1 AND scan_code = ? AND id <> ?", shopId, clean, id);
  if (other) throw new Error(`الباركود هاد مستعمل للمنتج "${other.name}"`);
  run("UPDATE products SET scan_code = ? WHERE id = ?", clean, id);
}

/** أصناف منتج المحل بضلوا سوا: كلهم تحت رقم المنتج الأصلي. p = products، s = store_items */
export const CARD = "COALESCE(s.card_id, 'p' || COALESCE(p.parent_id, p.id))";
/** اسم المنتج الأصلي بين أصنافه إذا ما كتب إله صاحب المحل اسم */
export const PLAIN = "عادي";
const kindsOf = (shopId, rootId) => all("SELECT id, kind FROM products WHERE shop_id = ? AND parent_id = ? AND active = 1", shopId, rootId);
const sameKind = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** اسم صنف جديد أو تعديله: ما بيتكرر بين أصناف نفس المنتج */
function kindName(shopId, root, name, exceptId = null) {
  const clean = String(name ?? "").trim().replace(/\s+/g, " ");
  if (!clean) throw new Error("اكتب اسم الصنف");
  if (clean.length > 80) throw new Error("اسم الصنف طويل");
  const taken = [...kindsOf(shopId, root.id), ...(root.active ? [{ id: root.id, kind: root.kind ?? PLAIN }] : [])];
  if (taken.some((k) => k.id !== exceptId && sameKind(k.kind, clean))) throw new Error(`الصنف "${clean}" موجود`);
  return clean;
}

/**
 * أصناف تحت منتج من المحل: [{name, quantity, cost_price, sell_price, image_url, scan_code}]. اللي ما انكتب بينوخذ من المنتج.
 * fromStock: القطع من الموجود أصلاً، فبتنقص من كمية المنتج بدل ما تنضاف على البضاعة.
 */
export function addKinds(shopId, id, { kinds, from_stock: fromStock = false }) {
  return tx(() => {
    const p = getProduct(shopId, id);
    if (!p?.active) throw new Error("المنتج مش موجود");
    if (one("SELECT 1 FROM store_items WHERE product_id = ?", id)) throw new Error("هاد من موقع المورد، وأصنافه بتيجي من عنده");
    if (!Array.isArray(kinds) || !kinds.length || kinds.length > 100) throw new Error("ضيف صنف واحد على الأقل");
    const root = p.parent_id ? getProduct(shopId, p.parent_id) : p;
    const number = (v, or, what) => { const n = v === "" || v == null ? or : Number(v); if (!Number.isFinite(n) || n < 0) throw new Error(`${what} لازم رقم`); return n; };
    let taken = 0;
    for (const k of kinds) {
      const kind = kindName(shopId, root, k.name), quantity = number(k.quantity, 0, "الكمية");
      if (!Number.isInteger(quantity)) throw new Error("الكمية لازم رقم صحيح");
      const made = addProduct(shopId, {
        name: `${root.name} - ${kind}`, category: p.category, brand: p.brand, tag: p.tag, notes: p.notes, online: p.online, supplier_id: p.supplier_id, image_url: k.image_url || p.image_url,
        cost_price: number(k.cost_price, p.cost_price, "التكلفة"), sell_price: number(k.sell_price, p.sell_price, "السعر"), quantity, scan_code: k.scan_code,
      });
      run("UPDATE products SET parent_id = ?, kind = ?, photos = ?, video = ? WHERE id = ?", root.id, kind, p.photos, p.video, made.id);
      taken += quantity;
    }
    if (fromStock && taken) {
      if (!root.active || root.quantity < taken) throw new Error(`الموجود من "${root.name}" ${root.active ? root.quantity : 0} بس`);
      adjustStock(shopId, root.id, -taken);
      // القطع ما خلصت، بس توزعت على أصنافها: ما بتدخل عالنواقص
      if (root.quantity === taken) run("DELETE FROM shop_stock WHERE product_id = ?", root.id);
    }
    return { added: kinds.length };
  });
}

const TAGS = [null, "new", "sale"];
/** الشارة للكرت كامل: كل ألوان وموديلات المنتج مع بعض */
function setTag(shopId, id, tag) {
  if (!TAGS.includes(tag)) throw new Error("الشارة لازم تكون جديد أو عرض");
  updateCard(shopId, id, "tag", tag);
}

const MAX_PHOTOS = 10;
/** الصور الزيادة للمنتج كله، غير الصورة الرئيسية لكل موديل */
function setPhotos(shopId, id, photos) {
  if (!Array.isArray(photos) || photos.length > MAX_PHOTOS) throw new Error(`أكثر إشي ${MAX_PHOTOS} صور زيادة للمنتج`);
  for (const url of photos) {
    const key = /^\/api\/product-photo\/([0-9a-f-]{36})$/.exec(url)?.[1];
    if (key ? !one("SELECT 1 FROM product_images WHERE key = ? AND shop_id = ?", key, shopId) : !/^(\/api\/images\/[\w.-]+|https:\/\/\S+)$/.test(url)) throw new Error("صورة غير صالحة");
  }
  updateCard(shopId, id, "photos", photos.length ? JSON.stringify([...new Set(photos)]) : null);
}

const JOINED = ["sale_items", "stock_movements", "supplier_prices", "repair_parts", "supplier_orders", "move_products", "wanted_items", "online_ledger", "partner_entries", "bill_names", "supplier_returns"];
/**
 * منتج المحل طلع نفس منتج ثاني: كميته وباركوده وفواتيره بينتقلوا عليه، وهو بينشال.
 * شوف receive للسعر والتكلفة.
 */
export function joinProducts(shopId, id, intoId) {
  return tx(() => {
    const p = getProduct(shopId, id), into = getProduct(shopId, intoId);
    if (!p?.active || !into?.active) throw new Error("واحد من المنتجين مش موجود");
    if (p.id === into.id) throw new Error("هاد نفس المنتج");
    if (one("SELECT 1 FROM store_items WHERE product_id = ?", p.id)) throw new Error("هاد المنتج جاي من موقع المورد، بدّل اللي ضفته إنت");
    if (kindsOf(shopId, p.id).length) throw new Error("هاد المنتج إله أصناف، بدّل كل صنف لحاله");
    run("UPDATE products SET active = 0, quantity = 0, scan_code = NULL, updated_at = datetime('now') WHERE id = ?", p.id);
    receive(shopId, into, { quantity: p.quantity, code: p.scan_code, price: p.sell_price, image: p.image_url });
    const { photos, video } = cardMedia(shopId).get(cardOf(into.id)) ?? {};
    if (p.photos && !photos) setPhotos(shopId, into.id, JSON.parse(p.photos));
    if (p.video && !video) updateCard(shopId, into.id, "video", p.video);
    for (const table of JOINED) run(`UPDATE ${table} SET product_id = ? WHERE product_id = ?`, into.id, p.id);
    run("UPDATE repairs SET part_product_id = ? WHERE part_product_id = ?", into.id, p.id);
    // الطلبات المفتوحة: المحجوز لما يرجع لازم يرجع على المنتج الجديد
    const moved = (list) => JSON.stringify(JSON.parse(list).map((i) => (i.product_id === p.id ? { ...i, product_id: into.id } : i)));
    for (const o of all("SELECT id, items, held FROM customer_orders WHERE shop_id = ? AND status NOT IN ('completed','cancelled')", shopId))
      run("UPDATE customer_orders SET items = ?, held = ? WHERE id = ?", moved(o.items), o.held && moved(o.held), o.id);
    return getProduct(shopId, into.id);
  });
}

/** بضاعة من منتج مطابق بتدخل على منتج موجود. الباركود والصورة بس إذا ما إله. منتج المورد بياخد سعر المحل وبيضل على تكلفته. */
export function receive(shopId, into, { quantity, code, price, image }) {
  const free = code && !one("SELECT 1 FROM products WHERE shop_id = ? AND active = 1 AND scan_code = ?", shopId, code) ? code : null;
  const mine = price > 0 && one("SELECT 1 FROM store_items WHERE product_id = ?", into.id) ? price : 0;
  run(`UPDATE products SET quantity = quantity + ?, scan_code = COALESCE(scan_code, ?), image_url = COALESCE(image_url, ?),
       sell_price = CASE WHEN ? > 0 THEN ? ELSE sell_price END, updated_at = datetime('now') WHERE id = ?`, quantity, free, image ?? null, mine, mine, into.id);
}

const cardOf = (id) => one(`SELECT ${CARD} AS card FROM products p LEFT JOIN store_items s ON s.product_id = p.id WHERE p.id = ?`, id).card;
/** المنتج -> صوره الزيادة والفيديو. موديل جديد من التحديث بياخد اللي لباقي الموديلات. */
const cardMedia = (shopId) => new Map(all(
  `SELECT ${CARD} AS card, MAX(p.photos) AS photos, MAX(p.video) AS video FROM products p LEFT JOIN store_items s ON s.product_id = p.id
   WHERE p.shop_id = ? AND p.active = 1 AND (p.photos IS NOT NULL OR p.video IS NOT NULL) GROUP BY card`,
  shopId).map((r) => [r.card, { photos: r.photos && JSON.parse(r.photos), video: r.video }]));

/** نفس التغيير لكل ألوان وموديلات المنتج */
function updateCard(shopId, id, column, value) {
  run(`UPDATE products SET ${column} = ?, updated_at = datetime('now') WHERE shop_id = ? AND (COALESCE(parent_id, id) = (SELECT COALESCE(parent_id, id) FROM products WHERE id = ?) OR id IN (
         SELECT product_id FROM store_items WHERE shop_id = ? AND card_id = (SELECT card_id FROM store_items WHERE product_id = ?)))`,
    value, shopId, id, shopId, id);
}

/** بيعرضه للزباين أو بيخفيه عنهم: الصنف لحاله، أو المنتج بكل ألوانه وموديلاته */
export function setOnline(shopId, id, online, wholeCard = false) {
  if (!getProduct(shopId, id)?.active) throw new Error(`ما في منتج رقم ${id}`);
  if (wholeCard) updateCard(shopId, id, "online", online ? 1 : 0);
  else run("UPDATE products SET online = ?, updated_at = datetime('now') WHERE shop_id = ? AND id = ?", online ? 1 : 0, shopId, id);
  return getProduct(shopId, id);
}

/** بيعرض مجموعة مخفية مرة وحدة، إلا اللي ملاحظته "للفرز": هاد لازم يتأكد منه صاحب المحل بإيده */
export function showMany(shopId, ids) {
  if (!Array.isArray(ids) || !ids.length || ids.length > 20000 || !ids.every(Number.isInteger)) throw new Error("ما في منتجات نعرضها");
  const { changes } = run(
    `UPDATE products SET online = 1, updated_at = datetime('now')
     WHERE shop_id = ? AND active = 1 AND online = 0 AND IFNULL(notes, '') NOT LIKE '%للفرز%' AND id IN (SELECT value FROM json_each(?))`, shopId, JSON.stringify(ids));
  return { shown: Number(changes) };
}

/** صاحب المتجر بيعلّمه غير متوفر أو بيرجّعه: الصنف لحاله، أو المنتج بكل ألوانه وموديلاته. بيضل ظاهر بس ما بينطلب. */
export function setStopped(shopId, id, stopped, wholeCard = false) {
  if (!getProduct(shopId, id)) throw new Error(`ما في منتج رقم ${id}`);
  if (wholeCard) updateCard(shopId, id, "stopped", stopped ? 1 : 0);
  else run("UPDATE products SET stopped = ?, updated_at = datetime('now') WHERE shop_id = ? AND id = ?", stopped ? 1 : 0, shopId, id);
  return getProduct(shopId, id);
}

const supplierNames = (shopId) => new Map(all("SELECT id, name FROM suppliers WHERE shop_id = ?", shopId).map((s) => [s.id, s.name]));

/** بيحذف المنتج بكل ألوانه وموديلاته */
export function deleteCard(shopId, id) {
  if (!getProduct(shopId, id)) throw new Error(`ما في منتج رقم ${id}`);
  updateCard(shopId, id, "active", 0);
}

/** لصفحة الإدارة بس: مع اسم التاجر، والمنتج اللي الصنف منه (card)، واسم الموديل، وكم لون وموديل للمنتج */
export function adminProducts(shopId, query, options) {
  const names = supplierNames(shopId), media = cardMedia(shopId);
  const cards = new Map(all(
    `SELECT s.product_id, s.card_id, s.card_name, s.choice, c.n FROM store_items s
     LEFT JOIN (SELECT i.card_id, COUNT(*) AS n FROM store_items i JOIN products p ON p.id = i.product_id WHERE i.shop_id = ? AND p.active = 1 GROUP BY i.card_id) c
     ON c.card_id = s.card_id WHERE s.shop_id = ?`, shopId, shopId).map((r) => [r.product_id, r]));
  const roots = new Map(all(`SELECT r.id, r.name, r.about, r.active + COUNT(k.id) AS n FROM products k JOIN products r ON r.id = k.parent_id
    WHERE k.shop_id = ? AND k.active = 1 GROUP BY r.id`, shopId).map((r) => [r.id, r]));
  return searchProducts(shopId, query, options).map((p) => {
    const root = roots.get(p.parent_id ?? p.id);
    if (root) p = { ...p, about: root.about };
    const c = root ? { card_id: `p${root.id}`, card_name: root.name, n: root.n, choice: JSON.stringify([p.kind ?? PLAIN]) } : cards.get(p.id);
    return {
      ...p, supplier: names.get(p.supplier_id) ?? null, choices: c?.n ?? 1,
      card: c?.card_id ?? `p${p.id}`, photos: media.get(c?.card_id ?? `p${p.id}`)?.photos ?? [], video: media.get(c?.card_id ?? `p${p.id}`)?.video ?? null, card_name: c?.card_name ?? p.name, model: c?.choice ? JSON.parse(c.choice).join(" · ") : "",
    };
  });
}

/** لصفحة الإدارة بس: من مين نطلب كل قطعة بالطلب، ورقمها عنده */
export function withSuppliers(shopId, orders) {
  const names = supplierNames(shopId);
  return orders.map((o) => ({ ...o, items: o.items.map((i) => {
    const p = i.product_id && getProduct(shopId, i.product_id);
    // بضاعة المحل نفسه: supplier هو اللي اشتراها منه، مش اللي بينطلب منه الطلب
    const own = p && !one("SELECT 1 FROM store_items WHERE product_id = ?", p.id);
    return { ...i, own: !!own, shop_name: own ? p.name : null, supplier: (p && !own && names.get(p.supplier_id)) || null, supplier_code: (p && !own && p.barcode) || null };
  }) }));
}

/** بحث بالباركود (للكاشير) */
export function getProductByBarcode(shopId, code) {
  if (/^TL[0-9]+$/i.test(String(code).trim())) return searchProducts(shopId,code)[0];
  return one("SELECT * FROM products WHERE shop_id = ? AND active = 1 AND barcode = ?", shopId, String(code).trim());
}

/** سجل حركة المخزون */
export function logMovement(shopId, productId, delta, reason, refId = null) {
  if (!delta) return;
  run("INSERT INTO stock_movements (shop_id, product_id, qty_delta, reason, ref_id) VALUES (?,?,?,?,?)",
    shopId, productId, delta, reason, refId);
}

const PRODUCT_FIELDS = ["name", "category", "cost_price", "sell_price", "quantity", "min_quantity", "supplier_id", "notes", "active",
  "barcode", "track_imei", "image_url", "online", "brand", "about"];

export function updateProduct(shopId, id, patch) {
  const p = getProduct(shopId, id);
  if (!p) throw new Error(`ما في منتج رقم ${id}`);
  if (p.parent_id) patch = { ...patch, name: undefined };
  if (patch.kind !== undefined) {
    const root = p.parent_id ? getProduct(shopId, p.parent_id) : p;
    const kind = !p.parent_id && !String(patch.kind ?? "").trim() ? null : kindName(shopId, root, patch.kind, id);
    run("UPDATE products SET kind = ? WHERE id = ?", kind, id);
    if (p.parent_id) patch.name = `${root.name} - ${kind}`;
  }
  const kinds = p.parent_id ? [] : kindsOf(shopId, id);
  if (kinds.length && patch.name && patch.name !== p.name) for (const k of kinds) run("UPDATE products SET name = ? WHERE id = ?", `${patch.name} - ${k.kind}`, k.id);
  // هدول للمنتج كله، مش للصنف لحاله
  if (kinds.length || p.parent_id) for (const k of ["category", "brand", "about"]) if (patch[k] !== undefined) updateCard(shopId, id, k, patch[k]);
  const supplier = patch.supplier_id === undefined ? p.supplier_id : patch.supplier_id;
  const cost = Number(patch.cost_price ?? p.cost_price);
  const added = Math.trunc(Number(patch.quantity ?? p.quantity))-p.quantity;
  if (supplier && cost>0 && (added>0 || supplier!==p.supplier_id || cost!==p.cost_price))
    savePrice(shopId,id,supplier,cost,added>0?added:null,"inventory");
  if (patch.scan_code !== undefined) setScanCode(shopId, id, patch.scan_code);
  if (patch.tag !== undefined) setTag(shopId, id, patch.tag);
  if (patch.photos !== undefined) setPhotos(shopId, id, patch.photos);
  if (patch.video !== undefined) updateCard(shopId, id, "video", patch.video ? checkVideo(shopId, patch.video) : null);
  if (patch.image_url && patch.image_for_all) updateCard(shopId, id, "image_url", patch.image_url);
  for (const [k, v] of Object.entries(patch)) {
    if (!PRODUCT_FIELDS.includes(k) || v === undefined) continue;
    if (k === "quantity") logMovement(shopId, id, Math.trunc(Number(v)) - p.quantity, "adjust");
    run(`UPDATE products SET ${k} = ?, updated_at = datetime('now') WHERE id = ?`, k === "track_imei" ? (v ? 1 : 0) : v, id);
  }
  return getProduct(shopId, id);
}

export function adjustStock(shopId, id, delta) {
  const p = getProduct(shopId, id);
  if (!p) throw new Error(`ما في منتج رقم ${id}`);
  const q = p.quantity + Math.trunc(delta);
  if (q < 0 && delta < 0) throw new Error(`الكمية ما بتكفي: موجود ${p.quantity} من "${p.name}"`);
  run("UPDATE products SET quantity = ?, updated_at = datetime('now') WHERE id = ?", q, id);
  logMovement(shopId, id, Math.trunc(delta), "adjust");
  return getProduct(shopId, id);
}

/** البضاعة الناقصة (الكمية ≤ الحد الأدنى) */
export function lowStock(shopId, supplierId = null) {
  let sql = "SELECT * FROM products WHERE shop_id = ? AND active = 1 AND min_quantity > 0 AND quantity <= min_quantity";
  const params = [shopId];
  if (supplierId) { sql += " AND supplier_id = ?"; params.push(supplierId); }
  return all(sql + " ORDER BY quantity, name", ...params);
}

/** الكمية المقترحة للطلب: نرجّع المخزون لضعف الحد الأدنى */
export const suggestedQty = (p) => Math.max(1, p.min_quantity * 2 - p.quantity);

/** رأس المال بالبضاعة = مجموع (الكمية × سعر التكلفة) */
export function inventoryValue(shopId) {
  return one(
    `SELECT IFNULL(SUM(MAX(quantity, 0) * cost_price),0) AS cost_value,
            IFNULL(SUM(MAX(quantity, 0) * sell_price),0) AS sell_value,
            IFNULL(SUM(MAX(quantity, 0)),0) AS units, COUNT(*) AS products
     FROM products WHERE shop_id = ? AND active = 1`, shopId);
}

// ---------- المبيعات ----------

/** رقم فاتورة انلغت أو رجعت كلها ما بينعطى لفاتورة ثانية */
const nextSaleId = () => one(`SELECT 1 + MAX(IFNULL((SELECT MAX(id) FROM sales),0), IFNULL((SELECT MAX(row_id) FROM undo_log WHERE tbl = 'sales'),0),
  IFNULL((SELECT MAX(sale_id) FROM sale_returns),0), IFNULL((SELECT MAX(ref_id) FROM stock_movements WHERE reason = 'sale'),0)) AS id`).id;

/**
 * تسجيل بيعة. كل item: {product_id} أو {name} (لقطعة مش بالمخزون)، مع quantity و unit_price (اختياري = سعر البيع).
 * بتنقص المخزون وبتحسب التكلفة والربح.
 * short: أرقام المنتجات اللي مسموح تنباع حتى لو الكمية بتنزل تحت الصفر، أو true لكلهم.
 */
export function recordSale(shopId, s) {
  const shop = getShop(shopId);
  if (!Array.isArray(s.items) || s.items.length === 0) throw new Error("لازم يكون في قطعة وحدة عالأقل");
  return tx(() => {
    const lines = s.items.map((it) => {
      const qty = Math.trunc(Number(it.quantity || 1));
      if (qty <= 0) throw new Error("الكمية لازم تكون أكبر من صفر");
      if (it.product_id) {
        const p = getProduct(shopId, it.product_id);
        if (!p) throw new Error(`ما في منتج رقم ${it.product_id}`);
        if (p.quantity < qty && s.short !== true && !(s.short && s.short.has(p.id))) throw new Error(`"${p.name}" موجود منه ${p.quantity} بس`);
        run("UPDATE products SET quantity = quantity - ?, updated_at = datetime('now') WHERE id = ?", qty, p.id);
        const price = it.unit_price != null ? Number(it.unit_price) : p.sell_price;
        return { product_id: p.id, name: p.name, quantity: qty, unit_price: price, unit_cost: p.cost_price };
      }
      if (!it.name) throw new Error("كل قطعة لازم يكون إلها product_id أو name");
      if (it.unit_price == null) throw new Error(`لازم سعر لـ "${it.name}"`);
      return {
        product_id: null, name: it.name, quantity: qty,
        unit_price: Number(it.unit_price), unit_cost: Number(it.unit_cost || 0),
      };
    });
    const total = round2(lines.reduce((a, l) => a + l.quantity * l.unit_price, 0) - Number(s.discount || 0));
    const totalCost = round2(lines.reduce((a, l) => a + l.quantity * l.unit_cost, 0));
    const paid = s.paid != null ? Number(s.paid) : total;
    const r = run(
      `INSERT INTO sales (id, shop_id, customer_name, customer_phone, repair_id, total, total_cost, profit, paid,
        payment_method, source, note, local_date, discount) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      nextSaleId(), shopId, s.customer_name || null, s.customer_phone || null, s.repair_id || null, total, totalCost,
      round2(total - totalCost), paid, s.payment_method || "cash", s.source || "bot", s.note || null,
      localDate(shop.timezone), Number(s.discount || 0),
    );
    const saleId = Number(r.lastInsertRowid);
    // الباقي على الزبون بيصير دين (لازم نعرف مين)
    if (paid < total - 0.001) {
      if (!s.customer_name && !s.customer_phone) throw new Error("البيعة مش مدفوعة كامل: لازم اسم أو رقم الزبون مشان نسجّل الدين");
      run(`INSERT INTO customer_debts (shop_id, customer_name, customer_phone, source_type, source_id, amount, note)
           VALUES (?,?,?,?,?,?,?)`, shopId, s.customer_name || null, normPhone(s.customer_phone) || null,
        s.repair_id ? "repair" : "sale", s.repair_id || saleId, round2(total - paid), s.note || `بيعة #${saleId}`);
    }
    for (const l of lines) {
      run("INSERT INTO sale_items (sale_id, product_id, name, quantity, unit_price, unit_cost) VALUES (?,?,?,?,?,?)",
        saleId, l.product_id, l.name, l.quantity, l.unit_price, l.unit_cost);
      if (l.product_id) logMovement(shopId, l.product_id, -l.quantity, "sale", saleId);
    }
    const sale = getSale(shopId, saleId);
    // بعد البيعة: شو صار تحت الحد الأدنى؟
    sale.low_stock_after = lines.filter((l) => l.product_id)
      .map((l) => getProduct(shopId, l.product_id))
      .filter((p) => p.min_quantity > 0 && p.quantity <= p.min_quantity);
    return sale;
  });
}

export function getSale(shopId, id) {
  const s = one("SELECT * FROM sales WHERE shop_id = ? AND id = ?", shopId, id);
  if (s) s.items = all("SELECT * FROM sale_items WHERE sale_id = ?", id);
  return s;
}

/** إلغاء بيعة: بترجع البضاعة للمخزون */
export function cancelSale(shopId, id) {
  const s = getSale(shopId, id);
  if (!s) throw new Error(`ما في بيعة رقم ${id}`);
  notOld(s);
  return tx(() => {
    for (const it of s.items) {
      if (it.product_id) {
        run("UPDATE products SET quantity = quantity + ? WHERE id = ?", it.quantity, it.product_id);
        logMovement(shopId, it.product_id, it.quantity, "sale_cancel", id);
      }
    }
    run("DELETE FROM customer_debts WHERE shop_id = ? AND source_type = 'sale' AND source_id = ? AND paid = 0", shopId, id);
    run("DELETE FROM sale_items WHERE sale_id = ?", id);
    run("DELETE FROM sales WHERE id = ?", id);
    return s;
  });
}

export function salesOn(shopId, date) {
  const rows = all("SELECT * FROM sales WHERE shop_id = ? AND local_date = ? ORDER BY id", shopId, date);
  for (const s of rows) s.items = all("SELECT * FROM sale_items WHERE sale_id = ?", s.id);
  return rows;
}

// ---------- المصاريف ----------

export function addExpense(shopId, { amount, category, note }) {
  const shop = getShop(shopId);
  if (!(Number(amount) > 0)) throw new Error("المبلغ لازم يكون أكبر من صفر");
  const r = run("INSERT INTO expenses (shop_id, amount, category, note, local_date) VALUES (?,?,?,?,?)",
    shopId, Number(amount), category || null, note || null, localDate(shop.timezone));
  return one("SELECT * FROM expenses WHERE id = ?", Number(r.lastInsertRowid));
}
