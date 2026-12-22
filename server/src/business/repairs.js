// طلبات التصليح
import { one, all, run, tx } from "../db.js";
import { normPhone } from "../util.js";

export const REPAIR_STATUS = {
  received: "استلمنا الطلب",
  checking: "قيد الفحص",
  waiting_quotes: "بنسأل التجار عن سعر القطعة",
  waiting_owner_price: "أسعار التجار وصلت، بانتظار تسعير صاحب المحل",
  quoted: "انبعت السعر للزبون، بانتظار موافقته",
  approved: "الزبون وافق",
  part_ordered: "القطعة مطلوبة من التاجر",
  part_arrived: "القطعة وصلت",
  in_repair: "قيد التصليح",
  ready: "جاهز للتسليم",
  delivered: "تسلّم",
  rejected: "الزبون رفض",
  cancelled: "ملغي",
};

export const OPEN_STATUSES = [
  "received",
  "checking",
  "waiting_quotes",
  "waiting_owner_price",
  "quoted",
  "approved",
  "part_ordered",
  "part_arrived",
  "in_repair",
  "ready",
];

export function createRepair(shopId, r) {
  if (!r.customer_phone || !r.device || !r.issue) throw new Error("لازم رقم الزبون والجهاز والمشكلة");
  const photos = r.photos ?? [];
  if (
    !Array.isArray(photos) ||
    photos.length > 4 ||
    photos.some(
      (p) => typeof p !== "string" || p.length > 450000 || !/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(p),
    )
  )
    throw new Error("صور غير صالحة");
  if (r.due_at && !Number.isFinite(Date.parse(r.due_at))) throw new Error("موعد غير صالح");
  validateWarranty(r.warranty_days);
  return tx(() => {
    const res = run(
      `INSERT INTO repairs (shop_id, customer_name, customer_phone, device, issue, part_name, notes, status)
     VALUES (?,?,?,?,?,?,?,?)`,
      shopId,
      r.customer_name || null,
      normPhone(r.customer_phone),
      r.device,
      r.issue,
      r.part_name || null,
      r.notes || null,
      r.status || "received",
    );
    const id = Number(res.lastInsertRowid);
    run(
      "UPDATE repairs SET serial=?, condition_notes=?, due_at=?, warranty_days=? WHERE id=?",
      r.serial || null,
      r.condition_notes || null,
      r.due_at || null,
      Number(r.warranty_days || 0),
      id,
    );
    for (const photo of photos) run("INSERT INTO repair_photos VALUES (?,?)", id, photo);
    if (r.model || r.imei || r.deposit) {
      run(
        "UPDATE repairs SET model = ?, imei = ?, deposit = ? WHERE id = ?",
        r.model || null,
        r.imei || null,
        Number(r.deposit || 0),
        id,
      );
    }
    return getRepair(shopId, id);
  });
}

export function getRepair(shopId, id) {
  const r = one("SELECT * FROM repairs WHERE shop_id = ? AND id = ?", shopId, id);
  if (r) r.status_label = REPAIR_STATUS[r.status] || r.status;
  return r;
}

function validateWarranty(days) {
  if (days != null && (!Number.isInteger(Number(days)) || days < 0 || days > 3650))
    throw new Error("مدة الضمان غير صالحة");
}

const FIELDS = [
  "warranty_days",
  "serial",
  "condition_notes",
  "due_at",
  "customer_name",
  "model",
  "imei",
  "deposit",
  "device",
  "issue",
  "part_name",
  "part_product_id",
  "part_cost",
  "price",
  "supplier_id",
  "eta",
  "status",
  "notes",
];

export function updateRepair(shopId, id, patch) {
  if (!getRepair(shopId, id)) throw new Error(`ما في تصليح رقم ${id}`);
  validateWarranty(patch.warranty_days);
  if (patch.status && !REPAIR_STATUS[patch.status]) throw new Error(`حالة غير معروفة: ${patch.status}`);
  for (const [k, v] of Object.entries(patch)) {
    if (!FIELDS.includes(k) || v === undefined) continue;
    run(`UPDATE repairs SET ${k} = ?, updated_at = datetime('now') WHERE id = ?`, v, id);
  }
  return getRepair(shopId, id);
}

export function listRepairs(shopId, { status, open = false, phone, limit = 30 } = {}) {
  let sql = "SELECT * FROM repairs WHERE shop_id = ?";
  const p = [shopId];
  if (status) {
    sql += " AND status = ?";
    p.push(status);
  }
  if (open) {
    sql += ` AND status IN (${OPEN_STATUSES.map(() => "?").join(",")})`;
    p.push(...OPEN_STATUSES);
  }
  if (phone) {
    sql += " AND customer_phone = ?";
    p.push(normPhone(phone));
  }
  sql += " ORDER BY id DESC LIMIT ?";
  p.push(limit);
  return all(sql, ...p).map((r) => ({ ...r, status_label: REPAIR_STATUS[r.status] || r.status }));
}
