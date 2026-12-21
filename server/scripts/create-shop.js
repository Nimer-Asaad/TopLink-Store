// إنشاء محل جديد:
//   npm run create-shop -- --name "محل أبو أحمد" --owner-phone 970599000000 --owner-name "أبو أحمد"
//   خيارات إضافية: --wa-phone-number-id --wa-token --telegram-chat-id --timezone --currency --info
//                  --morning-time 09:00 --report-time 22:00 --wa-template-name --wa-template-lang
import { parseArgs } from "node:util";
import { createShop, updateShop, publicShop } from "../src/business/shops.js";

const keys = ["name", "owner-phone", "owner-name", "wa-phone-number-id", "wa-token", "telegram-chat-id",
  "timezone", "currency", "info", "morning-time", "report-time", "business-type", "wa-template-name", "wa-template-lang"];
const { values } = parseArgs({ options: Object.fromEntries(keys.map((k) => [k, { type: "string" }])) });
const data = Object.fromEntries(Object.entries(values).map(([k, v]) => [k.replaceAll("-", "_"), v]));
if (!data.name || !data.owner_phone) {
  console.error('لازم --name و --owner-phone. مثال: npm run create-shop -- --name "محلي" --owner-phone 970599000000');
  process.exit(1);
}
let shop = createShop(data);
if (data.wa_template_name || data.wa_template_lang) {
  shop = updateShop(shop.id, { wa_template_name: data.wa_template_name, wa_template_lang: data.wa_template_lang });
}
console.log("✅ انعمل المحل:");
console.log(publicShop(shop));
console.log(`🔑 API key (احفظه): ${shop.api_key}`);
