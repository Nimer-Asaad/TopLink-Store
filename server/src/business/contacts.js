import { one, all, run } from "../db.js";
import { normPhone } from "../util.js";

export function findContact(shopId, phone) {
  return one("SELECT * FROM contacts WHERE shop_id = ? AND phone = ?", shopId, normPhone(phone));
}

export function upsertContact(shopId, phone, { name, role } = {}) {
  const p = normPhone(phone);
  const existing = findContact(shopId, p);
  if (existing) {
    if (name && !existing.name) run("UPDATE contacts SET name = ? WHERE id = ?", name, existing.id);
    if (role && role !== existing.role) run("UPDATE contacts SET role = ? WHERE id = ?", role, existing.id);
    return findContact(shopId, p);
  }
  run("INSERT INTO contacts (shop_id, phone, name, role) VALUES (?,?,?,?)",
    shopId, p, name || null, role || "customer");
  return findContact(shopId, p);
}

export function setContactName(shopId, phone, name) {
  const c = upsertContact(shopId, phone);
  run("UPDATE contacts SET name = ? WHERE id = ?", name, c.id);
}

/**
 * مين هاد اللي بيحكي؟ owner/staff = صاحب المحل أو موظف، supplier = تاجر، غير هيك زبون.
 */
export function identify(shop, phone) {
  const p = normPhone(phone);
  if (p === shop.owner_phone) return { role: "owner", contact: upsertContact(shop.id, p, { role: "owner" }) };
  const c = findContact(shop.id, p);
  if (c && (c.role === "owner" || c.role === "staff")) return { role: "owner", contact: c };
  const sup = one("SELECT * FROM suppliers WHERE shop_id = ? AND phone = ? AND active = 1", shop.id, p);
  if (sup) return { role: "supplier", supplier: sup, contact: upsertContact(shop.id, p, { name: sup.name, role: "supplier" }) };
  return { role: "customer", contact: c || upsertContact(shop.id, p) };
}

export const listStaff = (shopId) =>
  all("SELECT * FROM contacts WHERE shop_id = ? AND role IN ('owner','staff')", shopId);
