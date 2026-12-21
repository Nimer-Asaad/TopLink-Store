// اختبارات بدون إنترنت وبدون مفتاح Claude: قاعدة بيانات مؤقتة + عميل Claude وهمي.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shopbot-"));
process.env.DB_PATH = path.join(dir, "test.db");
process.env.SIMULATE = "true";
process.env.TELEGRAM_BOT_TOKEN = "";

const { all, one, run } = await import("../src/db.js");
const { createShop, getShop } = await import("../src/business/shops.js");
const { addProduct } = await import("../src/business/inventory.js");
const { addSupplier } = await import("../src/business/suppliers.js");
const { executeTool, toolsFor } = await import("../src/agent/tools.js");
const { handleIncoming, setClient } = await import("../src/agent/brain.js");
const { tick } = await import("../src/scheduler.js");
const { markInbound, inServiceWindow, templateParam, loadMessages, getActiveConversation, appendMessage } = await import("../src/messaging.js");
const { processWebhook, validSignature } = await import("../src/channels/whatsapp.js");
const { localWeekday } = await import("../src/util.js");

const OWNER = "970599000001";
const CUSTOMER = "970599333444";
const shop = createShop({ name: "محل اختبار", owner_phone: OWNER, wa_phone_number_id: "PNID1" });
const sup = addSupplier(shop.id, { name: "تاجر", phone: "970599555666", visit_days: localWeekday(shop.timezone) });
const charger = addProduct(shop.id, { name: "شاحن سريع", cost_price: 20, sell_price: 40, quantity: 3, min_quantity: 2, supplier_id: sup.id });
const noPrice = addProduct(shop.id, { name: "شاشة A51", cost_price: 100, sell_price: 0, quantity: 1 });

const ctx = (role, phone) => {
  const supplier = role === "supplier" ? sup : undefined;
  return { shop: getShop(shop.id), phone, role, contact: { name: null }, supplier };
};
const outboxTo = (phone) => all("SELECT * FROM outbox WHERE shop_id = ? AND to_phone = ? ORDER BY id", shop.id, phone);
const call = async (role, phone, name, input) => {
  const r = await executeTool(ctx(role, phone), name, input);
  return { ...r, data: r.error ? null : JSON.parse(r.content) };
};

test("الأدوات مفصولة حسب الدور", () => {
  const cust = toolsFor("customer").map((t) => t.name);
  assert.ok(cust.includes("search_products") && cust.includes("book_repair"));
  assert.ok(!cust.includes("record_sale") && !cust.includes("daily_report"));
  const ownerNames = toolsFor("owner").map((t) => t.name);
  assert.ok(ownerNames.includes("record_sale") && !ownerNames.includes("answer_price_question"));
});

test("زبون ما بيقدر يستعمل أداة صاحب المحل حتى لو طلبها", async () => {
  const r = await call("customer", CUSTOMER, "record_sale", { items: [{ product_id: charger.id }] });
  assert.equal(r.error, true);
});

test("الزبون ما بيشوف التكلفة، والسعر الفاضي بيطلع null", async () => {
  const r = await call("customer", CUSTOMER, "search_products", { query: "" });
  const p = r.data.products.find((x) => x.id === noPrice.id);
  assert.equal(p.price, null);
  assert.ok(!("cost_price" in p));
});

test("بيعة من موظف: إشعار لصاحب المحل فيه الربح + تنبيه نقص مرة وحدة", async () => {
  const before = outboxTo(OWNER).length;
  const r = await call("owner", "970599777888", "record_sale", { items: [{ product_id: charger.id, quantity: 1 }] });
  assert.equal(r.data.profit, 20);
  const msgs = outboxTo(OWNER).slice(before);
  assert.ok(msgs.some((m) => m.text.includes("بيعة جديدة") && m.text.includes("20")));
  assert.ok(msgs.some((m) => m.text.includes("قرّبت تخلص")));
  // بيعة ثانية بنفس اليوم: ما في تنبيه نقص مكرر
  const b2 = outboxTo(OWNER).length;
  await call("owner", "970599777888", "record_sale", { items: [{ product_id: charger.id, quantity: 1 }] });
  assert.ok(!outboxTo(OWNER).slice(b2).some((m) => m.text.includes("قرّبت تخلص")));
});

test("بيعة من صاحب المحل نفسه: ما في إشعار مكرر", async () => {
  const before = outboxTo(OWNER).length;
  await call("owner", OWNER, "record_sale", { items: [{ name: "خدمة", unit_price: 10 }] });
  assert.equal(outboxTo(OWNER).length, before);
});

test("دورة تصليح كاملة: فتح → سؤال التاجر → جواب → تسعير → طلبية → وصول → جاهز → تسليم", async () => {
  const c = await call("owner", OWNER, "create_repair", { customer_phone: CUSTOMER, customer_name: "سامي", device: "ايفون 11", issue: "بطارية" });
  const id = c.data.repair.id;
  assert.ok(outboxTo(CUSTOMER).at(-1).text.includes("التصليح"), "الزبون بيوصله إنه الجهاز تحت التصليح");

  const ask = await call("owner", OWNER, "ask_suppliers_price", { part_name: "بطارية ايفون 11", repair_id: id });
  const inqId = ask.data.asked[0].inquiry_id;
  assert.ok(outboxTo(sup.phone).at(-1).text.includes("بطارية ايفون 11"));

  const ans = await call("supplier", sup.phone, "answer_price_question", { inquiry_id: inqId, available: true, price: 70, eta: "بكرا" });
  assert.equal(ans.error, false);
  assert.ok(outboxTo(OWNER).at(-1).text.includes("70"), "جواب التاجر بيوصل لصاحب المحل");

  await call("owner", OWNER, "quote_customer", { repair_id: id, price: 150, inquiry_id: inqId });
  assert.ok(outboxTo(CUSTOMER).at(-1).text.includes("150"));

  const acc = await call("customer", CUSTOMER, "respond_to_quote", { repair_id: id, accept: true });
  assert.equal(acc.data.repair.status, "approved");

  const ord = await call("owner", OWNER, "order_from_supplier", { supplier_id: sup.id, item_name: "بطارية ايفون 11", unit_cost: 70, eta: "بكرا", repair_id: id });
  assert.ok(ord.data.customer_notified);

  const arr = await call("owner", OWNER, "mark_order_arrived", { order_id: ord.data.order.id });
  assert.equal(arr.data.debt.charged, 70);
  assert.ok(outboxTo(CUSTOMER).at(-1).text.includes("وصلت"));

  await call("owner", OWNER, "update_repair", { repair_id: id, status: "ready" });
  assert.ok(outboxTo(CUSTOMER).at(-1).text.includes("جاهز"));

  const d = await call("owner", OWNER, "deliver_repair", { repair_id: id });
  assert.equal(d.data.profit, 80);
});

test("المجدول: تذكير التاجر وتقرير آخر اليوم مرة وحدة باليوم", async () => {
  run("UPDATE shops SET morning_time = '00:00', report_time = '23:59' WHERE id = ?", shop.id);
  const first = await tick();
  assert.ok(first.some((j) => j.job === "morning" && j.shop === shop.id));
  assert.ok(outboxTo(OWNER).some((m) => m.text.includes("جاي عليك اليوم") && m.text.includes("💳")));
  const again = await tick();
  assert.ok(!again.some((j) => j.shop === shop.id && j.job === "morning"));
  run("UPDATE shops SET morning_time = '00:00', report_time = '00:00' WHERE id = ?", shop.id);
  const rep = await tick();
  assert.ok(rep.some((j) => j.job === "daily_report"));
  assert.ok(outboxTo(OWNER).at(-1).text.includes("رأس المال"));
});

test("نافذة الـ 24 ساعة ومتغيّر القالب", () => {
  assert.equal(inServiceWindow(shop.id, "970500000099"), false);
  markInbound(shop.id, "970500000099");
  assert.equal(inServiceWindow(shop.id, "970500000099"), true);
  run("UPDATE contacts SET last_inbound_at = datetime('now','-25 hours') WHERE phone = ?", "970500000099");
  assert.equal(inServiceWindow(shop.id, "970500000099"), false);
  assert.ok(!templateParam("سطر\nسطر ثاني").includes("\n"));
});

test("توقيع webhook ميتا", () => {
  const body = Buffer.from('{"a":1}');
  const sig = "sha256=" + crypto.createHmac("sha256", "s3cret").update(body).digest("hex");
  assert.equal(validSignature(body, sig, "s3cret"), true);
  assert.equal(validSignature(body, "sha256=00", "s3cret"), false);
});

test("عقل البوت: يستدعي أداة ثم يرد، والمحادثة محفوظة", async () => {
  const calls = [];
  setClient({ messages: { create: async (req) => {
    calls.push(req);
    if (calls.length === 1) {
      return { stop_reason: "tool_use", content: [
        { type: "text", text: "بشوف" },
        { type: "tool_use", id: "tu_1", name: "search_products", input: { query: "شاحن" } },
      ] };
    }
    return { stop_reason: "end_turn", content: [{ type: "text", text: "الشاحن السريع بـ 40 شيكل" }] };
  } } });
  const r = await handleIncoming(getShop(shop.id), "970599000222", "قديش الشاحن؟", { channel: "simulator" });
  assert.equal(r.role, "customer");
  assert.equal(r.reply, "الشاحن السريع بـ 40 شيكل");
  assert.equal(calls.length, 2);
  // الطلب الثاني فيه نتيجة الأداة، والـ system عليه cache_control
  const second = calls[1];
  assert.ok(second.system[0].cache_control);
  const tr = second.messages.at(-1).content[0];
  assert.equal(tr.type, "tool_result");
  assert.ok(tr.content.includes("شاحن سريع"));
  assert.ok(!tr.content.includes("cost_price"));
  // أدوات الزبون بس
  assert.ok(!second.tools.some((t) => t.name === "record_sale"));
});

test("الذاكرة بتصلّح tool_use بدون نتيجة (لو السيرفر وقع بالنص)", () => {
  const conv = getActiveConversation(shop.id, "970511111111", "customer");
  appendMessage(conv.id, "user", [{ type: "text", text: "hi" }]);
  appendMessage(conv.id, "assistant", [{ type: "tool_use", id: "x1", name: "my_repairs", input: {} }]);
  const msgs = loadMessages(conv.id);
  assert.equal(msgs.at(-1).role, "user");
  assert.equal(msgs.at(-1).content[0].tool_use_id, "x1");
});

test("webhook واتساب: رسالة مكررة بتنعالج مرة وحدة", async () => {
  let n = 0;
  setClient({ messages: { create: async () => { n++; return { stop_reason: "end_turn", content: [{ type: "text", text: "أهلين" }] }; } } });
  const body = { entry: [{ changes: [{ value: { metadata: { phone_number_id: "PNID1" },
    messages: [{ id: "wamid.1", from: "970522222222", type: "text", text: { body: "مرحبا" } }] } }] }] };
  await processWebhook(body);
  await processWebhook(body);
  assert.equal(n, 1);
  assert.ok(one("SELECT * FROM outbox WHERE to_phone = ? AND text = 'أهلين'", "970522222222"));
});
