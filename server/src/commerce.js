import { refreshGallery } from "./gallery-refresh.js";
import { db, all, one, run, tx } from "./db.js";
import { config } from "./config.js";
import fs from "node:fs";
import path from "node:path";
import { signIn, downloadCatalog, checkWholesale } from "../scripts/import-atoz.js";
import { saveSupplierCatalog } from "./business/supplier-catalog.js";

db.exec(`
CREATE TABLE IF NOT EXISTS store_rules(shop INTEGER PRIMARY KEY, rules TEXT NOT NULL, synced INTEGER DEFAULT 0, message TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS store_metrics(shop INTEGER, kind TEXT, label TEXT, hits INTEGER, PRIMARY KEY(shop,kind,label));
CREATE TABLE IF NOT EXISTS store_reviews(shop INTEGER, order_id INTEGER, card TEXT, stars INTEGER, body TEXT, PRIMARY KEY(shop,order_id,card));
CREATE TABLE IF NOT EXISTS cost_alerts(shop INTEGER, name TEXT, previous REAL, current REAL, changed TEXT DEFAULT CURRENT_TIMESTAMP);
`);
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
};
export function rules(id) {
  return { ...defaults, ...JSON.parse(one("SELECT rules FROM store_rules WHERE shop=?", id)?.rules || "{}") };
}
const tokenFile = (id) => path.join(path.dirname(config.imagesDir), ".atoz-" + id);
export function saveRules(id, b) {
  const next = { ...defaults };
  for (const k of ["free", "coupon", "sale", "expires", "bundle"]) {
    if (!Number.isSafeInteger(b[k]) || b[k] < 0 || b[k] > (k === "free" ? 100000000 : k === "expires" ? 9e12 : 95))
      throw Error("قيمة غير صالحة");
    next[k] = b[k];
  }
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
    `SELECT coalesce(s.card_id,'p'||i.product_id) AS id FROM sale_items i JOIN sales a ON a.id=i.sale_id LEFT JOIN store_items s ON s.product_id=i.product_id WHERE a.shop_id=? AND i.product_id IS NOT NULL GROUP BY 1 HAVING SUM(i.quantity)>0 ORDER BY SUM(i.quantity) DESC LIMIT 10`,
    id,
  ).map((r) => r.id);
  return { best, free, category, sale, expires, pairA, pairB, bundle, coupon: !!coupon };
}
const fail = (s) => {
  throw Object.assign(Error(s), { status: 409 });
};
export function quote(shop, items, code, area) {
  const cfg = rules(shop.id);
  if (!Array.isArray(items) || !items.length || items.length > 100) fail("راجع السلة");
  const seen = new Set();
  const lines = items.map((i) => {
    if (!i || typeof i.id !== "string" || seen.has(i.id) || !Number.isInteger(i.qty) || i.qty < 1 || i.qty > 999)
      fail("راجع الكمية");
    seen.add(i.id);
    const p = one(
      `SELECT p.id product_id,p.name,p.sell_price,p.cost_price,coalesce(s.card_id,'p'||p.id) card,coalesce(s.category,p.category,'متنوع') category FROM products p LEFT JOIN store_items s ON p.id=s.product_id WHERE p.shop_id=? AND p.active=1 AND p.online=1 AND coalesce(s.code,'p'||p.id)=?`,
      shop.id,
      i.id,
    );
    if (!p || !(p.sell_price > 0)) fail("المنتج لم يعد متاحاً");
    return { ...p, qty: i.qty, price: Math.round(p.sell_price * 100) };
  });
  const typed = String(code || "")
    .trim()
    .toUpperCase();
  if (typed && (!cfg.coupon || typed !== cfg.code)) fail("الكوبون غير صالح");
  const paired = cfg.bundle && [cfg.pairA, cfg.pairB].every((id) => lines.some((l) => l.card === id));
  let subtotal = 0,
    net = 0;
  const priced = lines.map((l) => {
    const percent = Math.max(
      typed ? cfg.coupon : 0,
      cfg.expires > Date.now() && (!cfg.category || cfg.category === l.category) ? cfg.sale : 0,
      paired && [cfg.pairA, cfg.pairB].includes(l.card) ? cfg.bundle : 0,
    );
    const cost = Math.ceil(l.cost_price * 100 - 1e-7);
    if (cfg.guard && cost > l.price) fail("السعر قيد المراجعة للمنتج " + l.name);
    const price = Math.max(cfg.guard ? cost : 0, Math.round((l.price * (100 - percent)) / 100));
    subtotal += l.price * l.qty;
    net += price * l.qty;
    return { product_id: l.product_id, name: l.name, quantity: l.qty, unit_price: price / 100 };
  });
  const fee = cfg.free && net >= cfg.free ? 0 : (shop.areas.find((a) => a.name === area)?.fee ?? 0);
  return { priced, subtotal, net, fee, total: net + fee, discount: subtotal - net };
}
export function record(id, kind, label) {
  if (!["view", "add", "miss"].includes(kind) || typeof label !== "string" || !label.trim() || label.length > 70)
    return;
  if (kind === "miss" ? /[\d٠-٩]{7}|[@/:]/.test(label) : !/^(atoz-|p)\d+$/.test(label)) return;
  run(
    "INSERT INTO store_metrics VALUES(?,?,?,1) ON CONFLICT(shop,kind,label) DO UPDATE SET hits=hits+1",
    id,
    kind,
    label.trim().toLowerCase(),
  );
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
        "SELECT 1 FROM products p LEFT JOIN store_items s ON p.id=s.product_id WHERE p.shop_id=? AND p.id=? AND coalesce(s.card_id,'p'||p.id)=?",
        shop,
        i.product_id,
        card,
      ),
    )
  )
    fail("التقييم متاح بعد تسليم الطلب");
  run(
    "INSERT INTO store_reviews VALUES(?,?,?,?,?) ON CONFLICT(shop,order_id,card) DO UPDATE SET stars=excluded.stars,body=excluded.body",
    shop,
    order.id,
    card,
    stars,
    body.trim(),
  );
}
const running = new Set(),
  attempts = new Map();
export function dashboard(id) {
  const status = one("SELECT synced,message FROM store_rules WHERE shop=?", id);
  return {
    rules: rules(id),
    linked: fs.existsSync(tokenFile(id)),
    running: running.has(id),
    ...status,
    metrics: Object.fromEntries(
      ["view", "add", "miss"].map((k) => [
        k,
        all("SELECT label,hits FROM store_metrics WHERE shop=? AND kind=? ORDER BY hits DESC LIMIT 12", id, k),
      ]),
    ),
    alerts: all("SELECT * FROM cost_alerts WHERE shop=? ORDER BY rowid DESC LIMIT 30", id),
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
  const tmp = tokenFile(id) + ".tmp";
  fs.writeFileSync(tmp, token, { mode: 0o600 });
  fs.renameSync(tmp, tokenFile(id));
  if (rules(id).sync) void sync(id);
}
export async function sync(id) {
  if (running.has(id)) return;
  running.add(id);
  attempts.set(id, Date.now());
  try {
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
    void refreshGallery();
  } catch (e) {
    const auth = /جملة|authoriz|token|sign.in|authenticat|401|403|الجلسة|تسجيل الدخول/i.test(e.message);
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
export function scheduledSync() {
  for (const { shop } of all("SELECT shop FROM store_rules WHERE synced<?", Date.now() - 900000))
    if (rules(shop).sync && Date.now() - (attempts.get(shop) || 0) >= 900000) void sync(shop);
}
