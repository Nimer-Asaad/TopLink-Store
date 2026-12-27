// السيرفر: webhook واتساب + المحاكي + المجدول + تيليغرام.
import express from "express";
import compression from "compression";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "./config.js";
import { all, one } from "./db.js";
import { getShop, listShops, publicShop } from "./business/shops.js";
import { whatsappRouter } from "./channels/whatsapp.js";
import {liveGallery} from "./gallery-refresh.js";
import {scheduledSync} from "./commerce.js";
import { videosDir } from "./videos.js";
import { scheduledLogix } from "./logix-sync.js";
import { scheduledOvi } from "./ovi-sync.js";
import { sendNotices } from "./owner-notices.js";
import { apiRouter } from "./api.js";
import {openShop,readCatalog} from "./store.js";
import { previewRoute } from "./preview.js";
import fs from "node:fs";
import { startTelegramPolling } from "./channels/telegram.js";
import { handleIncoming } from "./agent/brain.js";
import { forwardOrders } from "./order-webhook.js";
import { sendStages } from "./order-stages.js";
import { sendPaymentNews } from "./payment-news.js";
import { sendRepairNews } from "./repair-news.js";
import { matchNew, startScheduler, tick } from "./scheduler.js";
import { sendDailySummary, sendMorningBrief } from "./notifications.js";
import { normPhone } from "./util.js";
import { tickFinds } from "./business/finds.js";

const here = path.dirname(fileURLToPath(import.meta.url));
export const app = express();
app.use(compression());

app.get("/sitemap.xml",(req,res)=>{
 const shop=openShop();if(!shop)return res.sendStatus(404);
 const base=(process.env.PUBLIC_APP_URL||"https://"+req.hostname)+"/store/"+shop.id;
 const urls=[base,...readCatalog(shop.id).map(c=>base+"?p="+encodeURIComponent(c.items[0].id))];
 res.type("xml").send('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+urls.map(url=>'<url><loc>'+url.replaceAll("&","&amp;")+'</loc></url>').join("")+"</urlset>");
});
app.get("/health", (_req, res) => res.json({ ok: true, simulate: config.simulate }));
app.use("/webhook/whatsapp", whatsappRouter());
app.use("/api/images", express.static(config.imagesDir, {
  immutable: true, maxAge: "1y", index: false, redirect: false,
  setHeaders: (res) => res.set("X-Content-Type-Options", "nosniff"),
}), (_req, res) => res.sendStatus(404));
const videoFiles = express.static(videosDir, {
  immutable: true, maxAge: "1y", index: false, redirect: false,
  setHeaders: (res) => res.set("X-Content-Type-Options", "nosniff"),
});
app.use("/api/videos", (req, res, next) => /^\/\d+-[0-9a-f-]{36}\.(mp4|jpg)$/.test(req.path) ? videoFiles(req, res, () => res.sendStatus(404)) : next());
app.use("/api", apiRouter());

// ---------- المحاكي ----------
// المحاكي بيخليك تحكي كأي رقم (حتى صاحب المحل)، فمحمي: يا ADMIN_TOKEN، يا من نفس الجهاز بس.
function simGuard(req, res, next) {
  if (config.adminToken) {
    const t = req.get("x-admin-token") || req.query.token;
    if (t === config.adminToken) return next();
    return res.status(401).json({ error: "ADMIN_TOKEN غلط" });
  }
  const ip = req.socket.remoteAddress || "";
  if (["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(ip)) return next();
  return res.status(403).json({ error: "المحاكي بيشتغل من نفس الجهاز بس (أو عرّف ADMIN_TOKEN)" });
}

const sim = express.Router();
sim.use(simGuard, express.json());

sim.get("/shops", (_req, res) => {
  res.json(listShops().map((s) => ({ ...publicShop(s), suppliers: all("SELECT id, name, phone FROM suppliers WHERE shop_id = ? AND active = 1", s.id) })));
});

// رسالة كأنها وصلت من رقم معيّن
sim.post("/message", async (req, res) => {
  const { shop_id, phone, text } = req.body || {};
  const shop = getShop(Number(shop_id));
  if (!shop || !phone || !text) return res.status(400).json({ error: "shop_id و phone و text مطلوبين" });
  const before = one("SELECT IFNULL(MAX(id),0) AS id FROM outbox WHERE shop_id = ?", shop.id).id;
  const { reply, role } = await handleIncoming(shop, phone, text, { channel: "simulator" });
  // كل الرسايل اللي طلعت لناس ثانيين (زباين، تجار، صاحب المحل) خلال هالرد
  const others = all("SELECT * FROM outbox WHERE shop_id = ? AND id > ? ORDER BY id", shop.id, before);
  res.json({ role, reply, outbox: others });
});

// الرسايل الطالعة (للعرض بالمحاكي)
sim.get("/outbox", (req, res) => {
  const shopId = Number(req.query.shop_id);
  const after = Number(req.query.after || 0);
  let sql = "SELECT * FROM outbox WHERE shop_id = ? AND id > ?";
  const p = [shopId, after];
  if (req.query.phone) { sql += " AND to_phone = ?"; p.push(normPhone(req.query.phone)); }
  res.json(all(sql + " ORDER BY id LIMIT 200", ...p));
});

// تشغيل شغلات المجدول يدوياً (للتجربة)
sim.post("/run/:job", async (req, res) => {
  const shop = getShop(Number(req.body?.shop_id));
  if (!shop) return res.status(400).json({ error: "shop_id مطلوب" });
  if (req.params.job === "daily_report") return res.json({ text: await sendDailySummary(shop) });
  if (req.params.job === "morning") return res.json({ texts: await sendMorningBrief(shop) });
  if (req.params.job === "tick") return res.json({ done: await tick() });
  res.status(404).json({ error: "daily_report | morning | tick" });
});

app.use("/sim", sim);
// المحاكي القديم (صفحة وحدة) — محمي زي /sim
app.get("/simulator", simGuard, (_req, res) => res.sendFile(path.join(here, "..", "public", "simulator.html")));

// واجهة نقطة البيع (React) بعد البناء: web/dist
const webDist = path.join(here, "..", "..", "web", "dist");
if (fs.existsSync(webDist)) {
  app.get(["/", "/store/:id"], previewRoute(path.join(webDist, "index.html")));
  app.use("/gallery",express.static(liveGallery,{index:false,redirect:false}));
  app.use(express.static(webDist));
  app.get(/^\/(?!api\/|sim\/|webhook\/).*/, (_req, res) => res.sendFile(path.join(webDist, "index.html")));
} else {
  app.get("/", (_req, res) => res.type("text/plain; charset=utf-8").send("الواجهة مش مبنية. شغّل: npm run build (من مجلد المشروع) أو npm run dev:web"));
}

// ---------- التشغيل ----------
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
import { processPhotos } from "./product-editor.js";
import { galleryTick } from "./gallery-worker.js";
if (isMain) {
  setInterval(()=>galleryTick().catch(()=>console.error("gallery tick failed")),20000).unref();
  setInterval(()=>processPhotos().catch(e=>console.error("studio",e.message)),15000).unref();
  app.listen(config.port, () => {
    console.log(`🚀 السيرفر شغّال على http://localhost:${config.port}`);
    console.log(`   نقطة البيع: http://localhost:${config.port}/  |  المحاكي: /simulator  |  webhook واتساب: /webhook/whatsapp`);
    console.log(config.simulate ? "   SIMULATE=true — ما في إرسال حقيقي لواتساب" : "   SIMULATE=false — إرسال حقيقي لواتساب");
    if (!process.env.ANTHROPIC_API_KEY) console.warn("   ⚠️ ANTHROPIC_API_KEY مش معرّف — البوت ما رح يرد");
  });
  setTimeout(scheduledSync, 10000).unref();
  setInterval(scheduledSync, 60000).unref();
  setInterval(() => scheduledLogix().catch((e) => console.error("Logix:", e.message)), 60_000).unref();
  setInterval(() => scheduledOvi().catch((e) => console.error("Ovi:", e.message)), 60_000).unref();
  if (config.matchKey) setInterval(() => matchNew().catch((e) => console.error("[matches]", e.message)), 60_000).unref();
  if (config.matchKey) for (const go of [setImmediate, setInterval]) go(() => tickFinds().catch((e) => console.error("[finds]", e.message)), 60_000).unref();
  if (config.schedulerEnabled) startScheduler();
  setInterval(() => forwardOrders().then(sendStages).then(sendRepairNews).then(sendPaymentNews).then(sendNotices), 60_000);
  void forwardOrders();
  if (config.telegramPolling) startTelegramPolling();
}
