// الدفعات اللي بيبلّغوا عنها للبوت: صاحب المحل بيسجّلها بعد "تمام"، والعامل بيبعثها وبتستنى موافقة صاحب المحل.
// العمال (اسم ورقم) بيضيفهم صاحب المحل من الإعدادات. المبالغ من البوت وإله بالأغورة.
import { all, one, run, tx } from "../db.js";
import { customerPhone, localDate, normPhone } from "../util.js";
import { agorot, brief, fail, once, payBill, realSuppliers, text, whole } from "./bot-bills.js";
import { listCustomers, payDebt } from "./customers.js";
import { words } from "./shop-move.js";
import { getShop } from "./shops.js";
import { customerVoucher } from "./vouchers.js";

const MOST = 8;
/** الواتساب ممكن يكون 972 والمحل كاتب 970 */
const tail = (phone) => normPhone(phone).slice(-9);

export const listWorkers = (shopId) => all("SELECT id, name, phone FROM payment_workers WHERE shop_id = ? ORDER BY id", shopId);

export function addWorker(shopId, body) {
  const name = text(body?.name, 60), phone = customerPhone(body?.phone);
  if (!name) throw fail(400, "اكتب اسم العامل");
  if (!phone) throw fail(400, "رقم الواتساب مش مزبوط");
  if (tail(phone) === tail(getShop(shopId).owner_phone) || tail(phone) === tail(getShop(shopId).store_contact)) throw fail(400, "هاد رقمك إنت، والبوت بيعرفه");
  if (listWorkers(shopId).some((w) => tail(w.phone) === tail(phone))) throw fail(400, "الرقم مضاف من قبل");
  run("INSERT INTO payment_workers (shop_id, name, phone) VALUES (?,?,?)", shopId, name, phone);
  return listWorkers(shopId);
}

/** من هاللحظة رقمه زبون عادي. اللي بعثه وبيستنى بيضل، وصاحب المحل بيقرر. */
export function removeWorker(shopId, id) {
  run("DELETE FROM payment_workers WHERE shop_id = ? AND id = ?", shopId, id);
  return listWorkers(shopId);
}

function workerOf(shopId, phone) {
  const worker = tail(phone).length === 9 && listWorkers(shopId).find((w) => tail(w.phone) === tail(phone));
  if (!worker) throw fail(403, "الرقم مش من العمال");
  return worker;
}

/** زبون عليه دين، أو مورد. ref = رقم الزبون، أو name:اسمه إذا بدون رقم، أو رقم المورد عنا */
export function everyone(shopId) {
  return [
    ...listCustomers(shopId, { withDebtOnly: true, limit: 1e6 }).map((c) => ({ kind: "customer", ref: c.phone || "name:" + (c.name ?? ""), name: c.name || c.phone, phone: c.phone, debt: agorot(c.debt) })),
    ...realSuppliers(shopId).map(brief).map((s) => ({ kind: "supplier", ref: String(s.id), name: s.name, phone: "", debt: s.debt })),
  ];
}

/**
 * مين ممكن يكون هاد الاسم. names = نفس الاسم بأكثر من قراءة ("لأمل": "أمل" أو "لأمل")، وأول وحدة بتلاقي حدا هي المعتمدة.
 * worker_phone = العامل بيسأل: بيوصله الاسم وآخر 3 أرقام بس، بدون حسابات.
 */
export function findPeople(shopId, body) {
  if (body?.worker_phone !== undefined) workerOf(shopId, body.worker_phone);
  const list = everyone(shopId).map((p) => ({ p, w: words(p.name) }));
  let found = [];
  for (const name of (Array.isArray(body?.names) ? body.names : []).slice(0, 4).map((n) => text(n, 100))) {
    const mine = words(name), digits = tail(name.replace(/[^\d]/g, ""));
    if (!mine.size) continue;
    const has = list.filter(({ p, w }) => (digits.length === 9 && mine.size === 1 ? p.phone && tail(p.phone) === digits : [...mine].every((x) => w.has(x))));
    // الاسم نفسه قبل اللي بيحتويه، والزباين لحال والموردين لحال: ممكن الاسم يزبط ع الثنين
    found = ["customer", "supplier"].flatMap((kind) => {
      const mineToo = has.filter(({ p }) => p.kind === kind), same = mineToo.filter(({ w }) => digits.length === 9 || w.size === mine.size);
      return (same.length ? same : mineToo).map(({ p }) => ({ ...p, exact: same.length > 0 }));
    }).sort((a, b) => b.exact - a.exact);
    if (found.length) break;
  }
  const people = found.slice(0, MOST).map((p) => ({ ...p, phone: p.phone.slice(-3) }));
  return { people: body?.worker_phone === undefined ? people : people.map(({ debt, ...p }) => p), more: found.length > MOST };
}

const personOf = (shopId, kind, ref) => {
  const person = everyone(shopId).find((p) => p.kind === kind && p.ref === String(ref));
  if (person) return person;
  throw fail(400, kind === "customer" ? "ما عليه دين مفتوح" : "المورد مش موجود");
};

function checked(body) {
  const { kind, amount, discount = 0 } = body ?? {};
  if (!["customer", "supplier"].includes(kind) || !whole(amount, 1) || !whole(discount, 0)) throw fail(400, "المبلغ");
  if (kind === "customer" && discount) throw fail(400, "الخصم للزبون بينعمل من صفحة الزباين");
  return { kind, amount, discount };
}

/** by = العامل اللي بلّغ، بينكتب بسجل العمليات */
function pay(shopId, key, { kind, ref, amount, discount, again, by }) {
  const from = by ? `، بلّغ عنها ${by}` : " من الواتساب";
  if (kind === "supplier") {
    const r = payBill(shopId, { key, supplier_id: Number(ref), amount, discount, again, note: by ? `دفعة من الواتساب${from}` : "" }, "دفعة لمورد" + from);
    return { kind, name: r.supplier, amount, discount, debt: r.debt, receipt: r.receipt };
  }
  return once(shopId, key, "دفعة من زبون" + from, () => {
    const person = personOf(shopId, "customer", ref), named = ref.startsWith("name:");
    if (amount > person.debt) throw fail(400, `عليه ${person.debt / 100} بس، والدفعة أكثر`);
    const [where, value] = named ? ["IFNULL(customer_phone,'') = '' AND customer_name = ?", ref.slice(5)] : ["customer_phone = ?", ref];
    const since = localDate(getShop(shopId).timezone, new Date(Date.now() - 86400_000));
    const same = one(`SELECT local_date FROM debt_payments WHERE shop_id = ? AND ${where} AND ABS(amount - ?) < 0.01 AND local_date >= ? ORDER BY id DESC`, shopId, value, amount / 100, since);
    if (same && again !== true) throw fail(409, "في دفعة بنفس المبلغ", { before: { where: "here", date: same.local_date, total: amount, exact: false } });
    payDebt(shopId, { ...(named ? { customer_name: ref.slice(5) } : { customer_phone: ref }), amount: amount / 100 });
    const voucher = customerVoucher(shopId, { name: person.name, amount: amount / 100, debt: (person.debt - amount) / 100 });
    return { kind, name: person.name, amount, discount: 0, debt: person.debt - amount, receipt: voucher.number };
  });
}

/** من صاحب المحل، بعد "تمام" */
export const payPerson = (shopId, body) => pay(shopId, body?.key, { ...checked(body), ref: String(body.ref ?? ""), again: body.again });

function view(shopId, r) {
  const person = everyone(shopId).find((p) => p.kind === r.kind && p.ref === r.ref);
  return { id: r.id, worker: r.worker, kind: r.kind, name: person?.name ?? r.name, amount: r.amount, discount: r.discount, debt: person?.debt ?? 0, state: r.state, created_at: r.created_at };
}
const reportOf = (shopId, id) => one("SELECT * FROM payment_reports WHERE shop_id = ? AND id = ?", shopId, Number(id)) ?? (() => { throw fail(404, "ما لقيت الدفعة"); })();

/** من العامل. ما بيغيّر أي حساب. */
export function reportPayment(shopId, body) {
  const worker = workerOf(shopId, body?.worker_phone), { kind, amount, discount } = checked(body);
  if (typeof body.key !== "string" || !/^[\w.:=+/-]{1,200}$/.test(body.key)) throw fail(400, "key");
  const { name, ref } = personOf(shopId, kind, body.ref);
  run("INSERT INTO payment_reports (shop_id, key, worker, worker_phone, kind, ref, name, amount, discount) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT (shop_id, key) DO NOTHING",
    shopId, body.key, worker.name, normPhone(body.worker_phone), kind, ref, name, amount, discount);
  return view(shopId, one("SELECT * FROM payment_reports WHERE shop_id = ? AND key = ?", shopId, body.key));
}

export const waitingPayments = (shopId) => all("SELECT * FROM payment_reports WHERE shop_id = ? AND state = 'waiting' ORDER BY id LIMIT 100", shopId).map((r) => view(shopId, r));

/**
 * جواب صاحب المحل، من الواتساب أو من الموقع. fresh = هاد الجواب هو اللي قرر.
 * told = البوت بيخبّر العامل بنفس الجواب، فما بنبعثله إحنا (payment-news.js).
 */
export function decidePayment(shopId, { id, yes, again } = {}, told = false) {
  if (typeof yes !== "boolean") throw fail(400, "الجواب");
  return tx(() => {
    const r = reportOf(shopId, id), more = { worker_phone: r.worker_phone };
    if (r.state !== "waiting") return { ...view(shopId, r), ...more, fresh: false };
    const done = yes ? pay(shopId, `report:${r.id}`, { kind: r.kind, ref: r.ref, amount: r.amount, discount: r.discount, again, by: r.worker }) : null;
    run("UPDATE payment_reports SET state = ?, decided_at = datetime('now'), worker_told = ? WHERE id = ?", yes ? "approved" : "refused", told ? 1 : 0, r.id);
    return { ...view(shopId, reportOf(shopId, id)), ...(done ? { debt: done.debt, receipt: done.receipt } : {}), ...more, fresh: true };
  });
}

/** للبوت: العمال (مشان يعرف أرقامهم) */
export const workersForBot = (shopId) => ({ workers: listWorkers(shopId).map(({ name, phone }) => ({ name, phone })) });
