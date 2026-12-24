// أخبار الصيانة للزبون عن طريق بوت الواتساب، وجواب البوت لما الزبون يسأل عن جهازه.
import { config } from "./config.js";
import { all, one, run } from "./db.js";
import { repairDetails } from "./business/shop-repairs.js";
import { toldOf } from "./order-stages.js";
import { signedPost } from "./order-webhook.js";
import { normPhone } from "./util.js";

/** اللي بيشوفه الزبون بس: بدون تكاليف ولا ملاحظات */
const forCustomer = (r) => ({
  id: String(r.id), stage: r.status, device: [r.device, r.model].filter(Boolean).join(" "), issue: r.issue,
  total: r.price ? Math.round(r.price * 100) : null, paid: Math.round((r.paid ?? 0) * 100),
});

/** أجهزة رقم واحد (بدون مقدمة الدولة، لأن الواتساب ممكن يكون 972 والمحل كاتب 970): اللي عنا، واللي تسلّمت آخر 30 يوم */
export function repairsOf(shopId, phone) {
  const number = normPhone(phone);
  if (number.length < 9) return [];
  return all(
    `SELECT id FROM repairs WHERE shop_id = ? AND substr(customer_phone, -9) = ? AND (status NOT IN ('delivered','cancelled','rejected') OR (status = 'delivered' AND updated_at > datetime('now', '-30 days')))
     ORDER BY id DESC LIMIT 10`, shopId, number.slice(-9)).map(({ id }) => {
    const r = repairDetails(shopId, id);
    return { ...forCustomer(r), received_at: r.created_at, due_at: r.due_at };
  });
}

let sending = null;
/** آخر حالة لكل جهاز -> البوت. اللي ما وصل بينعاد كل دقيقة لمدة يوم. */
export function sendRepairNews() {
  sending = (sending ?? Promise.resolve()).then(send, send);
  return sending;
}

async function send() {
  if (!config.storeOrdersUrl || !config.storeBotKey) return;
  const hold = `-${config.stageHoldSeconds} seconds`;
  const moved = all(
    `SELECT id FROM repairs WHERE status IS NOT stage_sent AND customer_phone <> '' AND stage_at <= datetime('now', ?) AND stage_at > datetime('now', '-1 day') ORDER BY id LIMIT 20`, hold);
  for (const { id } of moved) {
    // بنقرأها هلق، لأنها ممكن تتغير وإحنا عم نبعث اللي قبلها
    const row = one("SELECT shop_id, status, stage_sent, stage_at > datetime('now', ?) AS held FROM repairs WHERE id = ?", hold, id);
    if (row.held || row.status === row.stage_sent) continue;
    const r = repairDetails(row.shop_id, id);
    try {
      const res = await signedPost(config.storeOrdersUrl.replace(/\/$/, "") + "/repair",
        { ...forCustomer(r), phone: r.customer_phone, name: r.customer_name, currency: one("SELECT currency FROM shops WHERE id = ?", row.shop_id).currency });
      run("UPDATE repairs SET stage_sent = ?, customer_told = ? WHERE id = ?", row.status, toldOf(await res.json().catch(() => ({}))), id);
    } catch (e) {
      console.error(`حالة التصليح #${id} ما وصلت للبوت:`, e.message);
    }
  }
}

export function sendRepairsSoon() {
  setTimeout(sendRepairNews, (config.stageHoldSeconds + 1) * 1000).unref();
}
