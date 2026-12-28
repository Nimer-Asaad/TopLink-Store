// صور العرض: المشاهد حسب نوع المنتج، ربط Cloudflare، والقرار من الواتساب
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gallery-"));
process.env.DB_PATH = path.join(dir, "shop.db");
process.env.SIMULATE = "true";

const { all, one, run } = await import("../src/db.js");
const { createShop } = await import("../src/business/shops.js");
const { addKinds, addProduct, getProduct } = await import("../src/business/inventory.js");
const g = await import("../src/gallery.js");
const { scenesFor, promptFor } = await import("../src/gallery-scenes.js");
const { connectGallery, disconnectGallery, galleryStatus, DAILY } = await import("../src/gallery-account.js");
const { galleryTick } = await import("../src/gallery-worker.js");

const picture = fs.readFileSync(new URL("../src/studio.png", import.meta.url));
const labels = (name, category) => scenesFor({ name, category }).scenes.map(([label]) => label);
const ACCOUNT = "a".repeat(32), TOKEN = "t".repeat(40);
let clock = Date.now(), n = 0;
const tick = (answer) => galleryTick(answer, (clock += 3_700_000));
const good = async () => Response.json({ result: { image: picture.toString("base64") } });
const newShop = () => createShop({ name: "محل", owner_phone: "97059800010" + ++n }).id;
function newProduct(shop, name) {
  const { id } = addProduct(shop, { name, sell_price: 20 }), key = "photo" + id, base = "/api/product-photo/" + key;
  run("INSERT INTO product_images VALUES(?,?,?)", key, shop, picture);
  run("UPDATE products SET image_url=? WHERE id=?", base, id);
  g.notifyPhoto(shop, base, "web");
  return { id, base, code: "TL" + one("SELECT number FROM tl_codes WHERE product_id=?", id).number };
}
function choose(shop,p,count=3){
  g.collect(shop);
  const offer=one("SELECT id FROM gallery_jobs WHERE shop=? AND product=?",shop,p.id).id;
  g.received(shop,{token:offer});
  return g.requestGallery(shop,{offer,count}).message;
}
function preview(shop){
  let item=g.nextPreview(shop).item;
  while(item?.type==="status"){g.received(shop,item);item=g.nextPreview(shop).item}
  return item;
}
const drafts = (shop) => all("SELECT label, state FROM photo_reviews WHERE shop=? AND kind='draft' AND state<>'old' ORDER BY rowid", shop).map((r) => r.label + ":" + r.state);

test("المشاهد حسب نوع المنتج، زي ما طلبها صاحب المحل", () => {
  assert.deepEqual(labels("باور بانك PZX 10000mAh"), ["لحاله", "مركّب على الجهاز", "أثناء الاستخدام"]);
  for (const name of ["كفر ايفون 13", "جفرات سامسونج A15", "كفر سماعة ايربودز", "iPhone 15 Pro case"]) assert.deepEqual(labels(name), ["لحاله", "مركّب على الجهاز", "بإيد شخص"], name);
  for (const name of ["كيبل شاحن تايب سي", "كابل Warrior", "USB-C cable 60W"]) assert.deepEqual(labels(name), ["مفتوح", "تفاصيل الأطراف", "موصول بالجهاز"], name);
  for (const name of ["سماعة بلوتوث S6", "ايربودز برو", "TWS earbuds"]) assert.deepEqual(labels(name), ["خارج العلبة", "داخل علبة الشحن", "بالأذن"], name);
  for (const name of ["حماية شاشة برايفسي", "لزقة شاشة ايفون 14", "حماية كاميرا 17 برو ماكس"]) assert.deepEqual(labels(name), ["لحالها", "أثناء التركيب", "بعد التركيب"], name);
  assert.deepEqual(labels("ماوس لاسلكي"), ["لحاله", "على المكتب", "أثناء الاستخدام"]);
  assert.match(scenesFor({ name: "حماية كاميرا" }).what, /lens/);
  assert.equal(scenesFor({ name: "شاحن سامسونج 25W" }).what, "charger");
  // قطع الصيانة: القطعة لحالها بس
  assert.equal(labels("شاشة ايفون 11").length, 2);
  // الاسم أولى من القسم، والقسم بينفع لما الاسم ما بيحكي
  assert.equal(scenesFor({ name: "S01T", category: "كوابل كيبل" }).what, "charging cable");
  assert.equal(scenesFor({ name: "ماوس", category: "كفرات" }).what, "computer mouse");
  assert.equal(scenesFor({ name: "إشي غريب" }).what, "product");
  assert.match(promptFor(scenesFor({ name: "ماوس" }), "X-SCENE"), /actual computer mouse.*X-SCENE/);
});

test("ربط Cloudflare: بيتأكد من المفتاح، بيحفظه بملف خاص، وما بيطلع للواجهة", async () => {
  const shop = newShop();
  await assert.rejects(connectGallery(shop, { account: "x", token: TOKEN }), /Account ID/);
  await assert.rejects(connectGallery(shop, { account: ACCOUNT, token: TOKEN }, async () => new Response("", { status: 403 })), /رفض المفتاح/);
  assert.equal(galleryStatus(shop).linked, false);
  await connectGallery(shop, { account: ACCOUNT, token: ` ${TOKEN} ` }, async (url, o) => {
    assert.match(url, new RegExp(ACCOUNT + "/ai/models/search"));
    assert.equal(o.headers.Authorization, "Bearer " + TOKEN);
    return Response.json({});
  });
  assert.equal(galleryStatus(shop).linked, true);
  assert.ok(!JSON.stringify(galleryStatus(shop)).includes(TOKEN));
  assert.equal(fs.statSync(path.join(dir, ".workers-ai-" + shop)).mode & 0o777, 0o600);
  disconnectGallery(shop);
  assert.equal(galleryStatus(shop).linked, false);
});

test("من الصورة للمعرض: كل صورة لحالها، الرئيسية ما بتتغيّر، واللي انتخطى بينطلب بداله", async () => {
  const shop = newShop(), p = newProduct(shop, "كفر ايفون 13");
  assert.match(g.requestGallery(shop, p).message, /Cloudflare/);
  await tick(() => assert.fail("مش مربوط"));
  await connectGallery(shop, { account: ACCOUNT, token: TOKEN }, async () => Response.json({}));

  const upload = g.nextPreview(shop).item;
  assert.equal(upload.draft, false);
  g.received(shop, upload);
  await tick(()=>assert.fail("pending choice"));
  const offer=g.nextPreview(shop).item;
  assert.equal(offer.type,"offer");
  assert.equal(offer.count,3);
  assert.equal(offer.preview,picture.toString("base64"));
  assert.match(choose(shop,p,0),/ما رح/);
  await tick(()=>assert.fail("no generation requested"));
  g.requestGallery(shop,p);
  assert.match(choose(shop,p),/بالدور/);
  assert.match(g.requestGallery(shop,{offer:offer.token,count:1}).message,/قديم/);
  const prompts = [];
  for (let i = 0; i < 3; i++) await tick(async (_url, o) => { assert.ok(o.body.get("input_image_0").size); prompts.push(o.body.get("prompt")); return good(); });
  await tick(() => assert.fail("خلصوا الثلاث"));
  assert.match(prompts[2], /hand holding/);
  assert.deepEqual(drafts(shop), ["لحاله:waiting", "مركّب على الجهاز:waiting", "بإيد شخص:waiting"]);

  assert.match(g.nextPreview(shop).item.text,/بلّشت/);
  const first = preview(shop);
  assert.equal(first.draft, true);
  assert.match(first.text, /لحاله/);
  assert.ok(!getProduct(shop, p.id).photos);
  g.decide(shop, { token: first.token, accept: true });
  assert.match(g.decide(shop, { token: first.token, accept: true }).message, /قديمة/);
  g.decide(shop, { token: g.nextPreview(shop).item.token, accept: false });
  g.decide(shop, { token: g.nextPreview(shop).item.token, accept: true });
  assert.equal(getProduct(shop, p.id).image_url, p.base);
  assert.equal(JSON.parse(getProduct(shop, p.id).photos).length, 2);

  // صور جديدة: بس بدل اللي تخطّاها
  g.requestGallery(shop,p);
  choose(shop,p,1);
  await tick(good);
  await tick(() => assert.fail("بس وحدة"));
  assert.deepEqual(drafts(shop), ["لحاله:added", "بإيد شخص:added", "مركّب على الجهاز:waiting"]);

  // المنتج تغيّرت صورته: المعاينة القديمة ما بتنضاف
  const last=preview(shop);
  assert.match(last.text,/1\/1/);
  run("UPDATE products SET image_url=NULL WHERE id=?", p.id);
  assert.match(g.decide(shop, { token: last.token, accept: true }).message, /تغيّروا/);
  assert.equal(JSON.parse(getProduct(shop, p.id).photos).length, 2);
  disconnectGallery(shop);
});

test("موديل تحت منتج: النوع من اسم المنتج، والصورة بتنزل بمعرض المنتج", async () => {
  const shop = newShop(), parent = addProduct(shop, { name: "كفر سيليكون", sell_price: 20 });
  addKinds(shop, parent.id, { kinds: [{ name: "17 برو ماكس أزرق" }] });
  const { id } = one("SELECT id FROM products WHERE parent_id=?", parent.id), base = "/api/product-photo/kind";
  run("INSERT INTO product_images VALUES('kind',?,?)", shop, picture);
  run("UPDATE products SET image_url=? WHERE id=?", base, id);
  g.notifyPhoto(shop, base, "bill", id);
  g.received(shop, g.nextPreview(shop).item);
  await connectGallery(shop,{account:ACCOUNT,token:TOKEN},async()=>Response.json({}));
  choose(shop,{id},1);
  const job = one("SELECT * FROM gallery_jobs WHERE shop=?", shop);
  assert.equal(g.scenesOf(job).what, "protective case");
  assert.ok(g.saveDraft(job, 0, picture));
  assert.equal(g.saveDraft(job,1,picture),undefined);
  disconnectGallery(shop);
  g.decide(shop, { token: g.nextPreview(shop).item.token, accept: true });
  assert.equal(JSON.parse(one("SELECT photos FROM products WHERE id=?", parent.id).photos ?? "[]").length, 1);
});

test("الأعطال: صورة ما بتزبط ما بتوقّف غيرها، والمفتاح المرفوض بيبيّن، والسقف اليومي", async () => {
  const shop = newShop(), bad = newProduct(shop, "ماوس"), fine = newProduct(shop, "سماعة");
  await connectGallery(shop, { account: ACCOUNT, token: TOKEN }, async () => Response.json({}));
  choose(shop,bad);choose(shop,fine);
  const state = ({ id }) => one("SELECT state FROM gallery_jobs WHERE product=?", id).state;
  await tick(async () => new Response("", { status: 400 }));
  assert.equal(state(bad), "failed");
  await tick(async () => new Response("", { status: 500 }));
  assert.equal(state(fine), "waiting");
  await tick(async () => new Response("", { status: 403 }));
  assert.match(galleryStatus(shop).problem, /رفض المفتاح/);
  await tick(good);
  assert.equal(galleryStatus(shop).problem, "");
  g.requestGallery(shop,bad);
  assert.match(choose(shop,bad),/بالدور/);
  assert.equal(state(bad), "waiting");
  run("UPDATE gallery_usage SET attempts=?", DAILY);
  await tick(() => assert.fail("خلصت الحصة"));
  disconnectGallery(shop);
});

test("connector photos come from source even when the AI quota is exhausted",async()=>{
  const shop=newShop(),p=newProduct(shop,"AUX Type-c");
  await connectGallery(shop,{account:ACCOUNT,token:TOKEN},async()=>Response.json({}));
  const sharp=(await import("sharp")).default;
  const reference=await sharp(picture).resize(1024,1024).composite([{input:Buffer.from('<svg width="300" height="600"><rect width="300" height="600" fill="#ffcc33"/></svg>'),left:362,top:212}]).jpeg().toBuffer();
  run("UPDATE product_images SET bytes=? WHERE key=?",reference,p.base.slice(19));
  g.received(shop,g.nextPreview(shop).item);
  assert.equal(g.nextPreview(shop).item.count,2);
  choose(shop,p,2);
  const used=galleryStatus(shop).used;
  let calls=0;
  for(let n=0;n<3;n++)await tick(()=>{calls++;throw Error()});
  assert.equal(calls,0);
  assert.equal(galleryStatus(shop).used,used);
  assert.equal(drafts(shop).length,2);
  assert.deepEqual(Buffer.from(one("SELECT bytes FROM product_images WHERE key=?",p.base.slice(19)).bytes),reference);
  disconnectGallery(shop);
});

test("paper repair handles a small finger at a corner, leaves centre and printed black marks",async()=>{
  const {cleanMargins}=await import("../src/margins.js");
  const side=600,data=Buffer.alloc(side*side*4,255);
  const ink=(x,y,r,g,b)=>data.set([r,g,b,255],(y*side+x)*4);
  for(let y=0;y<38;y++)for(let x=530;x<579;x++)ink(x,y,180,121,86);
  for(let y=20;y<49;y++)for(let x=30;x<80;x++)ink(x,y,10,10,10);
  ink(300,300,180,120,80);
  assert.ok(cleanMargins(data,side)>0);
  assert.equal(data[(10*side+560)*4],255);
  assert.equal(data[(21*side+35)*4],10);
  assert.equal(data[(300*side+300)*4],180);
});

test("trim debris above white carton without trimming a flat front",async()=>{
 const {trimShoulders}=await import("../src/margins.js");
 const side=400,data=Buffer.alloc(side*side*4);
 const rect=(x,y,w,h)=>{for(let row=y;row<y+h;row++)data.fill(255,(row*side+x)*4,(row*side+x+w)*4)};
 rect(60,80,280,300);
 const flat=Buffer.from(data);
 trimShoulders(data,side);
 assert.deepEqual(data,flat);
 rect(220,42,31,38);
 trimShoulders(data,side);
 // After recentering, the first opaque row must be flat across the box.
 const first=x=>data.findIndex((v,i)=>i%(4*side)===x*4+3 && v>0) >> 2;
 assert.equal(first(225)-225,first(100)-100);
 assert.equal(data[(100*side+225)*4+3],255);
});
