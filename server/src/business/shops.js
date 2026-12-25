import crypto from "node:crypto";
import { one, all, run } from "../db.js";
import { normPhone } from "../util.js";

const EDITABLE = [
  "name", "business_type", "owner_name", "owner_phone", "currency", "timezone",
  "wa_phone_number_id", "wa_token", "telegram_chat_id", "webhook_url", "info",
  "morning_time", "report_time", "default_labor", "wa_template_name", "wa_template_lang",
  "receipt_phone", "receipt_address", "receipt_footer", "receipt_format", "catalog_enabled", "store_whatsapp", "store_contact", "store_hours", "delivery_areas", "partner_name", "sell_short",
  "meta_pixel_id", "tiktok_pixel_id",
];

export function createShop(data) {
  if (!data.name || !data.owner_phone) throw new Error("name و owner_phone مطلوبين");
  const apiKey = "shk_" + crypto.randomBytes(24).toString("hex");
  const r = run(
    `INSERT INTO shops (name, business_type, owner_name, owner_phone, currency, timezone,
      api_key, wa_phone_number_id, wa_token, telegram_chat_id, webhook_url, info,
      morning_time, report_time, default_labor)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    data.name, data.business_type || "phone_shop", data.owner_name || null,
    normPhone(data.owner_phone), data.currency || "شيكل", data.timezone || "Asia/Hebron",
    apiKey, data.wa_phone_number_id || null, data.wa_token || null,
    data.telegram_chat_id || null, data.webhook_url || null, data.info || "",
    data.morning_time || "09:00", data.report_time || "22:00", Number(data.default_labor || 0),
  );
  const shopId = Number(r.lastInsertRowid);
  run(`INSERT OR IGNORE INTO contacts (shop_id, phone, name, role) VALUES (?,?,?, 'owner')`,
    shopId, normPhone(data.owner_phone), data.owner_name || "صاحب المحل");
  return getShop(shopId);
}

export const getShop = (id) => one("SELECT * FROM shops WHERE id = ?", id);
export const getShopByApiKey = (k) => one("SELECT * FROM shops WHERE api_key = ?", k);
export const getShopByWaId = (id) => one("SELECT * FROM shops WHERE wa_phone_number_id = ?", id);
export const listShops = () => all("SELECT * FROM shops ORDER BY id");

export function updateShop(id, patch) {
  for (const [k, v] of Object.entries(patch)) {
    if (!EDITABLE.includes(k)) continue;
    run(`UPDATE shops SET ${k} = ? WHERE id = ?`, k === "owner_phone" ? normPhone(v) : k === "sell_short" ? (Number(v) ? 1 : 0) : v, id);
  }
  return getShop(id);
}

/** نسخة آمنة للعرض (بدون التوكنات) */
export function publicShop(s) {
  if (!s) return s;
  const { wa_token, api_key, ...rest } = s;
  return { ...rest, has_whatsapp_token: !!wa_token };
}
