// تيليغرام لصاحب المحل: الإشعارات بتوصله هون (TELEGRAM_BOT_TOKEN + telegram_chat_id للمحل)،
// ومع TELEGRAM_POLLING=true بيقدر كمان يحكي مع البوت من تيليغرام (بدون قيود نافذة الـ 24 ساعة تبعت واتساب).
import { config } from "../config.js";
import { one } from "../db.js";
import { sendTelegramText } from "../messaging.js";
import { handleIncoming } from "../agent/brain.js";

let running = false;

async function api(method, body) {
  const res = await fetch(`https://api.telegram.org/bot${config.telegramBotToken}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({}));
  if (!j.ok) throw new Error(`Telegram ${method}: ${j.description || res.status}`);
  return j.result;
}

async function onMessage(msg) {
  const chatId = String(msg.chat.id);
  const text = msg.text;
  if (!text) return;
  const shop = one("SELECT * FROM shops WHERE telegram_chat_id = ?", chatId);
  if (!shop) {
    // مساعدة بالإعداد: بنقله رقم المحادثة تبعه
    await sendTelegramText(chatId, `أهلين 👋 رقم هاي المحادثة: ${chatId}\nحطه بإعدادات المحل (telegram_chat_id) مشان توصلك الإشعارات وتحكي معي من هون.`);
    return;
  }
  // صاحب المحل بيحكي من تيليغرام = نفس محادثته على واتساب (نفس الذاكرة)
  const { reply } = await handleIncoming(shop, shop.owner_phone, text, { channel: "telegram" });
  if (reply) await sendTelegramText(chatId, reply);
}

export async function startTelegramPolling() {
  if (running || !config.telegramBotToken) return;
  running = true;
  console.log("✈️  تيليغرام: البوت بيستقبل رسايل صاحب المحل (polling)");
  let offset = 0;
  while (running) {
    try {
      const updates = await api("getUpdates", { offset, timeout: 25, allowed_updates: ["message"] });
      for (const u of updates) {
        offset = u.update_id + 1;
        if (u.message) onMessage(u.message).catch((e) => console.error("[telegram]", e.message));
      }
    } catch (e) {
      console.error("[telegram]", e.message);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

export function stopTelegramPolling() { running = false; }
