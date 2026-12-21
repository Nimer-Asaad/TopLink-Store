// فحص سريع: كل ملفات JS بتنقرأ بدون أخطاء syntax (المشروع JavaScript، ما في TypeScript build).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const files = [];
const walk = (d) => {
  for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, f.name);
    if (f.isDirectory()) walk(p); else if (p.endsWith(".js")) files.push(p);
  }
};
["src", "scripts", "tests"].forEach((d) => fs.existsSync(d) && walk(d));
let bad = 0;
for (const f of files) {
  try { execFileSync(process.execPath, ["--check", f], { stdio: "pipe" }); }
  catch (e) { bad++; console.error(`✗ ${f}\n${e.stderr}`); }
}
console.log(bad ? `${bad} ملف فيهم أخطاء` : `✓ ${files.length} ملف سليمين`);
process.exit(bad ? 1 : 0);
