// سجل العمليات والتراجع: كل كبسة من صاحب المحل بتنحفظ هون مع اللي غيّرته، وبنقدر نرجّعها.
// الحفظ بـ triggers مؤقتة، فأي عملية جديدة بتنضاف للموقع بتنحفظ لحالها. اللي بيصير من التحديث الليلي أو من الزباين ما بينحفظ.
import { all, db, one, run, tx } from "../db.js";
import { money } from "../util.js";
import { ORDER_STATUS } from "./orders.js";
import { getShop } from "./shops.js";

const TABLES = ["products", "store_items", "suppliers", "supplier_ledger", "supplier_prices", "supplier_orders", "purchase_returns", "sales", "sale_items", "sale_returns",
  "stock_movements", "customer_debts", "debt_payments", "contacts", "service_transactions", "partners", "partner_entries", "provider_marks", "service_counts", "repairs", "repair_parts", "customer_orders", "order_notes",
  "expenses", "online_expenses", "online_ledger", "wanted_items", "move_products", "bill_names", "supplier_returns", "twins", "shops", "store_rules", "store_reviews"];
/** ما بينحفظوا أبداً */
const SECRET = { shops: ["api_key", "wa_token", "telegram_chat_id", "wa_phone_number_id", "webhook_url"] };
/** بيتغيروا لحالهم (البوت، المزامنة)، فما بنقارنهم وما بنرجّعهم */
const SOFT = new Set(["updated_at", "stage_sent", "stage_at", "quiet", "customer_told", "forwarded_at", "finished_at", "tracking_token", "told", "sent_at", "last_inbound_at", "synced", "message"]);
/** سطور بتأشر على سطر ثاني بدون REFERENCES: [الجدول، العمود، على مين] */
const LINKS = [["supplier_ledger", "invoice_id", "supplier_ledger"], ["repair_parts", "ledger_id", "supplier_ledger"], ["sale_returns", "sale_id", "sales"],
  ["service_transactions", "sale_id", "sales"], ["customer_orders", "sale_id", "sales"], ["repairs", "sale_id", "sales"], ["sales", "repair_id", "repairs"], ["products", "parent_id", "products"]];
const KEEP_DAYS = 180;

let current = null, columns = null;
db.function("undo_op", () => current);

function ready() {
  // أول عملية جوّا tx وفشلت: الـ ROLLBACK شال الـ triggers معها، فمننعملها من جديد
  if (columns && one("SELECT 1 FROM temp.sqlite_master WHERE name = 'undo_shops_INSERT'")) return;
  columns = new Map();
  for (const t of TABLES) {
    const cols = all(`PRAGMA main.table_info(${t})`).map((c) => c.name).filter((c) => !SECRET[t]?.includes(c));
    if (!cols.length) continue;
    const row = (x) => `json_object(${cols.map((c) => `'${c}', ${x}."${c}"`).join(", ")})`;
    const changed = cols.filter((c) => !SOFT.has(c)).map((c) => `NEW."${c}" IS NOT OLD."${c}"`).join(" OR ");
    const add = (when, key, before, after, extra = "") => db.exec(`CREATE TEMP TRIGGER undo_${t}_${when} AFTER ${when} ON main.${t} WHEN undo_op() IS NOT NULL ${extra}
      BEGIN INSERT INTO undo_log (op_id, tbl, row_id, before, after) VALUES (undo_op(), '${t}', ${key}.rowid, ${before}, ${after}); END`);
    add("INSERT", "NEW", "NULL", row("NEW"));
    add("UPDATE", "NEW", row("OLD"), row("NEW"), `AND (${changed})`);
    add("DELETE", "OLD", row("OLD"), "NULL");
    columns.set(t, cols);
  }
  run("DELETE FROM undo_ops WHERE created_at < datetime('now', ?)", `-${KEEP_DAYS} days`);
}

/** بينفّذ work وبيحفظ كل اللي غيّرته بعملية وحدة. id فاضي = ما تغيّر إشي. اللي بعد await جوّا work ما بينحفظ. */
export function recorded(shopId, { title, side = "", undoes = null }, work) {
  ready();
  if (current) return { out: work(), id: null };
  return tx(() => {
    const id = Number(run("INSERT INTO undo_ops (shop_id, side, title, undoes) VALUES (?,?,?,?)", shopId, side, title, undoes).lastInsertRowid);
    current = id;
    let out;
    try { out = work(); } finally { current = null; }
    const log = logOf(id);
    if (!log.length) { run("DELETE FROM undo_ops WHERE id = ?", id); return { out, id: null }; }
    run("UPDATE undo_ops SET detail = ? WHERE id = ?", describe(shopId, log), id);
    return { out, id };
  });
}

// Include the deferred image update in the purchase's own undo history.
export function finishPhoto(shopId, id, work) {
  ready();
  if (current || !one("SELECT 1 FROM undo_ops WHERE shop_id=? AND id=? AND undone_at IS NULL",shopId,id)) return false;
  current=id;
  try { work(); return true; } finally { current=null; }
}

const logOf = (id) => all("SELECT * FROM undo_log WHERE op_id = ? ORDER BY id", id).map((l) => ({ ...l, before: l.before && JSON.parse(l.before), after: l.after && JSON.parse(l.after) }));

/** سطر بيعرّف صاحب المحل على العملية */
function describe(shopId, log) {
  const m = (n) => money(n, getShop(shopId).currency);
  const first = (t, test = () => true) => log.filter((l) => l.tbl === t).map((l) => ({ ...(l.after ?? l.before), id: l.row_id, was: l.before, now: l.after })).find(test);
  const parts = [];
  const order = first("customer_orders", (o) => o.was?.status !== o.now?.status), repair = first("repairs"), sale = first("sales", (s) => s.was?.total !== s.now?.total), bill = first("supplier_ledger"), pay = first("debt_payments"), back = first("supplier_returns");
  if (order) parts.push(`طلب #${order.id}`, order.customer_name, m(order.total), order.trial ? "تجربة" : ORDER_STATUS[order.status]);
  else if (repair) parts.push(`تصليح #${repair.id}`, repair.device, repair.customer_name);
  else if (sale) parts.push(`فاتورة #${sale.id}`, m(sale.was && sale.now ? sale.was.total - sale.now.total : sale.total), sale.customer_name);
  else if (back) parts.push(one("SELECT name FROM suppliers WHERE id = ?", back.supplier_id)?.name, `${back.was ? back.now?.settled - back.was.settled : back.quantity}× ${one("SELECT name FROM products WHERE id = ?", back.product_id)?.name}`);
  else if (bill) parts.push(one("SELECT name FROM suppliers WHERE id = ?", bill.supplier_id)?.name, bill.invoice_no, m(bill.amount));
  else if (pay) parts.push(pay.customer_name, m(pay.amount));
  const online = !parts.length && first("online_ledger");
  if (online) parts.push(online.supplier_id ? one("SELECT name FROM suppliers WHERE id = ?", online.supplier_id)?.name : "المحل", online.kind === "discount" && "خصم", m(online.amount), online.note ?? online.name);
  if (sale || !parts.length) for (const s of log.filter((l) => l.tbl === "service_transactions")) parts.push((s.after ?? s.before).provider, m((s.after ?? s.before).amount));
  const marks = log.filter((l) => l.tbl === "provider_marks").map((l) => l.after ?? l.before);
  const nameOf = (id) => one("SELECT name FROM partners WHERE id = ?", id)?.name;
  const entry = !parts.length && first("partner_entries");
  if (entry) parts.push(nameOf(entry.partner_id), { goods: "بضاعة", cash: "كاش من الجارور", payment: "سدد" }[entry.kind], entry.name && `${entry.quantity}× ${entry.name}`, m(entry.amount));
  if (!parts.length && marks.length) parts.push(nameOf(marks.at(-1).partner_id) ?? "من المحل", `${new Set(marks.map((k) => k.provider + k.ref)).size} عملية`, marks.at(-1).note);
  if (parts.length) return parts.filter(Boolean).join(" · ");
  const debt = first("customer_debts"), spent = first("online_expenses") ?? first("expenses"), named = first("wanted_items") ?? first("contacts") ?? first("suppliers");
  if (debt) return [debt.customer_name, m(debt.amount)].filter(Boolean).join(" · ");
  if (spent) return [spent.name ?? spent.note, m(spent.amount)].filter(Boolean).join(" · ");
  const twin = first("twins");
  if (twin) return [one("SELECT name FROM products WHERE id = ?", twin.product_id)?.name, !twin.now ? "انشال الجواب" : twin.now.same ? "نفس المنتج" : "مش نفسه"].filter(Boolean).join(" · ");
  const products = [...new Map(log.filter((l) => l.tbl === "products").map((l) => [l.row_id, l]))].map(([, l]) => (l.after ?? l.before).name);
  if (products.length) {
    const p = first("products"), change = products.length === 1 && p.was && p.now && (p.was.quantity !== p.now.quantity ? `الكمية ${p.was.quantity} ← ${p.now.quantity}` : p.was.sell_price !== p.now.sell_price ? `السعر ${p.was.sell_price} ← ${p.now.sell_price}` : "");
    return [products.slice(0, 2).join("، ") + (products.length > 2 ? ` و${products.length - 2} غيرهم` : ""), change].filter(Boolean).join(" · ");
  }
  return named?.name ?? first("service_counts")?.local_date ?? first("order_notes")?.text?.slice(0, 60) ?? "";
}

/** آخر العمليات. redo = رقم التراجع عنها، وبالتراجع عنه بترجع العملية */
export function operations(shopId, { side = "", limit = 150 } = {}) {
  return all(`SELECT o.id, o.side, o.title, o.detail, o.created_at, o.undone_at,
      (SELECT MAX(u.id) FROM undo_ops u WHERE u.undoes = o.id AND u.undone_at IS NULL) AS redo
    FROM undo_ops o WHERE o.shop_id = ? AND o.undoes IS NULL AND (? = '' OR o.side IN ('', ?)) ORDER BY o.id DESC LIMIT ?`, shopId, side, side, limit);
}

/** فواتير وخدمات هداك اليوم اللي انلغت: آخر شكل إلها، ورقم العملية اللي بالتراجع عنها بترجع */
export function removedOn(shopId, date) {
  const rows = all(`SELECT l.*, o.id AS op, o.undoes FROM undo_log l JOIN undo_ops o ON o.id = l.op_id
    WHERE o.shop_id = ? AND l.tbl IN ('sales', 'service_transactions') AND json_extract(l.before, '$.local_date') = ?
      AND (l.after IS NULL OR (l.tbl = 'service_transactions' AND json_extract(l.after, '$.status') = 'reversed'))
      AND json_extract(l.before, '$.status') IS NOT 'reversed'
      AND l.id = (SELECT MAX(id) FROM undo_log WHERE tbl = l.tbl AND row_id = l.row_id)`, shopId, date);
  return rows.map((l) => ({
    tbl: l.tbl, op: rootOf(l.op, l.undoes), row: { id: l.row_id, ...JSON.parse(l.before) },
    items: l.tbl === "sales" ? logOf(l.op_id).filter((x) => x.tbl === "sale_items" && !x.after && x.before.sale_id === l.row_id).map((x) => x.before) : [],
  }));
}

/** تراجع عن التراجع = العملية الأصلية، فهي اللي منتراجع عنها */
function rootOf(id, undoes) {
  for (;;) {
    const first = undoes && one("SELECT undoes FROM undo_ops WHERE id = ?", undoes)?.undoes;
    if (!first) return id;
    id = first;
    undoes = one("SELECT undoes FROM undo_ops WHERE id = ?", id)?.undoes;
  }
}

const same = (a, b) => a === b || (typeof a === "number" && typeof b === "number" && Math.abs(a - b) < 1e-6);

/** بترجّع كل إشي غيّرته العملية. إذا صار بعدها إشي على نفس السطور بترفض وبتقول شو. */
export function undo(shopId, opId) {
  ready();
  const op = one("SELECT * FROM undo_ops WHERE shop_id = ? AND id = ?", shopId, opId);
  if (!op) throw Object.assign(new Error("العملية مش موجودة بالسجل"), { status: 404 });
  if (op.undone_at) throw new Error("تراجعت عنها من قبل");
  const target = op.undoes && one("SELECT title FROM undo_ops WHERE id = ?", op.undoes);
  return recorded(shopId, { side: op.side, title: target ? target.title : op.title, undoes: opId }, () => {
    const log = logOf(opId).reverse(), stock = new Set(), had = new Map(log.filter((l) => l.tbl === "products").map((l) => [l.row_id, one("SELECT quantity FROM products WHERE id = ?", l.row_id)?.quantity]));
    try {
      for (const l of log) back(op, l, stock);
    } catch (e) {
      if (/constraint failed/.test(e.message)) throw later(op, log[0]);
      throw e;
    }
    for (const id of stock) {
      const p = one("SELECT name, quantity FROM products WHERE id = ?", id);
      if (p?.quantity < 0 && p.quantity < (had.get(id) ?? 0) && !getShop(shopId).sell_short) throw new Error(`"${p.name}": ما بتكفي الكمية الموجودة، لأنه انباع أو طلع منه بعدها`);
    }
    for (const l of log) {
      if (l.before || one(`SELECT 1 FROM ${l.tbl} WHERE rowid = ?`, l.row_id)) continue;
      for (const [t, col, to] of LINKS) if (to === l.tbl && after(op, t, `${col} = ?`, l.row_id)) throw later(op, l);
      const debt = { sales: "sale", repairs: "repair", service_transactions: "service" }[l.tbl];
      if (debt && after(op, "customer_debts", "source_type = ? AND source_id = ?", debt, l.row_id)) throw later(op, l);
    }
    // الرجوع ما بينبعث للزبون. الطلب بيوصل للبوت بصمت (quiet) مشان أرقامه، والتصليح ما بيوصله
    for (const l of log) {
      if (l.before?.status === l.after?.status) continue;
      if (l.tbl === "customer_orders") run("UPDATE customer_orders SET quiet = 1, customer_told = NULL, updated_at = datetime('now') WHERE id = ?", l.row_id);
      if (l.tbl === "repairs") run("UPDATE repairs SET stage_sent = status, customer_told = NULL WHERE id = ?", l.row_id);
    }
    run("UPDATE undo_ops SET undone_at = datetime('now') WHERE id = ?", opId);
    if (op.undoes) run("UPDATE undo_ops SET undone_at = NULL WHERE id = ?", op.undoes);
  });
}

/** سطور انعملت بعمليات بعدها ولسا موجودة. التراجع الحالي نفسه مش منهم */
const after = (op, t, where, ...args) => one(`SELECT 1 FROM ${t} WHERE ${where} AND rowid IN (SELECT row_id FROM undo_log WHERE tbl = '${t}' AND op_id > ? AND op_id <> undo_op() AND before IS NULL)`, ...args, op.id);

function back(op, l, stock) {
  const cols = columns.get(l.tbl), now = one(`SELECT * FROM ${l.tbl} WHERE rowid = ?`, l.row_id);
  if (!l.after) {
    if (now) throw later(op, l);
    const mine = cols.filter((c) => c in l.before);
    // رقم السطر نفسه، مشان اللي بيأشر عليه يضل صح
    run(`INSERT INTO ${l.tbl} (rowid, ${mine.map((c) => `"${c}"`).join(", ")}) VALUES (?${", ?".repeat(mine.length)})`, l.row_id, ...mine.map((c) => l.before[c]));
    if (l.tbl === "products") stock.add(l.row_id);
    return;
  }
  if (!now) throw later(op, l);
  if (!l.before) {
    if (cols.some((c) => !SOFT.has(c) && c in l.after && !same(now[c], l.after[c]))) throw later(op, l);
    run(`DELETE FROM ${l.tbl} WHERE rowid = ?`, l.row_id);
    return;
  }
  for (const c of cols) {
    if (SOFT.has(c) || !(c in l.before) || same(l.before[c], l.after[c])) continue;
    if (l.tbl === "products" && c === "quantity") {
      // المخزون بيتحرك طول الوقت، فمنرجّع الفرق بس
      run("UPDATE products SET quantity = quantity + ? WHERE id = ?", l.before[c] - l.after[c], l.row_id);
      stock.add(l.row_id);
      continue;
    }
    if (!same(now[c], l.after[c])) throw later(op, l);
    run(`UPDATE ${l.tbl} SET "${c}" = ? WHERE rowid = ?`, l.before[c], l.row_id);
  }
}

function later(op, l) {
  const next = one(`SELECT o.title, o.detail FROM undo_ops o JOIN undo_log l ON l.op_id = o.id
    WHERE o.shop_id = ? AND o.id > ? AND o.undoes IS NULL AND o.undone_at IS NULL AND l.tbl = ? AND l.row_id = ? ORDER BY o.id DESC LIMIT 1`, op.shop_id, op.id, l.tbl, l.row_id);
  return new Error(next ? `صار بعدها "${[next.title, next.detail].filter(Boolean).join(" · ")}". تراجع عن هديك أول` : "صار تغيير ثاني على نفس الإشي بعدها، فما بينفع تراجع عنها");
}

const SHOP = "shop", ONLINE = "online";
/** أي طلب بينحفظ، وشو اسمه بالسجل. اللي مش هون ما بينحفظ (مزامنة، صور، دخول). */
const TITLES = {
  "POST /pos/checkout": ["بيع", SHOP], "POST /pos/sales/:id/return": ["إرجاع بيع", SHOP],
  "PATCH /pos/customer": ["تعديل زبون", SHOP], "POST /pos/debts": ["دين جديد", SHOP], "POST /pos/debts/pay": ["دفعة من زبون", SHOP], "DELETE /pos/debts/:id": ["حذف دين", SHOP],
  "POST /pos/suppliers": ["مورد جديد", SHOP], "PATCH /pos/suppliers/:id": ["تعديل مورد", SHOP], "POST /pos/suppliers/:id/payment": ["دفعة لمورد", SHOP], "POST /pos/suppliers/:id/adjust": ["تصحيح حساب مورد", SHOP], "DELETE /pos/supplier-payments/:id": ["حذف دفعة مورد", SHOP],
  "POST /pos/purchases": ["فاتورة شراء", SHOP], "POST /pos/purchases/:id/payment": ["دفعة على فاتورة شراء", SHOP], "POST /pos/purchases/:id/return": ["إرجاع لمورد", SHOP],
  "POST /pos/wanted": ["النواقص", SHOP], "DELETE /pos/wanted/:id": ["حذف من النواقص", SHOP], "POST /pos/wanted/skip": ["حذف من النواقص", SHOP],
  "POST /pos/repairs": ["استلام صيانة", SHOP], "PATCH /pos/repairs/:id": ["تعديل صيانة", SHOP], "POST /pos/repairs/:id/stage": ["حالة صيانة", SHOP], "POST /pos/repairs/:id/parts": ["قطعة لصيانة", SHOP],
  "DELETE /pos/repairs/:id/parts/:part": ["حذف قطعة من صيانة", SHOP], "POST /pos/repairs/:id/deliver": ["تسليم صيانة", SHOP], "POST /pos/repairs/:id/undo": ["إلغاء تسليم صيانة", SHOP], "POST /pos/repairs/:id/cancel": ["إلغاء صيانة", SHOP],
  "POST /pos/services/count": ["جرد الخدمات", SHOP], "POST /pos/services/mark": ["عمليات برا المحل", SHOP], "POST /pos/services/:id/debt": ["خدمة بالدين", SHOP], "POST /pos/services/:id/reverse": ["إلغاء خدمة", SHOP],
  "POST /pos/partners": ["أسماء أصحاب الحسابات", SHOP], "POST /pos/partners/:id": ["حساب مع المحل", SHOP], "DELETE /pos/partner-entries/:id": ["حذف من حساب مع المحل", SHOP],
  "POST /pos/expenses": ["مصروف للمحل", SHOP], "DELETE /pos/expenses/:id": ["حذف مصروف للمحل", SHOP],
  "POST /pos/move": ["منتجات البرنامج القديم", SHOP], "POST /pos/products/:id/join": ["تبديل منتج", ""],
  "POST /pos/online-expenses": ["مصروف أونلاين", ONLINE], "DELETE /pos/online-expenses/:id": ["حذف مصروف أونلاين", ONLINE],
  "POST /pos/online-accounts/:id": ["حساب أونلاين", ONLINE], "PATCH /pos/online-entries/:id": ["تعديل حساب أونلاين", ONLINE], "DELETE /pos/online-entries/:id": ["حذف من حساب أونلاين", ONLINE],
  "POST /customer-orders/:id/move": ["حركة طلب", ONLINE], "POST /customer-orders/:id/from-shop": ["قطعة من المحل لطلب", ONLINE], "POST /customer-orders/:id/notes": ["ملاحظة على طلب", ONLINE], "DELETE /order-notes/:id": ["حذف ملاحظة", ONLINE],
  "POST /products": ["منتج جديد", ""], "POST /products/:id/kinds": ["أصناف لمنتج", ""], "PATCH /products/:id": ["تعديل منتج", ""], "DELETE /products/:id": ["حذف منتج", ""], "POST /products/:id/availability": ["متوفر أو لا", ""], "POST /products/:id/online": ["عرض أو إخفاء منتج", ""], "POST /products/show": ["عرض منتجات للزباين", ""], "POST /twins": ["نفس منتج المورد أو لا", ""], "POST /twins/price": ["سعر الأونلاين", ""], "POST /finds/:id/approve": ["صورة وشرح لمنتج", ""],
  "PATCH /shop": ["الإعدادات", ""], "POST /commerce": ["العروض والأرباح", ONLINE], "POST /commerce/reviews": ["التقييمات", ONLINE],
};
/** الملاحظة اللي انبعثت للزبون ما بترجع، فما منحفظها */
export function titleOf(req) {
  const path = (req.baseUrl.endsWith("/pos") ? "/pos" : "") + req.route.path;
  if (path === "/customer-orders/:id/notes" && req.body?.send) return null;
  const [title, side] = TITLES[`${req.method} ${path}`] ?? [];
  return title ? { title: path === "/customer-orders/:id/move" && req.body?.status === "cancelled" ? "إلغاء طلب" : title, side } : null;
}
