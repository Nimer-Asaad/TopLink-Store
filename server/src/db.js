// قاعدة البيانات: SQLite المدمجة بـ Node (node:sqlite) — ما بدها تثبيت إشي إضافي.
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
export const db = new DatabaseSync(config.dbPath);
db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");

db.exec(`
CREATE TABLE IF NOT EXISTS shops (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  business_type TEXT NOT NULL DEFAULT 'phone_shop',
  owner_name TEXT,
  owner_phone TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'شيكل',
  timezone TEXT NOT NULL DEFAULT 'Asia/Hebron',
  api_key TEXT NOT NULL UNIQUE,
  wa_phone_number_id TEXT UNIQUE,
  wa_token TEXT,
  telegram_chat_id TEXT,
  webhook_url TEXT,
  info TEXT NOT NULL DEFAULT '',
  morning_time TEXT NOT NULL DEFAULT '09:00',
  report_time TEXT NOT NULL DEFAULT '22:00',
  default_labor REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS contacts (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  phone TEXT NOT NULL,
  name TEXT,
  role TEXT NOT NULL DEFAULT 'customer', -- owner | staff | customer | supplier
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (shop_id, phone)
);

CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  name TEXT NOT NULL,
  phone TEXT,
  visit_days TEXT NOT NULL DEFAULT '', -- مثال: "sun,wed"
  notes TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  name TEXT NOT NULL,
  category TEXT,
  cost_price REAL NOT NULL DEFAULT 0,
  sell_price REAL NOT NULL DEFAULT 0,
  quantity INTEGER NOT NULL DEFAULT 0,
  min_quantity INTEGER NOT NULL DEFAULT 0,
  supplier_id INTEGER REFERENCES suppliers(id),
  notes TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sales (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  customer_name TEXT,
  customer_phone TEXT,
  repair_id INTEGER,
  total REAL NOT NULL,
  total_cost REAL NOT NULL,
  profit REAL NOT NULL,
  paid REAL NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'cash',
  source TEXT NOT NULL DEFAULT 'bot', -- bot | api | whatsapp_order | repair
  note TEXT,
  local_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sale_items (
  id INTEGER PRIMARY KEY,
  sale_id INTEGER NOT NULL REFERENCES sales(id),
  product_id INTEGER REFERENCES products(id),
  name TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  unit_price REAL NOT NULL,
  unit_cost REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  amount REAL NOT NULL,
  category TEXT,
  note TEXT,
  local_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- دفتر التاجر: purchase تزيد الدين، payment تنقصه
CREATE TABLE IF NOT EXISTS supplier_ledger (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
  kind TEXT NOT NULL, -- purchase | payment
  amount REAL NOT NULL,
  note TEXT,
  local_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS repairs (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  customer_name TEXT,
  customer_phone TEXT NOT NULL,
  device TEXT NOT NULL,
  issue TEXT NOT NULL,
  part_name TEXT,
  part_product_id INTEGER REFERENCES products(id),
  part_cost REAL,
  price REAL,               -- السعر النهائي للزبون (قطعة + شغل)
  supplier_id INTEGER REFERENCES suppliers(id),
  eta TEXT,
  status TEXT NOT NULL DEFAULT 'received',
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- سؤال التجار عن سعر قطعة
CREATE TABLE IF NOT EXISTS part_inquiries (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  repair_id INTEGER REFERENCES repairs(id),
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
  part_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'asked', -- asked | answered | unavailable | chosen | closed
  price REAL,
  eta TEXT,
  reply_note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- طلبيات من التجار
CREATE TABLE IF NOT EXISTS supplier_orders (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
  repair_id INTEGER REFERENCES repairs(id),
  product_id INTEGER REFERENCES products(id),
  item_name TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  unit_cost REAL,
  status TEXT NOT NULL DEFAULT 'ordered', -- ordered | confirmed | arrived | cancelled
  eta TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- طلبات الزباين (من واتساب أو API) — بتصير بيعة لما صاحب المحل يكمّلها
CREATE TABLE IF NOT EXISTS customer_orders (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  customer_phone TEXT NOT NULL,
  customer_name TEXT,
  items TEXT NOT NULL, -- JSON [{product_id, name, quantity, unit_price}]
  total REAL NOT NULL,
  fulfillment TEXT NOT NULL DEFAULT 'pickup', -- pickup | delivery
  address TEXT,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | confirmed (انطلب من مستودع الشركة) | arrived | shipped | completed | cancelled
  sale_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- المحادثات (append-only: ما منعدّل الرسايل القديمة أبداً)
CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  phone TEXT NOT NULL,
  role TEXT NOT NULL,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_at TEXT NOT NULL DEFAULT (datetime('now')),
  message_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY,
  conversation_id INTEGER NOT NULL REFERENCES conversations(id),
  role TEXT NOT NULL, -- user | assistant
  content TEXT NOT NULL, -- JSON
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- كل رسالة طالعة (واتساب/تيليغرام/محاكي)
CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL,
  to_phone TEXT NOT NULL,
  text TEXT NOT NULL,
  channel TEXT NOT NULL,
  status TEXT NOT NULL,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS job_runs (
  shop_id INTEGER NOT NULL,
  job TEXT NOT NULL,
  run_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (shop_id, job, run_key)
);

CREATE INDEX IF NOT EXISTS idx_sales_date ON sales(shop_id, local_date);
CREATE INDEX IF NOT EXISTS idx_products_shop ON products(shop_id, active);
CREATE INDEX IF NOT EXISTS idx_repairs_shop ON repairs(shop_id, status);
CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, id);
CREATE INDEX IF NOT EXISTS idx_outbox_phone ON outbox(shop_id, to_phone, id);
`);

export const one = (sql, ...p) => db.prepare(sql).get(...p);
export const all = (sql, ...p) => db.prepare(sql).all(...p);
export const run = (sql, ...p) => db.prepare(sql).run(...p);

/** ينفّذ دالة جوّا transaction؛ إذا صار خطأ بيرجع كل إشي زي ما كان. */
// متداخلة: الداخلية بتصير SAVEPOINT
let txDepth = 0;
export function tx(fn) {
  const sp = `sp${txDepth}`;
  db.exec(txDepth === 0 ? "BEGIN" : `SAVEPOINT ${sp}`);
  txDepth++;
  try {
    const r = fn();
    txDepth--;
    db.exec(txDepth === 0 ? "COMMIT" : `RELEASE ${sp}`);
    return r;
  } catch (e) {
    txDepth--;
    db.exec(txDepth === 0 ? "ROLLBACK" : `ROLLBACK TO ${sp}; RELEASE ${sp}`);
    throw e;
  }
}

// ---------- إضافات (مرحلة الإشعارات والبوت) ----------
function addColumn(table, col, def) {
  const cols = all(`PRAGMA table_info(${table})`);
  if (!cols.some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}
// آخر رسالة وصلت من الشخص (مشان نافذة الـ 24 ساعة تبعت واتساب)
addColumn("contacts", "last_inbound_at", "TEXT");
// قالب واتساب (Template) لكل محل، للرسايل اللي بتطلع برّا نافذة الـ 24 ساعة
addColumn("shops", "wa_template_name", "TEXT");
addColumn("shops", "wa_template_lang", "TEXT");
addColumn("shops", "meta_pixel_id", "TEXT");
addColumn("shops", "tiktok_pixel_id", "TEXT");

db.exec(`
-- رسايل واتساب اللي وصلت (مشان ما نعالج نفس الرسالة مرتين لما ميتا تعيد الإرسال)
CREATE TABLE IF NOT EXISTS wa_inbound (
  wa_message_id TEXT PRIMARY KEY,
  shop_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

// ---------- نظام نقطة البيع (منقول من تطبيق Flutter: pos_store) ----------
addColumn("products", "barcode", "TEXT");
addColumn("products", "track_imei", "INTEGER NOT NULL DEFAULT 0");
addColumn("products", "image_url", "TEXT");
addColumn("products", "photos", "TEXT"); // صور زيادة من صاحب المتجر (JSON)، نفسها لكل موديلات المنتج. تحديث الموردين ما بيلمسها
addColumn("products", "video", "TEXT"); // نفس الإشي، رابط فيديو واحد
addColumn("products", "about", "TEXT"); // شرح منتج المحل. بضاعة الموردين شرحها بـ store_items.description
addColumn("repairs", "model", "TEXT");
addColumn("repairs", "imei", "TEXT");
addColumn("repairs", "deposit", "REAL NOT NULL DEFAULT 0"); // دفعة مقدمة عند الاستلام
addColumn("suppliers", "address", "TEXT");
addColumn("sales", "discount", "REAL NOT NULL DEFAULT 0");

db.exec(`
-- ديون الزباين على المحل (من بيعة أو تصليح ما انتدفع كامل، أو دين يدوي)
CREATE TABLE IF NOT EXISTS customer_debts (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  customer_name TEXT,
  customer_phone TEXT,
  source_type TEXT NOT NULL DEFAULT 'manual', -- sale | repair | manual
  source_id INTEGER,
  amount REAL NOT NULL,
  paid REAL NOT NULL DEFAULT 0,
  note TEXT,
  due_date TEXT,
  settled INTEGER NOT NULL DEFAULT 0,
  settled_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- خدمات (شحن رصيد، كهربا، محافظ، فرح نت، تيليلينك...) — مبلغ، تكلفة المزوّد، ربح
CREATE TABLE IF NOT EXISTS service_transactions (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  category TEXT NOT NULL,      -- recharge | electricity | wallet | internet | bill | other
  provider TEXT,               -- جوال، أوريدو، كهربا الشمال...
  customer_name TEXT,
  reference TEXT,              -- رقم اشتراك/رقم تلفون
  amount REAL NOT NULL,
  provider_cost REAL NOT NULL DEFAULT 0,
  profit REAL NOT NULL DEFAULT 0,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'done', -- done | reversed
  reversed_at TEXT,
  local_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- حركة المخزون (سجل لكل زيادة/نقص)
CREATE TABLE IF NOT EXISTS stock_movements (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  qty_delta INTEGER NOT NULL,
  reason TEXT NOT NULL, -- sale | sale_cancel | purchase | adjust
  ref_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(shop_id, barcode);
CREATE INDEX IF NOT EXISTS idx_debts_shop ON customer_debts(shop_id, settled);
CREATE INDEX IF NOT EXISTS idx_services_date ON service_transactions(shop_id, local_date);
`);

// ---------- درج الكاش + سجل دفعات الزباين ----------
db.exec(`
CREATE TABLE IF NOT EXISTS cash_shifts (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  opened_at TEXT NOT NULL DEFAULT (datetime('now')),
  opening_cash REAL NOT NULL DEFAULT 0,
  local_date TEXT NOT NULL,
  closed_at TEXT,
  counted_cash REAL,
  expected_cash REAL,
  difference REAL,
  breakdown TEXT,
  note TEXT
);
CREATE INDEX IF NOT EXISTS idx_shifts_shop ON cash_shifts(shop_id, closed_at);
CREATE TABLE IF NOT EXISTS cash_movements (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  shift_id INTEGER REFERENCES cash_shifts(id),
  kind TEXT NOT NULL, -- in | out
  amount REAL NOT NULL,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS debt_payments (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  customer_name TEXT,
  customer_phone TEXT,
  amount REAL NOT NULL,
  method TEXT NOT NULL DEFAULT 'cash',
  local_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);
// إعدادات الفاتورة المطبوعة
addColumn("shops", "receipt_phone", "TEXT");
addColumn("shops", "receipt_address", "TEXT");
addColumn("shops", "receipt_footer", "TEXT");
addColumn("shops", "receipt_format", "TEXT NOT NULL DEFAULT '80mm'"); // 80mm | a4
// حدود الوردية بأرقام السجلات (أدق من الوقت: الوقت بالثواني)
addColumn("cash_shifts", "start_ids", "TEXT");
addColumn("cash_shifts", "end_ids", "TEXT");

addColumn("shops", "catalog_enabled", "INTEGER NOT NULL DEFAULT 0");
addColumn("products", "online", "INTEGER NOT NULL DEFAULT 1");
addColumn("products", "brand", "TEXT");
addColumn("products", "parent_id", "INTEGER"); // صنف من منتج بالمحل (لزقة لموديل معيّن): إله كمية وسعر وباركود لحاله، والزباين بيشوفوه خيار جوّا منتجه
addColumn("products", "kind", "TEXT"); // اسم الصنف. منتج إله أصناف وما إله kind = "عادي"
addColumn("products", "tag", "TEXT"); // شارة بالمتجر: new | sale
addColumn("products", "stopped", "INTEGER NOT NULL DEFAULT 0"); // صاحب المتجر علّمه غير متوفر
addColumn("repairs", "serial", "TEXT");
addColumn("repairs", "condition_notes", "TEXT");
addColumn("repairs", "due_at", "TEXT");
addColumn("repairs", "finished_at", "TEXT");
addColumn("repairs", "warranty_days", "INTEGER NOT NULL DEFAULT 0");
addColumn("repairs", "tracking_token", "TEXT");
db.exec(`
  UPDATE repairs SET tracking_token=lower(hex(randomblob(24))) WHERE tracking_token IS NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS idx_tracking ON repairs(tracking_token);
  CREATE TRIGGER IF NOT EXISTS repair_token AFTER INSERT ON repairs
    BEGIN UPDATE repairs SET tracking_token=lower(hex(randomblob(24))) WHERE id=NEW.id; END;
  CREATE TABLE IF NOT EXISTS repair_photos (
    repair_id INTEGER REFERENCES repairs(id) ON DELETE CASCADE, photo TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_photos ON repair_photos(repair_id);
  CREATE TABLE IF NOT EXISTS repair_history (
    repair_id INTEGER REFERENCES repairs(id) ON DELETE CASCADE, status TEXT, stamp TEXT DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_history ON repair_history(repair_id);
  CREATE TRIGGER IF NOT EXISTS repair_start AFTER INSERT ON repairs
    BEGIN INSERT INTO repair_history(repair_id,status) VALUES(NEW.id,NEW.status); END;
  CREATE TRIGGER IF NOT EXISTS repair_change AFTER UPDATE OF status ON repairs WHEN NEW.status<>OLD.status
    BEGIN
      INSERT INTO repair_history(repair_id,status) VALUES(NEW.id,NEW.status);
      UPDATE repairs SET finished_at=CASE WHEN NEW.status IN ('ready','cancelled','rejected','delivered')
        THEN COALESCE(finished_at,CURRENT_TIMESTAMP) END WHERE id=NEW.id;
    END;
`);

// Permanent TL numbers. A deleted product's number is never given to a new item.
db.exec(`CREATE TABLE IF NOT EXISTS tl_codes (number INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER UNIQUE);
INSERT OR IGNORE INTO tl_codes(number,product_id) SELECT id,id FROM products;
CREATE TRIGGER IF NOT EXISTS tl_new AFTER INSERT ON products BEGIN
 INSERT INTO tl_codes(product_id) VALUES (NEW.id);
END;
CREATE TRIGGER IF NOT EXISTS tl_retire AFTER DELETE ON products BEGIN
 UPDATE tl_codes SET product_id=NULL WHERE product_id=OLD.id;
END;
CREATE TABLE IF NOT EXISTS studio_photos (
 id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL, source TEXT NOT NULL, original BLOB NOT NULL,
 product_id INTEGER, op_id INTEGER, url TEXT, state TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(shop_id,source)
);`);

db.exec(`CREATE TABLE IF NOT EXISTS product_images (
  key TEXT PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id), bytes BLOB NOT NULL
)`);

db.exec(`
  CREATE TABLE IF NOT EXISTS supplier_prices (
    id INTEGER PRIMARY KEY,
    shop_id INTEGER NOT NULL REFERENCES shops(id),
    product_id INTEGER NOT NULL REFERENCES products(id),
    supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
    unit_cost REAL NOT NULL,
    quantity INTEGER,
    kind TEXT NOT NULL CHECK(kind IN ('purchase','inventory','quote')),
    ledger_id INTEGER REFERENCES supplier_ledger(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS supplier_prices_product ON supplier_prices(shop_id,product_id,id);
`);

// ---------- بضاعة التاجر بالمتجر + طلبات الموقع ----------
addColumn("shops", "store_whatsapp", "TEXT"); // رقم زر الواتساب بالمتجر
addColumn("shops", "store_contact", "TEXT"); // رقم المحل للتواصل المباشر
addColumn("shops", "store_hours", "TEXT");
addColumn("shops", "delivery_areas", "TEXT"); // سطر لكل منطقة: الاسم = السعر
addColumn("customer_orders", "area", "TEXT");
addColumn("customer_orders", "delivery_fee", "REAL NOT NULL DEFAULT 0");
addColumn("customer_orders", "forwarded_at", "TEXT"); // متى وصل لبوت الواتساب الخارجي
if (!all("PRAGMA table_info(customer_orders)").some((c) => c.name === "stage_sent")) {
  addColumn("customer_orders", "stage_sent", "TEXT"); // آخر مرحلة بيعرفها البوت
  db.exec("UPDATE customer_orders SET stage_sent = status"); // الطلبات القديمة ما بنبعث عنها إشي
}
addColumn("customer_orders", "customer_told", "TEXT"); // yes | never_wrote | day_over: وصل الزبون خبر المرحلة؟
addColumn("customer_orders", "source", "TEXT NOT NULL DEFAULT 'whatsapp'"); // whatsapp | website
addColumn("customer_orders", "client_key", "TEXT"); // من صفحة الزبون: نفس الطلب مرتين بينحفظ مرة
db.exec(`
  -- ملاحظات صاحب المحل على الطلب. send = 1 بتنبعث للزبون
  CREATE TABLE IF NOT EXISTS order_notes (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES customer_orders(id),
    text TEXT NOT NULL,
    send INTEGER NOT NULL DEFAULT 0,
    told TEXT,
    sent_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS order_notes_order ON order_notes(order_id);
  CREATE UNIQUE INDEX IF NOT EXISTS customer_orders_key ON customer_orders(shop_id, client_key);
  -- منتجات موجودة عند التاجر: بتنعرض بالمتجر حتى لو كميتها بالمحل صفر
  CREATE TABLE IF NOT EXISTS store_items (
    product_id INTEGER PRIMARY KEY REFERENCES products(id),
    shop_id INTEGER NOT NULL REFERENCES shops(id),
    code TEXT NOT NULL,              -- رقمه عند التاجر، مثال: atoz-123
    card_id TEXT NOT NULL,           -- كل ألوان وموديلات المنتج بنفس الكرت
    card_name TEXT NOT NULL,
    card_image TEXT,
    category TEXT NOT NULL,
    subcategory TEXT NOT NULL,
    description TEXT,
    keywords TEXT,                   -- كلمات بحث من موقع التاجر
    options TEXT NOT NULL,           -- JSON ["اللون","الموديل"]
    choice TEXT NOT NULL,            -- JSON ["أحمر","A22"] بنفس ترتيب options
    position INTEGER NOT NULL,
    list_price REAL NOT NULL,        -- آخر سعر بيع من موقع التاجر، مشان نعرف إذا المحل غيّر السعر
    available INTEGER NOT NULL,      -- موجود عند التاجر هلق
    listed INTEGER NOT NULL DEFAULT 1, -- لسا على موقع التاجر
    UNIQUE (shop_id, code)
  );
`);

// ---------- البيع جوّا المحل ----------
addColumn("customer_orders", "held", "TEXT"); // JSON [{product_id, quantity}]: اللي انحجز من المخزون للطلب. فاضي = طلب قبل ما ينعمل الحجز
addColumn("products", "scan_code", "TEXT"); // الباركود اللي بينقرأ بالسكانر (barcode فيه رقم المنتج عند المستودع)
addColumn("service_transactions", "balance", "TEXT"); // من أي رصيد طلعت: telelink | platform | fawry | farahnet | palpay
addColumn("service_transactions", "sale_id", "INTEGER"); // الفاتورة اللي انباعت معها
addColumn("supplier_ledger", "invoice_id", "INTEGER"); // الدفعة أو الخصم أو المرتجع تبع أي فاتورة شراء
addColumn("supplier_ledger", "invoice_no", "TEXT"); // رقم فاتورة الشراء
addColumn("repairs", "labor", "REAL NOT NULL DEFAULT 0"); // أجرة الشغل بدون القطع
addColumn("repairs", "discount", "REAL NOT NULL DEFAULT 0");
addColumn("repairs", "sale_id", "INTEGER");
addColumn("shops", "sell_short", "INTEGER NOT NULL DEFAULT 0"); // الكاشير بيبيع حتى لو الكمية صفر، لحد ما يخلص الجرد
addColumn("shops", "partner_name", "TEXT"); // شريك ربح الأونلاين
db.exec(`CREATE TABLE IF NOT EXISTS online_expenses (
  id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id), name TEXT NOT NULL, amount REAL NOT NULL, local_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
addColumn("repairs", "stage_at", "TEXT"); // متى تغيّرت الحالة، وstage_sent آخر حالة وصلت للبوت
addColumn("repairs", "stage_sent", "TEXT");
addColumn("repairs", "customer_told", "TEXT"); // زي الطلبات: yes | never_wrote | day_over
db.exec(`
  CREATE INDEX IF NOT EXISTS products_scan_code ON products(shop_id, scan_code);
  CREATE TABLE IF NOT EXISTS repair_parts (
    id INTEGER PRIMARY KEY,
    repair_id INTEGER NOT NULL REFERENCES repairs(id) ON DELETE CASCADE,
    product_id INTEGER REFERENCES products(id), -- فاضي = قطعة مش من المخزون
    name TEXT NOT NULL,
    quantity INTEGER NOT NULL,
    unit_price REAL NOT NULL,
    unit_cost REAL NOT NULL,
    ledger_id INTEGER -- إذا انحسبت على حساب مورد
  );
  CREATE INDEX IF NOT EXISTS repair_parts_repair ON repair_parts(repair_id);
  CREATE TABLE IF NOT EXISTS sale_returns (
    id INTEGER PRIMARY KEY,
    shop_id INTEGER NOT NULL REFERENCES shops(id),
    sale_id INTEGER NOT NULL,
    items TEXT NOT NULL, -- JSON [{name, quantity, unit_price}]
    refund REAL NOT NULL,
    cash REAL NOT NULL,
    local_date TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- قديش رجع للمورد من كل سطر بفاتورة الشراء
  CREATE TABLE IF NOT EXISTS purchase_returns (
    line_id INTEGER NOT NULL REFERENCES supplier_prices(id),
    ledger_id INTEGER NOT NULL REFERENCES supplier_ledger(id),
    quantity INTEGER NOT NULL
  );
  -- جرد أرصدة الخدمات كل يوم
  CREATE TABLE IF NOT EXISTS service_counts (
    shop_id INTEGER NOT NULL REFERENCES shops(id),
    local_date TEXT NOT NULL,
    balance TEXT NOT NULL,
    opening REAL NOT NULL,
    closing REAL NOT NULL,
    note TEXT,
    PRIMARY KEY (shop_id, local_date, balance)
  );
  -- النواقص وطلبات الزباين
  CREATE TABLE IF NOT EXISTS wanted_items (
    id INTEGER PRIMARY KEY,
    shop_id INTEGER NOT NULL REFERENCES shops(id),
    name TEXT NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 1,
    note TEXT,
    status TEXT NOT NULL DEFAULT 'wanted', -- wanted | ordered | gone (صاحب المحل شاله، وما بيرجع لحاله لحد ما يدخل منه بضاعة)
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- منتجات برنامج المحل القديم بانتظار اختيار صاحب المحل
  CREATE TABLE IF NOT EXISTS move_products (
    id INTEGER PRIMARY KEY,
    shop_id INTEGER NOT NULL REFERENCES shops(id),
    name TEXT NOT NULL,
    category TEXT,
    barcode TEXT,
    cost REAL NOT NULL,
    price REAL NOT NULL,
    quantity INTEGER NOT NULL,
    supplier_id INTEGER REFERENCES suppliers(id),
    state TEXT NOT NULL DEFAULT 'waiting', -- waiting | added | skipped
    product_id INTEGER REFERENCES products(id)
  );
`);

// فواتير الشراء والدفعات من برنامج المحل القديم: سجل للعرض وللأسعار، مش محسوبة بالمخزون ولا بالديون
db.exec(`
  CREATE TABLE IF NOT EXISTS old_purchases (
    id INTEGER PRIMARY KEY,
    shop_id INTEGER NOT NULL REFERENCES shops(id),
    kind TEXT NOT NULL,              -- purchase | payment
    supplier TEXT NOT NULL,
    amount REAL NOT NULL,
    paid REAL NOT NULL,
    discount REAL NOT NULL,
    returned REAL NOT NULL,
    note TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS old_purchase_items (
    id INTEGER PRIMARY KEY,
    purchase_id INTEGER NOT NULL REFERENCES old_purchases(id),
    move_id INTEGER REFERENCES move_products(id), -- ومنه المنتج اللي صار إله هون
    name TEXT NOT NULL,
    quantity INTEGER NOT NULL,
    unit_cost REAL NOT NULL,
    returned INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS old_purchase_items_bill ON old_purchase_items(purchase_id);
  CREATE INDEX IF NOT EXISTS old_purchase_items_move ON old_purchase_items(move_id);
`);
// فواتير الموردين من صورة بالواتساب (business/bot-bills.js): key من البوت حتى ما تدخل مرتين، وbill_names شو اسم منتجنا عند كل مورد
db.exec(`
  CREATE TABLE IF NOT EXISTS bot_bills (
    id INTEGER PRIMARY KEY,
    shop_id INTEGER NOT NULL REFERENCES shops(id),
    key TEXT NOT NULL,
    op_id INTEGER, -- undo_ops
    answer TEXT NOT NULL,
    undone INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (shop_id, key)
  );
  CREATE TABLE IF NOT EXISTS bill_names (
    id INTEGER PRIMARY KEY,
    shop_id INTEGER NOT NULL REFERENCES shops(id),
    supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
    name_key TEXT NOT NULL,
    code TEXT,
    product_id INTEGER NOT NULL REFERENCES products(id)
  );
  CREATE INDEX IF NOT EXISTS bill_names_shop ON bill_names(shop_id, name_key);
  -- مرتجع للمورد من الواتساب (business/bot-returns.js). settled = كم قطعة وصل بدالها أو انخصم حقها
  CREATE TABLE IF NOT EXISTS supplier_returns (
    id INTEGER PRIMARY KEY,
    shop_id INTEGER NOT NULL REFERENCES shops(id),
    supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
    product_id INTEGER NOT NULL REFERENCES products(id),
    quantity INTEGER NOT NULL,
    settled INTEGER NOT NULL DEFAULT 0,
    unit_cost REAL NOT NULL,
    reason TEXT,
    way TEXT NOT NULL, -- swap | money
    local_date TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);
// دفعات بيبلّغ عنها العمال للبوت (business/bot-payments.js). ما بتدخل بأي حساب قبل ما صاحب المحل يوافق. المبالغ بالأغورة
db.exec(`
  CREATE TABLE IF NOT EXISTS payment_workers (
    id INTEGER PRIMARY KEY,
    shop_id INTEGER NOT NULL REFERENCES shops(id),
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (shop_id, phone)
  );
  CREATE TABLE IF NOT EXISTS payment_reports (
    id INTEGER PRIMARY KEY,
    shop_id INTEGER NOT NULL REFERENCES shops(id),
    key TEXT NOT NULL,
    worker TEXT NOT NULL,
    worker_phone TEXT NOT NULL,
    kind TEXT NOT NULL, -- customer | supplier
    ref TEXT NOT NULL,
    name TEXT NOT NULL,
    amount INTEGER NOT NULL,
    discount INTEGER NOT NULL DEFAULT 0,
    state TEXT NOT NULL DEFAULT 'waiting', -- waiting | approved | refused
    worker_told INTEGER NOT NULL DEFAULT 0,
    decided_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (shop_id, key)
  );
`);
// النواقص (business/wanted.js): منتج من عنا، ومين دخل لحاله لما خلص، وقديش كان موجود وقتها
addColumn("wanted_items", "product_id", "INTEGER");
addColumn("wanted_items", "auto", "INTEGER NOT NULL DEFAULT 0");
addColumn("wanted_items", "had", "INTEGER NOT NULL DEFAULT 0");
// هل الاسمين نفس المنتج؟ (business/matches.js) a وb مفاتيح أسماء مرتبين، level = same | like | no
db.exec("CREATE TABLE IF NOT EXISTS offer_matches (shop_id INTEGER NOT NULL, a TEXT NOT NULL, b TEXT NOT NULL, level TEXT NOT NULL, PRIMARY KEY (shop_id, a, b))");
db.exec("CREATE INDEX IF NOT EXISTS offer_matches_b ON offer_matches(shop_id, b)");
// جواب صاحب المحل: منتجه نفس منتج المورد أو لا (business/twins.js). model = الموديل أو السعة بدون اللون
db.exec("CREATE TABLE IF NOT EXISTS twins (id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL, product_id INTEGER NOT NULL, card_id TEXT NOT NULL, model TEXT NOT NULL, same INTEGER NOT NULL, UNIQUE (product_id, card_id, model))");
addColumn("twins", "typed", "INTEGER NOT NULL DEFAULT 0"); // سعر الموقع كتبه صاحب المحل من نافذة المقارنة
// صور وشرح بتستنى موافقة صاحب المحل (business/finds.js). state: queued | ready | none | done | skipped. الصور نفسها بـproduct_images
db.exec(`CREATE TABLE IF NOT EXISTS product_finds (
  id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL, product_id INTEGER NOT NULL UNIQUE, name TEXT NOT NULL, why TEXT NOT NULL, rank INTEGER NOT NULL, batch TEXT,
  state TEXT NOT NULL DEFAULT 'queued', pictures TEXT NOT NULL DEFAULT '[]', about TEXT, tries INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);
// حسابات الأونلاين مع الموردين ومع المحل (business/online-accounts.js)
db.exec(`CREATE TABLE IF NOT EXISTS online_ledger (
  id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL, supplier_id INTEGER, kind TEXT NOT NULL, order_id INTEGER, product_id INTEGER, name TEXT, quantity INTEGER,
  amount REAL NOT NULL, note TEXT, off INTEGER NOT NULL DEFAULT 0, local_date TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);
db.exec("CREATE INDEX IF NOT EXISTS online_ledger_order ON online_ledger(order_id)");
// المنتجات اللي شفنا إنه في منها بالمحل. لما كميتها تصير صفر بتدخل النواقص.
db.exec("CREATE TABLE IF NOT EXISTS shop_stock (product_id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL)");
addColumn("customer_orders", "trial", "INTEGER NOT NULL DEFAULT 0"); // طلب تجربة: برّا كل التقارير
addColumn("customer_orders", "quiet", "INTEGER NOT NULL DEFAULT 0"); // آخر مرحلة للبوت بس، بدون ما يحكي مع الزبون
// رقم السجل بالبرنامج القديم: سجل للعرض وللتقارير، ما بيترجّع ولا بينلغى من هون
for (const table of ["sales", "service_transactions", "repairs"]) addColumn(table, "old_id", "TEXT");
// سجل العمليات والتراجع (business/undo.js)
db.exec(`
  CREATE TABLE IF NOT EXISTS undo_ops (
    id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id),
    side TEXT NOT NULL,       -- shop | online | فاضي = للجهتين
    title TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '',
    undoes INTEGER,           -- هاي تراجع عن أي عملية
    undone_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS undo_log (
    id INTEGER PRIMARY KEY, op_id INTEGER NOT NULL REFERENCES undo_ops(id) ON DELETE CASCADE,
    tbl TEXT NOT NULL, row_id INTEGER NOT NULL, before TEXT, after TEXT -- JSON. before فاضي = سطر جديد، after فاضي = انحذف
  );
  CREATE INDEX IF NOT EXISTS undo_log_op ON undo_log(op_id);
  CREATE INDEX IF NOT EXISTS undo_log_row ON undo_log(tbl, row_id);
`);
// تقارير تيلي لينك والمنصة وفرح نت من مواقعهم (إضافة كروم بمجلد extension). ما بتدخل بالكاش، وربحها بينحسب عن طريق counted_services
db.exec(`
  CREATE TABLE IF NOT EXISTS provider_ops (
    shop_id INTEGER NOT NULL REFERENCES shops(id),
    provider TEXT NOT NULL,          -- telelink | platform | farahnet
    ref TEXT NOT NULL,               -- رقم العملية عندهم
    at TEXT NOT NULL,                -- بتوقيت المحل YYYY-MM-DD HH:MM
    name TEXT NOT NULL,
    amount REAL NOT NULL,            -- سعرها للزبون عندهم
    cost REAL NOT NULL,              -- اللي انخصم من رصيدنا
    profit REAL NOT NULL,
    phone TEXT NOT NULL,             -- الرقم أو اسم المشترك
    status TEXT NOT NULL,            -- done | pending | cancelled | failed
    balance_after REAL,
    PRIMARY KEY (shop_id, provider, ref)
  );
  CREATE INDEX IF NOT EXISTS provider_ops_day ON provider_ops(shop_id, at);
  -- آخر رصيد انقرأ بكل يوم
  CREATE TABLE IF NOT EXISTS provider_balances (
    shop_id INTEGER NOT NULL REFERENCES shops(id), provider TEXT NOT NULL, local_date TEXT NOT NULL, balance REAL NOT NULL,
    PRIMARY KEY (shop_id, provider, local_date)
  );
  CREATE TABLE IF NOT EXISTS provider_sync (
    shop_id INTEGER NOT NULL REFERENCES shops(id), provider TEXT NOT NULL,
    synced_at TEXT,                  -- آخر نجاح
    problem TEXT NOT NULL DEFAULT '', -- signed_out | closed | error
    PRIMARY KEY (shop_id, provider)
  );
`);
addColumn("provider_sync", "counts", "INTEGER NOT NULL DEFAULT 1"); // 1 = ربح الأيام اللي انقرأت من تقرير الموقع، 0 = من المكتوب بالإيد
addColumn("provider_sync", "missing", "INTEGER NOT NULL DEFAULT 0"); // عمليات كانت بالتقرير وما طلعت بآخر قراءة
// كل يوم انقرأ تقريره كامل. القراءات اللي قبل هالجدول: من أول الشهر، والمنصة من أول عملية وصلت
if (!one("SELECT 1 AS x FROM sqlite_master WHERE name = 'provider_days'")) db.exec(`
  CREATE TABLE provider_days (shop_id INTEGER NOT NULL REFERENCES shops(id), provider TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY (shop_id, provider, day));
  INSERT INTO provider_days WITH RECURSIVE d(shop_id, provider, day, until) AS (
    SELECT shop_id, provider, CASE provider WHEN 'platform' THEN (SELECT substr(MIN(at), 1, 10) FROM provider_ops o WHERE o.shop_id = y.shop_id AND o.provider = 'platform')
      ELSE date(synced_at, '+2 hours', 'start of month') END, date(synced_at, '+2 hours') FROM provider_sync y WHERE synced_at IS NOT NULL
    UNION ALL SELECT shop_id, provider, date(day, '+1 day'), until FROM d WHERE day < until)
  SELECT shop_id, provider, day FROM d WHERE day IS NOT NULL;
`);
addColumn("provider_ops", "here", "INTEGER"); // 1 = انعملت من كروم المحل، 0 = لأ، فاضي = ما بنعرف
addColumn("service_transactions", "op_ref", "TEXT"); // عملية الموقع (provider_ops، والموقع بـ balance) اللي انباعت من نقطة البيع
db.exec(`
  CREATE INDEX IF NOT EXISTS services_op ON service_transactions(shop_id, op_ref) WHERE op_ref IS NOT NULL;
  -- حسابات أصحاب الشغل مع المحل (business/partners.js)
  CREATE TABLE IF NOT EXISTS partners (
    id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id), role TEXT NOT NULL, name TEXT NOT NULL,
    UNIQUE (shop_id, role)           -- owner = صاحب المحل، worker = اللي بيشتغل فيه
  );
  CREATE TABLE IF NOT EXISTS partner_entries (
    id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id), partner_id INTEGER NOT NULL REFERENCES partners(id),
    kind TEXT NOT NULL,              -- goods | cash | payment
    amount REAL NOT NULL, product_id INTEGER, name TEXT, quantity INTEGER, note TEXT,
    local_date TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS partner_entries_of ON partner_entries(partner_id);
  -- مين عمل عملية الموقع. partner_id = شحن من برا المحل، وفاضي = تأكد إنها من المحل
  CREATE TABLE IF NOT EXISTS provider_marks (
    id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id), provider TEXT NOT NULL, ref TEXT NOT NULL,
    partner_id INTEGER REFERENCES partners(id),
    amount REAL,                     -- اللي عليه للمحل. فاضي إذا من المحل
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (shop_id, provider, ref)
  );
`);
addColumn("provider_marks", "note", "TEXT"); // لمين انشحنت
addColumn("provider_days", "bills", "INTEGER NOT NULL DEFAULT 0"); // 1 = وانقرأت فواتير تيلي لينك كمان
// الخدمات المحسوبة بالأرباح، كل عملية مرة وحدة. اليوم اللي انقرأ تقريره بينحسب من الموقع، والمكتوب بالإيد بيضل للدين وللكاش بس.
// فواتير تيلي لينك تقرير لحاله: المكتوب منها بيضل محسوب باليوم اللي ما انقرأت فواتيره (provider_days.bills).
// بالبرنامج القديم ربح تيلي لينك كان ينكتب مجموع بالدخل الجانبي، وملاحظته "تيلي لينك".
// عملية موقع انباعت من نقطة البيع (op_ref) بتنحسب من البيعة: اللي دفعه الزبون ناقص تكلفتها. وعملية "برا المحل" بالمبلغ اللي عليه.
// used = قديش نزّلت من الرصيد: تيلي لينك والمنصة بيخصموا التكلفة، وفرح نت لسا ما تأكدنا فبيضل السعر.
db.exec(`
  DROP VIEW IF EXISTS counted_services;
  CREATE VIEW counted_services AS
    SELECT t.shop_id, t.id, NULL AS ref, t.category, CASE WHEN t.op_ref IS NULL THEN t.provider ELSE CASE t.balance WHEN 'telelink' THEN 'تيليلينك' WHEN 'platform' THEN 'المنصة' ELSE 'فرح نت' END || ' · من الموقع' END AS provider, t.balance, t.amount, t.profit, t.local_date,
        IFNULL((SELECT CASE WHEN o.provider IN ('telelink', 'platform') THEN o.cost ELSE o.amount END FROM provider_ops o WHERE o.shop_id = t.shop_id AND o.provider = t.balance AND o.ref = t.op_ref), t.amount) AS used
      FROM service_transactions t
      WHERE t.status = 'done' AND CASE WHEN t.op_ref IS NOT NULL
        THEN EXISTS (SELECT 1 FROM provider_ops o WHERE o.shop_id = t.shop_id AND o.provider = t.balance AND o.ref = t.op_ref AND o.status IN ('done', 'pending'))
        ELSE NOT EXISTS
          (SELECT 1 FROM provider_days d JOIN provider_sync y USING (shop_id, provider) WHERE y.counts = 1 AND d.shop_id = t.shop_id AND d.day = t.local_date
            AND (d.bills = 1 OR t.provider IS NOT 'تيليلينك · فواتير')
            AND d.provider = CASE WHEN t.category = 'side' AND t.old_id IS NOT NULL AND (t.note LIKE '%تيلي لينك%' OR t.note LIKE '%تلي لينك%') THEN 'telelink' ELSE t.balance END) END
    UNION ALL
    SELECT o.shop_id, NULL, o.ref, 'site', CASE o.provider WHEN 'telelink' THEN 'تيليلينك' WHEN 'platform' THEN 'المنصة' ELSE 'فرح نت' END || ' · من الموقع', o.provider,
        IFNULL(k.amount, o.amount), IFNULL(k.amount - o.cost, o.profit), substr(o.at, 1, 10), CASE WHEN o.provider IN ('telelink', 'platform') THEN o.cost ELSE o.amount END
      FROM provider_ops o JOIN provider_days d ON d.shop_id = o.shop_id AND d.provider = o.provider AND d.day = substr(o.at, 1, 10)
        JOIN provider_sync y ON y.shop_id = o.shop_id AND y.provider = o.provider
        LEFT JOIN provider_marks k ON k.shop_id = o.shop_id AND k.provider = o.provider AND k.ref = o.ref
      WHERE o.status = 'done' AND y.counts = 1
        AND NOT EXISTS (SELECT 1 FROM service_transactions t WHERE t.shop_id = o.shop_id AND t.balance = o.provider AND t.op_ref = o.ref AND t.status = 'done');
`);
// سندات المحل (business/vouchers.js). source = الجدول اللي العملية فيه
db.exec(`
  CREATE TABLE IF NOT EXISTS vouchers (
    id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id), number INTEGER NOT NULL,
    kind TEXT NOT NULL,              -- out = صرف، in = قبض، return = مرتجع نزل حقه، swap = مرتجع بداله قطع
    name TEXT NOT NULL, amount REAL NOT NULL, discount REAL NOT NULL DEFAULT 0,
    debt REAL,                       -- الباقي بعدها. سالب = زيادة، وفاضي = الحساب ما تغيّر
    lines TEXT NOT NULL DEFAULT '[]', local_date TEXT NOT NULL,
    source TEXT NOT NULL, source_id INTEGER, source_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (shop_id, number)
  );
  CREATE INDEX IF NOT EXISTS vouchers_of ON vouchers(source, source_id);
`);
