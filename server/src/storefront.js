import { all, one, run, tx } from "./db.js";
import { REPAIR_STATUS } from "./business/repairs.js";

import { randomUUID } from "node:crypto";

export function saveProduct(shopId, data, save) {
  return tx(() => {
    if (data.image_url?.startsWith("data:image/jpeg;base64,")) {
      const bytes = Buffer.from(data.image_url.split(",")[1], "base64");
      if (bytes.length > 350000 || bytes[0] !== 255 || bytes[1] !== 216) throw new Error("صورة غير صالحة");
      const key = randomUUID();
      run("INSERT INTO product_images VALUES(?,?,?)", key, shopId, bytes);
      data.image_url = "/api/product-photo/" + key;
    }
    return save(data);
  });
}

export function publicRoutes(router) {
  router.use("/public", (_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  });
  router.get("/public/photo/:key", (req, res) => {
    const image = one(
      `SELECT i.bytes FROM product_images i JOIN shops s ON s.id=i.shop_id
      JOIN products p ON p.shop_id=s.id AND p.image_url='/api/product-photo/'||i.key
      WHERE i.key=? AND p.online=1 AND p.active=1 AND s.catalog_enabled=1`,
      req.params.key,
    );
    if (!image) return res.sendStatus(404);
    res.set("X-Content-Type-Options", "nosniff").type("jpeg").send(Buffer.from(image.bytes));
  });
  router.get("/public/catalog/:id", (req, res) => {
    const shop = one(
      "SELECT id,name,currency,receipt_phone FROM shops WHERE id=? AND catalog_enabled=1",
      req.params.id,
    );
    if (!shop) return res.status(404).json({ error: "المتجر غير متاح" });
    const items = all(
      `SELECT id,name,category,brand,sell_price,quantity>0 AS available,
      CASE WHEN image_url LIKE 'https://%' THEN image_url WHEN image_url LIKE '/api/product-photo/%' THEN replace(image_url,'/api/product-photo/','/api/public/photo/') END AS image_url
      FROM products WHERE shop_id=? AND active=1 AND online=1 ORDER BY id DESC`,
      shop.id,
    );
    res.json({ shop, items });
  });
  router.get("/public/track/:token", (req, res) => {
    const row = one(
      `SELECT r.id,r.device,r.model,r.status,r.price,r.created_at,r.due_at,s.name,s.currency,
      CASE WHEN r.status='delivered' AND warranty_days>0 THEN datetime(COALESCE((SELECT stamp FROM repair_history WHERE repair_id=r.id AND status='delivered' ORDER BY rowid DESC LIMIT 1),r.updated_at),'+'||warranty_days||' days') END AS expires
      FROM repairs r JOIN shops s ON s.id=r.shop_id WHERE tracking_token=?`,
      req.params.token,
    );
    if (!row) return res.status(404).json({ error: "رابط المتابعة غير صالح" });
    const label = (status) =>
      ({
        waiting_quotes: "البحث عن القطعة",
        waiting_owner_price: "تقدير التكلفة",
        quoted: "بانتظار موافقتك على السعر",
        approved: "تمت الموافقة على السعر",
        received: "تم استلام الجهاز",
        delivered: "تم التسليم",
      })[status] || REPAIR_STATUS[status];
    const history = all("SELECT status,stamp FROM repair_history WHERE repair_id=? ORDER BY rowid", row.id);
    res.json({
      ...row,
      label: label(row.status),
      history: history.map((h) => ({ stamp: h.stamp, label: label(h.status) })),
    });
  });
}
