// طلبات الموقع -> بوت الواتساب الخارجي، وهو بيبعثها لصاحب المحل. اللي ما وصل بينعاد كل دقيقة لمدة يوم.
import { createHmac } from "node:crypto";
import { config } from "./config.js";
import { asOrdered } from "./business/orders.js";
import { all, run } from "./db.js";

const agorot = (n) => Math.round(n * 100);
let sending = false;

export async function signedPost(url, data) {
  const body = JSON.stringify(data);
  const res = await fetch(url, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(10_000), body,
    headers: { "Content-Type": "application/json", "X-Signature-256": "sha256=" + createHmac("sha256", config.storeBotKey).update(body).digest("hex") },
  });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res;
}

export async function forwardOrders() {
  if (sending || !config.storeOrdersUrl || !config.storeBotKey) return;
  sending = true;
  try {
    for (;;) {
      const waiting = all(
        `SELECT * FROM customer_orders WHERE source = 'website' AND forwarded_at IS NULL AND created_at > datetime('now', '-1 day') ORDER BY id LIMIT 20`);
      let sent = 0;
      for (const o of waiting) {
        const data = {
          id: o.id, name: o.customer_name, phone: o.customer_phone, address: o.address, area: o.area, note: o.note,
          items: asOrdered(JSON.parse(o.items)).map((i) => ({ name: i.name, qty: i.quantity, price: agorot(i.unit_price) })),
          delivery: agorot(o.delivery_fee), total: agorot(o.total),
        };
        try {
          await signedPost(config.storeOrdersUrl, data);
          run("UPDATE customer_orders SET forwarded_at = datetime('now') WHERE id = ?", o.id);
          sent++;
        } catch (e) {
          console.error(`طلب #${o.id} ما وصل للبوت:`, e.message);
        }
      }
      // طلب وصل وإحنا عم نبعث بينبعث باللفة الجاية
      if (!sent) return;
    }
  } finally {
    sending = false;
  }
}
