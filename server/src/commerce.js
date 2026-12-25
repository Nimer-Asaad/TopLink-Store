import { refreshGallery } from "./gallery-refresh.js";
import { db, all, one, run, tx } from "./db.js";
import { config } from "./config.js";
import { localDate } from "./util.js";
import { CARD } from "./business/inventory.js";
import { onlineTwins } from "./business/twins.js";
import fs from "node:fs";
import path from "node:path";
import { Refused, signIn, downloadCatalog, checkWholesale } from "../scripts/import-atoz.js";
import { saveSupplierCatalog } from "./business/supplier-catalog.js";
import { tell } from "./supplier-sync.js";

db.exec(`
CREATE TABLE IF NOT EXISTS store_rules(shop INTEGER PRIMARY KEY, rules TEXT NOT NULL, synced INTEGER DEFAULT 0, message TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS store_metrics(shop INTEGER, kind TEXT, label TEXT, hits INTEGER, PRIMARY KEY(shop,kind,label));
CREATE TABLE IF NOT EXISTS store_daily_metrics (
  shop INTEGER NOT NULL, day TEXT NOT NULL, kind TEXT NOT NULL, hits INTEGER NOT NULL,
  PRIMARY KEY(shop, day, kind)
);
CREATE TABLE IF NOT EXISTS store_reviews(shop INTEGER, order_id INTEGER, card TEXT, stars INTEGER, body TEXT, PRIMARY KEY(shop,order_id,card));
CREATE TABLE IF NOT EXISTS cost_alerts(shop INTEGER, name TEXT, previous REAL, current REAL, changed TEXT DEFAULT CURRENT_TIMESTAMP);
`);
// التقييم بينعرض للزباين بعد موافقة صاحب المتجر
if (!all("PRAGMA table_info(store_reviews)").some((c) => c.name === "approved"))
  db.exec("ALTER TABLE store_reviews ADD COLUMN approved INTEGER NOT NULL DEFAULT 0");
// آخر تنبيه جملة شافه صاحب المتجر. اللي قبل ما ينضاف الجدول انشافوا.
if (!one("SELECT 1 FROM sqlite_master WHERE type='table' AND name='cost_alerts_seen'"))
  db.exec(`CREATE TABLE cost_alerts_seen(shop INTEGER PRIMARY KEY, last INTEGER NOT NULL);
    INSERT INTO cost_alerts_seen SELECT shop, MAX(rowid) FROM cost_alerts GROUP BY shop;`);
const defaults = {
  free: 0,
  code: "",
  coupon: 0,
  category: "",
  sale: 0,
  expires: 0,
  pairA: "",
  pairB: "",
  bundle: 0,
  markups: {},
  sync: false,
  guard: true,
  margin: 10,
};
export function rules(id) {
  return { ...defaults, ...JSON.parse(one("SELECT rules FROM store_rules WHERE shop=?", id)?.rules || "{}") };
}
const tokenFile = (id) => path.join(path.dirname(config.imagesDir), ".atoz-" + id);
// جلسة A to Z بتخلص بعد 24 ساعة، فبطلب صاحب المتجر بنحفظ حسابه وبندخل من جديد مع كل تحديث، زي Ovi وLogix
const loginFile = (id) => tokenFile(id) + "-login";
function keepPrivate(file, text) {
  fs.writeFileSync(file + ".tmp", text, { mode: 0o600 });
  fs.renameSync(file + ".tmp", file);
}
/** اليوم اللي انرفض فيه الدخول: ما بنعيد كلمة سر غلط كل ربع ساعة */
const refused = new Map();
export function saveRules(id, b) {
  const next = { ...defaults };
  for (const k of ["free", "coupon", "sale", "expires", "bundle"]) {
    if (!Number.isSafeInteger(b[k]) || b[k] < 0 || b[k] > (k === "free" ? 100000000 : k === "expires" ? 9e12 : 95))
      throw Error("قيمة غير صالحة");
    next[k] = b[k];
  }
  const margin = b.margin ?? defaults.margin;
  if (!Number.isSafeInteger(margin) || margin < 0 || margin > 1000) throw Error("أقل ربح لازم يكون رقم صحيح");
  next.margin = margin;
  for (const k of ["category", "code", "pairA", "pairB"])
    next[k] = String(b[k] || "")
      .trim()
      .slice(0, 120);
  next.code = next.code.toUpperCase();
  if (
    (next.coupon && !next.code) ||
    (next.sale && !next.expires) ||
    (next.bundle && (!next.pairA || !next.pairB || next.pairA === next.pairB))
  )
    throw Error("أكمل بيانات الخصم");
  for (const [key, v] of Object.entries(b.markups || {})) {
    if (!Number.isFinite(v) || v < 0 || v > 1000 || key.length > 120) throw Error("نسبة الربح غير صالحة");
    next.markups[key] = v;
  }
  next.sync = b.sync === true;
  next.guard = b.guard !== false;
  if (next.sync && !fs.existsSync(tokenFile(id))) throw Error("اربط حساب الجملة أولاً");
  run(
    "INSERT INTO store_rules(shop,rules) VALUES(?,?) ON CONFLICT(shop) DO UPDATE SET rules=excluded.rules",
    id,
    JSON.stringify(next),
  );
  return next;
}
export function offers(id) {
  const { free, category, sale, expires, pairA, pairB, bundle, coupon } = rules(id);
  const best = all(
    `SELECT ${CARD} AS id FROM sale_items i JOIN sales a ON a.id=i.sale_id JOIN products p ON p.id=i.product_id LEFT JOIN store_items s ON s.product_id=i.product_id WHERE a.shop_id=? AND i.product_id IS NOT NULL GROUP BY 1 HAVING SUM(i.quantity)>0 ORDER BY SUM(i.quantity) DESC LIMIT 10`,
    id,
  ).map((r) => r.id);
  return { best, free, category, sale, expires, pairA, pairB, bundle, coupon: !!coupon };
}
/** الخصم ما بينزل تحت التكلفة وأقل ربح. مقرّب لفوق لأقرب شيكل، مشان سعر الجملة ما ينعرف من السعر. */
function discounted(price, cost, percent, cfg) {
  const floor = cfg.guard ? Math.min(price, Math.ceil((cost * (100 + cfg.margin)) / 10000 - 1e-7) * 100) : 0;
  return Math.max(floor, Math.round((price * (100 - percent)) / 100));
}
const saleOn = (cfg) => cfg.sale > 0 && cfg.expires > Date.now();
/** قائمة البوت: وقت العرض المؤقت، price هو سعر العرض ومعه السعر العادي ومتى بيخلص */
export function withSale(id, cards) {
  const cfg = rules(id);
  if (!saleOn(cfg)) return cards;
  // اللي نفسه بالمحل وعند المورد: تكلفته من نفس الجهة اللي سعره منها
  const { prices } = onlineTwins(id);
  const costs = new Map(
    all(
      "SELECT p.id,coalesce(s.code,'p'||p.id) code,p.cost_price FROM products p LEFT JOIN store_items s ON p.id=s.product_id WHERE p.shop_id=?",
      id,
    ).map((r) => [r.code, (prices.get(r.id)?.cost ?? r.cost_price) * 100]),
  );
  return cards.map((card) =>
    cfg.category && cfg.category !== card.category
      ? card
      : {
          ...card,
          items: card.items.map((i) => {
            const price = i.price === null ? null : discounted(i.price, costs.get(i.id) ?? 0, cfg.sale, cfg);
            return price === null || price >= i.price
              ? i
              : { ...i, price, regular_price: i.price, sale_ends: new Date(cfg.expires).toISOString() };
          }),
        },
  );
}
export const couponWorks = (id, code) => {
  const cfg = rules(id);
  return cfg.coupon > 0 && String(code).trim().toUpperCase() === cfg.code;
};
const fail = (s) => {
  throw Object.assign(Error(s), { status: 409 });
};
export function quote(shop, items, code, area) {
  const cfg = rules(shop.id);
  if (!Array.isArray(items) || !items.length || items.length > 100) fail("راجع السلة");
  const seen = new Set(), { prices } = onlineTwins(shop.id);
  const lines = items.map((i) => {
    if (!i || typeof i.id !== "string" || seen.has(i.id) || !Number.isInteger(i.qty) || i.qty < 1 || i.qty > 999)
      fail("راجع الكمية");
    seen.add(i.id);
    const p = one(
      `SELECT p.id product_id,p.name,p.sell_price,p.cost_price,${CARD} card,coalesce(s.category,p.category,'متنوع') category FROM products p LEFT JOIN store_items s ON p.id=s.product_id WHERE p.shop_id=? AND p.active=1 AND p.online=1 AND coalesce(s.code,'p'||p.id)=?`,
      shop.id,
      i.id,
    );
    if (!p || !(p.sell_price > 0)) fail("المنتج لم يعد متاحاً");
    const twin = prices.get(p.product_id);
    if (twin) Object.assign(p, { sell_price: twin.price, cost_price: twin.cost });
    return { ...p, qty: i.qty, price: Math.round(p.sell_price * 100) };
  });
  const typed = String(code || "")
    .trim()
    .toUpperCase();
  if (typed && (!cfg.coupon || typed !== cfg.code)) fail("الكوبون غير صالح");
  const paired = cfg.bundle && [cfg.pairA, cfg.pairB].every((id) => lines.some((l) => l.card === id));
  let subtotal = 0,
    net = 0;
  const applied = new Set();
  const priced = lines.map((l) => {
    const [percent, reason] = [
      [typed ? cfg.coupon : 0, "خصم الكوبون"],
      [saleOn(cfg) && (!cfg.category || cfg.category === l.category) ? cfg.sale : 0, "عرض مؤقت"],
      [paired && [cfg.pairA, cfg.pairB].includes(l.card) ? cfg.bundle : 0, "خصم الباقة"],
    ].reduce((best, next) => (next[0] > best[0] ? next : best));
    const cost = Math.ceil(l.cost_price * 100 - 1e-7);
    if (cfg.guard && cost > l.price) fail("السعر قيد المراجعة للمنتج " + l.name);
    const price = discounted(l.price, l.cost_price * 100, percent, cfg);
    if (price < l.price) applied.add(reason);
    subtotal += l.price * l.qty;
    net += price * l.qty;
    return { product_id: l.product_id, name: l.name, quantity: l.qty, unit_price: price / 100 };
  });
  const fee = cfg.free && net >= cfg.free ? 0 : (shop.areas.find((a) => a.name === area)?.fee ?? 0);
  if (cfg.free && net >= cfg.free) applied.add("توصيل مجاني");
  return { priced, subtotal, net, fee, total: net + fee, discount: subtotal - net, offers: [...applied] };
}
export function record(id, kind, label) {
  if (kind === "visit") {
    recordDaily(id, kind);
    return;
  }
  if (!["view", "add", "miss"].includes(kind) || typeof label !== "string" || !label.trim() || label.length > 70)
    return;
  if (kind === "miss" ? /[\d٠-٩]{7}|[@/:]/.test(label) : !/^(atoz-|ovi-|logix-|p)\d+$/.test(label)) return;
  run(
    "INSERT INTO store_metrics VALUES(?,?,?,1) ON CONFLICT(shop,kind,label) DO UPDATE SET hits=hits+1",
    id,
    kind,
    label.trim().toLowerCase(),
  );
  recordDaily(id, kind);
}

function recordDaily(shop, kind) {
  run(`INSERT INTO store_daily_metrics VALUES (?, date('now'), ?, 1)
       ON CONFLICT(shop, day, kind) DO UPDATE SET hits = hits + 1`, shop, kind);
}

export function storefrontAnalytics(shop) {
  const days = all(`
    WITH RECURSIVE dates(day) AS (
      SELECT date('now', '-29 days')
      UNION ALL SELECT date(day, '+1 day') FROM dates WHERE day < date('now')
    ), orders AS (
      SELECT date(created_at) AS day, count(*) AS orders
      FROM customer_orders WHERE shop_id = ? AND source = 'website'
        AND created_at >= date('now', '-29 days') GROUP BY date(created_at)
    )
    SELECT dates.day,
      COALESCE(sum(CASE WHEN kind = 'visit' THEN hits ELSE 0 END), 0) AS visits,
      COALESCE(sum(CASE WHEN kind = 'view' THEN hits ELSE 0 END), 0) AS views,
      COALESCE(sum(CASE WHEN kind = 'add' THEN hits ELSE 0 END), 0) AS adds,
      COALESCE(sum(CASE WHEN kind = 'miss' THEN hits ELSE 0 END), 0) AS misses,
      COALESCE(orders.orders, 0) AS orders
    FROM dates LEFT JOIN store_daily_metrics m ON m.shop = ? AND m.day = dates.day
    LEFT JOIN orders ON orders.day = dates.day GROUP BY dates.day ORDER BY dates.day DESC
  `, shop, shop);
  return { days };
}
export function review(shop, { card, key, stars, body }) {
  if (
    !Number.isInteger(stars) ||
    stars < 1 ||
    stars > 5 ||
    typeof body !== "string" ||
    body.length > 450 ||
    typeof key !== "string" ||
    typeof card !== "string"
  )
    fail("راجع بيانات التقييم");
  const order = one(
    "SELECT id,items FROM customer_orders WHERE shop_id=? AND client_key=? AND source='website' AND status='completed'",
    shop,
    key,
  );
  if (
    !order ||
    !JSON.parse(order.items).some((i) =>
      one(
        `SELECT 1 FROM products p LEFT JOIN store_items s ON p.id=s.product_id WHERE p.shop_id=? AND p.id=? AND ${CARD}=?`,
        shop,
        i.asked ?? i.product_id,
        card,
      ),
    )
  )
    fail("التقييم متاح بعد تسليم الطلب");
  run(
    "INSERT INTO store_reviews(shop,order_id,card,stars,body) VALUES(?,?,?,?,?) ON CONFLICT(shop,order_id,card) DO UPDATE SET stars=excluded.stars,body=excluded.body,approved=0",
    shop,
    order.id,
    card,
    stars,
    body.trim(),
  );
}
export const publicReviews = (shop, card) =>
  all("SELECT stars,body FROM store_reviews WHERE shop=? AND card=? AND approved=1 ORDER BY rowid DESC LIMIT 100", shop, String(card));
/** موافقة أو حذف من صفحة الإدارة */
export function moderate(shop, { order_id, card, action }) {
  const key = [shop, Number(order_id) || 0, String(card)];
  const where = "WHERE shop=? AND order_id=? AND card=?";
  if (action !== "approve" && action !== "delete") throw Error("العملية غير معروفة");
  const { changes } = run(
    action === "approve" ? "UPDATE store_reviews SET approved=1 " + where : "DELETE FROM store_reviews " + where,
    ...key,
  );
  if (!changes) throw Error("التقييم غير موجود");
}
/** last = أحدث تنبيه كان ظاهر قدامه، فاللي بيجي وهو فاتح الصفحة بيضل جديد */
export function seenAlerts(shop, last) {
  if (!Number.isSafeInteger(last) || last < 0) throw Error("التنبيه غير معروف");
  run("INSERT INTO cost_alerts_seen VALUES(?,?) ON CONFLICT(shop) DO UPDATE SET last=MAX(last,excluded.last)", shop, last);
}
const running = new Set(),
  attempts = new Map();
export function dashboard(id) {
  const status = one("SELECT synced,message FROM store_rules WHERE shop=?", id);
  const unseen = one(
    "SELECT COUNT(*) n FROM cost_alerts WHERE shop=? AND rowid>COALESCE((SELECT last FROM cost_alerts_seen WHERE shop=?),0)",
    id,
    id,
  ).n;
  return {
    rules: rules(id),
    linked: fs.existsSync(tokenFile(id)),
    saved: fs.existsSync(loginFile(id)),
    running: running.has(id),
    ...status,
    metrics: Object.fromEntries(
      ["view", "add", "miss"].map((k) => [
        k,
        all("SELECT label,hits FROM store_metrics WHERE shop=? AND kind=? ORDER BY hits DESC LIMIT 12", id, k),
      ]),
    ),
    reviews: all(
      "SELECT r.order_id,r.card,r.stars,r.body,r.approved,o.customer_name FROM store_reviews r LEFT JOIN customer_orders o ON o.id=r.order_id WHERE r.shop=? ORDER BY r.approved,r.rowid DESC LIMIT 100",
      id,
    ),
    unseen_alerts: unseen,
    // الجديد كله، ومعه من القديم لحد 30
    alerts: all("SELECT rowid AS id,* FROM cost_alerts WHERE shop=? ORDER BY rowid DESC LIMIT ?", id, Math.min(500, unseen + 30)),
    losses: all(
      "SELECT name,cost_price,sell_price FROM products WHERE shop_id=? AND active=1 AND online=1 AND cost_price>sell_price ORDER BY cost_price-sell_price DESC LIMIT 30",
      id,
    ),
  };
}
export async function connect(id, mobile, password) {
  if (typeof mobile !== "string" || typeof password !== "string" || !password || !mobile)
    throw Error("أدخل بيانات الحساب");
  if (running.has(id)) throw Error("انتظر اكتمال المزامنة");
  let token;
  try {
    token = await signIn(mobile, password);
    await checkWholesale(token);
  } catch {
    throw Error("تعذّر الدخول. تحقق من بيانات الحساب والاتصال بـ AtoZ");
  }
  if (running.has(id)) throw Error("انتظر اكتمال المزامنة");
  keepPrivate(tokenFile(id), token);
  keepPrivate(loginFile(id), JSON.stringify({ mobile, password }));
  refused.delete(id);
  if (rules(id).sync) void sync(id);
}
/** بيحذف الحساب المحفوظ وبيوقف التحديث. المنتجات بتضل. */
export function disconnect(id) {
  if (running.has(id)) throw Error("انتظر اكتمال المزامنة");
  saveRules(id, { ...rules(id), sync: false });
  for (const file of [loginFile(id), tokenFile(id)]) fs.rmSync(file, { force: true });
  run("UPDATE store_rules SET message='' WHERE shop=?", id);
}
const failures = new Map();
/** خبر واتساب لصاحب المتجر، مرة باليوم: انتهاء الجلسة دغري، والباقي بعد 3 محاولات */
function tellFailure(id, auth) {
  failures.set(id, (failures.get(id) || 0) + 1);
  if (!auth && failures.get(id) < 3) return;
  const text = auth
    ? "A to Z ما تحدّث، فضلت الأسعار القديمة. ادخل على حساب الجملة من جديد من الإعدادات."
    : "A to Z ما تحدّث، فضلت الأسعار القديمة. بنضل نجرب كل ربع ساعة.";
  if (!one("SELECT 1 FROM owner_notices WHERE shop=? AND text=? AND created>datetime('now','-20 hours')", id, text)) tell(id, text);
}
export async function sync(id) {
  if (running.has(id)) return;
  running.add(id);
  attempts.set(id, Date.now());
  try {
    if (fs.existsSync(loginFile(id))) {
      const { mobile, password } = JSON.parse(fs.readFileSync(loginFile(id), "utf8"));
      keepPrivate(tokenFile(id), await signIn(mobile, password).catch((e) => {
        if (e instanceof Refused) refused.set(id, localDate(one("SELECT timezone FROM shops WHERE id=?", id).timezone, new Date(Date.now())));
        throw e;
      }));
    }
    const token = fs.readFileSync(tokenFile(id), "utf8");
    const data = await downloadCatalog(config.imagesDir, token);
    const cfg = rules(id);
    if (!cfg.sync) return;
    const old = new Map(
      all(
        "SELECT code,cost_price FROM store_items s JOIN products p ON p.id=s.product_id WHERE s.shop_id=? AND s.listed=1 AND code LIKE 'atoz-%'",
        id,
      ).map((r) => [r.code, r.cost_price]),
    );
    if (
      new Set(data.map((e) => e.id)).size !== data.length ||
      data.some((e) => !Number.isSafeInteger(e.sell) || !Number.isSafeInteger(e.cost) || e.sell < 0 || e.cost < 0) ||
      !data.length ||
      data.filter((e) => old.has(e.id)).length < old.size * 0.9
    )
      throw Error("incomplete");
    tx(() => {
      for (const e of data) {
        if (old.has(e.id) && old.get(e.id) !== e.cost / 100)
          run(
            "INSERT INTO cost_alerts(shop,name,previous,current) VALUES(?,?,?,?)",
            id,
            e.name,
            old.get(e.id),
            e.cost / 100,
          );
        const percent = cfg.markups[e.category];
        if (Number.isFinite(percent) && e.cost > 0) e.sell = Math.ceil((e.cost * (100 + percent)) / 100);
        if (cfg.guard) e.sell = Math.max(e.sell, e.cost);
      }
      const c = saveSupplierCatalog(id, { name: "A to Z", prefix: "atoz" }, data);
      run(
        "UPDATE store_items SET listed=1, available=0 WHERE shop_id=? AND listed=0 AND code LIKE 'atoz-%' AND code IN (SELECT value FROM json_each(?))",
        id,
        JSON.stringify([...old.keys()]),
      );
      run(
        "UPDATE store_rules SET synced=?, message=? WHERE shop=?",
        Date.now(),
        "جديد " + c.added + " · تغييرات " + c.changed + " · غير مدرج " + c.gone,
        id,
      );
    });
    // نجح: الخبر اللي لسا ما انبعث ما عاد إله لزوم
    failures.delete(id);
    run("UPDATE owner_notices SET sent=1 WHERE shop=? AND sent=0 AND text LIKE 'A to Z ما تحدّث%'", id);
    void refreshGallery();
  } catch (e) {
    const auth = e instanceof Refused || /جملة|authoriz|token|sign.in|authenticat|401|403|الجلسة|تسجيل الدخول/i.test(e.message);
    console.error("A to Z:", auth ? "sign-in expired" : e.message);
    tellFailure(id, auth);
    run(
      "UPDATE store_rules SET message=? WHERE shop=?",
      auth
        ? "فشلت المزامنة. تحقق من صلاحية حساب الجملة وجدّد جلسة AtoZ."
        : "فشلت المزامنة بسبب الاتصال أو نقص البيانات. ستتم إعادة المحاولة تلقائياً.",
      id,
    );
  } finally {
    running.delete(id);
  }
}
/** كل دقيقة: يوم جديد بلّش (الساعة 12 بتوقيت المتجر) ولسا ما نجحت فيه مزامنة. الفاشلة بتنعاد كل ربع ساعة. */
export function scheduledSync(now = Date.now()) {
  for (const { shop, synced, timezone } of all("SELECT r.shop,r.synced,s.timezone FROM store_rules r JOIN shops s ON s.id=r.shop")) {
    const done = localDate(timezone, new Date(synced)) === localDate(timezone, new Date(now));
    if (refused.get(shop) === localDate(timezone, new Date(now))) continue;
    if (!done && rules(shop).sync && now - (attempts.get(shop) || 0) >= 900000) void sync(shop);
  }
}
