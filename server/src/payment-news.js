// العامل بيوصله ع الواتساب شو قرر صاحب المحل بالدفعة اللي بلّغ عنها، لما القرار ينعمل من الموقع. من البوت، البوت بيخبّره لحاله.
import { config } from "./config.js";
import { all, run } from "./db.js";
import { signedPost } from "./order-webhook.js";

let sending = null;
/** اللي ما وصل بينعاد كل دقيقة لمدة يوم */
export function sendPaymentNews() {
  sending = (sending ?? Promise.resolve()).then(send, send);
  return sending;
}

async function send() {
  if (!config.storeOrdersUrl || !config.storeBotKey) return;
  for (const r of all("SELECT * FROM payment_reports WHERE state <> 'waiting' AND worker_told = 0 AND decided_at > datetime('now', '-1 day') ORDER BY id LIMIT 20")) {
    try {
      await signedPost(config.storeOrdersUrl.replace(/\/$/, "") + "/payment", { id: r.id, phone: r.worker_phone, kind: r.kind, name: r.name, amount: r.amount, discount: r.discount, state: r.state });
      run("UPDATE payment_reports SET worker_told = 1 WHERE id = ?", r.id);
    } catch (e) {
      console.error(`جواب الدفعة #${r.id} ما وصل للبوت:`, e.message);
    }
  }
}
