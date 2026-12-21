// اختبار REST API تبع واجهة نقطة البيع (بدون إنترنت).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shopapi-"));
process.env.DB_PATH = path.join(dir, "api.db");
process.env.SIMULATE = "true";
process.env.TELEGRAM_BOT_TOKEN = "";

const { app } = await import("../src/server.js");
const { createShop } = await import("../src/business/shops.js");

const shop = createShop({ name: "محل API", owner_phone: "970599000009" });
let server, base;
before(async () => { server = app.listen(0); await new Promise((r) => server.once("listening", r)); base = `http://127.0.0.1:${server.address().port}/api`; });
after(() => server.close());

const H = { Authorization: `Bearer ${shop.api_key}`, "Content-Type": "application/json" };
const api = async (method, url, body) => {
  const res = await fetch(base + url, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
  const j = await res.json();
  if (!res.ok) throw Object.assign(new Error(j.error), { status: res.status });
  return j;
};

test("بدون مفتاح: 401", async () => {
  const res = await fetch(base + "/me");
  assert.equal(res.status, 401);
});

test("منتج بباركود → بيعة بدين → دفعة → تقرير", async () => {
  const p = await api("POST", "/products", { name: "سماعة", barcode: "6291234", cost_price: 30, sell_price: 60, quantity: 5, min_quantity: 1 });
  const byCode = await api("GET", "/products/barcode/6291234");
  assert.equal(byCode.id, p.id);

  await assert.rejects(api("POST", "/sales", { items: [{ product_id: p.id, quantity: 2 }], paid: 50 }), /لازم اسم أو رقم/);
  const sale = await api("POST", "/sales", { items: [{ product_id: p.id, quantity: 2 }], paid: 50, customer_name: "خالد", customer_phone: "0599 111 333" });
  assert.equal(sale.total, 120);
  assert.equal(sale.profit, 60);

  const debts = await api("GET", "/debts");
  assert.equal(debts[0].remaining, 70);
  const custs = await api("GET", "/customers?debt=1");
  assert.equal(custs[0].debt, 70);

  const pay = await api("POST", "/debts/pay", { customer_phone: "0599111333", amount: 70 });
  assert.equal(pay.applied[0].settled, true);

  await api("POST", "/services", { category: "recharge", provider: "جوال", amount: 50, provider_cost: 47 });
  const rep = await api("GET", "/reports/daily");
  assert.equal(rep.data.services.profit, 3);
  assert.equal(rep.data.total_profit_incl_services, 63);
  assert.ok(rep.text.includes("الخدمات"));

  const mv = await api("GET", `/products/${p.id}/movements`);
  assert.deepEqual(mv.map((m) => m.reason).sort(), ["adjust", "sale"]);
});

test("تصليح من الواجهة بيبعت للزبون، والتسليم مع دفعة مقدمة", async () => {
  const c = await api("POST", "/repairs", { customer_phone: "970599444555", customer_name: "رنا", device: "سامسونج", model: "A52", issue: "شحن", deposit: 50 });
  const id = c.repair.id;
  assert.ok(c.customer_notified);
  await api("POST", `/repairs/${id}/quote`, { price: 200 });
  await api("PATCH", `/repairs/${id}`, { status: "ready" });
  const d = await api("POST", `/repairs/${id}/deliver`, { paid: 150 });
  assert.equal(d.total, 200);
  const debts = await api("GET", "/debts");
  assert.ok(!debts.some((x) => x.source_type === "repair"), "50 مقدّم + 150 = مدفوع كامل");
  const dash = await api("GET", "/dashboard");
  assert.ok(dash.summary.sales_count >= 2);
});

test("إعدادات الفاتورة بتنحفظ، ودرج الكاش من الـ API", async () => {
  const { shop: s } = await api("PATCH", "/shop", { receipt_address: "نابلس", receipt_format: "a4", receipt_footer: "أهلا" });
  assert.equal(s.receipt_address, "نابلس");
  assert.equal(s.receipt_format, "a4");
  assert.equal((await api("GET", "/me")).shop.receipt_footer, "أهلا");

  assert.equal((await api("GET", "/cash")).current, null);
  await api("POST", "/cash/open", { opening_cash: 100 });
  await api("POST", "/sales", { items: [{ name: "لزقة", quantity: 1, unit_price: 15 }] });
  await api("POST", "/cash/move", { kind: "out", amount: 20, reason: "فكة" });
  const cur = (await api("GET", "/cash")).current;
  assert.equal(cur.expected_cash, 95);
  const closed = await api("POST", "/cash/close", { counted_cash: 95 });
  assert.equal(closed.difference, 0);
  const { shifts } = await api("GET", "/cash");
  assert.equal((await api("GET", `/cash/shifts/${shifts[0].id}`)).counted_cash, 95);
  await assert.rejects(api("POST", "/cash/close", { counted_cash: 1 }), /ما في وردية/);
});
