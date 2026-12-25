// منتج من المحل وطلع زيه عند مورد (Ovi، A to Z، Logix): الذكاء بيقترح (offer_matches)، وصاحب المحل بيقرر.
// ما في دمج: الاثنين بضلوا، بس بعد "نفس المنتج" الزباين والبوت بيشوفوا واحد منهم. تبع المحل طول ما فيه كمية، وغير هيك تبع المورد.
import { all, one, run } from "../db.js";
import { matchKeys, modelOf, nameKey, specsOf } from "./matches.js";
import { getProduct } from "./inventory.js";

const spot = (card, model) => `${card}|${model}`;
const answers = (shopId) => all("SELECT product_id, card_id, model, same FROM twins WHERE shop_id = ?", shopId);

const SITE = `SELECT p.id, p.name, p.image_url, p.cost_price, p.sell_price, p.quantity, p.stopped, p.online, t.card_id, t.card_name, t.card_image, t.options, t.choice, t.listed, t.available, t.position, s.name AS supplier
  FROM products p JOIN store_items t ON t.product_id = p.id LEFT JOIN suppliers s ON s.id = p.supplier_id WHERE p.shop_id = ? AND p.active = 1`;
/** منتجات الموردين: كل الألوان سوا، والموديل أو السعة لحال */
function siteGoods(shopId, cards = null) {
  const rows = cards ? all(`${SITE} AND t.card_id IN (SELECT value FROM json_each(?)) ORDER BY t.position`, shopId, JSON.stringify([...cards])) : all(`${SITE} ORDER BY t.position`, shopId);
  return Map.groupBy(rows, (r) => spot(r.card_id, modelOf(r)));
}
const inShop = (p) => p.active && p.online === 1 && p.sell_price > 0 && p.quantity > 0 && !p.stopped;
const onSite = (r) => r.online === 1 && r.sell_price > 0 && (r.listed || r.quantity > 0);
const canOrder = (r) => !r.stopped && (r.quantity > 0 || (r.listed && r.available));

/** أرقام المنتجات اللي مخفية عن الزباين لأنه نفسها معروض. بتنحسب كل مرة حسب الكمية، فما بتغيّر إشي بالمنتج نفسه. */
export function hiddenTwins(shopId) {
  const same = answers(shopId).filter((a) => a.same), hidden = new Set();
  if (!same.length) return hidden;
  const goods = siteGoods(shopId, new Set(same.map((a) => a.card_id)));
  for (const [id, list] of Map.groupBy(same, (a) => a.product_id)) {
    const mine = getProduct(shopId, id);
    if (!mine?.active) continue;
    const sites = list.map((a) => (goods.get(spot(a.card_id, a.model)) ?? []).filter(onSite)).filter((g) => g.length)
      .sort((a, b) => b.some(canOrder) - a.some(canOrder) || a[0].sell_price - b[0].sell_price || a[0].id - b[0].id);
    if (!sites.length) continue;
    const own = inShop(mine);
    if (!own) hidden.add(id);
    for (const g of own ? sites : sites.slice(1)) for (const r of g) hidden.add(r.id);
  }
  return hidden;
}

const range = (list) => { const real = list.filter((n) => n > 0); return real.length ? [Math.min(...real), Math.max(...real)] : null; };
/** كل اللي زي بعض: المقترح (same = null) واللي جاوب عليه صاحب المحل بـ"نفسه". "مش نفسه" ما بيرجع. sure = الاسم بيقول إنه نفسه، غير هيك "ممكن" */
export function twinsOf(shopId) {
  const goods = siteGoods(shopId), byKey = Map.groupBy([...goods].map(([at, rows]) => ({ at, rows, key: nameKey(labelOf(rows[0])) })), (g) => g.key);
  const answered = Map.groupBy(answers(shopId), (a) => a.product_id), hidden = hiddenTwins(shopId), found = [];
  const mine = all(`SELECT p.id, p.name, p.image_url, p.cost_price, p.sell_price, p.quantity, p.online FROM products p LEFT JOIN store_items t ON t.product_id = p.id
    WHERE p.shop_id = ? AND p.active = 1 AND t.product_id IS NULL ORDER BY p.quantity > 0 DESC, p.name`, shopId);
  const add = (p, at, same, sure) => {
    const rows = goods.get(at);
    if (!rows) return;
    const [r] = rows;
    found.push({
      product_id: p.id, card: r.card_id, model: modelOf(r), same, sure,
      mine: { ...p, specs: specsOf(p.name), hidden: hidden.has(p.id) },
      site: {
        name: labelOf(r), specs: specsOf(labelOf(r)), supplier: r.supplier, image_url: rows.find((x) => x.image_url)?.image_url ?? r.card_image, ids: rows.map((x) => x.id), cost: range(rows.map((x) => x.cost_price)), sell: range(rows.map((x) => x.sell_price)),
        colors: rows.length, quantity: rows.reduce((n, x) => n + x.quantity, 0), ready: rows.some(canOrder), online: rows.some((x) => x.online === 1), hidden: rows.every((x) => hidden.has(x.id)),
      },
    });
  };
  for (const p of mine) {
    const known = new Map((answered.get(p.id) ?? []).map((a) => [spot(a.card_id, a.model), a.same]));
    for (const [at, same] of known) if (same) add(p, at, true, true);
    const near = matchKeys(shopId, p.name, ["same", "maybe"]);
    // نفس الاسم بالزبط مش محتاج جواب من الذكاء
    if (byKey.has(nameKey(p.name))) near.set(nameKey(p.name), "same");
    for (const [key, level] of near) for (const g of byKey.get(key) ?? []) if (!known.has(g.at)) add(p, g.at, null, level === "same");
  }
  return found;
}
const labelOf = (r) => [r.card_name, modelOf(r)].filter(Boolean).join(" - ");

/** same: true نفسه، false مش نفسه، null = شيل الجواب */
export function answerTwin(shopId, { product_id, card, model = "", same }) {
  if (![true, false, null].includes(same) || typeof card !== "string" || typeof model !== "string") throw new Error("الجواب مش واضح");
  if (!getProduct(shopId, product_id)?.active || one("SELECT 1 FROM store_items WHERE product_id = ?", product_id)) throw new Error("المنتج مش موجود بالمحل");
  if (same !== null && !siteGoods(shopId, [card]).has(spot(card, model))) throw new Error("المنتج ما عاد موجود عند المورد");
  if (same === null) run("DELETE FROM twins WHERE shop_id = ? AND product_id = ? AND card_id = ? AND model = ?", shopId, product_id, card, model);
  else run(`INSERT INTO twins (shop_id, product_id, card_id, model, same) VALUES (?,?,?,?,?)
    ON CONFLICT (product_id, card_id, model) DO UPDATE SET same = excluded.same`, shopId, product_id, card, model, same ? 1 : 0);
  return { ok: true };
}

/** لمقارنة الأسعار: جواب صاحب المحل عن هاد المنتج أقوى من الذكاء. Map: رقم منتج المورد ← نفسه؟ */
export function answeredGoods(shopId, productId) {
  const mine = productId ? all("SELECT card_id, model, same FROM twins WHERE shop_id = ? AND product_id = ?", shopId, productId) : [];
  if (!mine.length) return new Map();
  const goods = siteGoods(shopId, new Set(mine.map((a) => a.card_id)));
  return new Map(mine.flatMap((a) => (goods.get(spot(a.card_id, a.model)) ?? []).map((r) => [r.id, !!a.same])));
}
