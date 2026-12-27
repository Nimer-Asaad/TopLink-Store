import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { OAuth2Client } from "google-auth-library";
import express from "express";
import { all, db, one, run, tx } from "./db.js";

db.exec(`
  CREATE TABLE IF NOT EXISTS storefront_accounts (
    id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id),
    email TEXT NOT NULL, name TEXT NOT NULL, password TEXT, google_sub TEXT,
    active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(shop_id, email), UNIQUE(shop_id, google_sub)
  );
  CREATE TABLE IF NOT EXISTS storefront_sessions (
    token TEXT PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES storefront_accounts(id),
    expires INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS storefront_owner_sessions (
    token TEXT PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id),
    email TEXT NOT NULL, expires INTEGER NOT NULL
  );
`);

const derive = promisify(scrypt);
const random = () => randomBytes(32).toString("base64url");
const hash = token => createHash("sha256").update(token).digest("hex");
const cookie = (req, name) => (req.get("cookie") ?? "").split(/;\s*/).find(c => c.startsWith(name + "="))?.slice(name.length + 1);
const cookieOptions = { httpOnly: true, sameSite: "lax", path: "/api/public/customer", secure: process.env.NODE_ENV === "production" || process.env.PUBLIC_APP_URL?.startsWith("https:") };
const SESSION = "toplink_customer";
const STATE = "toplink_google_state";
const lifetime = 14 * 24 * 60 * 60 * 1000;
const dummySalt = random();
const googleId = process.env.STORE_GOOGLE_CLIENT_ID;
const googleSecret = process.env.STORE_GOOGLE_CLIENT_SECRET;
const origin = process.env.PUBLIC_APP_URL?.replace(/\/$/, "");
const google = googleId && googleSecret && origin?.startsWith("https:") ?
  new OAuth2Client(googleId, googleSecret, origin + "/api/public/customer/google/callback") : null;
const ownerEmail = process.env.STORE_GOOGLE_OWNER_EMAIL?.trim().toLowerCase();
const ownerShop = Number(process.env.POS_SHOP_ID);
const ownerCookie = "toplink_owner";
const ownerOptions = { ...cookieOptions, path: "/api" };

export function googleOwnerShop(req) {
  const token = cookie(req, ownerCookie);
  if (!google || !ownerEmail || !ownerShop || !token) return;
  return one(`SELECT shop_id FROM storefront_owner_sessions
    WHERE token=? AND email=? AND shop_id=? AND expires>?`, hash(token), ownerEmail, ownerShop, Date.now())?.shop_id;
}

function beginOwnerSession(req, res) {
  const token = random();
  const old = cookie(req, ownerCookie);
  const duration = 12 * 60 * 60 * 1000;
  tx(() => {
    if (old) run("DELETE FROM storefront_owner_sessions WHERE token=?", hash(old));
    run("DELETE FROM storefront_owner_sessions WHERE expires<=?", Date.now());
    run("INSERT INTO storefront_owner_sessions VALUES (?, ?, ?, ?)", hash(token), ownerShop, ownerEmail, Date.now() + duration);
  });
  res.cookie(ownerCookie, token, { ...ownerOptions, maxAge: duration });
}

/** بيسكّر دخول الإدارة على هاد المتصفح، بأي طريقة كان */
function endOwnerSession(req, res) {
  const token = cookie(req, ownerCookie);
  if (token) run("DELETE FROM storefront_owner_sessions WHERE token=?", hash(token));
  res.clearCookie(ownerCookie, ownerOptions);
  res.clearCookie("pos_session", { httpOnly: true, sameSite: "strict", path: "/api", secure: cookieOptions.secure });
}

function beginSession(req, res, id) {
  const token = random();
  const old = cookie(req, SESSION);
  tx(() => {
    if (old) run("DELETE FROM storefront_sessions WHERE token=?", hash(old));
    run("DELETE FROM storefront_sessions WHERE expires<=?", Date.now());
    run("INSERT INTO storefront_sessions VALUES (?, ?, ?)", hash(token), id, Date.now() + lifetime);
  });
  res.cookie(SESSION, token, { ...cookieOptions, maxAge: lifetime });
  // اللي دخل كزبون ما بيضل قدامه باب الإدارة مفتوح من دخول قديم على نفس الجهاز
  endOwnerSession(req, res);
}

export function customerRoutes(router, openShop) {
  const attempts = new Map();
  router.use("/public/customer", express.json({ limit: "8kb" }), (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (req.method === "POST" && (!req.is("application/json") ||
      req.get("origin") !== (origin || req.protocol + "://" + req.get("host")))) return res.sendStatus(403);
    if (req.method === "POST" && /^\/(login|register)\//.test(req.path)) {
      const now = Date.now();
      for (const [key, value] of attempts) if (value.until < now) attempts.delete(key);
      const proxy = req.socket.remoteAddress?.replace(/^::ffff:/, "");
      const ip = proxy === "127.0.0.1" || proxy === "::1" || process.env.POS_SESSION_URL
        ? (req.get("x-forwarded-for") ?? proxy)?.split(",").at(-1)?.trim() : proxy;
      const key = ip || "unknown";
      const entry = attempts.get(key) || { until: now + 900000, count: 0 };
      attempts.set(key, entry);
      if (++entry.count > 20) return res.status(429).json({ error: "حاول بعد ربع ساعة" });
    }
    next();
  });
  router.get("/public/customer/status/:shop", (req, res) => {
    const shop = openShop(req.params.shop);
    if (!shop) return res.sendStatus(404);
    const token = cookie(req, SESSION);
    const account = token && one(`SELECT a.name, a.email, a.created_at,
      CASE WHEN a.google_sub IS NOT NULL THEN 'google' ELSE 'email' END AS method
      FROM storefront_accounts a
      JOIN storefront_sessions s ON s.account_id=a.id
      WHERE s.token=? AND s.expires>? AND a.shop_id=? AND a.active=1`, hash(token), Date.now(), shop.id);
    res.json({ account: account || null, google: Boolean(google) });
  });
  for (const action of ["login", "register"]) router.post("/public/customer/" + action + "/:shop", async (req, res) => {
    const shop = openShop(req.params.shop);
    if (!shop) return res.sendStatus(404);
    const { email, password, name } = req.body ?? {};
    const normalized = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) || normalized.length > 254 ||
        typeof password !== "string" || password.length < 10 || password.length > 128) {
      return res.status(400).json({ error: "أدخل إيميل صحيح وكلمة مرور من ١٠ إلى ١٢٨ حرف" });
    }
    const existing = one("SELECT id, password, active FROM storefront_accounts WHERE shop_id=? AND email=?", shop.id, normalized);
    if (action === "register") {
      if (shop.id === ownerShop && normalized === ownerEmail) {
        return res.status(400).json({ error: "هذا الإيميل خاص بالإدارة. استخدم الدخول عبر Google." });
      }
      if (typeof name !== "string" || !name.trim() || name.trim().length > 80) return res.status(400).json({ error: "أدخل اسمك" });
      const salt = random();
      const derived = await derive(password, salt, 64);
      const created = run(`INSERT INTO storefront_accounts (shop_id,email,name,password)
        VALUES (?,?,?,?) ON CONFLICT(shop_id,email) DO NOTHING`, shop.id, normalized, name.trim(), salt + ":" + derived.toString("hex"));
      if (!created.changes) return res.status(409).json({ error: "تعذّر إنشاء الحساب بهذا الإيميل" });
      beginSession(req, res, Number(created.lastInsertRowid));
    } else {
      const [salt, digest] = existing?.password?.split(":") ?? [];
      const derived = await derive(password, salt || dummySalt, 64);
      if (!digest || !timingSafeEqual(derived, Buffer.from(digest, "hex")) || !existing.active) {
        return res.status(401).json({ error: "الإيميل أو كلمة المرور غير صحيحة" });
      }
      beginSession(req, res, existing.id);
    }
    res.json({ ok: true });
  });
  router.post("/public/customer/logout", (req, res) => {
    const token = cookie(req, SESSION);
    if (token) run("DELETE FROM storefront_sessions WHERE token=?", hash(token));
    res.clearCookie(SESSION, cookieOptions).json({ ok: true });
  });
  router.get("/public/customer/google/start/:shop", (req, res) => {
    const shop = openShop(req.params.shop);
    if (!google || !shop) return res.sendStatus(404);
    const state = shop.id + "." + random();
    res.cookie(STATE, state, { ...cookieOptions, maxAge: 600000 });
    res.redirect(google.generateAuthUrl({ scope: ["openid", "email", "profile"], state }));
  });
  router.get("/public/customer/google/owner", (_req, res) => {
    if (!google || !ownerEmail || !ownerShop) return res.sendStatus(404);
    const state = "owner." + random();
    res.cookie(STATE, state, { ...cookieOptions, maxAge: 600000 });
    res.redirect(google.generateAuthUrl({
      scope: ["openid", "email"], state, login_hint: ownerEmail, prompt: "select_account",
    }));
  });
  router.post("/public/customer/owner-logout", (req, res) => {
    endOwnerSession(req, res);
    res.json({ ok: true });
  });
  router.get("/public/customer/google/callback", async (req, res) => {
    const state = cookie(req, STATE);
    res.clearCookie(STATE, cookieOptions);
    if (!google || !state || req.query.state !== state || !/^(?:owner|\d+)\.[\w-]+$/.test(state)) return res.sendStatus(400);
    const owner = state.startsWith("owner.");
    const shop = owner ? null : openShop(state.split(".")[0]);
    if (!owner && !shop) return res.sendStatus(404);
    const target = owner ? "/shop" : "/store/" + shop.id;
    try {
      if (typeof req.query.code !== "string") throw new Error("missing code");
      const { tokens } = await google.getToken(req.query.code);
      const ticket = await google.verifyIdToken({ idToken: tokens.id_token, audience: googleId });
      const profile = ticket.getPayload();
      if (!profile?.email_verified || !profile.email || !profile.sub) throw new Error("missing identity");
      const email = profile.email.toLowerCase();
      if (!owner && shop.id === ownerShop && email === ownerEmail) {
        beginOwnerSession(req, res);
        return res.redirect("/shop");
      }
      if (owner) {
        if (!ownerShop || !ownerEmail || email !== ownerEmail) throw new Error("owner mismatch");
        beginOwnerSession(req, res);
        return res.redirect(target);
      }
      const account = tx(() => {
        run(`INSERT INTO storefront_accounts (shop_id,email,name,google_sub)
          VALUES (?,?,?,?) ON CONFLICT DO NOTHING`, shop.id, email, (profile.name || email).slice(0, 80), profile.sub);
        return one("SELECT id, active FROM storefront_accounts WHERE shop_id=? AND google_sub=?", shop.id, profile.sub);
      });
      if (!account?.active) throw new Error("account unavailable");
      beginSession(req, res, account.id);
      res.redirect(target);
    } catch {
      res.redirect(target + (owner ? "?admin=error" : "?account=error"));
    }
  });
}

export function listStorefrontAccounts(shop) {
  return all(`SELECT id, name, email, active, created_at, google_sub IS NOT NULL AS google
    FROM storefront_accounts WHERE shop_id=? ORDER BY id DESC`, shop);
}

export function setStorefrontAccountActive(shop, id, active) {
  if (!Number.isSafeInteger(id) || typeof active !== "boolean") throw new Error("الحساب غير صالح");
  tx(() => {
    const update = run("UPDATE storefront_accounts SET active=? WHERE shop_id=? AND id=?", Number(active), shop, id);
    if (!update.changes) throw new Error("الحساب غير موجود");
    if (!active) run("DELETE FROM storefront_sessions WHERE account_id=?", id);
  });
}
