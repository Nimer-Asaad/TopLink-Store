// Webhook واتساب (Meta Cloud API): التحقق، استقبال الرسايل، والرد.
import crypto from "node:crypto";
import express from "express";
import { config } from "../config.js";
import { run } from "../db.js";
import { getShopByWaId } from "../business/shops.js";
import { sendText, markInbound } from "../messaging.js";
import { handleIncoming } from "../agent/brain.js";

/** التحقق من توقيع ميتا (X-Hub-Signature-256) */
export function validSignature(rawBody, header, secret = config.waAppSecret) {
  if (!secret) return false; // بدون سر ما منقدر نتأكد مين بعث، فما منستقبل
  if (!header || !header.startsWith("sha256=")) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const got = header.slice(7);
  return got.length === expected.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected));
}

/** نص الرسالة من أنواع واتساب المختلفة */
export function extractText(m) {
  switch (m.type) {
    case "text": return m.text?.body;
    case "button": return m.button?.text;
    case "interactive": return m.interactive?.button_reply?.title || m.interactive?.list_reply?.title;
    case "location": return `[موقع: ${m.location?.latitude},${m.location?.longitude}${m.location?.address ? ` ${m.location.address}` : ""}]`;
    default: return null; // صور، صوت، ستيكر...
  }
}

/** معالجة جسم الـ webhook (مفصولة مشان الاختبار) */
export async function processWebhook(body) {
  const jobs = [];
  for (const entry of body?.entry || []) {
    for (const change of entry.changes || []) {
      const v = change.value || {};
      const shop = getShopByWaId(v.metadata?.phone_number_id);
      if (!shop) continue;
      for (const m of v.messages || []) {
        // ميتا ممكن تعيد نفس الرسالة؛ منعالجها مرة وحدة
        const r = run("INSERT OR IGNORE INTO wa_inbound (wa_message_id, shop_id) VALUES (?,?)", m.id, shop.id);
        if (!Number(r.changes)) continue;
        jobs.push(handleOne(shop, m));
      }
    }
  }
  await Promise.all(jobs);
}

async function handleOne(shop, m) {
  try {
    const text = extractText(m);
    if (!text) {
      markInbound(shop.id, m.from);
      await sendText(shop, m.from, "وصلتني رسالتك 🙏 بس بقدر أتعامل مع الكتابة بس هلق. اكتبلي شو بدك لو سمحت.", { role: "customer", record: false });
      return;
    }
    const { reply, role } = await handleIncoming(shop, m.from, text, { channel: "whatsapp" });
    if (reply) await sendText(shop, m.from, reply, { role, record: false });
  } catch (e) {
    console.error("[whatsapp]", e);
  }
}

export function whatsappRouter() {
  const r = express.Router();

  // تحقق ميتا لما تسجّل الـ webhook
  r.get("/", (req, res) => {
    if (req.query["hub.mode"] === "subscribe" && config.waVerifyToken && req.query["hub.verify_token"] === config.waVerifyToken) {
      return res.status(200).send(req.query["hub.challenge"]);
    }
    res.sendStatus(403);
  });

  r.post("/", express.raw({ type: "*/*", limit: "2mb" }), (req, res) => {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from("");
    if (!validSignature(raw, req.get("x-hub-signature-256"))) return res.sendStatus(401);
    let body;
    try { body = JSON.parse(raw.toString("utf8")); } catch { return res.sendStatus(400); }
    res.sendStatus(200); // منرد بسرعة؛ المعالجة بالخلفية
    processWebhook(body).catch((e) => console.error("[whatsapp]", e));
  });

  return r;
}
