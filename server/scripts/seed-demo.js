// بيانات تجربة: محل تلفونات مع منتجات، تجار، وتصليح. بيشتغل مرة وحدة (إذا المحل موجود بيطلع).
import { one } from "../src/db.js";
import { createShop } from "../src/business/shops.js";
import { addProduct } from "../src/business/inventory.js";
import { addSupplier, recordPurchase } from "../src/business/suppliers.js";
import { createRepair } from "../src/business/repairs.js";
import { localWeekday } from "../src/util.js";

const OWNER = "970599000000";
const existing = one("SELECT * FROM shops WHERE owner_phone = ? AND name = ?", OWNER, "جوالات النور (تجربة)");
if (existing) {
  console.log(`المحل التجريبي موجود (رقم ${existing.id}). مفتاح الدخول: ${existing.api_key}`);
  process.exit(0);
}
const shop = createShop({
  name: "جوالات النور (تجربة)", owner_name: "أبو أحمد", owner_phone: OWNER,
  info: "الدوام: السبت-الخميس 9 الصبح لـ 10 بالليل. العنوان: نابلس، شارع فيصل.",
});
const today = localWeekday(shop.timezone);
const s1 = addSupplier(shop.id, { name: "أبو خالد للإكسسوارات", phone: "970599100100", visit_days: `${today},thu` });
const s2 = addSupplier(shop.id, { name: "شركة القطع الأصلية", phone: "970599200200", visit_days: "mon" });

const products = [
  { name: "شاحن ايفون أصلي 20W", category: "شواحن", cost_price: 25, sell_price: 45, quantity: 6, min_quantity: 3, supplier_id: s1.id },
  { name: "كابل تايب سي 1 متر", category: "كوابل", cost_price: 5, sell_price: 15, quantity: 2, min_quantity: 5, supplier_id: s1.id },
  { name: "سماعة بلوتوث", category: "سماعات", cost_price: 40, sell_price: 80, quantity: 4, min_quantity: 2, supplier_id: s1.id },
  { name: "كفر ايفون 15 شفاف", category: "كفرات", cost_price: 6, sell_price: 20, quantity: 10, min_quantity: 4, supplier_id: s1.id },
  { name: "شاشة سامسونج A51", category: "قطع غيار", cost_price: 120, sell_price: 0, quantity: 1, min_quantity: 1, supplier_id: s2.id },
  { name: "بطارية ايفون 11", category: "قطع غيار", cost_price: 60, sell_price: 150, quantity: 2, min_quantity: 1, supplier_id: s2.id },
];
for (const p of products) addProduct(shop.id, p);
// دين قديم للتاجر الأول
recordPurchase(shop.id, { supplier_id: s1.id, items: [{ name: "كفر ايفون 15 شفاف", quantity: 10, unit_cost: 6 }], paid: 20 });
createRepair(shop.id, { customer_phone: "970599111222", customer_name: "محمد", device: "ايفون 12", issue: "الشاشة مكسورة", status: "checking" });

console.log(`✅ انعمل المحل التجريبي رقم ${shop.id}`);
console.log(`🔑 مفتاح الدخول للواجهة: ${shop.api_key}`);
console.log(`   صاحب المحل: ${OWNER} | التجار: ${s1.phone}, ${s2.phone} | زبون عنده تصليح: 970599111222`);
console.log("   جرّب: npm start وافتح http://localhost:3000 (أو npm run chat)");
