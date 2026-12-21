// سيناريوهات كاملة للبوت (عميل Claude وهمي بيطلب أدوات زي ما Claude بيعمل) + درج الكاش.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flows-"));
process.env.DB_PATH = path.join(dir, "flows.db");
process.env.SIMULATE = "true";
process.env.TELEGRAM_BOT_TOKEN = "";

const { one, all } = await import("../src/db.js");
const { createShop, getShop } = await import("../src/business/shops.js");
const { addProduct, recordSale, addExpense } = await import("../src/business/inventory.js");
const { addSupplier, recordSupplierPayment } = await import("../src/business/suppliers.js");
const { createRepair } = await import("../src/business/repairs.js");
const { payDebt } = await import("../src/business/customers.js");
const { addService } = await import("../src/business/services.js");
const { openShift, closeShift, cashMovement, currentShift, shiftSummary } = await import("../src/business/cash.js");
const { formatDailyReport } = await import("../src/business/reports.js");
const { runAction } = await import("../src/agent/tools.js");
const { handleIncoming, setClient } = await import("../src/agent/brain.js");
const { tick } = await import("../src/scheduler.js");
const { localWeekday } = await import("../src/util.js");

const OWNER = "970599000010";
const shop = createShop({ name: "المجد (اختبار)", owner_phone: OWNER, morning_time: "00:00", report_time: "23:59" });
const sup = addSupplier(shop.id, { name: "أبو خالد", phone: "970599100101", visit_days: localWeekday(shop.timezone) });
const charger = addProduct(shop.id, { name: "شاحن سامسونج 25W", cost_price: 30, sell_price: 55, quantity: 5, min_quantity: 3, supplier_id: sup.id });
addProduct(shop.id, { name: "كفر A15", cost_price: 5, sell_price: 20, quantity: 1, min_quantity: 4, supplier_id: sup.id });

/** عميل وهمي: كل جولة بترجع الأدوات المطلوبة، وآخر جولة نص. بيحفظ الطلبات للفحص. */
function script(rounds, finalText) {
  const reqs = [];
  setClient({ messages: { create: async (req) => {
    reqs.push(structuredClone(req));
    const i = reqs.length - 1;
    if (i < rounds.length) {
      return { stop_reason: "tool_use", content: rounds[i].map((t, k) => ({ type: "tool_use", id: `tu_${i}_${k}`, name: t[0], input: t[1] })) };
    }
    return { stop_reason: "end_turn", content: [{ type: "text", text: finalText }] };
  } } });
  return reqs;
}
const toolResults = (req) => req.messages.at(-1).content.filter((c) => c.type === "tool_result");

test("صاحب المحل: سؤال مخزون → بيشوف التكلفة والكمية", async () => {
  const reqs = script([[["search_products", { query: "شاحن" }]]], "عندك 5 شواحن");
  const r = await handleIncoming(getShop(shop.id), OWNER, "قديش عندي شواحن سامسونج؟", { channel: "simulator" });
  assert.equal(r.role, "owner");
  assert.equal(r.reply, "عندك 5 شواحن");
  const res = toolResults(reqs[1])[0];
  assert.ok(!res.is_error);
  assert.ok(res.content.includes("cost_price") && res.content.includes("\"quantity\":5"));
  assert.ok(reqs[0].tools.some((t) => t.name === "record_sale") && reqs[0].tools.some((t) => t.name === "cash_drawer"));
});

test("صاحب المحل: بيعة من البوت بتنقص المخزون وبتنحسب بالدرج", async () => {
  openShift(shop.id, { opening_cash: 200 });
  const reqs = script([[["record_sale", { items: [{ product_id: charger.id, quantity: 2 }] }]]], "تمام، انسجلت");
  await handleIncoming(getShop(shop.id), OWNER, "بعت شاحنين سامسونج كاش", { channel: "simulator" });
  const res = JSON.parse(toolResults(reqs[1])[0].content);
  assert.equal(res.total, 110);
  assert.equal(one("SELECT quantity FROM products WHERE id = ?", charger.id).quantity, 3);
  assert.equal(shiftSummary(shop.id, currentShift(shop.id)).expected_cash, 310);
});

test("صاحب المحل: قديش بالدرج؟ (cash_drawer)", async () => {
  const reqs = script([[["cash_drawer", { action: "status" }]]], "بالدرج 310");
  await handleIncoming(getShop(shop.id), OWNER, "قديش لازم يكون بالدرج؟", { channel: "simulator" });
  const res = JSON.parse(toolResults(reqs[1])[0].content);
  assert.equal(res.expected_cash, 310);
  assert.equal(res.in.sales, 110);
});

test("زبون: حالة تصليحه بس، وما بيقدر يسجل بيعة حتى لو النموذج طلبها", async () => {
  createRepair(shop.id, { customer_phone: "970599211001", customer_name: "محمد", device: "آيفون 11", issue: "شاشة", status: "in_repair" });
  createRepair(shop.id, { customer_phone: "970599211002", customer_name: "غيره", device: "A12", issue: "بطارية" });
  const reqs = script([[["my_repairs", {}], ["record_sale", { items: [{ product_id: charger.id, quantity: 1 }] }]]], "جهازك قيد التصليح");
  const r = await handleIncoming(getShop(shop.id), "970599211001", "وين صار جهازي؟", { channel: "simulator" });
  assert.equal(r.role, "customer");
  const [mine, sale] = toolResults(reqs[1]);
  const data = JSON.parse(mine.content);
  assert.equal(data.repairs.length, 1);
  assert.equal(data.repairs[0].device, "آيفون 11");
  assert.ok(sale.is_error);
  assert.equal(one("SELECT quantity FROM products WHERE id = ?", charger.id).quantity, 3);
  assert.ok(!reqs[0].tools.some((t) => t.name === "record_sale" || t.name === "cash_drawer"));
});

test("تذكير التاجر الصبح: فيه البضاعة الناقصة والدين", async () => {
  tick(new Date());
  const msg = all("SELECT text FROM outbox WHERE shop_id = ? AND to_phone = ? ORDER BY id", shop.id, OWNER).map((x) => x.text).join("\n");
  assert.ok(msg.includes("أبو خالد"));
  assert.ok(msg.includes("كفر A15"));
});

test("درج الكاش: كل الحركات، بدون حساب الدفعة المقدمة مرتين، والجرد بالتقرير", async () => {
  // من الوردية المفتوحة: 200 + 110 بيعة البوت
  recordSale(shop.id, { items: [{ name: "لزقة", quantity: 1, unit_price: 15 }], payment_method: "card" }); // مش كاش
  recordSale(shop.id, { items: [{ product_id: charger.id, quantity: 1 }], paid: 20, customer_name: "سامي", customer_phone: "970599333000" }); // +20 و دين 35
  payDebt(shop.id, { customer_phone: "970599333000", amount: 10 }); // +10
  addService(shop.id, { category: "electricity", amount: 100, provider_cost: 98 }); // +100
  recordSupplierPayment(shop.id, sup.id, 50, "دفعة"); // -50
  addExpense(shop.id, { amount: 15, category: "ضيافة" }); // -15
  cashMovement(shop.id, { kind: "out", amount: 40, reason: "سحب" }); // -40
  const rep = createRepair(shop.id, { customer_phone: "970599444000", device: "A51", issue: "شحن", deposit: 30 }); // +30
  runAction({ shop: getShop(shop.id), phone: OWNER, role: "owner", contact: {} }, "update_repair", { repair_id: rep.id, price: 80 });
  await runAction({ shop: getShop(shop.id), phone: OWNER, role: "owner", contact: {} }, "deliver_repair", { repair_id: rep.id }); // +50 (80 - 30 مقدّم)

  const s = shiftSummary(shop.id, currentShift(shop.id));
  assert.equal(s.in.sales, 110 + 20 + 50);
  assert.equal(s.in.repair_deposits, 30);
  assert.equal(s.expected_cash, 200 + 110 + 20 + 10 + 100 - 50 - 15 - 40 + 30 + 50);

  assert.throws(() => openShift(shop.id, {}), /مفتوحة/);
  assert.throws(() => closeShift(shop.id, {}), /عديت/);
  const closed = closeShift(shop.id, { counted_cash: s.expected_cash - 5 });
  assert.equal(closed.difference, -5);
  assert.ok(closed.closed_at);
  assert.equal(currentShift(shop.id), null);
  assert.throws(() => cashMovement(shop.id, { kind: "in", amount: 5 }), /افتح الدرج/);

  const text = formatDailyReport(shop.id);
  assert.ok(text.includes("درج الكاش"));
  assert.ok(text.includes("ناقص 5"));
});
