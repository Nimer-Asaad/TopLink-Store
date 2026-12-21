// بيانات تجريبية واقعية لمحل "المجد" (محل جوالات وصيانة): منتجات، تجار، زباين، بيعات آخر أسبوعين،
// تصليحات بكل الحالات، خدمات (كهربا، محافظ، رصيد). الأسماء والأرقام وهمية.
//
//   npm run seed-almajd            (إذا المحل موجود بيطبع مفتاحه وبيطلع)
//
// الأرقام ثابتة (مولّد عشوائي بـ seed) فكل مرة بتطلع نفس البيانات.
import { one, run, tx } from "../src/db.js";
import { createShop } from "../src/business/shops.js";
import { addProduct, recordSale } from "../src/business/inventory.js";
import { addSupplier, recordPurchase, recordSupplierPayment } from "../src/business/suppliers.js";
import { createRepair, updateRepair } from "../src/business/repairs.js";
import { addDebt, payDebt } from "../src/business/customers.js";
import { addService } from "../src/business/services.js";
import { upsertContact } from "../src/business/contacts.js";
import { addExpense } from "../src/business/inventory.js";
import { localDate, localTime, localWeekday } from "../src/util.js";

const NAME = "المجد للجوالات";
const OWNER = "970599123400";

const existing = one("SELECT * FROM shops WHERE name = ? AND owner_phone = ?", NAME, OWNER);
if (existing) {
  console.log(`المحل "${NAME}" موجود (رقم ${existing.id}). مفتاح الدخول: ${existing.api_key}`);
  process.exit(0);
}

// مولّد عشوائي ثابت
let seed = 20261221;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));

const shop = createShop({
  name: NAME, owner_name: "أبو محمد", owner_phone: OWNER, default_labor: 50,
  info: "محل جوالات وإكسسوارات وصيانة. الدوام: السبت-الخميس 9 الصبح لـ 10 بالليل، الجمعة بعد الصلاة. العنوان: نابلس، شارع سفيان.",
});
const tz = shop.timezone;
const today = localDate(tz);
const daysAgo = (n, hour = 12) => {
  const d = new Date(Date.now() - n * 86400000);
  let at = `${localDate(tz, d)} ${String(hour - 2).padStart(2, "0")}:${String(int(0, 59)).padStart(2, "0")}:00`;
  const nowUtc = new Date(Date.now() - 60000).toISOString().replace("T", " ").slice(0, 19);
  if (at > nowUtc) at = nowUtc; // ما في إشي بالمستقبل
  return { date: localDate(tz, d), at };
};
// بنرجّع التاريخ لورا بعد ما ينسجل (الدوال بتسجّل بتاريخ اليوم)
const backdate = (table, id, n, hour) => {
  const { date, at } = daysAgo(n, hour);
  const hasLocal = ["sales", "supplier_ledger", "service_transactions", "expenses"].includes(table);
  run(`UPDATE ${table} SET created_at = ?${hasLocal ? ", local_date = ?" : ""} WHERE id = ?`, ...(hasLocal ? [at, date, id] : [at, id]));
};
// ساعة عشوائية باليوم؛ اليوم الحالي ما بيتعدى الساعة هلق
const nowHour = Number(localTime(tz).slice(0, 2));
const hourFor = (n, lo, hi) => (n === 0 ? int(Math.min(lo, nowHour), Math.max(Math.min(hi, nowHour), Math.min(lo, nowHour))) : int(lo, hi));
const lastId = (table) => one(`SELECT MAX(id) AS id FROM ${table} WHERE shop_id = ?`, shop.id).id;

const WD = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const todayWd = localWeekday(tz);
const otherDay = (k) => WD[(WD.indexOf(todayWd) + k) % 7];

tx(() => {
  // ---------- التجار ----------
  const sup = {
    acc: addSupplier(shop.id, { name: "أبو خالد للإكسسوارات", phone: "970599100101", address: "نابلس - السوق التجاري", visit_days: `${todayWd},${otherDay(3)}` }),
    parts: addSupplier(shop.id, { name: "شركة الرواد لقطع الغيار", phone: "970599100202", address: "رام الله - المصيون", visit_days: otherDay(2) }),
    phones: addSupplier(shop.id, { name: "الشرق لتوزيع الأجهزة", phone: "970599100303", address: "الخليل - راس الجورة", visit_days: otherDay(4) }),
    apple: addSupplier(shop.id, { name: "آي ستور الجملة", phone: "970599100404", address: "رام الله - الإرسال", visit_days: otherDay(1) }),
    cables: addSupplier(shop.id, { name: "مؤسسة النجاح للكوابل والشواحن", phone: "970599100505", address: "جنين - شارع حيفا", visit_days: otherDay(5) }),
  };

  // ---------- المنتجات ----------
  let bc = 6251000100000;
  const P = {};
  const prod = (key, name, category, cost, sell, qty, min, supplier) => {
    P[key] = addProduct(shop.id, {
      name, category, cost_price: cost, sell_price: sell, quantity: qty, min_quantity: min,
      supplier_id: sup[supplier].id, barcode: String(bc++), track_imei: category === "أجهزة" ? 1 : 0,
    });
  };
  // أجهزة
  prod("a15", "سامسونج Galaxy A15 128GB", "أجهزة", 520, 650, 4, 2, "phones");
  prod("a25", "سامسونج Galaxy A25 256GB", "أجهزة", 780, 950, 3, 1, "phones");
  prod("a55", "سامسونج Galaxy A55 256GB", "أجهزة", 1350, 1600, 2, 1, "phones");
  prod("rn13", "شاومي Redmi Note 13 128GB", "أجهزة", 600, 750, 5, 2, "phones");
  prod("r13c", "شاومي Redmi 13C 128GB", "أجهزة", 380, 480, 1, 2, "phones");
  prod("i13", "آيفون 13 128GB (مستعمل نظيف)", "أجهزة", 1650, 1950, 2, 1, "apple");
  prod("i15", "آيفون 15 128GB", "أجهزة", 2900, 3300, 1, 1, "apple");
  prod("nok", "نوكيا 105 (كبسات)", "أجهزة", 55, 85, 7, 3, "phones");
  // شاشات وقطع
  prod("sA51", "شاشة سامسونج A51 أصلية", "قطع غيار", 140, 0, 2, 1, "parts");
  prod("sA12", "شاشة سامسونج A12", "قطع غيار", 70, 0, 3, 1, "parts");
  prod("sA32", "شاشة سامسونج A32", "قطع غيار", 110, 0, 0, 1, "parts");
  prod("si11", "شاشة آيفون 11 (هاي كوبي)", "قطع غيار", 120, 0, 2, 1, "apple");
  prod("si12", "شاشة آيفون 12 OLED", "قطع غيار", 260, 0, 1, 1, "apple");
  prod("srn12", "شاشة ريدمي نوت 12", "قطع غيار", 95, 0, 1, 1, "parts");
  prod("bi11", "بطارية آيفون 11", "قطع غيار", 55, 150, 3, 2, "apple");
  prod("bi12", "بطارية آيفون 12", "قطع غيار", 65, 170, 1, 2, "apple");
  prod("bA50", "بطارية سامسونج A50", "قطع غيار", 35, 100, 2, 1, "parts");
  prod("chgPort", "منفذ شحن تايب سي (فلاتة)", "قطع غيار", 10, 0, 8, 3, "parts");
  prod("backI11", "ظهر آيفون 11 زجاج", "قطع غيار", 40, 0, 2, 1, "apple");
  // شواحن وكوابل
  prod("chI20", "شاحن آيفون أصلي 20W", "شواحن", 35, 60, 6, 3, "cables");
  prod("chS25", "شاحن سامسونج سوبر فاست 25W", "شواحن", 30, 55, 5, 3, "cables");
  prod("chCar", "شاحن سيارة مدخلين", "شواحن", 12, 30, 9, 3, "cables");
  prod("pb10", "باور بانك 10000mAh", "شواحن", 45, 85, 4, 2, "cables");
  prod("pb20", "باور بانك 20000mAh", "شواحن", 70, 130, 1, 2, "cables");
  prod("cTC", "كابل تايب سي 1م", "كوابل", 5, 15, 25, 10, "cables");
  prod("cLight", "كابل لايتنينج 1م", "كوابل", 7, 20, 4, 10, "cables");
  prod("cTC2", "كابل تايب سي لتايب سي 2م", "كوابل", 9, 25, 12, 5, "cables");
  prod("cMicro", "كابل مايكرو USB", "كوابل", 4, 10, 15, 5, "cables");
  // كفرات وحماية
  prod("cvI13", "كفر آيفون 13 سيليكون", "كفرات", 6, 25, 14, 5, "acc");
  prod("cvI15", "كفر آيفون 15 شفاف ماغ سيف", "كفرات", 9, 35, 8, 5, "acc");
  prod("cvA15", "كفر سامسونج A15", "كفرات", 5, 20, 3, 5, "acc");
  prod("cvRN13", "كفر ريدمي نوت 13", "كفرات", 5, 20, 10, 4, "acc");
  prod("cvBook", "كفر كتاب جلد (عام)", "كفرات", 10, 35, 6, 3, "acc");
  prod("glI", "لزقة شاشة آيفون (9D)", "حماية", 2, 15, 40, 15, "acc");
  prod("glS", "لزقة شاشة سامسونج (9D)", "حماية", 2, 15, 35, 15, "acc");
  prod("glPriv", "لزقة خصوصية", "حماية", 4, 25, 2, 5, "acc");
  prod("camLens", "حماية كاميرا آيفون", "حماية", 3, 15, 18, 5, "acc");
  // سماعات وإكسسوارات
  prod("ap2", "سماعة إيربودز برو (هاي كوبي)", "سماعات", 45, 90, 6, 3, "acc");
  prod("hw", "سماعة سلك 3.5mm", "سماعات", 6, 20, 11, 4, "acc");
  prod("hwTC", "سماعة سلك تايب سي", "سماعات", 9, 25, 3, 4, "acc");
  prod("spk", "سبيكر بلوتوث صغير", "سماعات", 40, 75, 3, 2, "acc");
  prod("watch", "ساعة ذكية T800", "إكسسوارات", 60, 110, 2, 1, "acc");
  prod("holder", "حامل جوال للسيارة", "إكسسوارات", 10, 30, 7, 3, "acc");
  prod("ring", "خاتم جوال (رينغ)", "إكسسوارات", 1, 7, 30, 10, "acc");
  prod("sd64", "ميموري 64GB", "إكسسوارات", 18, 35, 5, 3, "cables");
  prod("otg", "وصلة OTG", "إكسسوارات", 3, 10, 9, 3, "cables");
  // خطوط وكروت
  prod("simJ", "خط جوال جديد", "خطوط", 10, 20, 15, 5, "phones");
  prod("simO", "خط أوريدو جديد", "خطوط", 10, 20, 4, 5, "phones");

  // ---------- مشتريات وديون التجار (قبل أسبوع وأكثر) ----------
  const purchase = (s, items, paid, n) => {
    const before = lastId("supplier_ledger") || 0;
    recordPurchase(shop.id, { supplier_id: sup[s].id, items, paid });
    run("UPDATE supplier_ledger SET local_date = ?, created_at = ? WHERE shop_id = ? AND id > ?",
      daysAgo(n).date, daysAgo(n, 11).at, shop.id, before);
  };
  purchase("acc", [{ product_id: P.cvI13.id, quantity: 20, unit_cost: 6 }, { product_id: P.glI.id, quantity: 50, unit_cost: 2 }, { product_id: P.ap2.id, quantity: 6, unit_cost: 45 }], 200, 13);
  purchase("parts", [{ product_id: P.sA51.id, quantity: 3, unit_cost: 140 }, { product_id: P.sA12.id, quantity: 4, unit_cost: 70 }, { product_id: P.bA50.id, quantity: 3, unit_cost: 35 }], 400, 11);
  purchase("phones", [{ product_id: P.a15.id, quantity: 3, unit_cost: 520 }, { product_id: P.rn13.id, quantity: 3, unit_cost: 600 }], 2500, 9);
  purchase("apple", [{ product_id: P.si11.id, quantity: 2, unit_cost: 120 }, { product_id: P.bi11.id, quantity: 4, unit_cost: 55 }], 0, 7);
  purchase("cables", [{ product_id: P.cTC.id, quantity: 30, unit_cost: 5 }, { product_id: P.chI20.id, quantity: 6, unit_cost: 35 }, { product_id: P.pb10.id, quantity: 4, unit_cost: 45 }], 300, 5);
  // المشتريات زادت الكميات: نرجّعها للكميات اللي فوق (البضاعة الموجودة هي الأرقام اللي بالقائمة)
  for (const p of Object.values(P)) run("UPDATE products SET quantity = ? WHERE id = ?", p.quantity, p.id);
  recordSupplierPayment(shop.id, sup.acc.id, 150, "دفعة كاش");
  run("UPDATE supplier_ledger SET local_date = ?, created_at = ? WHERE id = ?", daysAgo(4).date, daysAgo(4, 13).at, lastId("supplier_ledger"));

  // ---------- الزباين ----------
  const C = [
    ["محمد أبو عيشة", "970599211001"], ["أحمد الشكعة", "970599211002"], ["سامي عودة", "970569211003"],
    ["ليلى حمدان", "970599211004"], ["يوسف دويكات", "970599211005"], ["رامي خليل", "970569211006"],
    ["عبير صالح", "970599211007"], ["خالد عرفات", "970599211008"], ["هبة النابلسي", "970599211009"],
    ["مراد الطويل", "970569211010"], ["إياد جرار", "970599211011"], ["نور الهدى قاسم", "970599211012"],
    ["فادي مصلح", "970599211013"], ["أبو العبد البسطامي", "970569211014"], ["رنا عبد الهادي", "970599211015"],
    ["طارق المصري", "970599211016"], ["سلمى الأغبر", "970599211017"], ["علاء بشارات", "970569211018"],
    ["أم سامر", "970599211019"], ["حسن الكخن", "970599211020"],
  ];
  for (const [name, phone] of C) upsertContact(shop.id, phone, { name, role: "customer" });

  // ---------- البيعات: آخر 14 يوم ----------
  const sellable = Object.values(P).filter((p) => p.sell_price > 0);
  const cheap = sellable.filter((p) => p.sell_price <= 130);
  const phonesList = sellable.filter((p) => p.category === "أجهزة");
  const stockLeft = new Map(Object.values(P).map((p) => [p.id, p.quantity]));
  // نزوّد المخزون مؤقتاً عشان البيعات القديمة ما توقف، وبعدين بنرجّع الكميات الحالية
  run("UPDATE products SET quantity = quantity + 50 WHERE shop_id = ?", shop.id);
  for (let n = 13; n >= 0; n--) {
    const count = n === 0 ? 7 : int(4, 9);
    for (let k = 0; k < count; k++) {
      const items = [];
      const lines = rnd() < 0.08 ? 1 : int(1, 3);
      for (let i = 0; i < lines; i++) {
        const p = rnd() < 0.08 ? pick(phonesList) : pick(cheap);
        if (!items.some((x) => x.product_id === p.id)) items.push({ product_id: p.id, quantity: p.sell_price < 20 && rnd() < 0.3 ? 2 : 1 });
      }
      const credit = rnd() < 0.1;
      const [cname, cphone] = credit || rnd() < 0.3 ? pick(C) : [null, null];
      const total = items.reduce((a, it) => a + it.quantity * sellable.find((p) => p.id === it.product_id).sell_price, 0);
      const sale = recordSale(shop.id, {
        items, customer_name: cname, customer_phone: cphone, source: "api",
        payment_method: credit ? "credit" : rnd() < 0.15 ? "card" : "cash",
        paid: credit ? Math.floor(total / 2 / 10) * 10 : undefined,
      });
      backdate("sales", sale.id, n, hourFor(n, 10, 21));
      if (credit) {
        run("UPDATE customer_debts SET created_at = ? WHERE id = ?", daysAgo(n, 15).at, lastId("customer_debts"));
      }
    }
  }
  for (const [id, q] of stockLeft) run("UPDATE products SET quantity = ? WHERE id = ?", q, id);
  run("DELETE FROM stock_movements WHERE shop_id = ?", shop.id);

  // ديون قديمة يدوية + دفعة
  addDebt(shop.id, { customer_name: "أبو العبد البسطامي", customer_phone: "970569211014", amount: 320, note: "باقي ثمن جوال A15" });
  run("UPDATE customer_debts SET created_at = ? WHERE id = ?", daysAgo(20, 12).at, lastId("customer_debts"));
  addDebt(shop.id, { customer_name: "أم سامر", customer_phone: "970599211019", amount: 85, note: "باور بانك + كفر" });
  addDebt(shop.id, { customer_name: "خالد عرفات", customer_phone: "970599211008", amount: 150, note: "تصليح شاشة (باقي)" });
  payDebt(shop.id, { customer_phone: "970569211014", amount: 100 });

  // ---------- التصليحات ----------
  const repair = (c, device, model, imei, issue, status, extra = {}, n = 0) => {
    const r = createRepair(shop.id, { customer_name: c[0], customer_phone: c[1], device, model, imei, issue, deposit: extra.deposit || 0, status });
    const patch = {};
    for (const k of ["price", "part_cost", "part_name", "eta", "notes", "supplier_id"]) if (extra[k] != null) patch[k] = extra[k];
    if (Object.keys(patch).length) updateRepair(shop.id, r.id, patch);
    run("UPDATE repairs SET status = ?, created_at = ?, updated_at = ? WHERE id = ?", status, daysAgo(n, 11).at, daysAgo(Math.max(0, n - 1), 16).at, r.id);
    return r;
  };
  repair(C[0], "آيفون 11", "A2221", "356789104512331", "الشاشة مكسورة ومش شغال اللمس", "received", { deposit: 0 }, 0);
  repair(C[2], "سامسونج A32", "SM-A325F", "352114610998712", "شاشة مكسورة", "part_ordered", { part_name: "شاشة سامسونج A32", part_cost: 110, price: 220, deposit: 50, supplier_id: sup.parts.id, eta: "بكرة" }, 2);
  repair(C[4], "آيفون 12", "A2403", "353011118823410", "البطارية بتفضى بسرعة (صحة 71%)", "quoted", { part_name: "بطارية آيفون 12", part_cost: 65, price: 170 }, 1);
  repair(C[5], "ريدمي نوت 12", "23021RAAEG", "861234055512019", "الشاشة فيها خطوط", "in_repair", { part_name: "شاشة ريدمي نوت 12", part_cost: 95, price: 200, deposit: 100 }, 1);
  repair(C[8], "سامسونج A51", "SM-A515F", "354229117776405", "مش عم يشحن", "ready", { part_name: "منفذ شحن تايب سي", part_cost: 10, price: 80 }, 3);
  repair(C[11], "آيفون 11", "A2221", "356789104598127", "تغيير بطارية", "ready", { part_name: "بطارية آيفون 11", part_cost: 55, price: 150, deposit: 50 }, 2);
  repair(C[13], "نوكيا 105", null, null, "الكبسات مش شغالة", "checking", {}, 0);
  repair(C[15], "سامسونج A12", "SM-A125F", "359871102234561", "شاشة مكسورة", "waiting_quotes", { part_name: "شاشة سامسونج A12" }, 1);
  // اتنين انسلموا (مع بيعة)
  for (const [c, device, imei, issue, part, cost, price, n] of [
    [C[1], "آيفون 11", "356789104577703", "الشاشة مكسورة", "شاشة آيفون 11 (هاي كوبي)", 120, 250, 6],
    [C[9], "سامسونج A50", "357455102266620", "تغيير بطارية", "بطارية سامسونج A50", 35, 100, 4],
  ]) {
    const r = repair(c, device, null, imei, issue, "delivered", { part_name: part, part_cost: cost, price }, n + 1);
    const sale = recordSale(shop.id, {
      items: [{ name: `تصليح ${device}: ${issue}`, quantity: 1, unit_price: price, unit_cost: cost }],
      customer_name: c[0], customer_phone: c[1], repair_id: r.id, source: "repair",
    });
    backdate("sales", sale.id, n, 18);
  }

  // ---------- الخدمات (كهربا، محافظ، رصيد، إنترنت) ----------
  for (let n = 13; n >= 0; n--) {
    for (let k = 0; k < int(1, 4); k++) {
      const t = pick(["electricity", "electricity", "recharge", "recharge", "wallet", "internet"]);
      const amount = t === "electricity" ? pick([50, 100, 150, 200]) : t === "recharge" ? pick([10, 20, 30, 50]) : t === "wallet" ? pick([100, 200, 300, 500]) : pick([80, 100]);
      const fee = t === "electricity" ? 2 : t === "recharge" ? round1(amount * 0.04) : t === "wallet" ? 3 : 5;
      const s = addService(shop.id, {
        category: t, amount, provider_cost: round1(amount - fee),
        provider: { electricity: "كهربا الشمال", recharge: pick(["جوال", "أوريدو"]), wallet: pick(["جوال باي", "PalPay"]), internet: "فرح نت" }[t],
        customer_name: rnd() < 0.5 ? pick(C)[0] : null,
        reference: t === "electricity" ? String(int(100000, 999999)) : null,
      });
      backdate("service_transactions", s.id, n, hourFor(n, 9, 20));
    }
  }

  // ---------- مصاريف ----------
  for (const [amount, category, note, n] of [[1200, "إيجار", "إيجار المحل - الشهر", 10], [180, "كهربا", "فاتورة كهربا المحل", 6], [25, "ضيافة", "قهوة وشاي", 1], [40, "مواصلات", "مشوار لرام الله للتاجر", 0]]) {
    addExpense(shop.id, { amount, category, note });
    backdate("expenses", lastId("expenses"), n, 13);
  }
});

function round1(x) { return Math.round(x * 10) / 10; }

const count = (t) => one(`SELECT COUNT(*) AS n FROM ${t} WHERE shop_id = ?`, shop.id).n;
const todaySales = one("SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS t, COALESCE(SUM(profit),0) AS p FROM sales WHERE shop_id = ? AND local_date = ?", shop.id, today);
console.log(`✅ انعمل محل "${NAME}" رقم ${shop.id}`);
console.log(`🔑 مفتاح الدخول للواجهة: ${shop.api_key}`);
console.log(`   منتجات: ${count("products")} | تجار: ${count("suppliers")} | زباين: ${count("contacts") - 1} | بيعات: ${count("sales")} | تصليحات: ${count("repairs")} | خدمات: ${count("service_transactions")} | ديون زباين: ${count("customer_debts")}`);
console.log(`   مبيعات اليوم: ${todaySales.n} بيعة بـ ${todaySales.t} شيكل، ربح ${Math.round(todaySales.p)}`);
console.log(`   صاحب المحل: ${OWNER} | تاجر بيزور اليوم: أبو خالد (970599100101)`);
