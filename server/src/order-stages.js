// مراحل الطلب وملاحظاته: محفوظة عنا، والبوت بيخبّر الزبون على الواتساب.
import { config } from "./config.js";
import { all, one, run } from "./db.js";
import { cancelOrder, completeCustomerOrder, getCustomerOrder, setCustomerOrderStatus } from "./business/orders.js";
import { afterSale } from "./notifications.js";
import { signedPost } from "./order-webhook.js";

const ORDER = ["pending", "confirmed", "arrived", "shipped", "completed"];
/** أسماء المراحل بيننا وبين البوت */
const STAGES = { requested: "confirmed", at_shop: "arrived", on_the_way: "shipped", delivered: "completed", cancelled: "cancelled" };
const stageOf = (status) => Object.keys(STAGES).find((k) => STAGES[k] === status);
const fail = (status, message) => Object.assign(new Error(message), { status });

async function change(shop, id, status, actorPhone, goods = false) {
  if (status !== "completed") return { order: setCustomerOrderStatus(shop.id, id, status, { goods }) };
  const { order, sale } = completeCustomerOrder(shop.id, id);
  await afterSale(shop, sale, { actorPhone });
  return { order, profit: sale.profit };
}

/**
 * من صفحة الإدارة. الإلغاء: trial = كان تجربة، goods = البضاعة ضلت بالمحل (للي وصل المحل أو تسلّم). الخبر بيطلع بعد مهلة (sendStages)، والرجوع لورا (تراجع) ما بينبعث للزبون.
 */
export async function moveOrder(shop, id, status, actorPhone, { trial, goods } = {}) {
  const before = getCustomerOrder(shop.id, id);
  if (!before) throw fail(404, `ما في طلب رقم ${id}`);
  if (before.status === status && trial !== true) return { order: before };
  if (status === "cancelled" && (trial === true || before.status === "completed")) return { order: cancelOrder(shop.id, id, { trial: trial === true, goods: goods === true }) };
  run("UPDATE customer_orders SET quiet = 0 WHERE id = ?", id);
  const done = await change(shop, id, status, actorPhone, goods === true && ["arrived", "shipped"].includes(before.status));
  if (status !== "cancelled" && ORDER.indexOf(status) < ORDER.indexOf(before.status)) {
    run("UPDATE customer_orders SET customer_told = CASE WHEN stage_sent = ? THEN customer_told END, stage_sent = ? WHERE id = ?", status, status, id);
  }
  return done;
}

/** مرحلة كتبها صاحب المحل للبوت، أو زبون لغى. ما منرجّعها للبوت لأنه هو اللي بعثها. */
export async function stageFromBot(shop, body) {
  const status = Object.hasOwn(STAGES, body?.stage) ? STAGES[body.stage] : null;
  if (!status) throw fail(400, "stage");
  const order = getCustomerOrder(shop.id, Number(body.id) || 0);
  if (!order) throw fail(404, "id");
  if (order.status === status) return;
  if (order.status === "completed" || order.status === "cancelled") throw fail(409, `الطلب ${order.status_label} من قبل`);
  run("UPDATE customer_orders SET stage_sent = ?, customer_told = NULL WHERE id = ?", status, order.id);
  await change(shop, order.id, status);
}

export const orderNotes = (orderId) => all("SELECT id, text, send, told, created_at FROM order_notes WHERE order_id = ? ORDER BY id", orderId);

/** send = الزبون بيوصله نص الملاحظة، وإلا بتضل لصاحب المحل بس */
export function addOrderNote(shopId, orderId, { text, send } = {}) {
  const clean = typeof text === "string" ? text.trim() : "";
  if (!clean || clean.length > 1000) throw fail(400, "اكتب الملاحظة");
  if (!getCustomerOrder(shopId, orderId)) throw fail(404, `ما في طلب رقم ${orderId}`);
  run("INSERT INTO order_notes (order_id, text, send) VALUES (?,?,?)", orderId, clean, send === true ? 1 : 0);
}

/** اللي انبعثت للزبون بتضل بالسجل */
export function removeOrderNote(shopId, id) {
  if (!run("DELETE FROM order_notes WHERE id = ? AND send = 0 AND order_id IN (SELECT id FROM customer_orders WHERE shop_id = ?)", id, shopId).changes) {
    throw fail(404, "الملاحظة مش موجودة");
  }
}

/** yes، أو ليش ما وصل: never_wrote | day_over. null = البوت ما قال */
export const toldOf = ({ told, why } = {}) => (told === true ? "yes" : ["never_wrote", "day_over"].includes(why) ? why : null);

let sending = null;
/** المراحل والملاحظات -> البوت. اللي ما وصل بينعاد كل دقيقة لمدة يوم. */
export function sendStages() {
  // تغيير ثاني وإحنا عم نبعث: لفة جديدة بعد الحالية
  sending = (sending ?? Promise.resolve()).then(send, send);
  return sending;
}

/** البوت بيعرف الطلب: يا هو اللي بعثه، يا وصله من الموقع */
const KNOWN = "(o.source <> 'website' OR o.forwarded_at IS NOT NULL)";

async function send() {
  if (!config.storeOrdersUrl || !config.storeBotKey) return;
  const post = async (what, data) => {
    try {
      const res = await signedPost(config.storeOrdersUrl.replace(/\/$/, "") + "/stage", data);
      return { told: toldOf(await res.json().catch(() => ({}))) };
    } catch (e) {
      console.error(`${what} للطلب #${data.id} ما وصلت للبوت:`, e.message);
      return null;
    }
  };
  const moved = all(
    `SELECT o.id FROM customer_orders o WHERE (o.status <> 'pending' OR o.quiet = 1) AND o.status IS NOT o.stage_sent AND ${KNOWN}
       AND o.updated_at <= datetime('now', ?) AND o.updated_at > datetime('now', '-1 day') ORDER BY o.id LIMIT 20`, `-${config.stageHoldSeconds} seconds`);
  for (const { id } of moved) {
    // بنقرأها هلق، لأنها ممكن تتغير وإحنا عم نبعث اللي قبلها
    const { status, stage_sent, quiet, held } = one("SELECT status, stage_sent, quiet, updated_at > datetime('now', ?) AS held FROM customer_orders WHERE id = ?", `-${config.stageHoldSeconds} seconds`, id);
    if (held || status === stage_sent || (status === "pending" && !quiet)) continue;
    const answer = await post("المرحلة", { id: String(id), stage: status === "pending" ? "confirmed" : stageOf(status), ...(quiet && { quiet: true }) });
    if (answer) run("UPDATE customer_orders SET stage_sent = ?, customer_told = ? WHERE id = ?", status, answer.told, id);
  }
  const notes = all(
    `SELECT n.id, n.order_id, n.text FROM order_notes n JOIN customer_orders o ON o.id = n.order_id
     WHERE n.send = 1 AND n.sent_at IS NULL AND ${KNOWN} AND n.created_at > datetime('now', '-1 day') ORDER BY n.id LIMIT 20`);
  for (const n of notes) {
    const answer = await post("الملاحظة", { id: String(n.order_id), note: n.text, note_id: String(n.id) });
    if (answer) run("UPDATE order_notes SET sent_at = datetime('now'), told = ? WHERE id = ?", answer.told, n.id);
  }
}

/** كبسة بالإدارة: الخبر بيطلع أول ما تخلص مهلة التراجع */
export function sendSoon() {
  setTimeout(sendStages, (config.stageHoldSeconds + 1) * 1000).unref();
}
