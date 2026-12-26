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
const { run } = await import("../src/db.js");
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

test("حساب الزبون منفصل عن المالك، والإيقاف يلغي الجلسة", async () => {
  await api("PATCH", "/shop", { catalog_enabled: 1 });
  const prefix = "/public/customer/";
  const body = { name: "متسوق", email: "customer@example.test", password: "test-password-123" };
  const request = (action, values, headers = {}) => fetch(base + prefix + action + "/" + shop.id, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: new URL(base).origin, ...headers },
    body: JSON.stringify(values),
  });
  const rejected = await request("register", body, { Origin: "https://other.example" });
  assert.equal(rejected.status, 403);
  const created = await request("register", body);
  assert.equal(created.status, 200);
  const cookie = created.headers.get("set-cookie").split(";")[0];
  const status = async () => (await fetch(base + prefix + "status/" + shop.id, { headers: { cookie } })).json();
  assert.equal((await status()).account.email, body.email);
  assert.equal((await fetch(base + "/store-accounts", { headers: { cookie } })).status, 401);
  const [account] = await api("GET", "/store-accounts");
  assert.equal(account.email, body.email);
  assert.equal(account.password, undefined);
  await api("POST", "/store-accounts/" + account.id, { active: false });
  assert.equal((await status()).account, null);
  assert.equal((await request("login", body)).status, 401);
  await api("POST", "/store-accounts/" + account.id, { active: true });
  assert.equal((await request("login", body)).status, 200);
  const stats = await api("GET", "/store-analytics");
  assert.equal(stats.days.length, 30);
  const banner = await api("POST", "/store-banner", { products: [], seconds: 8 });
  assert.equal(banner.seconds, 8);
  await api("PATCH", "/shop", { meta_pixel_id: "123456789012345", tiktok_pixel_id: "CTESTPIXEL1234" });
  const badPixel = await fetch(base + "/shop", {
    method: "PATCH", headers: H, body: JSON.stringify({ meta_pixel_id: "<script>alert(1)</script>" }),
  });
  assert.equal(badPixel.status, 400);
  const catalog = await (await fetch(base + "/public/catalog/" + shop.id)).json();
  assert.equal(catalog.shop.banner.seconds, 8);
  assert.equal(catalog.shop.meta_pixel_id, "123456789012345");
  assert.equal(catalog.shop.tiktok_pixel_id, "CTESTPIXEL1234");
  await api("PATCH", "/shop", { catalog_enabled: 0, meta_pixel_id: "", tiktok_pixel_id: "" });
});

test("تتبع الطلب العام يطلب رقم الطلب والجوال ويعرض المرحلة الحالية فقط", async () => {
  const s = createShop({ name: "متجر التتبع", owner_phone: "970599000099" });
  const sh = { Authorization: `Bearer ${s.api_key}`, "Content-Type": "application/json" };
  const sApi = async (m, u, b) => (await fetch(base + u, { method: m, headers: sh, body: b && JSON.stringify(b) })).json();
  await sApi("PATCH", "/shop", { catalog_enabled: 1 });
  const item = await sApi("POST", "/products", { name: "كيبل فحص", sell_price: 25, cost_price: 10, quantity: 3, online: 1 });
  const placed = await (await fetch(base + "/public/orders/" + s.id, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key: crypto.randomUUID(), name: "نور", phone: "0599222333", address: "نابلس", total: 2500, items: [{ id: "p" + item.id, qty: 1 }] }),
  })).json();
  const trackReq = (body) => fetch(base + `/public/extra/${s.id}/order-status`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  assert.equal((await trackReq({ id: placed.id, phone: "0599000000" })).status, 404);
  const tracked = await (await trackReq({ id: placed.id, phone: "0599 222-333" })).json();
  assert.equal(tracked.id, placed.id);
  assert.equal(tracked.status, "pending");
  assert.equal(tracked.total, 2500);
  assert.equal(tracked.items[0].name, "كيبل فحص");
  await sApi("POST", `/customer-orders/${placed.id}/move`, { status: "shipped" });
  const shipped = await (await trackReq({ id: placed.id, phone: "0599222333" })).json();
  assert.equal(shipped.status, "shipped");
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
  const card = catalog.cards.find(x=>x.id==="p"+product.id);
  assert.deepEqual(card.items,[{id:"p"+product.id,price:3000,image:card.image,available:true,choice:[]}]);
  assert.ok(!JSON.stringify(catalog).match(/private|cost|quantity/));
  const image = base.slice(0,-4)+card.image;
  assert.equal((await fetch(image)).status,200);
  await api("PATCH","/products/"+product.id,{online:0});
  assert.equal((await fetch(image)).status,404);
  assert.ok(!(await (await fetch(url)).json()).cards.some(p=>p.id==="p"+product.id));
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
    // كبسات الحذف بتنبعث من الصفحة بدون محتوى
    const remove=(origin,type="application/json")=>fetch(base+"/pos/supplier-payments/"+run("INSERT INTO supplier_ledger (shop_id,supplier_id,kind,amount,local_date) VALUES (?,?,'adjust',-5,'2026-12-26')",shop.id,supplier).lastInsertRowid,{method:"DELETE",headers:{cookie:headers.cookie,"Content-Type":type,origin}});
    const supplier=Number(run("INSERT INTO suppliers (shop_id,name) VALUES (?,'تاجر الحذف')",shop.id).lastInsertRowid);
    assert.equal((await remove("https://other.test")).status,403);
    assert.equal((await remove(env.PUBLIC_APP_URL,"text/plain")).status,403);
    assert.equal((await remove(env.PUBLIC_APP_URL)).status,200);
    process.env.POS_OWNER_ID="other";
    assert.equal((await fetch(base+"/me",{headers})).status,403);
  }finally{
    for(const k of Object.keys(env)){if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k]}
    auth.close();
  }
});

test("سجل التوريد يفصل العرض عن الشراء ويعزل المحلات",async()=>{
  const a=await api("POST","/suppliers",{name:"تاجر أ"});
  const b=await api("POST","/suppliers",{name:"تاجر ب"});
  const item=await api("POST","/products",{name:"شاحن سيارة",supplier_id:a.id,quantity:2,cost_price:25});
  const path="/products/"+item.id;
  const history=()=>api("GET",path+"/prices");
  assert.equal((await history())[0].kind,"inventory");
  const purchase=(supplier,price,discount=0)=>api("POST","/suppliers/"+supplier+"/purchase",{items:[{product_id:item.id,quantity:3,unit_cost:price}],discount});
  await purchase(a.id,20);
  const account=()=>api("GET","/suppliers/"+b.id);
  assert.ok((await account()).products.some(x=>x.id===item.id));
  await api("POST",path+"/quotes",{supplier_id:b.id,unit_cost:17});
  assert.equal((await account()).debt,0);
  const product=async()=> (await api("GET","/products")).find(x=>x.id===item.id);
  assert.equal((await product()).quantity,5);
  assert.equal((await product()).cost_price,20);
  await purchase(b.id,18,4);
  assert.equal((await account()).debt,50);
  await api("POST","/suppliers/"+b.id+"/payment",{amount:10,discount:2});
  assert.equal((await account()).debt,38);
  await assert.rejects(purchase(b.id,1,10));
  assert.equal((await product()).quantity,8);
  assert.equal((await product()).supplier_id,b.id);
  assert.deepEqual((await history()).map(x=>[x.kind,x.unit_cost]),[["purchase",18],["quote",17],["purchase",20],["inventory",25]]);
  const other=createShop({name:"ثاني",owner_phone:"970599111009"});
  const res=await fetch(base+path+"/prices",{headers:{Authorization:"Bearer "+other.api_key}});
  assert.deepEqual(await res.json(),[]);
});

test("حصتي من الخدمات فقط وتقرير الفترة وإلغاء الخدمة والصيانة دون تكرار",async()=>{
  const branch=createShop({name:"حصتي",owner_phone:"970599111110"});
  const call=async (url,body)=>{
    const r=await fetch(base+url,{method:body?"POST":"GET",headers:{...H,Authorization:"Bearer "+branch.api_key},body:JSON.stringify(body)});
    assert.ok(r.ok,url);return r.json()
  };
  const report=async()=> (await call("/reports/daily")).data;
  const date=(await report()).date;
  const params="?from="+date+"&to="+date;
  for(const [plan,expected] of [["tele_balance",3],["tele_games",7.06],["electricity",0.5],["mada",0.5],["platform_roaming",4.39],["internet",2]]){
    const service=await call("/services",{plan,amount:100});
    assert.equal(service.profit,expected);
    await call("/services/"+service.id+"/reverse",{});
  }
  await call("/services",{amount:100,profit:10});
  const range=await call("/reports/range"+params);
  assert.equal(range[0].services_profit,10);
  assert.equal((await report()).share.third,3.33);
  await call("/expenses",{amount:8,category:"عام"});
  await call("/services",{amount:5,plan:"side"});
  const supplier=await call("/suppliers",{name:"التاجر"});
  await call("/suppliers/"+supplier.id+"/purchase",{items:[{name:"كابل",quantity:1,unit_cost:20}],discount:2});
  await call("/sales",{items:[{name:"قطعة",quantity:1,unit_price:20,unit_cost:7}]});
  const {repair}=await call("/repairs",{customer_phone:"970599123123",device:"X",issue:"شاشة",notify_customer:false});
  const path="/repairs/"+repair.id;
  await call(path+"/quote",{price:100,part_cost:40});
  const r=await fetch(base+path,{method:"PATCH",headers:{...H,Authorization:"Bearer "+branch.api_key},body:JSON.stringify({status:"ready",notify_customer:false})});
  assert.ok(r.ok);
  const share={goods:13,services:10,side:5,discounts:2,repairs:60,total:90,third:30};
  assert.deepEqual((await report()).share,share);
  await call(path+"/deliver",{paid:100});
  assert.deepEqual(await call("/reports/share"+params),share);
});

test("قطعة صيانة من مورد مكتوب بالاسم، وتبديل منتج عن طريق الواجهة", async () => {
  const repair = await api("POST", "/pos/repairs", { device: "سامسونج", issue: "شاشة", customer_name: "زبون" });
  const now = await api("POST", `/pos/repairs/${repair.id}/parts`, { name: "شاشة", unit_price: 100, unit_cost: 60, supplier: "مورد القطع" });
  assert.equal(now.parts.length, 1);
  assert.ok((await api("GET", "/pos/suppliers")).some((s) => s.name === "مورد القطع"));
  const mine = await api("POST", "/products", { name: "كيبل قديم", cost_price: 5, sell_price: 20, quantity: 3 });
  const into = await api("POST", "/products", { name: "كيبل جديد", cost_price: 5, sell_price: 20, quantity: 1 });
  assert.equal((await api("GET", `/pos/lookalikes?q=${encodeURIComponent("كيبل")}&except=${mine.id}`))[0].id, into.id);
  assert.equal((await api("POST", `/pos/products/${mine.id}/join`, { into: into.id })).quantity, 4);
});
