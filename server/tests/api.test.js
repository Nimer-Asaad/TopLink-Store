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

test("المتجر والصور يلتزموا بالنشر وعزل المحلات", async () => {
  const url = base + "/public/catalog/" + shop.id;
  const other = createShop({name:"محل آخر", owner_phone:"970599000002"});
  const extra = { ...H, Authorization:"Bearer "+other.api_key };
  assert.equal((await fetch(url)).status,404);
  const product = await api("POST","/products",{name:"منتج المتجر",brand:"Test",notes:"private",cost_price:15,sell_price:30,quantity:1,image_url:"data:image/jpeg;base64,/9j/2Q=="});
  assert.equal((await fetch(base.slice(0,-4)+product.image_url,{headers:extra})).status,404);
  assert.equal((await fetch(base.slice(0,-4)+product.image_url,{headers:H})).status,200);
  await api("PATCH","/shop",{catalog_enabled:1});
  const catalog = await (await fetch(url)).json();
  assert.equal(catalog.shop.owner_phone,undefined);
  const item = catalog.items.find(x=>x.id===product.id);
  assert.equal(item.sell_price,30);
  assert.equal(item.notes,undefined);
  assert.equal(item.cost_price,undefined);
  assert.equal(item.quantity,undefined);
  const image = base.slice(0,-4)+item.image_url;
  assert.equal((await fetch(image)).status,200);
  await api("PATCH","/products/"+product.id,{online:0});
  assert.equal((await fetch(image)).status,404);
  assert.ok(!(await (await fetch(url)).json()).items.some(p=>p.id===product.id));
  await api("PATCH","/shop",{catalog_enabled:0});
  assert.equal((await fetch(url)).status,404);
});

test("متابعة خاصة وصور داخلية وضمان من التسليم",async()=>{
  const payload={customer_phone:"970599000061",device:"Galaxy",issue:"x",serial:"ABC",imei:"123",condition_notes:"خدوش",notify_customer:false,
    due_at:"2020-01-01T00:00:00Z",warranty_days:30,photos:["data:image/jpeg;base64,/9j/2Q=="]};
  await assert.rejects(api("POST","/repairs",{...payload,warranty_days:-1}));
  const {repair:r}=await api("POST","/repairs",payload);
  assert.match(r.tracking_token,/^[a-f0-9]{48}$/);
  const path="/repairs/"+r.id;
  assert.deepEqual((await api("GET",path)).repair.photos,payload.photos);
  assert.ok((await api("GET","/dashboard")).overdue>0);
  const url=base+"/public/track/"+r.tracking_token;
  assert.equal((await fetch(url+"x")).status,404);
  const view=await (await fetch(url)).json();
  for(const key of ["photos","customer_phone","imei","condition_notes","serial","notes","part_cost","tracking_token"])assert.equal(view[key],undefined);
  assert.equal(view.expires,null);
  await assert.rejects(api("PATCH",path,{expected_status:"ready",status:"checking"}));
  await api("POST",path+"/quote",{price:250});
  await api("PATCH",path,{status:"ready",notify_customer:false});
  await api("POST",path+"/deliver",{paid:250});
  const final=await (await fetch(url)).json();
  assert.equal(final.price,250);
  assert.equal(final.history.length,4);
  assert.equal(Date.parse(final.expires+"Z")-Date.parse(final.history.at(-1).stamp+"Z"),30*86400000);
  await assert.rejects(api("POST",path+"/deliver",{paid:250}));
});

test("جلسة الموقع مرتبطة بصاحب المحل وتتحقق من مصدر التعديلات",async()=>{
  const {createServer}=await import("node:http");
  const auth=createServer((req,res)=>{
    if(req.headers.cookie!=="pos_session=sample")return res.writeHead(401).end();
    res.setHeader("Set-Cookie","pos_session=sample; Path=/api; HttpOnly; SameSite=Strict");
    res.end(JSON.stringify({id:"owner"}));
  });
  auth.listen(0,"127.0.0.1");
  await new Promise(resolve=>auth.once("listening",resolve));
  const env={POS_SESSION_URL:"http://127.0.0.1:"+auth.address().port+"/api/me",POS_OWNER_ID:"owner",POS_SHOP_ID:String(shop.id),PUBLIC_APP_URL:"https://example.test"};
  const old={...process.env};
  Object.assign(process.env,env);
  try{
    const headers={cookie:"pos_session=sample","Content-Type":"application/json"};
    assert.equal((await fetch(base+"/me",{headers:H})).status,401);
    const me=await fetch(base+"/me",{headers});
    assert.equal((await me.json()).shop.id,shop.id);
    assert.match(me.headers.get("set-cookie"),/Secure/);
    assert.equal((await fetch(base+"/dashboard",{headers})).status,200);
    const update=origin=>fetch(base+"/shop",{method:"PATCH",headers:{...headers,origin},body:"{}"});
    assert.equal((await update("https://other.test")).status,403);
    assert.equal((await update(env.PUBLIC_APP_URL)).status,200);
    process.env.POS_OWNER_ID="other";
    assert.equal((await fetch(base+"/me",{headers})).status,403);
  }finally{
    for(const k of Object.keys(env)){if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k]}
    auth.close();
  }
});
