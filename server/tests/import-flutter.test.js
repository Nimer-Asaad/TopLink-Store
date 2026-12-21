// اختبار نقل البيانات من قاعدة Flutter (drift) — قاعدة وهمية بنفس أسماء الأعمدة.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flutterimp-"));
process.env.DB_PATH = path.join(dir, "new.db");
process.env.SIMULATE = "true";

const { importFlutter } = await import("../scripts/import-flutter.js");
const { createShop } = await import("../src/business/shops.js");
const { one, all } = await import("../src/db.js");

const T = 1734771600; // ثواني
const src = path.join(dir, "pos_store.sqlite");
const s = new DatabaseSync(src);
s.exec(`
CREATE TABLE suppliers (id TEXT PRIMARY KEY, name TEXT, phone TEXT, address TEXT, created_at INTEGER);
CREATE TABLE products (id TEXT PRIMARY KEY, name TEXT, barcode TEXT, category TEXT, supplier_id TEXT, sell_price INTEGER,
  cost_price INTEGER, qty INTEGER, track_imei INTEGER, image_path TEXT, created_at INTEGER);
CREATE TABLE customers (id TEXT PRIMARY KEY, name TEXT, phone TEXT, balance INTEGER, created_at INTEGER);
CREATE TABLE debts (id TEXT PRIMARY KEY, customer_id TEXT, customer_name TEXT, customer_phone TEXT, source_type TEXT, source_id TEXT,
  amount INTEGER, due_date INTEGER, note TEXT, created_at INTEGER, is_settled INTEGER, settled_at INTEGER);
CREATE TABLE payments (id TEXT, customer_id TEXT, amount INTEGER, direction TEXT, note TEXT, created_at INTEGER);
CREATE TABLE sales (id TEXT PRIMARY KEY, customer_id TEXT, total INTEGER, discount INTEGER, paid INTEGER, payment_type TEXT,
  created_at INTEGER, status TEXT, reversed_at INTEGER);
CREATE TABLE sale_items (id TEXT, sale_id TEXT, product_id TEXT, qty INTEGER, unit_price INTEGER, line_total INTEGER);
CREATE TABLE purchases (id TEXT, supplier_id TEXT, invoice_number TEXT, total INTEGER, paid INTEGER, created_at INTEGER);
CREATE TABLE purchase_payments (id TEXT, purchase_id TEXT, supplier_id TEXT, amount INTEGER, description TEXT, payment_date INTEGER, created_at INTEGER);
CREATE TABLE repairs (id TEXT, customer_id TEXT, customer_name TEXT, customer_phone TEXT, device TEXT, model TEXT, imei TEXT, issue TEXT,
  status TEXT, estimated_cost INTEGER, final_cost INTEGER, discount INTEGER, paid_at_receive INTEGER, paid_at_delivery INTEGER,
  total_paid INTEGER, created_at INTEGER, updated_at INTEGER, transaction_status TEXT, reversed_at INTEGER);
CREATE TABLE repair_parts (id TEXT, repair_id TEXT, product_id TEXT, qty INTEGER, unit_price INTEGER, line_total INTEGER);
CREATE TABLE service_transactions (id TEXT, category TEXT, provider TEXT, provider_label TEXT, service_type TEXT, customer_name TEXT,
  amount_cents INTEGER, provider_cost_cents INTEGER, created_at INTEGER, notes TEXT, final_profit_cents INTEGER, status TEXT);
CREATE TABLE farahnet_payments (id TEXT, customer_name TEXT, amount_paid INTEGER, profit_amount INTEGER, operated_at INTEGER,
  notes TEXT, created_at INTEGER, status TEXT);
CREATE TABLE cash_drawer_events (id TEXT);
INSERT INTO cash_drawer_events VALUES ('c1');
INSERT INTO suppliers VALUES ('s1','تاجر الشاشات','0599100100','رام الله',${T});
INSERT INTO products VALUES ('p1','شاشة A10','111','قطع','s1',15000,9000,4,0,NULL,${T}),
  ('p2','شاحن','222','اكسسوار',NULL,3500,1500,10,0,NULL,${T}), ('p3','شاحن','333',NULL,NULL,4000,2000,1,0,NULL,${T});
INSERT INTO customers VALUES ('c1','أبو أحمد','0599111222',5000,${T}), ('c2','بدون دين','0599333444',0,${T});
INSERT INTO debts VALUES ('d1','c1','أبو أحمد','0599111222','sale','x',5000,NULL,NULL,${T},0,NULL),
  ('d2',NULL,'زبون طيار','0599555666','repair','r1',2000,NULL,'باقي تصليح',${T},0,NULL),
  ('d3',NULL,'مسدد','0599','sale','y',999,NULL,NULL,${T},1,${T});
INSERT INTO sales VALUES ('S1','c1',7000,0,2000,'credit',${T},'normal',NULL), ('S2',NULL,3500,0,3500,'cash',${T},'reversed',${T});
INSERT INTO sale_items VALUES ('i1','S1','p2',2,3500,7000), ('i2','S2','p2',1,3500,3500);
INSERT INTO purchases VALUES ('P1','s1','INV-7',90000,40000,${T});
INSERT INTO purchase_payments VALUES ('pp1','P1','s1',40000,NULL,${T},${T}), ('pp2',NULL,'s1',10000,'دفعة',${T},${T});
INSERT INTO repairs VALUES ('r1','c1',NULL,'0599111222','Samsung','A10','3567','شاشة مكسورة','Fixing',20000,0,0,5000,0,5000,${T},${T},'normal',NULL),
  ('r2',NULL,'زبون','0599','iPhone',NULL,NULL,'بطارية','Delivered',15000,15000,1000,0,14000,14000,${T},${T},'normal',NULL);
INSERT INTO repair_parts VALUES ('rp1','r1','p1',1,15000,15000);
INSERT INTO service_transactions VALUES ('t1','electricity','jdeco','كهربا القدس','prepaid','سامي',10000,9800,${T},NULL,200,'normal'),
  ('t2','recharge','jawwal','جوال','topup',NULL,2000,1900,${T},NULL,NULL,'reversed');
INSERT INTO farahnet_payments VALUES ('f1','ليلى',5000,500,${T},NULL,${T},'normal');
`);
s.close();

test("نقل بيانات Flutter: الأعداد والمبالغ صحيحة والأصل ما انلمس", () => {
  const before = fs.readFileSync(src);
  const shop = createShop({ name: "المجد", owner_phone: "970599000777" });
  const logs = [];
  const { stats, skipped } = importFlutter({ from: src, shopId: shop.id, log: (l) => logs.push(l) });

  assert.deepEqual(fs.readFileSync(src), before, "الملف الأصلي لازم يضل زي ما هو");
  assert.equal(stats.suppliers, 1);
  assert.equal(stats.products, 3);
  assert.equal(stats.customers, 2);
  assert.equal(stats.sales, 1);
  assert.equal(stats.sales_reversed_skipped, 1);
  assert.equal(stats.repairs, 2);
  assert.equal(stats.services, 2); // t1 + farahnet (t2 ملغية)

  const p1 = one("SELECT * FROM products WHERE shop_id = ? AND barcode = '111'", shop.id);
  assert.equal(p1.sell_price, 150);
  assert.equal(p1.cost_price, 90);
  assert.equal(p1.quantity, 4);
  assert.ok(p1.supplier_id);
  assert.ok(one("SELECT 1 AS x FROM products WHERE shop_id = ? AND name = 'شاحن (2)'", shop.id), "أسماء مكررة بتاخد رقم");

  const debts = all("SELECT * FROM customer_debts WHERE shop_id = ?", shop.id);
  assert.equal(debts.length, 2); // رصيد أبو أحمد + الزبون الطيار (المسدد ما بينقل)
  assert.equal(debts.reduce((a, d) => a + d.amount, 0), 70);

  const sale = one("SELECT * FROM sales WHERE shop_id = ?", shop.id);
  assert.equal(sale.total, 70);
  assert.equal(sale.paid, 20);
  assert.equal(sale.total_cost, 30);

  const r1 = one("SELECT * FROM repairs WHERE shop_id = ? AND imei = '3567'", shop.id);
  assert.equal(r1.status, "in_repair");
  assert.equal(r1.price, 200);
  assert.equal(r1.deposit, 50);
  assert.equal(r1.part_cost, 90);
  const r2 = one("SELECT * FROM repairs WHERE shop_id = ? AND device = 'iPhone'", shop.id);
  assert.equal(r2.status, "delivered");
  assert.equal(r2.price, 140);

  const led = all("SELECT kind, SUM(amount) AS s FROM supplier_ledger WHERE shop_id = ? GROUP BY kind ORDER BY kind", shop.id);
  assert.deepEqual(led.map((x) => [x.kind, x.s]), [["payment", 500], ["purchase", 900]]);

  const svc = all("SELECT * FROM service_transactions WHERE shop_id = ? ORDER BY id", shop.id);
  assert.equal(svc[0].category, "electricity");
  assert.equal(svc[0].profit, 2);
  assert.equal(svc[1].category, "internet");
  assert.equal(svc[1].profit, 5);

  assert.ok(skipped.some((x) => x.startsWith("cash_drawer_events")));
  assert.throws(() => importFlutter({ from: src, shopId: shop.id, log: () => {} }), /من قبل/);
});

test("تجربة --dry-run ما بتكتب إشي", () => {
  const shop = createShop({ name: "تجربة", owner_phone: "970599000888" });
  importFlutter({ from: src, shopId: shop.id, dryRun: true, log: () => {} });
  assert.equal(one("SELECT COUNT(*) AS n FROM products WHERE shop_id = ?", shop.id).n, 0);
});

test("ملف مش موجود: رسالة واضحة", () => {
  assert.throws(() => importFlutter({ from: path.join(dir, "nope.sqlite"), shopId: 1 }), /ما لقيت الملف/);
});
