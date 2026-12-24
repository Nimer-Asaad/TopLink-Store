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
const { all } = await import("../src/db.js");
const { createShop } = await import("../src/business/shops.js");
const { saveProviderReport } = await import("../src/business/provider-reports.js");
const { serviceCount, shopReport } = await import("../src/business/shop-report.js");
const { localDate } = await import("../src/util.js");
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
  const r = readers("https://b1.linkpay.ps", (p) => p === "/home/" ? '<span id="userBalance">1726.58<i></i></span>' : [row(1, 2, "2026-12-1 | 12:04 AM", 15, 14.55), row(2, 5, "2026-12-24 | 09:17 PM", 10, 9.7), row(3, 3, "2026-12-24 | 12:17 PM", 10, 9.7)]);
  const { balance, ops } = plain(await r.telelink("2026-12-01", "2026-12-24"));
  assert.equal(balance, 1726.58);
  assert.deepEqual(ops[0], { ref: "1", at: "2026-12-01 00:04", name: "حزمة 1 & 2", amount: 15, cost: 14.55, profit: 0.45, phone: "0560000001", status: "done", balance_after: 100.5 });
  assert.deepEqual(ops.slice(1).map((o) => [o.at, o.status]), [["2026-12-24 21:17", "failed"], ["2026-12-24 12:17", "cancelled"]]);
  assert.match(r.asked[1], /from=2026-12-01&to=2026-12-24$/);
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
  const r = readers("https://b1.linkpay.ps", (p) => p === "/home/" ? '<span id="userBalance">1</span>' : "Permission Error");
  await assert.rejects(r.telelink("2026-12-24", "2026-12-24"), (e) => !(e instanceof r.SignedOut) && /ما سمح/.test(e.message));
});

const op = (ref, x = {}) => ({ ref, at: `${today} 10:00`, name: "رصيد", amount: 20, cost: 19.4, profit: 0.6, phone: "0590000001", status: "done", balance_after: 50, ...x });
const send = (shop, x = {}) => saveProviderReport(shop, { provider: "telelink", from: today, to: today, balance: 726.58, ops: [op("1"), op("2", { status: "failed" })], ...x });

test("الحفظ: نفس العملية ما بتتكرر، والإلغاء المتأخر بيوصل، وما بيدخل بتقارير المحل", () => {
  const shop = createShop({ name: "محل", owner_phone: "970599000001" }).id;
  assert.equal(serviceCount(shop, today).balances.find((b) => b.balance === "telelink").site, null);
  send(shop); send(shop);
  const day = () => { const c = serviceCount(shop, today); return { ...c, tele: c.balances.find((b) => b.balance === "telelink") }; };
  assert.deepEqual([day().site_ops.length, day().tele.site.count, day().tele.site.profit, day().tele.site.balance, day().tele.sales], [2, 1, 0.6, 726.58, 0]);
  assert.equal(shopReport(shop, today, today).services.profit, 0);
  send(shop, { balance: 746, ops: [op("1", { status: "cancelled" })] });
  assert.deepEqual([day().tele.site.count, day().tele.site.balance], [0, 746]);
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
