// صور وشرح لمنتجات المحل من ملف. خذ نسخة من القاعدة قبل، وجرّب مع --dry-run.
//   npm run fill-products -- --from list.json --photos photos --shop 1 --dry-run
import fs from "node:fs";
import { parseArgs } from "node:util";
import { fillProducts } from "../src/business/fill-products.js";
import { config } from "../src/config.js";

const { values: a } = parseArgs({ options: { from: { type: "string" }, photos: { type: "string" }, shop: { type: "string" }, "dry-run": { type: "boolean" } } });
try {
  const stats = fillProducts(Number(a.shop), JSON.parse(fs.readFileSync(a.from, "utf8")), { imagesDir: config.imagesDir, photosDir: a.photos, dryRun: !!a["dry-run"] });
  console.log(a["dry-run"] ? "تجربة، ما انكتب إشي:" : "انحفظت:");
  console.table(stats);
} catch (e) {
  console.error("❌", e.message);
  process.exitCode = 1;
}
