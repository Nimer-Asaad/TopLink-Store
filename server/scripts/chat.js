// محاكي بالـ terminal: احكي مع البوت كأنك أي رقم، بدون واتساب.
//   npm run chat                 (المحل الأول، كصاحب المحل)
//   npm run chat -- --shop 2 --phone 970599111222
// أوامر: /as <رقم>  /owner  /report  /morning  /out  /exit
import readline from "node:readline";
import { parseArgs } from "node:util";
import { all, one } from "../src/db.js";
import { getShop, listShops } from "../src/business/shops.js";
import { handleIncoming } from "../src/agent/brain.js";
import { sendDailySummary, sendMorningBrief } from "../src/notifications.js";
import { normPhone } from "../src/util.js";

const { values } = parseArgs({ options: { shop: { type: "string" }, phone: { type: "string" } } });
const shop = values.shop ? getShop(Number(values.shop)) : listShops()[0];
if (!shop) { console.error("ما في محل. شغّل: npm run seed-demo"); process.exit(1); }
let phone = normPhone(values.phone || shop.owner_phone);
let lastOut = one("SELECT IFNULL(MAX(id),0) AS id FROM outbox WHERE shop_id = ?", shop.id).id;

const who = (p) => p === shop.owner_phone ? "صاحب المحل"
  : one("SELECT name FROM suppliers WHERE shop_id = ? AND phone = ?", shop.id, p)?.name || p;

function showOutbox() {
  const rows = all("SELECT * FROM outbox WHERE shop_id = ? AND id > ? ORDER BY id", shop.id, lastOut);
  for (const o of rows) {
    lastOut = o.id;
    console.log(`\n  📤 [${o.status}] ← ${who(o.to_phone)}:\n  ${o.text.replaceAll("\n", "\n  ")}`);
  }
}

console.log(`🏪 ${shop.name} — بتحكي كـ ${who(phone)} (${phone})`);
console.log("أوامر: /as <رقم>  /owner  /report  /morning  /exit\n");
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
let closed = false;
rl.on("close", () => { closed = true; });
const prompt = () => { if (closed) return; rl.setPrompt(`${who(phone)} > `); rl.prompt(); };
prompt();
for await (const raw of rl) {
  const line = raw.trim();
  if (line === "/exit") break;
  if (!line) { prompt(); continue; }
  if (line === "/owner") { phone = shop.owner_phone; console.log("صرت: صاحب المحل"); }
  else if (line.startsWith("/as ")) { phone = normPhone(line.slice(4)); console.log(`صرت: ${who(phone)} (${phone})`); }
  else if (line === "/report") { await sendDailySummary(getShop(shop.id)); showOutbox(); }
  else if (line === "/morning") { await sendMorningBrief(getShop(shop.id)); showOutbox(); }
  else if (line === "/out") { showOutbox(); }
  else {
    const { reply } = await handleIncoming(getShop(shop.id), phone, line, { channel: "simulator" });
    console.log(`\n🤖 ${reply}`);
    showOutbox(); // رسايل طلعت لناس ثانيين خلال الرد
    console.log("");
  }
  prompt();
}
rl.close();
process.exit(0);
