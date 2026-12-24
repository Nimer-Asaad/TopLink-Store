// نقل بيانات برنامج المحل القديم. البرنامج القديم لازم يكون مسكّر، وخذ نسخة من قاعدة المتجر قبل.
//   npm run move-shop -- --from "...\pos_store.sqlite" --shop 1 --dry-run
// --empty = بعد النقل: بيجيب كمان المنتجات اللي كميتها صفر أو أقل
// --history = بعد النقل: فواتير الشراء والدفعات القديمة، سجل للعرض ولمقارنة الأسعار بس
import { parseArgs } from "node:util";
import { moveEmpty, moveHistory, moveShop } from "../src/business/shop-move.js";

const { values: a } = parseArgs({ options: { from: { type: "string" }, shop: { type: "string" }, "dry-run": { type: "boolean" }, empty: { type: "boolean" }, history: { type: "boolean" } } });
try {
  const stats = (a.history ? moveHistory : a.empty ? moveEmpty : moveShop)(Number(a.shop), a.from, { dryRun: !!a["dry-run"] });
  console.log(a["dry-run"] ? "تجربة، ما انكتب إشي:" : "انتقلت البيانات:");
  console.table(stats);
} catch (e) {
  console.error("❌", e.message);
  process.exitCode = 1;
}
