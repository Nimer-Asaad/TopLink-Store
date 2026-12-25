// أجوبة جاهزة لمقارنة منتجات المحل بمنتجات الموردين (business/matches.js). خذ نسخة من القاعدة قبل، وجرّب مع --dry-run.
//   npm run match-offers -- --from matches.json --shop 1 --rest-no --dry-run
// الملف: [["اسم عنا", "اسم عند المورد بدون اللون", "same" | "like"], ...]. --rest-no = باقي المرشّحين اللي انعرضوا جوابهم لا.
import fs from "node:fs";
import { parseArgs } from "node:util";
import { loadMatches } from "../src/business/matches.js";

const { values: a } = parseArgs({ options: { from: { type: "string" }, shop: { type: "string" }, "rest-no": { type: "boolean" }, "dry-run": { type: "boolean" } } });
try {
  const { unknown, ...stats } = loadMatches(Number(a.shop), JSON.parse(fs.readFileSync(a.from, "utf8")), { restNo: !!a["rest-no"], dryRun: !!a["dry-run"] });
  console.log(a["dry-run"] ? "تجربة، ما انكتب إشي:" : "انحفظت:");
  console.table(stats);
  if (unknown.length) console.log("أسماء مش موجودة:", unknown.join(" ؛ "));
} catch (e) {
  console.error("❌", e.message);
  process.exitCode = 1;
}
