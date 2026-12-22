import { all, one, run } from "../db.js";

export function savePrice(shopId, productId, supplierId, cost, quantity, kind, ledgerId = null) {
  if (
    !one("SELECT id FROM suppliers WHERE shop_id=? AND id=?", shopId, supplierId) ||
    !one("SELECT id FROM products WHERE shop_id=? AND id=? AND active=1", shopId, productId)
  )
    throw new Error("الصنف أو التاجر غير موجود");
  if (
    cost == null ||
    cost === "" ||
    !Number.isFinite(Number(cost)) ||
    Number(cost) < 0 ||
    (kind === "quote" && Number(cost) === 0)
  )
    throw new Error("أدخل سعر القطعة");
  run(
    `INSERT INTO supplier_prices(shop_id,product_id,supplier_id,unit_cost,quantity,kind,ledger_id)
       VALUES(?,?,?,?,?,?,?)`,
    shopId,
    productId,
    supplierId,
    Number(cost),
    quantity,
    kind,
    ledgerId,
  );
}

export function priceHistory(shopId, productId) {
  return all(
    `SELECT h.id,h.supplier_id,s.name supplier,h.unit_cost,h.quantity,h.kind,h.created_at,h.ledger_id
    FROM supplier_prices h JOIN suppliers s ON s.id=h.supplier_id AND s.shop_id=h.shop_id
    WHERE h.shop_id=? AND h.product_id=? ORDER BY h.id DESC`,
    shopId,
    productId,
  );
}
