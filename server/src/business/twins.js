// منتج من المحل وطلع زيه عند مورد (Ovi، A to Z، Logix): الذكاء بيقترح (offer_matches)، وصاحب المحل بيقرر.
// ما في دمج: الاثنين بضلوا، بس بعد "نفس المنتج" الزباين والبوت بيشوفوا واحد منهم. تبع المحل طول ما فيه كمية، وغير هيك تبع المورد.
import { all, one, run } from "../db.js";
import { comparable, kindOf, matchKeys, modelOf, nameKey, specsOf, traits } from "./matches.js";
import { words } from "./shop-move.js";
import { getProduct, updateProduct } from "./inventory.js";
import { round2 } from "../util.js";

const spot = (card, model) => `${card}|${model}`;
const answers = (shopId) => all("SELECT product_id, card_id, model, same, typed FROM twins WHERE shop_id = ?", shopId);

const SITE = `SELECT p.id, p.name, p.image_url, p.cost_price, p.sell_price, p.quantity, p.stopped, p.online, t.card_id, t.card_name, t.card_image, t.options, t.choice, t.listed, t.available, t.position, t.list_price, s.name AS supplier
  FROM products p JOIN store_items t ON t.product_id = p.id LEFT JOIN suppliers s ON s.id = p.supplier_id WHERE p.shop_id = ? AND p.active = 1`;
/** منتجات الموردين: كل الألوان سوا، والموديل أو السعة لحال */
function siteGoods(shopId, cards = null) {
  const rows = cards ? all(`${SITE} AND t.card_id IN (SELECT value FROM json_each(?)) ORDER BY t.position`, shopId, JSON.stringify([...cards])) : all(`${SITE} ORDER BY t.position`, shopId);
  return Map.groupBy(rows, (r) => spot(r.card_id, modelOf(r)));
}
const inShop = (p) => p.active && p.online === 1 && p.sell_price > 0 && p.quantity > 0 && !p.stopped;
const onSite = (r) => r.online === 1 && r.sell_price > 0 && (r.listed || r.quantity > 0);
const canOrder = (r) => !r.stopped && (r.quantity > 0 || (r.listed && r.available));

/**
 * كيف بيبين "نفس المنتج" للزباين. بينحسب كل مرة حسب الكمية، فما بيغيّر إشي بالمنتج نفسه.
 * hidden: أرقام المنتجات المخفية لأنه نفسها معروض. prices: رقم المنتج ← سعره أونلاين والتكلفة (لأقل ربح بالخصومات). سعر الكاشير لحاله.
 * السعر واحد لكل الطلب، وهو سعر المورد. إلا إذا بالمحل قطع كلّفت أكثر من المورد: سعر المحل لحد ما تخلص أو تنزل بضاعة أرخص، ومنتج المورد كمان بينعرض فيه لأنه الطلب بياخد قطعة المحل أول.
 * اللي كتبه صاحب المحل للموقع بيمشي دايماً. why: shop سعر المحل، typed كتبه صاحب المحل، supplier سعر المورد، colors سعر المورد لأنه منتج المحل مخفي والمورد عنده كم لون (ما بناخد قطعة المحل لحالنا).
 */
export function onlineTwins(shopId) {
  const same = answers(shopId).filter((a) => a.same), hidden = new Set(), prices = new Map(), first = new Map();
  if (!same.length) return { hidden, prices };
  const goods = siteGoods(shopId, new Set(same.map((a) => a.card_id)));
  for (const [id, list] of Map.groupBy(same, (a) => a.product_id)) {
    const mine = getProduct(shopId, id);
    if (!mine?.active) continue;
    const sites = list.map((a) => (goods.get(spot(a.card_id, a.model)) ?? []).filter(onSite)).filter((g) => g.length)
      .sort((a, b) => b.some(canOrder) - a.some(canOrder) || a[0].sell_price - b[0].sell_price || a[0].id - b[0].id);
    if (!sites.length) continue;
    const own = inShop(mine), [site] = sites[0], single = sites.filter((g) => g.length === 1).map(([r]) => r);
    const typed = list.some((a) => a.typed) || site.sell_price !== site.list_price;
    const dearer = !typed && !mine.stopped && mine.quantity > 0 && mine.sell_price > 0 && mine.cost_price > site.cost_price;
    const why = typed ? "typed" : !dearer ? "supplier" : own || sites[0].length === 1 ? "shop" : "colors";
    // سعر محل تحت تكلفته: بيمشي زي ما هو، بس بدون خصم
    const shop = { price: mine.sell_price, cost: Math.min(mine.cost_price, mine.sell_price), why };
    prices.set(id, why === "shop" ? shop : { price: site.sell_price, cost: site.cost_price, why });
    // كذا منتج بالمحل نفس منتج المورد: الطلب بياخد من الأكثر كمية (shopTwins)
    if (mine.quantity > 0 && !mine.stopped) for (const r of single) {
      const before = first.get(r.id);
      if (before && (before.quantity > mine.quantity || (before.quantity === mine.quantity && before.id < id))) continue;
      first.set(r.id, mine);
      if (why === "shop") prices.set(r.id, shop); else prices.delete(r.id);
    }
    if (!own) hidden.add(id);
    for (const g of own ? sites : sites.slice(1)) for (const r of g) hidden.add(r.id);
  }
  return { hidden, prices };
}
export const hiddenTwins = (shopId) => onlineTwins(shopId).hidden;

/** سعر الأونلاين لمنتج المحل واللي نفسه عند كل الموردين. التحديث الليلي ما بيغيّر سعر كتبه صاحب المحل. null = ارجع للسعر اللي بينحسب لحاله */
export function setOnlinePrice(shopId, productId, price) {
  if (price !== null && (typeof price !== "number" || !(price > 0) || price > 1e6)) throw new Error("اكتب سعر صحيح");
  const same = answers(shopId).filter((a) => a.same && a.product_id === productId);
  if (!same.length) throw new Error("ما في منتج مورد محطوط إنه نفسه");
  const goods = siteGoods(shopId, new Set(same.map((a) => a.card_id)));
  for (const a of same) for (const r of goods.get(spot(a.card_id, a.model)) ?? []) updateProduct(shopId, r.id, { sell_price: price === null ? r.list_price : round2(price) });
  run("UPDATE twins SET typed = ? WHERE shop_id = ? AND product_id = ? AND same = 1", price === null ? 0 : 1, shopId, productId);
  return { ok: true };
}

const range = (list) => { const real = list.filter((n) => n > 0); return real.length ? [Math.min(...real), Math.max(...real)] : null; };
/** كل اللي زي بعض: المقترح (same = null) واللي جاوب عليه صاحب المحل بـ"نفسه". "مش نفسه" ما بيرجع. sure = الاسم بيقول إنه نفسه، غير هيك "ممكن" */
export function twinsOf(shopId) {
  const goods = siteGoods(shopId), byKey = Map.groupBy([...goods].map(([at, rows]) => ({ at, rows, key: nameKey(labelOf(rows[0])) })), (g) => g.key);
  const answered = Map.groupBy(answers(shopId), (a) => a.product_id), { hidden, prices } = onlineTwins(shopId), found = [];
  const mine = all(`SELECT p.id, p.name, p.image_url, p.cost_price, p.sell_price, p.quantity, p.online FROM products p LEFT JOIN store_items t ON t.product_id = p.id
    WHERE p.shop_id = ? AND p.active = 1 AND t.product_id IS NULL ORDER BY p.quantity > 0 DESC, p.name`, shopId);
  const add = (p, at, same, sure) => {
    const rows = goods.get(at);
    if (!rows) return;
    const [r] = rows;
    found.push({
      product_id: p.id, card: r.card_id, model: modelOf(r), same, sure,
      mine: { ...p, specs: specsOf(p.name), hidden: hidden.has(p.id), online_price: prices.get(p.id)?.price ?? null, price_why: prices.get(p.id)?.why ?? null },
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
const plain = (s) => s.toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");
/**
 * صاحب المحل بيدوّر بإيده على اللي زي منتجه عند الموردين. بدون q: اللي صورته نفس الصورة أول (صورنا انوخذت منه)، وبعده الأقرب بالاسم ونفس النوع.
 */
export function findTwins(shopId, productId, q = "") {
  const p = getProduct(shopId, productId);
  if (!p) throw new Error("المنتج مش موجود");
  const same = new Set(answers(shopId).filter((a) => a.same && a.product_id === productId).map((a) => spot(a.card_id, a.model)));
  const typed = plain(q).split(/\s+/).filter(Boolean), mine = words(p.name), kind = kindOf(p.name), facts = traits(p.name);
  const found = [...siteGoods(shopId)].filter(([at]) => !same.has(at)).map(([, rows]) => {
    const [r] = rows, name = labelOf(r), photo = !!p.image_url && rows.some((x) => x.image_url === p.image_url || x.card_image === p.image_url), its = words(name);
    const common = [...mine].filter((w) => its.has(w)).length / Math.sqrt(its.size + 1);
    return { card: r.card_id, model: modelOf(r), name, supplier: r.supplier, photo, image_url: rows.find((x) => x.image_url)?.image_url ?? r.card_image, sell: range(rows.map((x) => x.sell_price)), ready: rows.some(canOrder),
      score: (photo ? 100 : 0) + common + (kind && kindOf(name) === kind ? (comparable(facts, traits(name)) ? 1.5 : 0.5) : 0) };
  });
  const fits = typed.length ? found.filter((f) => typed.every((w) => plain(`${f.name} ${f.supplier ?? ""}`).includes(w))) : found.filter((f) => f.score > 0);
  return fits.sort((a, b) => b.score - a.score || a.name.length - b.name.length).slice(0, 40).map(({ score, ...f }) => f);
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

/** نفس هاد المنتج بالمحل، والموجود منه بس (المخفي عن الزباين كمان). sure = لون واحد عند المورد، فالقطعة أكيد نفسها */
export function shopTwins(shopId, siteId) {
  const site = one("SELECT card_id, options, choice FROM store_items WHERE shop_id = ? AND product_id = ?", shopId, siteId);
  if (!site) return [];
  const model = modelOf(site), sure = siteGoods(shopId, [site.card_id]).get(spot(site.card_id, model))?.length === 1;
  return all(`SELECT p.id, p.name, p.quantity FROM twins w JOIN products p ON p.id = w.product_id
    WHERE w.shop_id = ? AND w.card_id = ? AND w.model = ? AND w.same = 1 AND p.active = 1 AND p.stopped = 0 AND p.quantity > 0 ORDER BY p.quantity DESC, p.id`, shopId, site.card_id, model).map((p) => ({ ...p, sure }));
}

/** لما منتج المحل ما يكفي: نفسه عند المورد، المتوفر والأرخص. اللي إله كم لون لأ، لأنه ما بنعرف أي لون بدو الزبون */
export function supplierTwin(shopId, productId) {
  const same = answers(shopId).filter((a) => a.same && a.product_id === productId);
  if (!same.length) return null;
  const goods = siteGoods(shopId, new Set(same.map((a) => a.card_id)));
  return same.map((a) => goods.get(spot(a.card_id, a.model)) ?? []).filter((g) => g.length === 1 && !g[0].stopped && g[0].listed && g[0].available)
    .map(([r]) => r).sort((a, b) => a.cost_price - b.cost_price || a.id - b.id)[0] ?? null;
}

/** لمقارنة الأسعار: جواب صاحب المحل عن هاد المنتج أقوى من الذكاء. Map: رقم منتج المورد ← نفسه؟ */
export function answeredGoods(shopId, productId) {
  const mine = productId ? all("SELECT card_id, model, same FROM twins WHERE shop_id = ? AND product_id = ?", shopId, productId) : [];
  if (!mine.length) return new Map();
  const goods = siteGoods(shopId, new Set(mine.map((a) => a.card_id)));
  return new Map(mine.flatMap((a) => (goods.get(spot(a.card_id, a.model)) ?? []).map((r) => [r.id, !!a.same])));
}
