// سعر المنتج عند كل مورد: مواقع الموردين هسا، وآخر سعر اشترينا فيه (من هون ومن سجل البرنامج القديم).
// أسعار تكلفة: لصاحب المحل بس.
import { all, one, run, tx } from "../db.js";
import { goodsOf, matchesOf, nameKey } from "./matches.js";
import { answeredGoods } from "./twins.js";

/** فواتير الشراء والدفعات من البرنامج القديم، للعرض بس: مش محسوبة بالمخزون ولا بحساب المورد */
export function oldPurchases(shopId) {
  const lines = Map.groupBy(all(`SELECT i.purchase_id, i.name, i.quantity, i.unit_cost, i.returned, m.product_id
    FROM old_purchase_items i JOIN old_purchases o ON o.id = i.purchase_id LEFT JOIN move_products m ON m.id = i.move_id WHERE o.shop_id = ? ORDER BY i.id`, shopId), (l) => l.purchase_id);
  return all("SELECT id, kind, supplier, amount, paid, discount, returned, note, created_at FROM old_purchases WHERE shop_id = ? ORDER BY created_at DESC, id DESC", shopId)
    .map((o) => ({ ...o, lines: (lines.get(o.id) ?? []).map(({ purchase_id, ...l }) => l) }));
}

/** بيرجّع [{supplier, cost, name, same, bought, available}]. same = نفس المنتج، غير هيك بديل حقيقي إله. اللي مش أكيد ما بيطلع (matches.js). */
export function offers(shopId, { product_id = 0, name = "" }) {
  const goods = goodsOf(shopId), known = product_id ? goods.find((g) => g.id === product_id) : null;
  const mine = known?.label ?? name, key = nameKey(mine);
  if (!key) return [];
  const levels = matchesOf(shopId, mine), told = answeredGoods(shopId, known?.supplied ? 0 : known?.id), near = [];
  for (const g of goods) {
    const level = g.id && g.id === known?.id ? "self" : told.has(g.id) ? told.get(g.id) && "same" : nameKey(g.label) === key ? "same" : levels.get(nameKey(g.label));
    if (level) near.push({ ...g, same: level !== "like" });
  }
  const found = near.flatMap((g) => pricesOf(shopId, g).map((o) => ({ ...o, name: g.name, image_url: g.image_url ?? null, same: g.same }))).sort((a, b) => b.same - a.same || a.cost - b.cost);
  // ألوان نفس المنتج بنفس السعر = سطر واحد، ومن كل مورد أرخص بديلين بس
  const shown = new Set(), perSupplier = new Map();
  return found.filter((o) => {
    const id = `${o.supplier}|${o.cost}|${!!o.bought}`, n = perSupplier.get(o.supplier) ?? 0;
    if (shown.has(id) || (!o.same && n >= 2)) return false;
    shown.add(id); perSupplier.set(o.supplier, n + 1);
    return true;
  }).slice(0, 10);
}

/** g = {id, name}، بدون id = منتج قديم ما انضاف. سعره بموقع المورد هسا، وآخر شراء من كل مورد */
export function pricesOf(shopId, g) {
  const found = [], add = (o, bought) => found.push({ supplier: o.supplier, cost: o.unit_cost, bought, available: bought ? null : o.available });
  const site = g.id && one(`SELECT s.name AS supplier, h.unit_cost, (t.listed AND t.available) AS available FROM supplier_prices h JOIN suppliers s ON s.id = h.supplier_id JOIN store_items t ON t.product_id = h.product_id
    WHERE h.shop_id = ? AND h.product_id = ? AND h.kind = 'quote' ORDER BY h.id DESC LIMIT 1`, shopId, g.id);
  if (site) add(site, null);
  const bought = [
    ...(g.id ? all(`SELECT s.name AS supplier, h.unit_cost, h.created_at FROM supplier_prices h JOIN suppliers s ON s.id = h.supplier_id
      WHERE h.shop_id = ? AND h.product_id = ? AND h.kind = 'purchase'`, shopId, g.id) : []),
    ...all(`SELECT o.supplier, i.unit_cost, o.created_at FROM old_purchase_items i JOIN old_purchases o ON o.id = i.purchase_id LEFT JOIN move_products m ON m.id = i.move_id
      WHERE o.shop_id = ? AND ${g.id ? "m.product_id = ?" : "m.product_id IS NULL AND i.name = ?"}`, shopId, g.id ?? g.name),
  ].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  const last = new Set();
  for (const b of bought) if (!last.has(b.supplier)) { last.add(b.supplier); add(b, b.created_at); }
  return found;
}

/** أرخص سعر لنفس المنتج، لكل واحد من items = [{product_id, name}]: null أو {supplier, cost, bought} */
export function cheapest(shopId, items) {
  if (!items.length) return [];
  const everything = goodsOf(shopId), byName = Map.groupBy(everything, (g) => nameKey(g.label));
  return items.map((i) => {
    const keys = [nameKey(i.name), ...[...matchesOf(shopId, i.name)].filter(([, level]) => level === "same").map(([k]) => k)];
    const told = answeredGoods(shopId, i.product_id), goods = keys.flatMap((k) => byName.get(k) ?? []).filter((g) => !told.has(g.id));
    if (told.size) goods.push(...everything.filter((g) => told.get(g.id)));
    if (i.product_id && !goods.some((g) => g.id === i.product_id)) goods.push({ id: i.product_id, name: i.name });
    return goods.flatMap((g) => pricesOf(shopId, g)).filter((o) => o.cost > 0 && o.available !== 0).sort((a, b) => a.cost - b.cost)[0] ?? null;
  });
}

/** bills من moveHistory. السطر بينربط بمنتج النقل، ومنه بالمنتج اللي صار إله (وبعد "بدّله" كمان). */
export function saveOldPurchases(shopId, bills) {
  return tx(() => {
    const moved = new Map();
    for (const m of all("SELECT id, name, barcode FROM move_products WHERE shop_id = ? ORDER BY id", shopId)) {
      if (m.barcode) moved.set(m.name + "|" + m.barcode, moved.get(m.name + "|" + m.barcode) ?? m.id);
      moved.set(m.name, moved.get(m.name) ?? m.id);
    }
    for (const b of bills) {
      const id = Number(run("INSERT INTO old_purchases (shop_id, kind, supplier, amount, paid, discount, returned, note, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
        shopId, b.kind, b.supplier, b.amount, b.paid, b.discount, b.returned, b.note, b.created_at).lastInsertRowid);
      for (const l of b.lines) run("INSERT INTO old_purchase_items (purchase_id, move_id, name, quantity, unit_cost, returned) VALUES (?,?,?,?,?,?)",
        id, moved.get(l.name + "|" + l.barcode) ?? moved.get(l.name) ?? null, l.name, l.quantity, l.unit_cost, l.returned);
    }
  });
}
