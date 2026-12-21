// عقل البوت: Claude + أدوات. كل رقم تلفون إله محادثة محفوظة بقاعدة البيانات.
import Anthropic from "@anthropic-ai/sdk";
import { config } from "../config.js";
import { identify } from "../business/contacts.js";
import {
  withLock, convKey, markBusy, flushPending, getActiveConversation, appendMessage, loadMessages, markInbound,
} from "../messaging.js";
import { normPhone, nowLabel } from "../util.js";
import { toolsFor, executeTool } from "./tools.js";
import { ownerPrompt, customerPrompt, supplierPrompt } from "./prompts.js";

let client = null;
/** للاختبارات: حط عميل وهمي بدل Anthropic */
export function setClient(c) { client = c; }
function getClient() {
  if (!client) client = new Anthropic();
  return client;
}

const SETTINGS = {
  owner: () => ({ model: config.modelOwner, effort: config.effortOwner }),
  customer: () => ({ model: config.modelCustomer, effort: config.effortCustomer }),
  supplier: () => ({ model: config.modelSupplier, effort: config.effortSupplier }),
};

function systemFor(shop, who) {
  if (who.role === "owner") return ownerPrompt(shop);
  if (who.role === "supplier") return supplierPrompt(shop, who.supplier);
  return customerPrompt(shop);
}

const textOf = (content) => content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();

/**
 * رسالة وصلت من رقم لمحل. بيرجع { reply, role }.
 * channel: whatsapp | simulator | telegram — (تيليغرام ما بيفتح نافذة واتساب)
 */
export async function handleIncoming(shop, phone, text, { channel = "whatsapp" } = {}) {
  const p = normPhone(phone);
  if (channel !== "telegram") markInbound(shop.id, p);
  const who = identify(shop, p);
  const key = convKey(shop.id, p);

  return withLock(key, async () => {
    markBusy(key, true);
    const conv = getActiveConversation(shop.id, p, who.role);
    try {
      const reply = await runAgent(shop, p, who, conv, text);
      return { reply, role: who.role };
    } finally {
      markBusy(key, false);
      flushPending(key, conv.id);
    }
  });
}

async function runAgent(shop, phone, who, conv, text) {
  const { model, effort } = SETTINGS[who.role]();
  const tools = toolsFor(who.role);
  // الـ system ثابت لكل محل/دور؛ الكاش بيغطي الأدوات + التعليمات، والكاش التلقائي بيغطي المحادثة
  const system = [{ type: "text", text: systemFor(shop, who), cache_control: { type: "ephemeral" } }];
  const ctx = { shop, phone, role: who.role, contact: who.contact, supplier: who.supplier };

  appendMessage(conv.id, "user", [{ type: "text", text: `[الوقت: ${nowLabel(shop.timezone)}]\n${text}` }]);

  let finalText = "";
  for (let round = 0; ; round++) {
    const messages = loadMessages(conv.id);
    const lastRound = round >= config.maxToolRounds;
    let res;
    try {
      res = await getClient().messages.create({
        model,
        max_tokens: 16000,
        system,
        tools,
        tool_choice: lastRound ? { type: "none" } : { type: "auto" },
        output_config: { effort },
        cache_control: { type: "ephemeral" },
        messages,
      });
    } catch (e) {
      console.error(`[brain] ${phone}:`, e?.status || "", e?.message);
      const msg = e instanceof Anthropic.AuthenticationError || /api[_ ]?key|authentication/i.test(String(e?.message))
        ? "⚠️ البوت مش مربوط بـ Claude (ANTHROPIC_API_KEY ناقص أو غلط)."
        : "معلش صار خلل عندي هلق 🙏 جرّب كمان شوي.";
      appendMessage(conv.id, "assistant", [{ type: "text", text: msg }]);
      return msg;
    }

    if (res.stop_reason === "refusal") {
      const msg = "معلش ما بقدر أساعد بهاد الطلب.";
      appendMessage(conv.id, "assistant", [{ type: "text", text: msg }]);
      return msg;
    }

    // منخزّن الرد كامل (مع thinking) زي ما هو — لازم يرجع للـ API بدون تعديل
    appendMessage(conv.id, "assistant", res.content);
    const t = textOf(res.content);
    if (t) finalText = t;

    const calls = res.content.filter((b) => b.type === "tool_use");
    if (res.stop_reason !== "tool_use" || !calls.length) break;

    // كل نتائج الأدوات برسالة وحدة
    const results = [];
    for (const c of calls) {
      const r = await executeTool(ctx, c.name, c.input);
      results.push({ type: "tool_result", tool_use_id: c.id, content: r.content, ...(r.error ? { is_error: true } : {}) });
    }
    appendMessage(conv.id, "user", results);
  }

  if (!finalText) {
    finalText = "تمام ✅";
    appendMessage(conv.id, "assistant", [{ type: "text", text: finalText }]);
  }
  return finalText;
}
