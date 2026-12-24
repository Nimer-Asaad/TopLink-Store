// نقل برنامج المحل القديم (Flutter: pos_store.sqlite). الموردين والديون والصيانة المفتوحة بينتقلوا دغري،
// والمنتجات بتستنى بقائمة، وصاحب المحل بيختار شو يضيف. كلها بتنزل مخفية عن الأونلاين. فواتير الشراء بتيجي سجل للعرض بس، وسجل البيع بييجي شهر شهر (shop-history.js).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { all, one, run, tx } from "../db.js";
import { localDate, localToWa, round2 } from "../util.js";
import { addProduct, getProduct, logMovement, receive } from "./inventory.js";
import { saveOldSales } from "./shop-history.js";
import { saveOldPurchases } from "./offers.js";
import { getShop } from "./shops.js";

const JOB = "move_shop", EMPTY_JOB = "move_shop_empty", HISTORY_JOB = "move_shop_history";
/** القديم بيخزّن بالأغورة، والتاريخ بالثواني أو بأجزاء الثانية */
export const shekels = (v) => round2(Number(v || 0) / 100);
const dateOf = (v) => {
  const n = Number(v);
  const d = v == null ? new Date() : Number.isFinite(n) ? new Date(n > 1e11 ? n : n * 1000) : new Date(v);
  return Number.isNaN(+d) ? new Date() : d;
};
export const stamp = (v) => dateOf(v).toISOString().replace("T", " ").slice(0, 19);
export const text = (v) => String(v ?? "").trim() || null;
const STAGES = { received: "received", diagnosing: "checking", "waiting parts": "part_ordered", fixing: "in_repair", ready: "ready" };

/** بيقرأ نسخة من الملف، والأصل ما بينفتح */
function readOld(file) {
  if (!file || !fs.existsSync(file)) throw new Error(`ما لقيت الملف: ${file}`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "move-shop-"));
  try {
    const copy = path.join(dir, "old.sqlite");
    for (const end of ["", "-wal"]) if (fs.existsSync(file + end)) fs.copyFileSync(file + end, copy + end);
    const db = new DatabaseSync(copy);
    try {
      if (db.prepare("PRAGMA integrity_check").get().integrity_check !== "ok") throw new Error("ملف البيانات خربان");
      const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name));
      const rows = (t) => (tables.has(t) ? db.prepare(`SELECT * FROM "${t}" ORDER BY rowid`).all() : []);
      return Object.fromEntries(["suppliers", "products", "customers", "debts", "purchases", "purchase_payments", "purchase_returns", "purchase_items", "purchase_return_items", "repairs", "repair_parts", "sales", "sale_items", "service_transactions", "side_revenue",
        "supplier_requested_products", "missing_products_notes", "service_daily_inventory"].map((t) => [t, rows(t)]));
    } finally { db.close(); }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

/** رصيد المورد زي ما بيحسبه البرنامج القديم: المشتريات بعد المرتجع، ناقص المدفوع والخصومات */
function supplierBalance(old, id) {
  const sum = (rows, key) => rows.reduce((n, r) => n + Number(r[key] || 0), 0);
  const purchases = old.purchases.filter((p) => p.supplier_id === id), ids = new Set(purchases.map((p) => p.id));
  const payments = old.purchase_payments.filter((p) => p.supplier_id === id);
  return sum(purchases, "total") - sum(old.purchase_returns.filter((r) => ids.has(r.purchase_id)), "total")
    - sum(purchases, "paid") - sum(purchases, "discount") - sum(payments.filter((p) => p.purchase_id == null), "amount") - sum(payments, "discount");
}

/** dryRun = بيحسب وبيرجّع كل إشي زي ما كان. مرة وحدة لكل محل. */
export function moveShop(shopId, file, { dryRun = false } = {}) {
  const shop = getShop(shopId);
  if (!shop) throw new Error(`ما في محل رقم ${shopId}`);
  if (one("SELECT 1 FROM job_runs WHERE shop_id = ? AND job = ?", shopId, JOB)) throw new Error("بيانات المحل انتقلت من قبل");
  const old = readOld(file);
  const day = (v) => (v == null ? null : localDate(shop.timezone, dateOf(v)));
  const stats = { suppliers: 0, suppliers_debt: 0, customers: 0, debts: 0, debts_total: 0, repairs: 0, products: 0, products_empty: 0, wanted: 0, service_counts: 0 };
  const undo = new Error("dry run");
  try {
    tx(() => {
      const supplierIds = new Map();
      for (const s of old.suppliers) {
        const name = text(s.name) ?? "مورد";
        const same = one("SELECT id FROM suppliers WHERE shop_id = ? AND active = 1 AND name = ?", shopId, name);
        const id = same?.id ?? Number(run("INSERT INTO suppliers (shop_id, name, phone, address) VALUES (?,?,?,?)", shopId, name, localToWa(s.phone) || null, text(s.address)).lastInsertRowid);
        supplierIds.set(s.id, id);
        const owed = shekels(supplierBalance(old, s.id));
        if (owed) run("INSERT INTO supplier_ledger (shop_id, supplier_id, kind, amount, note, local_date) VALUES (?,?,?,?,'رصيد من البرنامج القديم',?)",
          shopId, id, owed > 0 ? "purchase" : "payment", Math.abs(owed), localDate(shop.timezone));
        stats.suppliers++;
        stats.suppliers_debt = round2(stats.suppliers_debt + owed);
      }
      const customers = new Map(old.customers.map((c) => [c.id, { name: text(c.name), phone: localToWa(c.phone) || null }]));
      for (const c of customers.values()) {
        if (c.phone) run("INSERT INTO contacts (shop_id, phone, name) VALUES (?,?,?) ON CONFLICT (shop_id, phone) DO UPDATE SET name = COALESCE(contacts.name, excluded.name)", shopId, c.phone, c.name);
        stats.customers++;
      }
      const LABEL = { sale: "فاتورة", repair: "صيانة", service: "خدمة" };
      for (const d of old.debts) {
        const owed = shekels(d.amount);
        if (d.is_settled || !(owed > 0)) continue;
        const c = customers.get(d.customer_id);
        // manual: الفاتورة نفسها بالبرنامج القديم
        run("INSERT INTO customer_debts (shop_id, customer_name, customer_phone, source_type, amount, note, due_date, created_at) VALUES (?,?,?,'manual',?,?,?,?)",
          shopId, c?.name ?? text(d.customer_name), c?.phone ?? (localToWa(d.customer_phone) || null), owed,
          ["من البرنامج القديم", LABEL[d.source_type], text(d.note)].filter(Boolean).join(" · "), day(d.due_date), stamp(d.created_at));
        stats.debts++;
        stats.debts_total = round2(stats.debts_total + owed);
      }
      const productById = new Map(old.products.map((p) => [p.id, p]));
      for (const r of old.repairs) {
        const status = STAGES[String(r.status ?? "").trim().toLowerCase()];
        if (!status || r.transaction_status === "reversed") continue;
        const c = customers.get(r.customer_id);
        const parts = old.repair_parts.filter((p) => p.repair_id === r.id);
        const partsPrice = parts.reduce((n, p) => n + Number(p.unit_price) * p.qty, 0), partsCost = parts.reduce((n, p) => n + Number(productById.get(p.product_id)?.cost_price ?? 0) * p.qty, 0);
        const id = Number(run(`INSERT INTO repairs (shop_id, customer_name, customer_phone, device, model, imei, issue, labor, price, part_cost, deposit, status, notes, created_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'من البرنامج القديم',?)`, shopId, text(r.customer_name) ?? c?.name ?? "زبون", localToWa(r.customer_phone) || c?.phone || "", text(r.device) ?? "جهاز",
          text(r.model), text(r.imei), text(r.issue) ?? "-", shekels(r.estimated_cost), shekels(Number(r.estimated_cost || 0) + partsPrice), shekels(partsCost), shekels(r.paid_at_receive), status, stamp(r.created_at)).lastInsertRowid);
        // القطعة طلعت من مخزون القديم من قبل، فما بنربطها بمنتج هون
        for (const p of parts) run("INSERT INTO repair_parts (repair_id, name, quantity, unit_price, unit_cost) VALUES (?,?,?,?,?)", id,
          text(productById.get(p.product_id)?.name) ?? "قطعة", p.qty, shekels(p.unit_price), shekels(productById.get(p.product_id)?.cost_price));
        stats.repairs++;
      }
      for (const p of old.products) {
        if (!(p.qty > 0)) { stats.products_empty++; continue; }
        run("INSERT INTO move_products (shop_id, name, category, barcode, cost, price, quantity, supplier_id) VALUES (?,?,?,?,?,?,?,?)", shopId, text(p.name) ?? "منتج",
          text(p.category), text(p.barcode), shekels(p.cost_price), shekels(p.sell_price), p.qty, supplierIds.get(p.supplier_id) ?? null);
        stats.products++;
      }
      for (const w of [...old.supplier_requested_products, ...old.missing_products_notes]) {
        const status = String(w.status ?? "").toLowerCase();
        const name = text(w.product_name ?? w.item_name);
        if (!name || ["arrived", "received", "cancelled", "canceled", "done"].includes(status)) continue;
        run("INSERT INTO wanted_items (shop_id, name, quantity, note, status) VALUES (?,?,?,?,?)", shopId, name, Math.max(1, Math.trunc(w.requested_qty ?? 1)), text(w.customer_note), status === "ordered" ? "ordered" : "wanted");
        stats.wanted++;
      }
      // آخر إغلاق لكل رصيد، مشان يطلع افتتاحي أول يوم
      const last = new Map();
      for (const c of old.service_daily_inventory) if (!(last.get(c.provider)?.date >= c.date)) last.set(c.provider, c);
      for (const c of last.values()) {
        run("INSERT OR IGNORE INTO service_counts (shop_id, local_date, balance, opening, closing, note) VALUES (?,?,?,?,?,?)", shopId, day(c.date), c.provider,
          shekels(c.opening_balance_cents), shekels(c.closing_balance_cents), text(c.notes));
        stats.service_counts++;
      }
      run("INSERT INTO job_runs (shop_id, job, run_key) VALUES (?,?,?)", shopId, JOB, new Date().toISOString());
      if (dryRun) throw undo;
    });
  } catch (e) { if (e !== undo) throw e; }
  return stats;
}

/** المنتجات اللي كميتها صفر أو أقل، بعد moveShop: بتنضاف للقائمة بكمية صفر. مرة وحدة لكل محل. */
export function moveEmpty(shopId, file, { dryRun = false } = {}) {
  const done = (job) => one("SELECT 1 FROM job_runs WHERE shop_id = ? AND job = ?", shopId, job);
  if (!done(JOB)) throw new Error("انقل بيانات المحل أول");
  if (done(EMPTY_JOB)) throw new Error("المنتجات الخلصانة انتقلت من قبل");
  const old = readOld(file), names = new Map(old.suppliers.map((s) => [s.id, text(s.name)]));
  const empty = old.products.filter((p) => !(p.qty > 0));
  if (!dryRun) tx(() => {
    for (const p of empty) {
      const supplier = names.get(p.supplier_id) && one("SELECT id FROM suppliers WHERE shop_id = ? AND active = 1 AND name = ?", shopId, names.get(p.supplier_id));
      run("INSERT INTO move_products (shop_id, name, category, barcode, cost, price, quantity, supplier_id) VALUES (?,?,?,?,?,?,0,?)", shopId, text(p.name) ?? "منتج",
        text(p.category), text(p.barcode), shekels(p.cost_price), shekels(p.sell_price), supplier?.id ?? null);
    }
    run("INSERT INTO job_runs (shop_id, job, run_key) VALUES (?,?,?)", shopId, EMPTY_JOB, new Date().toISOString());
  });
  return { products: empty.length, below_zero: empty.filter((p) => p.qty < 0).length };
}

/** بعد moveShop: فواتير الشراء والدفعات القديمة، سجل للعرض ولمقارنة الأسعار. ما بتلمس المخزون ولا حساب الموردين. */
export function moveHistory(shopId, file, { dryRun = false } = {}) {
  const done = (job) => one("SELECT 1 FROM job_runs WHERE shop_id = ? AND job = ?", shopId, job);
  if (!done(JOB)) throw new Error("انقل بيانات المحل أول");
  if (done(HISTORY_JOB)) throw new Error("سجل المشتريات انتقل من قبل");
  const old = readOld(file);
  const supplier = new Map(old.suppliers.map((s) => [s.id, text(s.name)])), product = new Map(old.products.map((p) => [p.id, p]));
  const items = Map.groupBy(old.purchase_items, (i) => i.purchase_id), back = new Map(), backTotal = new Map();
  for (const r of old.purchase_return_items) back.set(r.purchase_item_id, (back.get(r.purchase_item_id) ?? 0) + r.qty);
  for (const r of old.purchase_returns) backTotal.set(r.purchase_id, (backTotal.get(r.purchase_id) ?? 0) + Number(r.total));
  const bills = [
    ...old.purchases.map((b) => ({
      kind: "purchase", supplier: supplier.get(b.supplier_id) ?? "بدون مورد", amount: shekels(b.total), paid: shekels(b.paid), discount: shekels(b.discount),
      returned: shekels(backTotal.get(b.id)), note: text(b.invoice_number), created_at: stamp(b.created_at),
      lines: (items.get(b.id) ?? []).map((i) => ({ name: text(product.get(i.product_id)?.name) ?? "منتج", barcode: text(product.get(i.product_id)?.barcode), quantity: i.qty, unit_cost: shekels(i.unit_cost), returned: back.get(i.id) ?? 0 })),
    })),
    ...old.purchase_payments.map((p) => ({ kind: "payment", supplier: supplier.get(p.supplier_id) ?? "بدون مورد", amount: shekels(p.amount), paid: 0, discount: shekels(p.discount), returned: 0, note: text(p.description), created_at: stamp(p.payment_date), lines: [] })),
  ].sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
  if (!dryRun) tx(() => {
    saveOldPurchases(shopId, bills);
    run("INSERT INTO job_runs (shop_id, job, run_key) VALUES (?,?,?)", shopId, HISTORY_JOB, new Date().toISOString());
  });
  const total = (kind) => round2(bills.reduce((n, b) => n + (b.kind === kind ? b.amount : 0), 0));
  return { purchases: old.purchases.length, items: bills.reduce((n, b) => n + b.lines.length, 0), purchases_total: total("purchase"), payments: old.purchase_payments.length, payments_total: total("payment") };
}

/** بعد moveShop: سجل البيع لشهر واحد، للعرض وللتقارير */
export function moveSales(shopId, file, { dryRun = false, month } = {}) {
  if (!one("SELECT 1 FROM job_runs WHERE shop_id = ? AND job = ?", shopId, JOB)) throw new Error("انقل بيانات المحل أول");
  return saveOldSales(shopId, readOld(file), month, { dryRun });
}

export const words = (name) => new Set(String(name).toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/جفر/g, "كفر").split(/[^\p{L}\p{N}]+/u).filter(Boolean));
/** أرقام الاسم. رقم موديل مختلف = مش نفس المنتج. */
export const numbers = (s) => [...s].filter((w) => /\d/.test(w)).sort().join();

/**
 * بترجّع دالة بتلاقي أقرب منتج للاسم (تشابه 0.6 وفوق). الفهرس بالكلمة مشان نقارن بس مع اللي فيهم كلمة مشتركة:
 * مقارنة كل اسم بكل المنتجات كانت توقّف السيرفر ثواني.
 */
function matcher(products) {
  const list = products.map((p) => { const w = words(p.name); return { p, size: w.size, numbers: numbers(w), words: w }; });
  const byWord = new Map();
  list.forEach((x, i) => { for (const w of x.words) byWord.get(w)?.push(i) ?? byWord.set(w, [i]); });
  return (name) => {
    const mine = words(name), key = numbers(mine), common = new Map();
    for (const w of mine) for (const i of byWord.get(w) ?? []) common.set(i, (common.get(i) ?? 0) + 1);
    let best = -1, score = 0.6;
    for (const [i, n] of common) {
      if (list[i].numbers !== key) continue;
      const like = n / (mine.size + list[i].size - n);
      if (like > score || (like === score && i > best)) { best = i; score = like; }
    }
    return best < 0 ? null : { ...list[best].p, same: score === 1 };
  };
}

/** المنتجات اللي بتستنى، ومع كل واحد المنتج الموجود اللي بيشبهه */
export function moveList(shopId) {
  const closest = matcher(all("SELECT id, name, sell_price, quantity, (SELECT list_price FROM store_items WHERE product_id = products.id) AS site_price FROM products WHERE shop_id = ? AND active = 1", shopId));
  return all(`SELECT m.*, s.name AS supplier, (m.product_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM store_items WHERE product_id = m.product_id)) AS own FROM move_products m LEFT JOIN suppliers s ON s.id = m.supplier_id WHERE m.shop_id = ? ORDER BY m.category, m.name`, shopId)
    .map((m) => ({ ...m, like: m.state === "waiting" ? closest(m.name) : null }));
}

/** اقتراحات للتبديل: بدون بحث = الأقرب للاسم (الكلمة النادرة بتوزن أكثر)، ومع بحث = كل الكلمات موجودة بالاسم */
export function lookalikes(shopId, { q = "", name = "", except = 0 }) {
  const rows = all(`SELECT p.id, p.name, p.image_url, p.sell_price, p.cost_price, p.quantity, p.scan_code, (SELECT list_price FROM store_items WHERE product_id = p.id) AS site_price, s.name AS supplier,
      (SELECT listed AND available FROM store_items WHERE product_id = p.id) AS supplied
    FROM products p LEFT JOIN suppliers s ON s.id = p.supplier_id WHERE p.shop_id = ? AND p.active = 1 AND p.id <> ?`, shopId, except);
  const typed = q.trim().toLowerCase();
  if (typed) {
    const parts = typed.split(/\s+/);
    return rows.filter((p) => p.scan_code === q.trim() || parts.every((w) => p.name.toLowerCase().includes(w))).sort((a, b) => a.name.length - b.name.length).slice(0, 40);
  }
  const mine = words(name), sets = rows.map((p) => words(p.name)), seen = new Map([...mine].map((w) => [w, 0]));
  for (const s of sets) for (const w of mine) if (s.has(w)) seen.set(w, seen.get(w) + 1);
  return rows.map((p, i) => ({ p, score: [...mine].reduce((n, w) => n + (sets[i].has(w) ? Math.log(1 + rows.length / seen.get(w)) : 0), 0) / Math.sqrt(sets[i].size + 1) }))
    .filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 12).map((x) => x.p);
}

/**
 * add: [{id, product_id}] (product_id = زيد كميته على منتج موجود، بدونه = منتج جديد)، skip/restore: [id].
 */
export function decideMove(shopId, { add = [], skip = [], restore = [] }) {
  return tx(() => {
    for (const { id, product_id } of add) {
      const m = one("SELECT * FROM move_products WHERE shop_id = ? AND id = ? AND state <> 'added'", shopId, id);
      if (!m) continue;
      // باركود مكرر بالقديم بضل لأول منتج
      const code = m.barcode && !one("SELECT 1 FROM products WHERE shop_id = ? AND active = 1 AND scan_code = ?", shopId, m.barcode) ? m.barcode : null;
      let target = product_id;
      if (target) {
        const p = getProduct(shopId, target);
        if (!p?.active) throw new Error(`"${m.name}": المنتج اللي اخترته مش موجود`);
        receive(shopId, p, { quantity: m.quantity, code, price: m.price });
        logMovement(shopId, target, m.quantity, "move");
      } else {
        let name = m.name;
        for (let n = 2; one("SELECT 1 FROM products WHERE shop_id = ? AND active = 1 AND name = ?", shopId, name); n++) name = `${m.name} (${n})`;
        target = addProduct(shopId, { name, category: m.category, cost_price: m.cost, sell_price: m.price, quantity: m.quantity, supplier_id: m.supplier_id, scan_code: code, online: 0 }).id;
      }
      run("UPDATE move_products SET state = 'added', product_id = ? WHERE id = ?", target, id);
    }
    const mark = (ids, from, to) => { for (const id of ids) run("UPDATE move_products SET state = ? WHERE shop_id = ? AND id = ? AND state = ?", to, shopId, id, from); };
    mark(skip, "waiting", "skipped");
    mark(restore, "skipped", "waiting");
    return { waiting: one("SELECT COUNT(*) AS n FROM move_products WHERE shop_id = ? AND state = 'waiting'", shopId).n };
  });
}
