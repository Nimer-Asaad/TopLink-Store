// نقل البيانات من تطبيق Flutter القديم (pos_store.sqlite) للنظام الجديد.
//
//   npm run import-flutter -- --from "C:\Users\...\Documents\pos_store.sqlite" --shop 1
//   npm run import-flutter -- --from "...\pos_store.sqlite" --name "المجد" --owner-phone 9705...
//   أضف --dry-run للتجربة بدون ما ينكتب إشي.
//
// الملف الأصلي ما بينلمس: بنعمل نسخة بمجلد مؤقت وبنقرأ منها بس.
// المبالغ بتطبيق Flutter مخزنة بالأغورة (×100) — بنحوّلها لشيكل.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { DatabaseSync } from "node:sqlite";
import { db, one, all, run } from "../src/db.js";
import { createShop, getShop } from "../src/business/shops.js";
import { localDate, normPhone, round2 } from "../src/util.js";

const { values: a } = parseArgs({
  options: {
    from: { type: "string" }, shop: { type: "string" }, name: { type: "string" }, "owner-phone": { type: "string" },
    "owner-name": { type: "string" }, "dry-run": { type: "boolean" }, force: { type: "boolean" },
  },
});

export function importFlutter({ from, shopId, dryRun = false, force = false, log = console.log }) {
  if (!from || !fs.existsSync(from)) throw new Error(`ما لقيت الملف: ${from}`);

  // 1) نسخة من الملف (مع ملفات WAL إذا موجودة) — الأصل ما بينفتح أبداً
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "flutter-import-"));
  const copy = path.join(tmp, "source.sqlite");
  fs.copyFileSync(from, copy);
  for (const ext of ["-wal", "-shm"]) if (fs.existsSync(from + ext)) fs.copyFileSync(from + ext, copy + ext);
  const src = new DatabaseSync(copy, { readOnly: true });

  const shop = getShop(shopId);
  if (!shop) throw new Error(`ما في محل رقم ${shopId}`);
  const tz = shop.timezone;
  const already = one("SELECT 1 AS x FROM job_runs WHERE shop_id = ? AND job = 'import_flutter'", shop.id);
  if (already && !force) throw new Error("البيانات انتقلت لهاد المحل من قبل. استعمل --force إذا متأكد (رح تتكرر).");

  const has = (t) => !!src.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(t);
  const rows = (t, where = "") => (has(t) ? src.prepare(`SELECT * FROM ${t} ${where}`).all() : []);
  const cents = (v) => round2(Number(v || 0) / 100);
  // drift بيخزن التاريخ كثواني (رقم) افتراضياً، أو كنص
  const toDate = (v) => {
    if (v == null) return new Date();
    if (typeof v === "number" || /^\d+$/.test(String(v))) {
      const n = Number(v);
      return new Date(n > 1e12 ? n : n * 1000);
    }
    const d = new Date(v);
    return isNaN(d) ? new Date() : d;
  };
  const sqlTime = (v) => toDate(v).toISOString().replace("T", " ").slice(0, 19);
  const day = (v) => localDate(tz, toDate(v));

  const stats = {};
  const count = (k, n = 1) => { stats[k] = (stats[k] || 0) + n; };
  const skipped = [];

  const work = () => {
    // ---------- التجار ----------
    const supMap = new Map();
    for (const s of rows("suppliers")) {
      const r = run("INSERT INTO suppliers (shop_id, name, phone, address, notes, created_at) VALUES (?,?,?,?,?,?)",
        shop.id, s.name || "تاجر", normPhone(s.phone) || null, s.address || null, "منقول من البرنامج القديم", sqlTime(s.created_at));
      supMap.set(s.id, Number(r.lastInsertRowid)); count("suppliers");
    }

    // ---------- المنتجات ----------
    const prodMap = new Map();
    const usedNames = new Set(all("SELECT name FROM products WHERE shop_id = ? AND active = 1", shop.id).map((p) => p.name));
    for (const p of rows("products")) {
      let name = String(p.name || "منتج").trim();
      for (let i = 2; usedNames.has(name); i++) name = `${String(p.name).trim()} (${i})`;
      usedNames.add(name);
      const r = run(`INSERT INTO products (shop_id, name, category, cost_price, sell_price, quantity, min_quantity, supplier_id,
                       barcode, track_imei, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        shop.id, name, p.category || null, cents(p.cost_price), cents(p.sell_price), Math.trunc(Number(p.qty || 0)), 0,
        supMap.get(p.supplier_id) ?? null, p.barcode || null, p.track_imei ? 1 : 0, sqlTime(p.created_at));
      prodMap.set(p.id, { id: Number(r.lastInsertRowid), name, cost: cents(p.cost_price) });
      count("products");
    }

    // ---------- الزباين ----------
    const custMap = new Map();
    for (const c of rows("customers")) {
      const phone = normPhone(c.phone);
      custMap.set(c.id, { name: c.name || null, phone: phone || null });
      if (phone) {
        run("INSERT OR IGNORE INTO contacts (shop_id, phone, name, role) VALUES (?,?,?, 'customer')", shop.id, phone, c.name || null);
        run("UPDATE contacts SET name = COALESCE(name, ?) WHERE shop_id = ? AND phone = ?", c.name || null, shop.id, phone);
      }
      count("customers");
      // الرصيد الموجب = الزبون عليه دين
      if (Number(c.balance) > 0) {
        run(`INSERT INTO customer_debts (shop_id, customer_name, customer_phone, source_type, amount, note, created_at)
             VALUES (?,?,?, 'manual', ?, 'رصيد منقول من البرنامج القديم', ?)`,
          shop.id, c.name || null, phone || null, cents(c.balance), sqlTime(c.created_at));
        count("customer_debts"); count("customer_debt_total", cents(c.balance));
      }
    }
    // ديون مش مربوطة بزبون مسجّل (الديون المربوطة محسوبة برصيد الزبون فوق)
    for (const d of rows("debts")) {
      if (d.is_settled) continue;
      if (d.customer_id && custMap.has(d.customer_id)) continue;
      run(`INSERT INTO customer_debts (shop_id, customer_name, customer_phone, source_type, amount, note, due_date, created_at)
           VALUES (?,?,?, 'manual', ?,?,?,?)`,
        shop.id, d.customer_name || null, normPhone(d.customer_phone) || null, cents(d.amount),
        d.note || `دين منقول (${d.source_type || ""})`, d.due_date ? day(d.due_date) : null, sqlTime(d.created_at));
      count("customer_debts"); count("customer_debt_total", cents(d.amount));
    }

    // ---------- البيعات ----------
    const itemsBySale = new Map();
    for (const it of rows("sale_items")) {
      if (!itemsBySale.has(it.sale_id)) itemsBySale.set(it.sale_id, []);
      itemsBySale.get(it.sale_id).push(it);
    }
    for (const s of rows("sales")) {
      if (s.status === "reversed") { count("sales_reversed_skipped"); continue; }
      const cust = custMap.get(s.customer_id) || {};
      const lines = (itemsBySale.get(s.id) || []).map((it) => {
        const p = prodMap.get(it.product_id);
        return { product_id: p?.id ?? null, name: p?.name || "صنف محذوف", quantity: Math.trunc(Number(it.qty || 1)),
          unit_price: cents(it.unit_price), unit_cost: p?.cost ?? 0 };
      });
      const total = cents(s.total);
      const cost = round2(lines.reduce((x, l) => x + l.quantity * l.unit_cost, 0));
      const r = run(`INSERT INTO sales (shop_id, customer_name, customer_phone, total, total_cost, profit, paid, payment_method,
                       source, note, local_date, created_at, discount) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        shop.id, cust.name || null, cust.phone || null, total, cost, round2(total - cost), cents(s.paid),
        s.payment_type || "cash", "import", "منقول من البرنامج القديم", day(s.created_at), sqlTime(s.created_at), cents(s.discount));
      const saleId = Number(r.lastInsertRowid);
      for (const l of lines) {
        run("INSERT INTO sale_items (sale_id, product_id, name, quantity, unit_price, unit_cost) VALUES (?,?,?,?,?,?)",
          saleId, l.product_id, l.name, l.quantity, l.unit_price, l.unit_cost);
        count("sale_items");
      }
      count("sales"); count("sales_total", total);
    }

    // ---------- التصليح ----------
    const STATUS = { received: "received", diagnosing: "checking", "waiting parts": "part_ordered", fixing: "in_repair", ready: "ready", delivered: "delivered" };
    const partsByRepair = new Map();
    for (const rp of rows("repair_parts")) {
      if (!partsByRepair.has(rp.repair_id)) partsByRepair.set(rp.repair_id, []);
      partsByRepair.get(rp.repair_id).push(rp);
    }
    for (const r of rows("repairs")) {
      if (r.transaction_status === "reversed") { count("repairs_reversed_skipped"); continue; }
      const cust = custMap.get(r.customer_id) || {};
      const status = STATUS[String(r.status || "").trim().toLowerCase()] || "received";
      const finalCost = cents(r.final_cost) || cents(r.estimated_cost);
      const price = finalCost ? round2(finalCost - cents(r.discount)) : null;
      const parts = (partsByRepair.get(r.id) || []).map((p) => `${p.qty}× ${prodMap.get(p.product_id)?.name || "قطعة"}`);
      const partCost = round2((partsByRepair.get(r.id) || []).reduce((x, p) => x + Number(p.qty || 0) * (prodMap.get(p.product_id)?.cost || 0), 0));
      const paidTotal = cents(r.total_paid) || round2(cents(r.paid_at_receive) + cents(r.paid_at_delivery));
      const notes = [
        "منقول من البرنامج القديم",
        parts.length ? `القطع: ${parts.join("، ")}` : "",
        paidTotal ? `المدفوع: ${paidTotal}` : "",
      ].filter(Boolean).join(" | ");
      run(`INSERT INTO repairs (shop_id, customer_name, customer_phone, device, model, imei, issue, price, part_cost, deposit,
             status, notes, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        shop.id, r.customer_name || cust.name || null, normPhone(r.customer_phone) || cust.phone || "", r.device || "جهاز",
        r.model || null, r.imei || null, r.issue || "-", price, partCost || null, status === "delivered" ? 0 : cents(r.paid_at_receive),
        status, notes, sqlTime(r.created_at), sqlTime(r.updated_at || r.created_at));
      count("repairs");
    }

    // ---------- حساب التجار ----------
    const ledger = (supplierId, kind, amount, note, when) => {
      if (!supplierId || !(amount > 0)) return;
      run("INSERT INTO supplier_ledger (shop_id, supplier_id, kind, amount, note, local_date, created_at) VALUES (?,?,?,?,?,?,?)",
        shop.id, supplierId, kind, amount, note, day(when), sqlTime(when));
      count(kind === "purchase" ? "supplier_purchases" : "supplier_payments");
    };
    for (const p of rows("purchases")) {
      const sid = supMap.get(p.supplier_id);
      if (!sid) { skipped.push(`مشتريات ${p.invoice_number || p.id}: التاجر مش موجود`); continue; }
      ledger(sid, "purchase", cents(p.total), `فاتورة ${p.invoice_number || ""} (منقولة)`.trim(), p.created_at);
      // purchases.paid بيشمل الدفعات المربوطة بالفاتورة
      ledger(sid, "payment", cents(p.paid), `مدفوع على فاتورة ${p.invoice_number || ""} (منقول)`.trim(), p.created_at);
    }
    for (const pp of rows("purchase_payments")) {
      if (pp.purchase_id) continue; // محسوبة فوق
      ledger(supMap.get(pp.supplier_id), "payment", cents(pp.amount), pp.description || "دفعة (منقولة)", pp.payment_date || pp.created_at);
    }
    const inv = rows("purchase_invoices");
    if (inv.length) skipped.push(`${inv.length} فاتورة من شاشة "فواتير الشراء" (بدون مدفوع) — ما انحسبت على ديون التجار مشان ما يتكرر الدين؛ الكميات أصلاً بالمخزون`);

    // ---------- الخدمات ----------
    const svc = (category, provider, customer, amount, cost, profit, when, note, reference = null) => {
      run(`INSERT INTO service_transactions (shop_id, category, provider, customer_name, reference, amount, provider_cost, profit,
             note, local_date, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        shop.id, category, provider, customer || null, reference, amount, cost, profit, note, day(when), sqlTime(when));
      count("services");
    };
    const live = (t) => rows(t).filter((x) => x.status !== "reversed");
    const CAT = (c) => {
      const s = String(c || "").toLowerCase();
      if (s.includes("elec")) return "electricity";
      if (s.includes("wallet") || s.includes("jawwal_pay") || s.includes("pay")) return "wallet";
      if (s.includes("net") || s.includes("internet")) return "internet";
      if (s.includes("recharge") || s.includes("topup") || s.includes("credit") || s.includes("balance")) return "recharge";
      if (s.includes("bill")) return "bill";
      return "other";
    };
    for (const t of live("service_transactions")) {
      const amount = cents(t.amount_cents);
      const cost = cents(t.provider_cost_cents);
      const profit = t.final_profit_cents != null ? cents(t.final_profit_cents) : round2(amount - cost);
      svc(CAT(t.category || t.service_type), t.provider_label || t.provider || null, t.customer_name, amount, cost, profit, t.created_at,
        [t.service_type, t.notes].filter(Boolean).join(" — ") || null);
    }
    for (const t of live("electricity_recharges")) svc("electricity", "كهربا", t.customer_name, cents(t.amount), cents(t.amount), 0, t.operated_at || t.created_at, t.notes, t.subscription_number);
    for (const t of live("wallet_operations")) svc("wallet", "محفظة", t.customer_name, cents(t.amount), cents(t.amount), 0, t.operated_at || t.created_at, t.notes);
    for (const t of live("telelink_operations")) svc("other", "Telelink", t.customer_name, cents(t.amount), cents(t.amount), 0, t.operated_at || t.created_at, t.notes);
    for (const t of live("farahnet_payments")) svc("internet", "فرح نت", t.customer_name, cents(t.amount_paid), round2(cents(t.amount_paid) - cents(t.profit_amount)), cents(t.profit_amount), t.operated_at || t.created_at, t.notes);

    for (const t of ["program_topups", "settlements", "cash_drawer_events", "service_daily_inventory", "stock_movements", "payments"]) {
      const n = rows(t).length;
      if (n) skipped.push(`${t}: ${n} سجل — مش منقول (سجلات داخلية/تسويات؛ الأرصدة النهائية منقولة)`);
    }
    run("INSERT OR IGNORE INTO job_runs (shop_id, job, run_key) VALUES (?, 'import_flutter', ?)", shop.id, new Date().toISOString());
  };

  // كل النقل بـ transaction وحدة: يا بينجح كله يا ما بينكتب إشي
  db.exec("BEGIN");
  try {
    work();
    if (dryRun) db.exec("ROLLBACK"); else db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  } finally {
    src.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  log(dryRun ? "🧪 تجربة (ما انكتب إشي):" : "✅ انتقلت البيانات:");
  for (const [k, v] of Object.entries(stats)) log(`   ${k}: ${typeof v === "number" && !Number.isInteger(v) ? round2(v) : v}`);
  for (const s of skipped) log(`   ⚠️ ${s}`);
  return { stats, skipped };
}

// ---------- التشغيل من سطر الأوامر ----------
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
if (isMain) {
  try {
    if (!a.from) throw new Error('لازم --from "مسار pos_store.sqlite" (عادةً بمجلد Documents)');
    let shopId = Number(a.shop);
    if (!shopId) {
      if (!a.name || !a["owner-phone"]) throw new Error("لازم --shop <رقم> لمحل موجود، أو --name و --owner-phone لمحل جديد");
      if (a["dry-run"]) throw new Error("--dry-run بيشتغل مع --shop بس");
      const s = createShop({ name: a.name, owner_phone: a["owner-phone"], owner_name: a["owner-name"] });
      shopId = s.id;
      console.log(`🏪 انعمل المحل "${s.name}" رقم ${s.id} — مفتاح الدخول: ${s.api_key}`);
    }
    importFlutter({ from: a.from, shopId, dryRun: !!a["dry-run"], force: !!a.force });
  } catch (e) {
    console.error("❌", e.message);
    process.exit(1);
  }
}
