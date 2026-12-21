// إرسال الرسايل (واتساب / تيليغرام / محاكي) + تسجيلها بمحادثة الشخص مشان البوت يعرف شو انحكى.
import crypto from "node:crypto";
import { config } from "./config.js";
import { run, one, all } from "./db.js";
import { normPhone } from "./util.js";

// ---------- قفل لكل شخص: رسالة وحدة بالمرة ----------
const locks = new Map();
export async function withLock(key, fn) {
  const prev = locks.get(key) || Promise.resolve();
  let release;
  const mine = new Promise((r) => (release = r));
  const chain = prev.then(() => mine);
  locks.set(key, chain);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (locks.get(key) === chain) locks.delete(key);
  }
}
const busy = new Set(); // محادثات البوت شغال عليها هلق
const pending = new Map(); // رسايل طلعت لشخص والبوت شغال على محادثته؛ بتنضاف بعد ما يخلص

export const convKey = (shopId, phone) => `${shopId}:${normPhone(phone)}`;

// ---------- المحادثات (append-only) ----------

export function getActiveConversation(shopId, phone, role) {
  const p = normPhone(phone);
  const c = one("SELECT * FROM conversations WHERE shop_id = ? AND phone = ? ORDER BY id DESC LIMIT 1", shopId, p);
  if (c) {
    const idleH = (Date.now() - Date.parse(c.last_at + "Z")) / 3_600_000;
    if (c.role === role && idleH < config.sessionIdleHours && c.message_count < config.sessionMaxMessages) return c;
  }
  const r = run("INSERT INTO conversations (shop_id, phone, role) VALUES (?,?,?)", shopId, p, role);
  return one("SELECT * FROM conversations WHERE id = ?", Number(r.lastInsertRowid));
}

export function appendMessage(convId, role, content) {
  run("INSERT INTO messages (conversation_id, role, content) VALUES (?,?,?)", convId, role, JSON.stringify(content));
  run("UPDATE conversations SET last_at = datetime('now'), message_count = message_count + 1 WHERE id = ?", convId);
}

export function loadMessages(convId) {
  const rows = all("SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY id", convId);
  const msgs = rows.map((r) => ({ role: r.role, content: JSON.parse(r.content) }));
  // أول رسالة لازم تكون من المستخدم (إذا المحادثة بلشت بإشعار من النظام)
  if (msgs.length && msgs[0].role !== "user") {
    msgs.unshift({ role: "user", content: [{ type: "text", text: "[بداية المحادثة]" }] });
  }
  return repairToolPairs(msgs);
}

/**
 * إذا السيرفر وقع بنص دورة أدوات، بيضل tool_use بدون tool_result والـ API بيرفض.
 * منضيف نتيجة "انقطعت" بنفس المكان (بشكل ثابت، مشان الكاش ما يخرب).
 */
function repairToolPairs(msgs) {
  const out = [];
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    out.push(m);
    if (m.role !== "assistant" || !Array.isArray(m.content)) continue;
    const ids = m.content.filter((b) => b.type === "tool_use").map((b) => b.id);
    if (!ids.length) continue;
    const next = msgs[i + 1];
    const have = new Set(next && next.role === "user" && Array.isArray(next.content)
      ? next.content.filter((b) => b.type === "tool_result").map((b) => b.tool_use_id) : []);
    const missing = ids.filter((id) => !have.has(id));
    if (!missing.length) continue;
    const results = missing.map((id) => ({
      type: "tool_result", tool_use_id: id, is_error: true, content: "انقطعت العملية قبل ما تخلص. تأكد من الحالة قبل ما تعيدها.",
    }));
    if (have.size) next.content = [...results, ...next.content];
    else out.push({ role: "user", content: results });
  }
  return out;
}

export function markBusy(key, on) {
  if (on) busy.add(key); else busy.delete(key);
}

/** بعد ما البوت يخلص ردّه: ضيف الرسايل اللي طلعت لهاد الشخص بهالوقت */
export function flushPending(key, convId) {
  const list = pending.get(key);
  if (!list) return;
  pending.delete(key);
  for (const text of list) appendMessage(convId, "assistant", [{ type: "text", text }]);
}

/** رسالة طلعت من النظام لشخص: بتنسجل بمحادثته كأنها من البوت */
function recordOutgoing(shop, phone, role, text) {
  const key = convKey(shop.id, phone);
  if (busy.has(key)) {
    if (!pending.has(key)) pending.set(key, []);
    pending.get(key).push(text);
    return;
  }
  const conv = getActiveConversation(shop.id, phone, role);
  appendMessage(conv.id, "assistant", [{ type: "text", text }]);
}

// ---------- القنوات ----------

async function sendWhatsApp(shop, to, text) {
  const url = `https://graph.facebook.com/${config.waApiVersion}/${shop.wa_phone_number_id}/messages`;
  // واتساب بيقبل لحد 4096 حرف بالرسالة
  for (let i = 0; i < text.length; i += 4000) {
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${shop.wa_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp", to, type: "text",
        text: { body: text.slice(i, i + 4000), preview_url: false },
      }),
    });
    if (!res.ok) throw new Error(`WhatsApp ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
}

async function sendTelegram(chatId, text) {
  const res = await fetch(`https://api.telegram.org/bot${config.telegramBotToken}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text }),
  });
  if (!res.ok) throw new Error(`Telegram ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

/**
 * إرسال رسالة لرقم. role = دور الشخص المستلم (مشان تنسجل بالمحادثة الصح).
 * record=false لرد البوت العادي (لأنه أصلاً انسجل بالمحادثة).
 */
export async function sendText(shop, phone, text, { role = "customer", record = true } = {}) {
  const to = normPhone(phone);
  if (!to || !text) return;
  const live = !config.simulate && shop.wa_phone_number_id && shop.wa_token;
  let status = live ? "sent" : "simulated";
  let error = null;
  if (live) {
    try {
      if (inServiceWindow(shop.id, to)) {
        await sendWhatsApp(shop, to, text);
      } else if (templateFor(shop).name) {
        // برّا نافذة الـ 24 ساعة: واتساب بيقبل بس رسالة قالب (Template) معتمد
        await sendWhatsAppTemplate(shop, to, text);
        status = "sent_template";
      } else {
        status = "failed";
        error = "برّا نافذة الـ 24 ساعة وما في قالب (WHATSAPP_TEMPLATE_NAME) معرّف";
        console.error(`[whatsapp] ${to}: ${error}`);
      }
    } catch (e) { status = "failed"; error = e.message; console.error(e.message); }
  }
  return finishSend(shop, to, text, role, record, live, status, error);
}

function finishSend(shop, to, text, role, record, live, status, error) {
  run("INSERT INTO outbox (shop_id, to_phone, text, channel, status, error) VALUES (?,?,?,?,?,?)",
    shop.id, to, text, live ? "whatsapp" : "simulator", status, error);
  if (record) recordOutgoing(shop, to, role, text);
  return { status, error };
}

// ---------- نافذة الـ 24 ساعة (واتساب) ----------

/** سجّل إنه الشخص بعتلنا رسالة هلق (بتفتح نافذة 24 ساعة للرد الحر) */
export function markInbound(shopId, phone) {
  const p = normPhone(phone);
  run("INSERT OR IGNORE INTO contacts (shop_id, phone, role) VALUES (?,?, 'customer')", shopId, p);
  run("UPDATE contacts SET last_inbound_at = datetime('now') WHERE shop_id = ? AND phone = ?", shopId, p);
}

/** هل آخر رسالة من الشخص قبل أقل من 24 ساعة؟ */
export function inServiceWindow(shopId, phone) {
  const c = one("SELECT last_inbound_at FROM contacts WHERE shop_id = ? AND phone = ?", shopId, normPhone(phone));
  if (!c || !c.last_inbound_at) return false;
  return Date.now() - Date.parse(c.last_inbound_at + "Z") < 24 * 3_600_000 - 60_000;
}

function templateFor(shop) {
  return {
    name: shop.wa_template_name || config.waTemplateName,
    lang: shop.wa_template_lang || config.waTemplateLang || "ar",
  };
}

/** متغيرات القالب ما بتقبل أسطر جديدة ولا مسافات كثيرة، والحد تقريباً 1000 حرف */
export function templateParam(text) {
  const flat = String(text).replace(/\s*\n+\s*/g, " | ").replace(/\s{4,}/g, "   ").trim();
  return flat.length > 1000 ? flat.slice(0, 997) + "..." : flat;
}

async function sendWhatsAppTemplate(shop, to, text) {
  const t = templateFor(shop);
  const url = `https://graph.facebook.com/${config.waApiVersion}/${shop.wa_phone_number_id}/messages`;
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${shop.wa_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp", to, type: "template",
      template: {
        name: t.name, language: { code: t.lang },
        components: [{ type: "body", parameters: [{ type: "text", text: templateParam(text) }] }],
      },
    }),
  });
  if (!res.ok) throw new Error(`WhatsApp template ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

/** تيليغرام مباشرة (لرد البوت على صاحب المحل لما يحكي من تيليغرام) */
export async function sendTelegramText(chatId, text) {
  if (!config.telegramBotToken) throw new Error("TELEGRAM_BOT_TOKEN مش معرّف");
  for (let i = 0; i < text.length; i += 4000) await sendTelegram(chatId, text.slice(i, i + 4000));
}

/** إشعار لصاحب المحل: واتساب + تيليغرام (إذا مفعّل) */
export async function notifyOwner(shop, text) {
  await sendText(shop, shop.owner_phone, text, { role: "owner" });
  if (shop.telegram_chat_id && config.telegramBotToken) {
    try { await sendTelegramText(shop.telegram_chat_id, text); } catch (e) { console.error(e.message); }
  }
}

/** Webhook لمشروعك: كل حدث مهم بينبعت JSON (fire-and-forget) */
export function emitEvent(shop, type, data) {
  if (!shop.webhook_url) return;
  const body = JSON.stringify({ type, shop_id: shop.id, at: new Date().toISOString(), data });
  const sig = crypto.createHmac("sha256", shop.api_key).update(body).digest("hex");
  fetch(shop.webhook_url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Signature": sig },
    body,
  }).catch((e) => console.error("webhook:", e.message));
}
