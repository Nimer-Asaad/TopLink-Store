// حساب Cloudflare Workers AI اللي بيولّد صور العرض. المفتاح بملف خاص جنب مجلد الصور، زي حسابات الموردين، وما بيطلع للواجهة.
import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";
import { db, one, run } from "./db.js";

const API = "https://api.cloudflare.com/client/v4/accounts/";
export const MODEL = "@cf/black-forest-labs/flux-2-klein-4b";
// الحصة المجانية 10,000 نيورون باليوم (بتوقيت UTC)، والصورة مع صورتها المرجعية أقل من 126
export const DAILY = 79;
db.exec("CREATE TABLE IF NOT EXISTS gallery_usage(day TEXT PRIMARY KEY, attempts INTEGER DEFAULT 0)");

const file = (shop) => path.join(path.dirname(config.imagesDir), `.workers-ai-${Number(shop)}`);
const problems = new Map();
export const linked = (shop) => fs.existsSync(file(shop));
export const account = (shop) => (linked(shop) ? JSON.parse(fs.readFileSync(file(shop), "utf8")) : null);
export const problem = (shop, text) => (text ? problems.set(shop, text) : problems.delete(shop));

export const useOne = () =>
  run("INSERT INTO gallery_usage VALUES(date('now'),1) ON CONFLICT(day) DO UPDATE SET attempts=attempts+1 WHERE attempts<?", DAILY).changes > 0;

export const galleryStatus = (shop) => ({
  linked: linked(shop),
  problem: problems.get(shop) ?? "",
  used: one("SELECT attempts FROM gallery_usage WHERE day=date('now')")?.attempts ?? 0,
  daily: DAILY,
});

/** بيتأكد من المفتاح عند Cloudflare بدون ما يصرف من الحصة، وبعدها بيحفظه */
export async function connectGallery(shop, body, get = fetch) {
  const id = String(body.account ?? "").trim().toLowerCase(), token = String(body.token ?? "").trim();
  if (!/^[a-f0-9]{32}$/.test(id)) throw Error("رقم الحساب (Account ID) لازم يكون 32 حرف ورقم");
  if (!/^[\w-]{20,200}$/.test(token)) throw Error("المفتاح مش كامل، انسخه مرة ثانية");
  let res;
  try {
    res = await get(`${API}${id}/ai/models/search?per_page=1`, { headers: { Authorization: "Bearer " + token }, redirect: "error", signal: AbortSignal.timeout(20_000) });
  } catch {
    throw Error("ما قدرنا نوصل لـ Cloudflare، جرّب بعد شوي");
  }
  if ([400, 401, 403, 404].includes(res.status)) throw Error("Cloudflare رفض المفتاح. تأكد من رقم الحساب وإن المفتاح من نوع Workers AI");
  if (!res.ok) throw Error("Cloudflare مش جاهز هسا، جرّب بعد شوي");
  const to = file(shop), temp = to + ".new";
  fs.writeFileSync(temp, JSON.stringify({ account: id, token }), { mode: 0o600 });
  fs.renameSync(temp, to);
  problem(shop);
}
export function disconnectGallery(shop) {
  fs.rmSync(file(shop), { force: true });
  problem(shop);
}
export const runUrl = (id) => `${API}${id}/ai/run/${MODEL}`;
