// الخدمات: شحن رصيد، كهربا، محافظ إلكترونية، إنترنت... (بدل شاشات البرامج بتطبيق Flutter)
import { one, all, run, tx } from "../db.js";
import { forgiveDebt } from "./customers.js";
import { localDate, normPhone, round2 } from "../util.js";
import { getShop } from "./shops.js";

export const SERVICE_CATEGORIES = {
  side: "دخل جانبي",
  recharge: "شحن رصيد",
  electricity: "كهربا",
  wallet: "محفظة إلكترونية",
  internet: "إنترنت",
  bill: "فاتورة",
  other: "خدمة ثانية",
};

// Percentages from the original Toplink services panel, in basis points.
export const SERVICE_PLANS = {
  tele_bills: ["تيليلينك · فواتير", "bill", 150],
  tele_balance: ["تيليلينك · رصيد", "recharge", 300],
  tele_bundle: ["تيليلينك · حزم", "recharge", 326],
  tele_roaming: ["تيليلينك · تجوال", "recharge", 439],
  tele_games: ["تيليلينك · ألعاب", "recharge", 606, 100],
  platform_balance: ["المنصة · رصيد", "recharge", 300, 0, true],
  platform_bundle: ["المنصة · حزم", "recharge", 326, 0, true],
  platform_roaming: ["المنصة · تجوال", "recharge", 439, 0, true],
  fawry: ["فوري", "bill", 150, 0, true],
  internet: ["فرح نت", "internet", 200, 0, true],
  electricity: ["كهرباء", "electricity", 50],
  mada: ["مدى", "bill", 50],
  wallet: ["محفظة إلكترونية", "wallet", 200],
  palpay: ["بال باي · أخرى", "other", 300, 0, true],
  side: ["دخل جانبي", "side", 10000],
};

/** الأرصدة اللي بينعمل إلها جرد كل يوم */
export const BALANCES = { telelink: "تيليلينك", palpay: "بال باي", platform: "المنصة", fawry: "فوري", farahnet: "فرح نت" };

/** كهربا ومدى والمحافظ كلها بتطلع من رصيد بال باي */
const balanceOf = (plan) =>
  plan?.startsWith("tele_") ? "telelink" : plan?.startsWith("platform_") ? "platform" : plan === "internet" ? "farahnet" : plan === "fawry" ? "fawry"
    : ["palpay", "electricity", "mada", "wallet"].includes(plan) ? "palpay" : null;

/** عملية من تقرير الموقع لسا ما انباعت وما انحطت على حساب حدا */
export function sellableOp(shopId, { provider, ref } = {}) {
  const op = one("SELECT * FROM provider_ops WHERE shop_id = ? AND provider = ? AND ref = ?", shopId, String(provider ?? ""), String(ref ?? ""));
  if (!op) throw new Error("العملية مش بتقرير الموقع");
  if (!["done", "pending"].includes(op.status)) throw new Error("هاي العملية فاشلة أو ملغية بالموقع");
  if (one("SELECT 1 AS x FROM service_transactions WHERE shop_id = ? AND balance = ? AND op_ref = ? AND status = 'done'", shopId, op.provider, op.ref)) throw new Error("هاي العملية انباعت من قبل");
  if (one("SELECT 1 AS x FROM provider_marks WHERE shop_id = ? AND provider = ? AND ref = ? AND partner_id IS NOT NULL", shopId, op.provider, op.ref)) throw new Error("هاي العملية على حساب حدا، شحن من برا المحل");
  return op;
}

export function addService(shopId, s) {
  const shop = getShop(shopId);
  const amount = Math.round((Number(s.amount) + Number.EPSILON) * 100) / 100;
  if (!Number.isFinite(amount) || !(amount > 0)) throw new Error("المبلغ لازم يكون أكبر من صفر");
  const plan = !s.op && Object.hasOwn(SERVICE_PLANS, s.plan) ? SERVICE_PLANS[s.plan] : null;
  if (s.plan && !s.op && !plan) throw new Error("خدمة غير معروفة");
  const cat = plan?.[1] ?? (Object.hasOwn(SERVICE_CATEGORIES, s.category) ? s.category : "other");
  const cents = Math.round(amount * 100);
  const site = s.op ? sellableOp(shopId, s.op) : null;
  const input = Number(s.profit ?? amount - Number(s.provider_cost ?? 0));
  if (!plan && !Number.isFinite(input)) throw new Error("تحقق من المبلغ");
  let profit = round2(input);
  if (plan) {
    const [, , rate, bonus = 0, byCost] = plan;
    const base = byCost ? cents - Math.round((cents * (10000 - rate)) / 10000) : Math.round((cents * rate) / 10000);
    profit = (base + bonus) / 100;
  }
  if (site) profit = round2(amount - site.cost);
  if (!Number.isFinite(profit)) throw new Error("تحقق من الربح");
  const cost = round2(amount - profit + (plan?.[3] ?? 0) / 100);
  const r = run(
    `INSERT INTO service_transactions (shop_id, category, provider, customer_name, reference, amount,
                   provider_cost, profit, note, local_date, balance, sale_id, op_ref) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    shopId,
    site ? (site.ref.startsWith("bill-") ? "bill" : "recharge") : cat,
    site ? `${BALANCES[site.provider]} · ${site.name}` : plan?.[0] || s.provider || null,
    s.customer_name || null,
    s.reference || null,
    amount,
    cost,
    profit,
    s.note || site?.phone || null,
    site ? site.at.slice(0, 10) : localDate(shop.timezone),
    site ? site.provider : balanceOf(s.plan),
    s.sale_id || null,
    site?.ref ?? null,
  );
  return one("SELECT * FROM service_transactions WHERE id = ?", Number(r.lastInsertRowid));
}

/** اللي ضل على الزبون من خدمة. اللي اندفع وقتها دخل الجارور، والدين بيدخله لما يندفع */
export function oweService(shopId, service, owed, { customer_name, customer_phone, due_date } = {}) {
  const name = String(customer_name ?? "").trim() || null, phone = normPhone(customer_phone) || null;
  if (!name && !phone) throw new Error("اكتب اسم الزبون مشان نسجّل الدين");
  run(`INSERT INTO customer_debts (shop_id, customer_name, customer_phone, source_type, source_id, amount, note, due_date) VALUES (?,?,?,'service',?,?,?,?)`,
    shopId, name, phone, service.id, owed, [service.provider, service.note].filter(Boolean).join(" · "), due_date || null);
  run("UPDATE service_transactions SET customer_name = ? WHERE id = ?", name, service.id);
}

/** خدمة انسجلت مدفوعة وطلعت بالدين: كل مبلغها بيصير على الزبون */
export function serviceToDebt(shopId, id, customer) {
  const t = one("SELECT * FROM service_transactions WHERE shop_id = ? AND id = ?", shopId, id);
  if (!t) throw new Error(`ما في عملية رقم ${id}`);
  if (t.status !== "done") throw new Error("العملية ملغاة من قبل");
  if (one("SELECT 1 AS x FROM customer_debts WHERE shop_id = ? AND source_type = 'service' AND source_id = ?", shopId, id)) throw new Error("هاي الخدمة مسجلة دين من قبل");
  return tx(() => { oweService(shopId, t, t.amount, customer); return { ok: true }; });
}

export function reverseService(shopId, id) {
  const t = one("SELECT * FROM service_transactions WHERE shop_id = ? AND id = ?", shopId, id);
  if (!t) throw new Error(`ما في عملية رقم ${id}`);
  if (t.status === "reversed") throw new Error("العملية ملغاة من قبل");
  return tx(() => {
    run("UPDATE service_transactions SET status = 'reversed', reversed_at = datetime('now') WHERE id = ?", id);
    // اللي ما اندفع كان دين: بينشال، والباقي بيرجع كاش
    const open = forgiveDebt(shopId, "service", id, t.amount);
    return { ...t, status: "reversed", cash_back: round2(t.amount - open) };
  });
}

export function servicesOn(shopId, date) {
  // owed = قديش ضل على الزبون منها، وفاضي = ما كانت دين
  return all(`SELECT t.*, (SELECT ROUND(SUM(d.amount - d.paid), 2) FROM customer_debts d WHERE d.shop_id = t.shop_id AND d.source_type = 'service' AND d.source_id = t.id) AS owed
    FROM service_transactions t WHERE t.shop_id = ? AND t.local_date = ? ORDER BY t.id DESC`, shopId, date);
}

/** اللي بينحسب بأرباح اليوم، كل عملية مرة وحدة. id فاضي = من تقرير الموقع */
export const countedOn = (shopId, date) => all("SELECT * FROM counted_services WHERE shop_id = ? AND local_date = ?", shopId, date);

export function servicesSummary(shopId, date) {
  return one(
    `SELECT COUNT(*) AS count, IFNULL(SUM(amount),0) AS amount, IFNULL(SUM(profit),0) AS profit
              FROM counted_services WHERE shop_id = ? AND local_date = ?`,
    shopId,
    date,
  );
}
