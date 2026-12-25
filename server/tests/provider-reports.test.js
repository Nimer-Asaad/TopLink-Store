// تقارير تيلي لينك والمنصة وفرح نت (بدون إنترنت): قراءة الإضافة من مواقع وهمية بنفس شكل صفحاتهم، ثم الحفظ والعرض
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "providers-"));
process.env.DB_PATH = path.join(dir, "shop.db");
process.env.SIMULATE = "true";
const { all, run } = await import("../src/db.js");
const { createShop } = await import("../src/business/shops.js");
const { saveProviderReport, setSiteProfit } = await import("../src/business/provider-reports.js");
const { serviceCount, shopReport } = await import("../src/business/shop-report.js");
const { shopDay } = await import("../src/business/shop-day.js");
const { salesByDay } = await import("../src/business/reports.js");
const { addService } = await import("../src/business/services.js");
const { totalCustomerDebt } = await import("../src/business/customers.js");
const { checkout } = await import("../src/business/shop-sales.js");
const { localDate, localTime, round2 } = await import("../src/util.js");
const today = localDate("Asia/Hebron");
const code = fs.readFileSync(new URL("../../extension/readers.js", import.meta.url), "utf8");
const LOGIN = '<form><input type="password"></form>';

/** pages(path, body) -> نص، أو كائن JSON، أو {to, html} للتحويل على صفحة ثانية */
function readers(origin, pages) {
  const asked = [];
  const context = vm.createContext({
    URL, URLSearchParams, AbortSignal, location: { origin },
    fetch: async (url, o = {}) => {
      const u = new URL(url), body = o.body && Object.fromEntries(o.body);
      asked.push(u.pathname + u.search);
      const out = pages(u.pathname, body, u.searchParams);
      const text = typeof out === "string" ? out : out.to ? out.html : JSON.stringify(out);
      return { status: 200, ok: true, redirected: !!out.to, url: out.to ? origin + out.to : url, text: async () => text };
    },
  });
  vm.runInContext(code, context);
  return { asked, ...context.toplinkReaders };
}
const plain = (x) => JSON.parse(JSON.stringify(x));

test("تيلي لينك: الربح هو السعر ناقص التكلفة، والفاشلة والملغية بتنعلّم", async () => {
  const row = (order_id, code, date, price, cost_price) => ({ order_id, code, date, price, cost_price, Service_type: "ooredoo", Service_Name: "حزمة 1 &amp; 2", profits: "0560000001", balance: 100.5, tools: "" });
  let pages = 0; // طلّعنا بنص القراءة: أيام فاضية بدون غلط
  const half = readers("http://213.6.16.41", (p, b) => p.endsWith("records_list.php") && pages++ ? LOGIN : farah(p, b));
  await assert.rejects(half.farahnet("2026-12-24", "2026-12-24"), (e) => e instanceof half.SignedOut);
  const r = readers("https://b1.linkpay.ps", (p) => p === "/home/" ? '<span id="userBalance">1726.58<i></i></span>' : [row(1, 2, "2026-12-1 | 12:04 AM", 15, 14.55), row(2, 5, "2026-12-24 | 09:17 PM", 10, 9.7), row(3, 3, "2026-12-24 | 12:17 PM", 10, 9.7)]);
  const { balance, ops } = plain(await r.telelink("2026-12-01", "2026-12-24"));
  assert.equal(balance, 1726.58);
  assert.deepEqual(ops[0], { ref: "1", at: "2026-12-01 00:04", name: "حزمة 1 & 2", amount: 15, cost: 14.55, profit: 0.45, phone: "0560000001", status: "done", balance_after: 100.5 });
  assert.deepEqual(ops.slice(1).map((o) => [o.at, o.status]), [["2026-12-24 21:17", "failed"], ["2026-12-24 12:17", "cancelled"]]);
  assert.match(r.asked[1], /from=2026-12-01&to=2026-12-24$/);
});

test("فواتير تيلي لينك: رقمها الثابت المخفي، مش رقم السطر", async () => {
  const row = (x) => ({ id: '<span class="none">160389</span>000002', source: "Web", mobile: "0560000002", price: "68", cost_price: "66.98", date: "2026-12-25 | 06:53 PM", balance: "353.68", code: "2", status: "", tools: "", ...x });
  const r = readers("https://b1.linkpay.ps", () => [row(), row({ id: '<span class="none">160375</span>000001', code: "5" })]);
  const ops = plain(await r.telelinkBills("2026-12-25", "2026-12-25"));
  assert.deepEqual(ops[0], { ref: "bill-160389", at: "2026-12-25 18:53", name: "فاتورة أوريدو", phone: "0560000002", amount: 68, cost: 66.98, profit: 1.02, status: "done", balance_after: 353.68 });
  assert.deepEqual([ops[1].ref, ops[1].status], ["bill-160375", "failed"]);
  assert.match(r.asked[0], /action=ReportsBills&type=&from=2026-12-25&to=2026-12-25$/);
  await assert.rejects(readers("https://b1.linkpay.ps", () => [row({ id: "000002" })]).telelinkBills("2026-12-25", "2026-12-25"), /رقم الفاتورة/);
});

test("المنصة: كل يوم لحاله، شحن وحزم، وصفحات ورا بعض", async () => {
  const row = (reference, x) => ({ reference, transDate: "23/12/2026 21:34", totalAmount: "20.0", commissionAmount: "0.6", mobileNumber: "00970590000001", processingStatus: "ناجحة", isReversed: "لا", ...x });
  const days = [];
  const r = readers("https://business.jawwalpay.ps", (p, b) => {
    if (p === "/merchant/getMerchantInfo") return { agentBalance: 61.41 };
    days.push([p.includes("bundle"), b.dateFrom, b.dateTo, b.offset]);
    if (b.dateFrom !== "23/12/2026 00:00") return { recordsTotal: 0, data: [] };
    if (p.includes("bundle")) return { recordsTotal: 1, data: [row("9", { bundleName: "حزمة", isReversed: "نعم", totalAmount: "15.0", commissionAmount: "0.58", mobileNumber: "0590000002" })] };
    return { recordsTotal: 101, data: b.offset === "0" ? Array.from({ length: 100 }, (_, i) => row("a" + i)) : [row("a100", { processingStatus: "فاشلة" })] };
  });
  const { balance, ops } = plain(await r.platform("2026-12-23", "2026-12-24"));
  assert.deepEqual([balance, ops.length], [61.41, 102]);
  assert.deepEqual(ops[0], { ref: "a0", at: "2026-12-23 21:34", name: "شحن رصيد", amount: 20, cost: 19.4, profit: 0.6, phone: "0590000001", balance_after: null, status: "done" });
  assert.deepEqual([ops[100].status, ops[101].status, ops[101].cost], ["failed", "cancelled", 14.42]);
  assert.deepEqual(days, [[false, "23/12/2026 00:00", "23/12/2026 23:59", "0"], [false, "23/12/2026 00:00", "23/12/2026 23:59", "100"], [true, "23/12/2026 00:00", "23/12/2026 23:59", "0"],
    [false, "24/12/2026 00:00", "24/12/2026 23:59", "0"], [true, "24/12/2026 00:00", "24/12/2026 23:59", "0"]]);
});

const farah = (p, b) => {
  if (p.endsWith("records_list.php")) return '<input id="sale_point_id" value="7" type="hidden">';
  if (p.endsWith("fetch_statsics.php")) return { sum_2: "1,630.00 ₪" };
  const cells = ["", "51016", "اسم المحل", "تسديد فاتورة", "80.00 ₪", "مشترك", "1.60 ₪", "غير معتمد", "---", "2026-12-23 17:57:53", ""];
  return `<table><tr><th>مبلغ العائد</th></tr>${b.record_date === "2026-12-23" ? `<tr>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>` : '<tr><td colspan="10">لايوجد سجلات</td></tr>'}</table>`;
};
test("فرح نت: يوم يوم من الجدول", async () => {
  const { balance, ops } = plain(await readers("http://213.6.16.41", farah).farahnet("2026-12-22", "2026-12-24"));
  assert.equal(balance, 1630);
  assert.deepEqual(ops, [{ ref: "51016", at: "2026-12-23 17:57", name: "تسديد فاتورة", amount: 80, cost: 78.4, profit: 1.6, phone: "مشترك", status: "done", balance_after: null }]);
});

test("طلعنا من الحساب غير عن غلط بالموقع", async () => {
  const out = { telelink: "/login/", platform: "/login/auth", farahnet: "/resellers/" };
  for (const [p, to] of Object.entries(out)) {
    const r = readers("https://x.test", () => ({ to, html: LOGIN }));
    await assert.rejects(r[p]("2026-12-24", "2026-12-24"), (e) => e instanceof r.SignedOut, p);
  }
  let pages = 0; // طلّعنا بنص القراءة: أيام فاضية بدون غلط
  const half = readers("http://213.6.16.41", (p, b) => p.endsWith("records_list.php") && pages++ ? LOGIN : farah(p, b));
  await assert.rejects(half.farahnet("2026-12-24", "2026-12-24"), (e) => e instanceof half.SignedOut);
  const r = readers("https://b1.linkpay.ps", (p) => p === "/home/" ? '<span id="userBalance">1</span>' : "Permission Error");
  await assert.rejects(r.telelink("2026-12-24", "2026-12-24"), (e) => !(e instanceof r.SignedOut) && /ما سمح/.test(e.message));
});

const op = (ref, x = {}) => ({ ref, at: `${today} 10:00`, name: "رصيد", amount: 20, cost: 19.4, profit: 0.6, phone: "0590000001", status: "done", balance_after: 50, ...x });
const send = (shop, x = {}) => saveProviderReport(shop, { provider: "telelink", from: today, to: today, balance: 726.58, ops: [op("1"), op("2", { status: "failed" })], ...x });

test("الحفظ: نفس العملية ما بتتكرر، والإلغاء المتأخر بيوصل للأرباح", () => {
  const shop = createShop({ name: "محل", owner_phone: "970599000001" }).id;
  assert.equal(serviceCount(shop, today).balances.find((b) => b.balance === "telelink").site, null);
  send(shop); send(shop);
  const day = () => { const c = serviceCount(shop, today); return { ...c, tele: c.balances.find((b) => b.balance === "telelink") }; };
  assert.deepEqual([day().site_ops.length, day().tele.site.count, day().tele.site.profit, day().tele.site.balance, day().tele.sales], [2, 1, 0.6, 726.58, 20]);
  assert.equal(shopReport(shop, today, today).services.profit, 0.6);
  send(shop, { balance: 746, ops: [op("1", { status: "cancelled" })] });
  assert.deepEqual([day().tele.site.count, day().tele.site.balance, shopReport(shop, today, today).services.profit], [0, 746, 0]);
  saveProviderReport(shop, { provider: "telelink", problem: "signed_out" });
  assert.deepEqual([day().tele.site.problem, day().tele.site.balance], ["signed_out", 746]);
  send(shop);
  assert.equal(day().tele.site.problem, "");
});

test("تقرير فيه إشي غلط ما بيحفظ ولا عملية", () => {
  const shop = createShop({ name: "محل", owner_phone: "970599000002" }).id;
  for (const bad of [{ provider: "x" }, { balance: null }, { ops: [op("1"), op("2", { amount: "20" })] }, { ops: [op("1"), op("2", { at: "2020-01-01 10:00" })] }, { ops: [op("1"), op("2", { status: "ok" })] }, { ops: null }, { from: "2026" }])
    assert.throws(() => send(shop, bad));
  assert.deepEqual(all("SELECT * FROM provider_ops WHERE shop_id = ?", shop), []);
});

test("ربح الخدمات من الموقع: كل عملية مرة وحدة، والدين بيضل", () => {
  const shop = createShop({ name: "محل", owner_phone: "970599000003" }).id;
  const day = (n) => localDate("Asia/Hebron", new Date(Date.now() - n * 86_400_000)), before = day(1);
  const total = (d = today) => { const r = shopReport(shop, d, d), list = shopDay(shop, d); assert.equal(list.profit, r.total); assert.equal(round2(list.rows.filter((x) => !x.reversed && !x.uncounted).reduce((n, x) => n + x.profit, 0)), r.total); return [r.services.count, r.services.amount, r.services.profit, r.total]; };
  checkout(shop, { services: [{ plan: "tele_balance", amount: 50 }], paid: 0, customer_name: "زبون", customer_phone: "0590000009" });
  addService(shop, { plan: "tele_bills", amount: 100 });
  addService(shop, { plan: "platform_balance", amount: 10 });
  addService(shop, { plan: "side", amount: 5 });
  const typed = [3, 160, 3.3, 8.3], debt = totalCustomerDebt(shop);
  assert.deepEqual([total(), debt], [typed, 50]);
  send(shop, { ops: [op("1"), op("2", { status: "failed" })] });
  // عملية الموقع بدل المكتوبة، والفاتورة والمنصة اللي ما انقرأت والجانبي زي ما هني
  assert.deepEqual([total(), total(before)], [[3, 130, 2.4, 7.4], [0, 0, 0, 0]]);
  assert.equal(totalCustomerDebt(shop), debt);
  assert.equal(salesByDay(shop, today, today)[0].services_profit, 7.4);
  const list = serviceCount(shop, today);
  assert.deepEqual(list.services.map((s) => [s.balance, s.counted]).sort(), [["platform", true], ["telelink", false], ["telelink", true], [null, true]].sort());
  assert.equal(list.balances.find((b) => b.balance === "telelink").profit, 2.1);
  const row = shopDay(shop, today).rows.find((x) => x.site);
  assert.equal(localTime("Asia/Hebron", new Date(row.at.replace(" ", "T") + "Z")), "10:00");
  // ربح تيلي لينك المكتوب دخل جانبي بالبرنامج القديم
  const side = (note, old) => run("UPDATE service_transactions SET old_id = ? WHERE id = ?", old, addService(shop, { plan: "side", amount: 40, note }).id);
  side("تيلي لينك", "x1"); side("تلي لينك", "x2");
  assert.deepEqual(total(), [3, 130, 2.4, 7.4]);
  side("صيانة", "x3"); side("تيلي لينك", null);
  assert.equal(total()[3], 87.4);
  // انقرأت الفواتير كمان: المكتوبة بالإيد (1.5) بتوقف، وفاتورة الموقع بتدخل مرة وحدة
  const bill = op("bill-9", { amount: 100, cost: 98.5, profit: 1.5 });
  send(shop, { bills: true, ops: [op("1"), op("2", { status: "failed" }), bill] });
  assert.equal(total()[3], 87.4);
  assert.equal(shopDay(shop, today).rows.filter((x) => !x.uncounted && x.profit === 1.5).length, 1);
  // قراءة بدون فواتير ما بترجّعها للمكتوب، وما بتحكي إنها راحت
  send(shop);
  assert.deepEqual([total()[3], serviceCount(shop, today).balances.find((b) => b.balance === "telelink").site.missing], [87.4, 0]);
  setSiteProfit(shop, "telelink", false);
  assert.deepEqual(total(), [3, 160, 3.3, 168.3]);
  assert.throws(() => setSiteProfit(shop, "platform", true));
});

test("فحص كل قراءة: عملية راحت، يوم ناقص، وخبر قديم من كروم ثاني", () => {
  const shop = createShop({ name: "محل", owner_phone: "970599000004" }).id;
  const site = () => serviceCount(shop, "2026-12-24").balances.find((b) => b.balance === "telelink").site;
  const at = (d) => ({ at: `2026-12-${d} 10:00` }), read = (from, to, ops) => send(shop, { from: `2026-12-${from}`, to: `2026-12-${to}`, ops });
  read(20, 21, [op("1", at(20)), op("2", at(21))]);
  assert.deepEqual([site().read, site().since, site().gaps, site().missing], [false, "2026-12-20", 0, 0]);
  read(21, 24, []);
  assert.deepEqual([site().read, site().gaps, site().missing], [true, 0, 1]);
  read(21, 24, [op("2", { ...at(21), status: "cancelled" })]);
  assert.equal(site().missing, 0);
  read(18, 18, []);
  assert.equal(site().gaps, 1);
  saveProviderReport(shop, { provider: "telelink", problem: "closed" });
  assert.equal(site().problem, "");
  saveProviderReport(shop, { provider: "telelink", problem: "error" });
  assert.equal(site().problem, "error");
  assert.throws(() => read(24, 24, [op("5", at(24)), op("5", at(24))]), /مكررة/);
});
