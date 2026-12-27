// REST API لواجهة نقطة البيع (React). كل طلب لازم يحمل مفتاح المحل: Authorization: Bearer shk_...
// العمليات اللي إلها آثار (رسايل للزباين/التجار) بتمر من نفس أدوات البوت (runAction) مشان يكون في منطق واحد.
import {connect,disconnect,dashboard as offersPage,moderate,saveRules,seenAlerts,storefrontAnalytics,sync} from "./commerce.js";
import { connectLogix, decideLogix, disconnectLogix, logixStatus, refreshLogix } from "./logix-sync.js";
import { connectOvi, decideOvi, disconnectOvi, oviStatus, refreshOvi } from "./ovi-sync.js";
import { publicRoutes, savePhoto, saveProduct } from "./storefront.js";
import { bannerSettings, openShop, readCatalog, saveBanner } from "./store.js";
import { customerRoutes, googleOwnerShop, listStorefrontAccounts, setStorefrontAccountActive } from "./customer-auth.js";
import { priceHistory, savePrice } from "./business/prices.js";
import { profitShare } from "./business/share.js";
import express from "express";
import { all, one } from "./db.js";
import { getShopByApiKey, updateShop, publicShop, getShop } from "./business/shops.js";
import {
  searchProducts, adminProducts, deleteCard, setOnline, showMany, setStopped, withSuppliers, getProduct, getProductByBarcode, addProduct, updateProduct, lowStock, inventoryValue,
  cancelSale, getSale, salesOn, addExpense, addKinds,
} from "./business/inventory.js";
import {
  listSuppliers, getSupplier, addSupplier, updateSupplier, supplierDebt, supplierStatement,
  openOrdersForSupplier, openInquiriesForSupplier, openOrders, openInquiries,
} from "./business/suppliers.js";
import { listRepairs, getRepair, REPAIR_STATUS } from "./business/repairs.js";
import { inquiriesForRepair } from "./business/suppliers.js";
import { listCustomers, customerProfile, listDebts, addDebt, payDebt } from "./business/customers.js";
import { addService, reverseService, servicesOn, SERVICE_CATEGORIES, SERVICE_PLANS } from "./business/services.js";
import { addOrderNote, moveOrder, orderNotes, removeOrderNote, sendSoon, sendStages } from "./order-stages.js";
import { notifyPhoto } from "./gallery.js";
import { connectGallery, disconnectGallery, galleryStatus } from "./gallery-account.js";
import { wakeGallery } from "./gallery-worker.js";
import { webStudio } from "./product-editor.js";
import { canClean, cleanPhoto } from "./photo-clean.js";
import { allInShop, heldProducts, listCustomerOrders, parseAreas, takeFromShop, withNear } from "./business/orders.js";
import { storeReport, dailySummary, formatDailyReport, salesByDay, supplierVisitBrief } from "./business/reports.js";
import { currentShift, openShift, closeShift, cashMovement, shiftSummary, listShifts, getShift } from "./business/cash.js";
import { askBot } from "./bot-client.js";
import { answerTwin, findTwins, setOnlinePrice, twinsOf } from "./business/twins.js";
import { approveFind, askFind, findOf, findsOf, noticeNew, skipFind, startSweep, workFinds } from "./business/finds.js";
import { operations, recorded, titleOf, undo } from "./business/undo.js";
import { shopRoutes } from "./shop-api.js";
import { runAction } from "./agent/tools.js";
import { handleIncoming } from "./agent/brain.js";
import { localDate, utcFrom } from "./util.js";
import { addPart, finishVideo, startVideo, videoState } from "./videos.js";

const dashboard = (id) => ({ ...offersPage(id), ovi: oviStatus(id), logix: logixStatus(id), scenes: galleryStatus(id) });
const goFind = (id) => void workFinds(id).catch((e) => console.error("[finds]", e.message));
const wrap = (fn) => async (req, res) => {
  try {
    const name = req.method !== "GET" && req.shop && titleOf(req);
    const { out: answer, id } = name ? recorded(req.shop.id, name, () => fn(req, res)) : { out: fn(req, res) };
    const out = await answer;
    if (id) res.set("X-Undo", String(id));
    if (!res.headersSent) res.json(out ?? { ok: true });
  } catch (e) {
    res.status(e.status || 400).json({ error: e.message });
  }
};

/** طلب مش من صفحتنا. req.is ما بينفع هون: الحذف بينبعث بدون محتوى، وساعتها بيرجّع null حتى لو النوع مكتوب. */
const fromElsewhere = (req) => !/^application\/json\s*(;|$)/i.test(req.get("content-type") ?? "") || req.get("origin") !== process.env.PUBLIC_APP_URL;

// Optional single-shop deployment using the existing POS session service.
async function auth(req, res, next) {
  const googleShop = googleOwnerShop(req);
  if (googleShop) {
    if (!["GET", "HEAD"].includes(req.method) && fromElsewhere(req)) return res.sendStatus(403);
    const shop = getShop(googleShop);
    return shop ? authorizeOwner(shop, req, next) : res.sendStatus(503);
  }
  if (process.env.POS_SESSION_URL) {
    const cookie = req.headers.cookie?.split(/;\s*/).find(c => c.startsWith("pos_session="));
    if (!cookie) return res.sendStatus(401);
    if (!["GET","HEAD"].includes(req.method) && fromElsewhere(req)) return res.sendStatus(403);
    try {
      const response = await fetch(process.env.POS_SESSION_URL, {
        headers: { cookie }, signal: AbortSignal.timeout(4000), redirect: "error"
      });
      if (!response.ok) return res.sendStatus(response.status===401?401:503);
      const user = await response.json();
      if (!process.env.POS_OWNER_ID || user.id !== process.env.POS_OWNER_ID) return res.sendStatus(403);
      const refresh = response.headers.get("set-cookie");
      if (refresh) res.setHeader("Set-Cookie",refresh.includes("Secure")?refresh:refresh+"; Secure");
      const shop = getShop(Number(process.env.POS_SHOP_ID));
      if (!shop) return res.sendStatus(503);
      return authorizeOwner(shop,req,next);
    } catch { return res.sendStatus(503); }
  }
  const h = req.get("authorization") || "";
  const key = h.startsWith("Bearer ") ? h.slice(7).trim() : req.get("x-api-key");
  const shop = key && getShopByApiKey(key);
  if (!shop) return res.status(401).json({ error: "مفتاح المحل غلط أو ناقص" });
  return authorizeOwner(shop,req,next);
}

function authorizeOwner(shop,req,next) {
  req.shop = shop;
  // الواجهة = صاحب المحل
  req.ctx = { shop, phone: shop.owner_phone, role: "owner", contact: { name: shop.owner_name } };
  next();
}

const today = (shop) => localDate(shop.timezone);
export function apiRouter() {
  const r = express.Router();
  customerRoutes(r, openShop);
  publicRoutes(r);
  r.use(express.json({ limit: "2mb" }), auth);

  // ----- المحل -----
  r.get("/me", wrap((req) => ({
    shop: publicShop(req.shop), repair_statuses: REPAIR_STATUS, service_categories: SERVICE_CATEGORIES, service_plans:SERVICE_PLANS,
  })));
  r.get("/commerce",wrap(req=>dashboard(req.shop.id)));
  r.get("/store-analytics", wrap(req => storefrontAnalytics(req.shop.id)));
  r.get("/store-accounts", wrap(req => listStorefrontAccounts(req.shop.id)));
  r.post("/store-accounts/:id", wrap(req => setStorefrontAccountActive(req.shop.id, Number(req.params.id), req.body.active)));
  r.get("/store-banner", wrap(req => ({
    ...bannerSettings(req.shop.id),
    options: readCatalog(req.shop.id).filter(c => c.image).map(({ id, name }) => ({ id, name })),
  })));
  r.post("/store-banner", wrap(req => saveBanner(req.shop.id, req.body)));
  r.post("/commerce",wrap(req=>{saveRules(req.shop.id,req.body);return dashboard(req.shop.id)}));
  r.post("/commerce/reviews",wrap(req=>{moderate(req.shop.id,req.body);return dashboard(req.shop.id)}));
  r.post("/commerce/alerts-seen",wrap(req=>{seenAlerts(req.shop.id,req.body.last);return dashboard(req.shop.id)}));
  r.post("/commerce/connect",wrap(async req=>{await connect(req.shop.id,req.body.mobile,req.body.password);return dashboard(req.shop.id)}));
  r.post("/commerce/disconnect",wrap(req=>{disconnect(req.shop.id);return dashboard(req.shop.id)}));
  r.post("/commerce/sync",wrap(req=>{if(!dashboard(req.shop.id).rules.sync)throw Error("فعّل المزامنة أولاً");void sync(req.shop.id);return dashboard(req.shop.id)}));
  r.post("/commerce/ovi/connect",wrap(async req=>{await connectOvi(req.shop.id,req.body.email,req.body.password);return dashboard(req.shop.id)}));
  r.post("/commerce/ovi/disconnect",wrap(req=>{disconnectOvi(req.shop.id);return dashboard(req.shop.id)}));
  r.post("/commerce/ovi/sync",wrap(req=>{void refreshOvi(req.shop.id);return dashboard(req.shop.id)}));
  r.post("/commerce/ovi/decide",wrap(req=>{decideOvi(req.shop.id,req.body);return dashboard(req.shop.id)}));
  r.post("/commerce/logix/connect",wrap(async req=>{await connectLogix(req.shop.id,req.body.phone,req.body.password);return dashboard(req.shop.id)}));
  r.post("/commerce/logix/disconnect",wrap(req=>{disconnectLogix(req.shop.id);return dashboard(req.shop.id)}));
  r.post("/commerce/logix/sync",wrap(req=>{void refreshLogix(req.shop.id);return dashboard(req.shop.id)}));
  r.post("/commerce/logix/decide",wrap(req=>{decideLogix(req.shop.id,req.body);return dashboard(req.shop.id)}));
  r.post("/commerce/scenes/connect",wrap(async req=>{await connectGallery(req.shop.id,req.body);wakeGallery();return dashboard(req.shop.id)}));
  r.post("/commerce/scenes/disconnect",wrap(req=>{disconnectGallery(req.shop.id);return dashboard(req.shop.id)}));
  r.patch("/shop", wrap((req) => {
    const allowed = ["name", "owner_name", "currency", "timezone", "info", "morning_time", "report_time",
      "telegram_chat_id", "wa_phone_number_id", "wa_token", "wa_template_name", "wa_template_lang", "webhook_url", "default_labor",
      "receipt_phone", "receipt_address", "receipt_footer", "receipt_format", "catalog_enabled",
      "store_whatsapp", "store_contact", "store_hours", "delivery_areas", "partner_name", "sell_short",
      "meta_pixel_id", "tiktok_pixel_id"];
    const patch = Object.fromEntries(Object.entries(req.body || {}).filter(([k]) => allowed.includes(k)));
    for (const key of ["meta_pixel_id", "tiktok_pixel_id"]) {
      if (!(key in patch)) continue;
      const clean = typeof patch[key] === "string" ? patch[key].trim() : "";
      if (clean && !/^[a-zA-Z0-9_-]{4,64}$/.test(clean)) throw new Error("معرّف البيكسل غير صالح");
      patch[key] = clean || null;
    }
    parseAreas(patch.delivery_areas); // بيرفض السطر الغلط قبل الحفظ
    return { shop: publicShop(updateShop(req.shop.id, patch)) };
  }));

  // ----- صفحة إدارة المتجر -----
  r.get("/admin/report", wrap((req) => {
    const report = storeReport(req.shop.id, req.query.from, req.query.to);
    const month = localDate(req.shop.timezone, new Date(Date.now() - 29 * 86400000));
    return { ...report, today: today(req.shop), days: salesByDay(req.shop.id, month, today(req.shop), true) };
  }));
  r.get("/admin/bot/summary", wrap((req) => {
    // بدون تاريخ = اليوم، والبوت لازمه التاريخ
    const today = localDate(req.shop.timezone);
    return askBot("summary", { from: req.query.from || today, to: req.query.to || today });
  }));
  r.get("/admin/bot/replies", wrap(() => askBot("replies")));
  r.get("/admin/bot/conversations", wrap(() => askBot("conversations", { limit: 100 })));
  r.get("/admin/bot/conversations/:id", wrap((req) => askBot("conversations/" + encodeURIComponent(req.params.id))));

  // ----- لوحة التحكم -----
  r.get("/dashboard", wrap((req) => {
    const s = req.shop;
    const summary = dailySummary(s.id);
    const d = new Date(); const from = new Date(d.getTime() - 29 * 86400000);
    return {
      summary,
      overdue: one(`SELECT count(*) AS count FROM repairs WHERE shop_id=? AND datetime(due_at)<datetime('now')
        AND status NOT IN ('delivered','ready','rejected','cancelled')`,s.id).count,
      chart: salesByDay(s.id, localDate(s.timezone, from), today(s)),
      open_repairs: listRepairs(s.id, { open: true, limit: 10 }),
      open_orders: openOrders(s.id).slice(0, 10),
      open_inquiries: openInquiries(s.id).slice(0, 10),
      pending_customer_orders: listCustomerOrders(s.id, { status: "pending", limit: 10 }),
    };
  }));

  // ----- المنتجات -----
  r.get("/product-photo/:key", (req, res) => {
    const image = one("SELECT bytes FROM product_images WHERE key=? AND shop_id=?", req.params.key, req.shop.id);
    if (!image) return res.sendStatus(404);
    res.set({"X-Content-Type-Options":"nosniff","Cache-Control":"private, no-store"}).type("jpeg").send(Buffer.from(image.bytes));
  });
  r.get("/photos/clean", wrap(() => ({ ready: canClean() })));
  r.post("/photos/clean", wrap(async (req) => ({ photo: req.body.style==="toplink" ? await webStudio(req.shop.id, req.body.photo) : await cleanPhoto(req.body.photo) })));
  r.post("/photos", wrap((req) => { const url=savePhoto(req.shop.id,req.body.photo); notifyPhoto(req.shop.id,url,"web"); return {url}; }));
  // الفيديو قطعة قطعة، وبعد finish منسأل GET لحد ما يجهز
  r.post("/videos", wrap((req) => startVideo(req.shop.id, req.body.size)));
  r.post("/videos/:id/part", wrap((req) => addPart(req.shop.id, req.params.id, req.body)));
  r.post("/videos/:id/finish", wrap((req) => finishVideo(req.shop.id, req.params.id)));
  r.get("/videos/:id", wrap((req) => videoState(req.shop.id, req.params.id)));
  r.get("/best-sellers", wrap(req => all(`SELECT product_id, SUM(quantity) AS sold FROM sale_items
    JOIN sales ON sales.id=sale_items.sale_id WHERE sales.shop_id=? AND product_id IS NOT NULL GROUP BY product_id ORDER BY sold DESC LIMIT 30`, req.shop.id)));
  // صاحب المتجر بيكتب اسم التاجر، وإذا جديد بينضاف
  const supplierOf = ({ shop, body: { supplier, ...body } }) => {
    if (supplier === undefined) return body;
    const name = String(supplier ?? "").trim();
    const old = name && one("SELECT id FROM suppliers WHERE shop_id = ? AND name = ? ORDER BY active DESC, id", shop.id, name);
    return { ...body, supplier_id: name ? old?.id ?? addSupplier(shop.id, { name }).id : null };
  };
  r.get("/products", wrap((req) => {
    const held = heldProducts(req.shop.id);
    return adminProducts(req.shop.id, req.query.q || "", { limit: Number(req.query.limit || 500), inStockOnly: req.query.in_stock === "1" })
      .map((p) => ({ ...p, held: held.get(p.id) ?? 0 }));
  }));
  r.get("/products/barcode/:code", wrap((req) => {
    const p = getProductByBarcode(req.shop.id, req.params.code);
    if (!p) throw Object.assign(new Error("ما في منتج بهاد الباركود"), { status: 404 });
    return p;
  }));
  r.get("/products/low", wrap((req) => ({ low: lowStock(req.shop.id), value: inventoryValue(req.shop.id) })));
  r.get("/products/:id/prices", wrap(req=>priceHistory(req.shop.id,Number(req.params.id))));
  r.post("/products/:id/quotes", wrap(req=>{
    savePrice(req.shop.id,Number(req.params.id),Number(req.body.supplier_id),req.body.unit_cost,null,"quote");
  }));
  r.get("/products/:id/movements", wrap((req) =>
    all("SELECT * FROM stock_movements WHERE shop_id = ? AND product_id = ? ORDER BY id DESC LIMIT 100", req.shop.id, Number(req.params.id))));
  r.post("/products", wrap((req) => saveProduct(req.shop.id, supplierOf(req), p => addProduct(req.shop.id, p))));
  r.patch("/products/:id", wrap((req) => saveProduct(req.shop.id, supplierOf(req), p => updateProduct(req.shop.id, Number(req.params.id), p))));
  r.post("/products/:id/availability", wrap((req) => setStopped(req.shop.id, Number(req.params.id), !req.body.available, !!req.body.whole)));
  r.get("/twins", wrap((req) => twinsOf(req.shop.id)));
  r.get("/twins/find", wrap((req) => findTwins(req.shop.id, Number(req.query.product), String(req.query.q ?? ""))));
  r.post("/twins/price", wrap((req) => setOnlinePrice(req.shop.id, Number(req.body?.product_id), req.body?.price)));
  r.post("/twins", wrap((req) => answerTwin(req.shop.id, req.body)));
  r.get("/finds", wrap((req) => findsOf(req.shop.id)));
  r.get("/finds/of/:product", wrap((req) => findOf(req.shop.id, Number(req.params.product))));
  r.post("/finds/start", wrap((req) => { const started = startSweep(req.shop.id); goFind(req.shop.id); return started; }));
  r.post("/finds/ask", wrap((req) => { askFind(req.shop.id, Number(req.body?.product_id)); goFind(req.shop.id); return { ok: true }; }));
  r.post("/finds/notice", wrap((req) => { noticeNew(req.shop.id); goFind(req.shop.id); return { ok: true }; }));
  r.post("/finds/:id/approve", wrap((req) => approveFind(req.shop.id, Number(req.params.id), req.body ?? {})));
  r.post("/finds/:id/skip", wrap((req) => skipFind(req.shop.id, Number(req.params.id))));
  r.post("/products/:id/kinds", wrap((req) => addKinds(req.shop.id, Number(req.params.id), req.body)));
  r.post("/products/show", wrap((req) => showMany(req.shop.id, req.body.ids)));
  r.post("/products/:id/online", wrap((req) => setOnline(req.shop.id, Number(req.params.id), !!req.body.online, !!req.body.whole)));
  r.delete("/products/:id", wrap((req) => {
    if (req.query.whole === "1") return deleteCard(req.shop.id, Number(req.params.id));
    return updateProduct(req.shop.id, Number(req.params.id), { active: 0 });
  }));

  // ----- المبيعات -----
  r.get("/sales", wrap((req) => salesOn(req.shop.id, req.query.date || today(req.shop))));
  r.get("/sales/:id", wrap((req) => getSale(req.shop.id, Number(req.params.id))));
  r.post("/sales", wrap((req) => runAction(req.ctx, "record_sale", req.body)));
  r.delete("/sales/:id", wrap((req) => cancelSale(req.shop.id, Number(req.params.id))));
  r.post("/expenses", wrap((req) => addExpense(req.shop.id, req.body)));
  r.get("/expenses", wrap((req) => all("SELECT * FROM expenses WHERE shop_id = ? AND local_date = ? ORDER BY id DESC", req.shop.id, req.query.date || today(req.shop))));

  // ----- الزباين والديون -----
  r.get("/customers", wrap((req) => listCustomers(req.shop.id, { q: req.query.q || "", withDebtOnly: req.query.debt === "1" })));
  r.get("/customers/:phone", wrap((req) => customerProfile(req.shop.id, req.params.phone)));
  r.get("/debts", wrap((req) => listDebts(req.shop.id, { includeSettled: req.query.all === "1" })));
  r.post("/debts", wrap((req) => addDebt(req.shop.id, req.body)));
  r.post("/debts/pay", wrap((req) => payDebt(req.shop.id, req.body)));

  // ----- التجار -----
  r.get("/suppliers", wrap((req) => listSuppliers(req.shop.id)));
  r.post("/suppliers", wrap((req) => addSupplier(req.shop.id, req.body)));
  r.patch("/suppliers/:id", wrap((req) => updateSupplier(req.shop.id, Number(req.params.id), req.body)));
  r.get("/suppliers/:id", wrap((req) => {
    const s = getSupplier(req.shop.id, Number(req.params.id));
    if (!s) throw Object.assign(new Error("ما في تاجر"), { status: 404 });
    return {
      supplier: s, debt: supplierDebt(req.shop.id, s.id), statement: supplierStatement(req.shop.id, s.id, 50),
      open_orders: openOrdersForSupplier(req.shop.id, s.id), open_questions: openInquiriesForSupplier(req.shop.id, s.id),
      brief: supplierVisitBrief(req.shop.id, s),
      products: all("SELECT id,name,barcode FROM products WHERE shop_id = ? AND active = 1 ORDER BY name", req.shop.id),
    };
  }));
  r.post("/suppliers/:id/purchase", wrap((req) => runAction(req.ctx, "record_purchase", { ...req.body, supplier_id: Number(req.params.id) })));
  r.post("/suppliers/:id/payment", wrap((req) => runAction(req.ctx, "pay_supplier", { ...req.body, supplier_id: Number(req.params.id) })));
  r.post("/suppliers/ask-price", wrap((req) => runAction(req.ctx, "ask_suppliers_price", req.body)));
  r.get("/inquiries", wrap((req) => openInquiries(req.shop.id)));
  r.get("/supplier-orders", wrap((req) => openOrders(req.shop.id)));
  r.post("/supplier-orders", wrap((req) => runAction(req.ctx, "order_from_supplier", req.body)));
  r.post("/supplier-orders/:id/arrived", wrap((req) => runAction(req.ctx, "mark_order_arrived", { ...req.body, order_id: Number(req.params.id) })));

  // ----- التصليح -----
  r.get("/repairs", wrap((req) => listRepairs(req.shop.id, {
    open: req.query.open === "1", status: req.query.status || undefined, phone: req.query.phone || undefined, limit: Number(req.query.limit || 200),
  })));
  r.get("/repairs/:id", wrap((req) => {
    const rp = getRepair(req.shop.id, Number(req.params.id));
    if (!rp) throw Object.assign(new Error("ما في تصليح"), { status: 404 });
    return { repair: { ...rp, photos: all("SELECT photo FROM repair_photos WHERE repair_id=?", rp.id).map(x=>x.photo) }, inquiries: inquiriesForRepair(req.shop.id, rp.id),
      orders: all("SELECT o.*, s.name AS supplier_name FROM supplier_orders o JOIN suppliers s ON s.id = o.supplier_id WHERE o.shop_id = ? AND o.repair_id = ? ORDER BY o.id", req.shop.id, rp.id) };
  }));
  r.post("/repairs", wrap(async (req) => {
    const result = await runAction(req.ctx, "create_repair", { ...req.body, intake: true });
    return { ...result, repair: getRepair(req.shop.id, result.repair.id) };
  }));
  r.patch("/repairs/:id", wrap((req) => runAction(req.ctx, "update_repair", { ...req.body, repair_id: Number(req.params.id) })));
  r.post("/repairs/:id/quote", wrap((req) => runAction(req.ctx, "quote_customer", { ...req.body, repair_id: Number(req.params.id) })));
  r.post("/repairs/:id/deliver", wrap((req) => runAction(req.ctx, "deliver_repair", { ...req.body, repair_id: Number(req.params.id) })));

  // ----- الخدمات -----
  r.get("/services", wrap((req) => servicesOn(req.shop.id, req.query.date || today(req.shop))));
  r.post("/services", wrap((req) => addService(req.shop.id, req.body)));
  r.post("/services/:id/reverse", wrap((req) => reverseService(req.shop.id, Number(req.params.id))));

  // ----- طلبات الزباين من واتساب -----
  r.get("/customer-orders", wrap((req) => {
    const areas = parseAreas(req.shop.delivery_areas);
    const id = req.shop.id;
    // from وto أيام بتوقيت المحل، وبيخصوا اللي خلص (تسلّم أو انلغى) بس. المفتوح بيضل ظاهر كله.
    const day = (v, plus = 0) => {
      if (!v) return undefined;
      const d = new Date(v + "T00:00:00Z");
      if (!/^\d{4}-\d\d-\d\d$/.test(v) || Number.isNaN(+d)) throw new Error("التاريخ غير صحيح");
      d.setUTCDate(d.getUTCDate() + plus);
      return utcFrom(req.shop.timezone, d.toISOString().slice(0, 10) + " 00:00");
    };
    const ended = { since: day(req.query.from), until: day(req.query.to, 1), limit: 300 };
    const orders = req.query.board === "1"
      ? [...["pending", "confirmed", "arrived", "shipped"].flatMap((status) => listCustomerOrders(id, { status, limit: 200 })), ...listCustomerOrders(id, { status: "completed", ...ended })]
      : listCustomerOrders(id, req.query.status === "cancelled" ? { status: "cancelled", ...ended } : { status: req.query.status || undefined });
    return withSuppliers(id, orders).map((o) => ({
      ...withNear(id, o), in_shop: allInShop(id, o), when: areas.find((a) => a.name === o.area)?.when ?? null, notes: orderNotes(o.id),
    }));
  }));
  r.post("/customer-orders/:id/move", wrap(async (req) => {
    const { order, profit } = await moveOrder(req.shop, Number(req.params.id), req.body?.status, req.ctx.phone, req.body);
    sendSoon();
    return { status: order.status, profit };
  }));
  r.post("/customer-orders/:id/from-shop", wrap((req) => { takeFromShop(req.shop.id, Number(req.params.id), req.body?.line); }));
  r.post("/customer-orders/:id/notes", wrap(async (req) => {
    addOrderNote(req.shop.id, Number(req.params.id), req.body);
    // منستنى البوت شوي مشان تبين النتيجة دغري، وإذا تأخر بيكمل لحاله
    if (req.body.send) await Promise.race([sendStages(), new Promise((done) => setTimeout(done, 4000))]);
  }));
  r.delete("/order-notes/:id", wrap((req) => removeOrderNote(req.shop.id, Number(req.params.id))));
  r.post("/customer-orders/:id/:action", wrap((req) => runAction(req.ctx, "update_customer_order", { ...req.body, order_id: Number(req.params.id), action: req.params.action })));

  // ----- سجل العمليات والتراجع -----
  r.get("/operations", wrap((req) => operations(req.shop.id, { side: ["shop", "online"].includes(req.query.side) ? req.query.side : "" })));
  r.post("/operations/:id/undo", wrap((req) => { undo(req.shop.id, Number(req.params.id)); }));

  // ----- درج الكاش -----
  r.get("/cash", wrap((req) => {
    const cur = currentShift(req.shop.id);
    return { current: cur ? shiftSummary(req.shop.id, cur) : null, shifts: listShifts(req.shop.id, 20) };
  }));
  r.get("/cash/shifts/:id", wrap((req) => {
    const s = getShift(req.shop.id, Number(req.params.id));
    if (!s) throw Object.assign(new Error("ما في وردية"), { status: 404 });
    return shiftSummary(req.shop.id, s);
  }));
  r.post("/cash/open", wrap((req) => openShift(req.shop.id, req.body)));
  r.post("/cash/move", wrap((req) => cashMovement(req.shop.id, req.body)));
  r.post("/cash/close", wrap((req) => closeShift(req.shop.id, req.body)));

  // ----- البيع جوّا المحل -----
  r.use("/pos", shopRoutes(wrap));

  // ----- التقارير -----
  r.get("/reports/daily", wrap((req) => ({ data: dailySummary(req.shop.id, req.query.date), text: formatDailyReport(req.shop.id, req.query.date) })));
  r.get("/reports/share",wrap(req=>profitShare(req.shop.id,req.query.from,req.query.to)));
  r.get("/reports/range", wrap((req) => salesByDay(req.shop.id, req.query.from, req.query.to || today(req.shop))));

  // ----- البوت -----
  r.get("/bot/outbox", wrap((req) => all("SELECT * FROM outbox WHERE shop_id = ? AND id > ? ORDER BY id DESC LIMIT 100", req.shop.id, Number(req.query.after || 0))));
  r.get("/bot/conversations", wrap((req) => all(
    `SELECT c.id, c.phone, c.role, c.last_at, c.message_count, ct.name FROM conversations c
     LEFT JOIN contacts ct ON ct.shop_id = c.shop_id AND ct.phone = c.phone
     WHERE c.shop_id = ? ORDER BY c.last_at DESC LIMIT 50`, req.shop.id)));
  r.get("/bot/conversations/:id", wrap((req) => {
    const c = one("SELECT * FROM conversations WHERE shop_id = ? AND id = ?", req.shop.id, Number(req.params.id));
    if (!c) throw Object.assign(new Error("ما في محادثة"), { status: 404 });
    const msgs = all("SELECT role, content, created_at FROM messages WHERE conversation_id = ? ORDER BY id", c.id)
      .map((m) => ({ role: m.role, created_at: m.created_at, text: JSON.parse(m.content).filter((b) => b.type === "text").map((b) => b.text).join("\n") }))
      .filter((m) => m.text);
    return { conversation: c, messages: msgs };
  }));
  // محاكي: رسالة كأنها من رقم (صاحب المحل/زبون/تاجر) — بس لصاحب المحل نفسه
  r.post("/bot/simulate", wrap(async (req) => {
    const { phone, text } = req.body || {};
    if (!phone || !text) throw new Error("phone و text مطلوبين");
    const before = one("SELECT IFNULL(MAX(id),0) AS id FROM outbox WHERE shop_id = ?", req.shop.id).id;
    const out = await handleIncoming(getShop(req.shop.id), phone, text, { channel: "simulator" });
    return { ...out, outbox: all("SELECT * FROM outbox WHERE shop_id = ? AND id > ? ORDER BY id", req.shop.id, before) };
  }));

  r.use((req, res) => res.status(404).json({ error: "مش موجود" }));
  return r;
}
