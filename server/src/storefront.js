import { all, one, run, tx } from "./db.js";
import { REPAIR_STATUS } from "./business/repairs.js";

import { randomUUID } from "node:crypto";
import { notifyPhoto } from "./gallery.js";
import { storeRoutes } from "./store.js";

const PHOTO = "data:image/jpeg;base64,";
/** بيحفظ صورة وبيرجّع رابطها لصفحة الإدارة. للزباين بتظهر بس لما تنحط على منتج معروض. */
export function savePhoto(shopId, photo) {
  const bytes = typeof photo === "string" && photo.startsWith(PHOTO) ? Buffer.from(photo.slice(PHOTO.length), "base64") : [];
  if (bytes.length > 350000 || bytes[0] !== 255 || bytes[1] !== 216) throw new Error("صورة غير صالحة");
  const key = randomUUID();
  run("INSERT INTO product_images VALUES(?,?,?)", key, shopId, bytes);
  return "/api/product-photo/" + key;
}

export function saveProduct(shopId, data, save) {
  return tx(() => {
    if (data.image_url?.startsWith(PHOTO)) { data.image_url = savePhoto(shopId, data.image_url); notifyPhoto(shopId,data.image_url,"web"); }
    return save(data);
  });
}

export function publicRoutes(router) {
  router.use("/public", (_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  });
  storeRoutes(router);
  router.get("/public/photo/:key", (req, res) => {
    const image = one(
      `SELECT i.bytes FROM product_images i JOIN shops s ON s.id=i.shop_id
      JOIN products p ON p.shop_id=s.id AND (p.image_url='/api/product-photo/'||i.key OR instr(p.photos,i.key))
      WHERE i.key=? AND p.online=1 AND p.active=1 AND s.catalog_enabled=1`,
      req.params.key,
    );
    if (!image) return res.sendStatus(404);
    res.set("X-Content-Type-Options", "nosniff").type("jpeg").send(Buffer.from(image.bytes));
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
