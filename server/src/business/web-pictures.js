// صور من النت: بحث، وتنزيل الصورة بأمان (https بس، وعناوين عامة بس، وبحجم محدود).
import dns from "node:dns";
import https from "node:https";
import net from "node:net";
import { config } from "../config.js";

const closed = new net.BlockList();
for (const [ip, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]]) closed.addSubnet(ip, bits, "ipv4");
/** عنوان على النت العام. IPv6 بس 2000::/3 بدون اللي بيلفّوا IPv4 جوّاهم */
export const isPublic = (ip) => (net.isIPv4(ip) ? !closed.check(ip) : net.isIPv6(ip) && /^[23]/.test(ip) && !/^(2002|2001:0{0,4}:)/i.test(ip));
// الفحص وقت الاتصال نفسه، فاسم الموقع ما بيقدر يغيّر عنوانه بعد الفحص
const lookup = (host, options, done) => dns.lookup(host, { ...options, all: true }, (e, list) => {
  if (e) return done(e);
  const good = list.filter((a) => isPublic(a.address));
  if (!good.length) return done(new Error("عنوان مش عام"));
  options.all ? done(null, good) : done(null, good[0].address, good[0].family);
});

const MAX = 4_000_000;
/** @returns {Promise<Buffer>} */
export function getImage(url, left = 3) {
  return new Promise((resolve, reject) => {
    const to = new URL(url);
    if (to.protocol !== "https:" || to.username || (to.port && to.port !== "443") || (net.isIP(to.hostname.replace(/[[\]]/g, "")) && !isPublic(to.hostname.replace(/[[\]]/g, "")))) return reject(new Error("رابط مش مسموح"));
    const req = https.get(to, { lookup, signal: AbortSignal.timeout(10_000), headers: { "User-Agent": "Mozilla/5.0 (compatible; shop-pictures)", Accept: "image/webp,image/png,image/jpeg,image/*;q=0.8" } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && left) { res.resume(); return resolve(getImage(new URL(res.headers.location, to).href, left - 1)); }
      if (res.statusCode !== 200 || !/^image\/(jpeg|png|webp|avif)/.test(res.headers["content-type"] ?? "")) { res.destroy(); return reject(new Error("مش صورة")); }
      const chunks = [];
      let size = 0;
      res.on("data", (c) => { size += c.length; if (size > MAX) res.destroy(new Error("صورة كبيرة")); else chunks.push(c); });
      res.on("end", () => resolve(Buffer.concat(chunks)));
      res.on("error", reject);
    });
    req.on("error", reject);
  });
}

const ENGLISH = [[/قاعد[هة] شحن/g, "charging port board"], [/شاش[هة]/g, "lcd screen"], [/بطاري[هة]/g, "replacement battery"], [/[اآ]يفون/g, "iphone"], [/سامسونج/g, "samsung galaxy"], [/شا?ومي/g, "xiaomi"], [/ريدمي/g, "redmi"], [/تكنو/g, "tecno"], [/انفينكس/g, "infinix"], [/هونر/g, "honor"], [/هواوي/g, "huawei"], [/[اأ]وبو/g, "oppo"], [/ريلمي/g, "realme"],
  [/برو/g, "pro"], [/ماكس/g, "max"], [/بلس/g, "plus"], [/سماع[هة]/g, "earphones"], [/شاحن سيار[هة]/g, "car charger"], [/شاحن/g, "charger"], [/كيبل|كابل|كبل/g, "cable"], [/كفر|جفر/g, "case"], [/بوربانك|بور بانك|باور بانك/g, "power bank"], [/سبيكر/g, "speaker"], [/ماوس/g, "mouse"], [/كيبورد/g, "keyboard"], [/بلوتوث/g, "bluetooth"]];
/** الاسم بالإنجليزي إذا بنعرف كل كلماته، غير هيك null */
export function english(name) {
  const text = ENGLISH.reduce((s, [r, w]) => s.replace(r, ` ${w} `), name).replace(/\s+/g, " ").trim();
  return /[\u0600-\u06ff]/.test(text) ? null : text;
}

async function search(query) {
  const res = await fetch("https://api.tavily.com/search", {
    method: "POST", signal: AbortSignal.timeout(20_000), headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.searchKey}` },
    body: JSON.stringify({ query, search_depth: "basic", max_results: 5, include_images: true }),
  });
  if (!res.ok) throw Object.assign(new Error(`البحث ما ردّ (${res.status})`), { over: { 429: "day", 432: "month", 433: "month" }[res.status] });
  const data = await res.json(), found = new Map();
  const add = (image, title, page) => {
    const url = typeof image === "string" ? image : image?.url;
    if (typeof url !== "string" || !url.startsWith("https://") || /\.svg(\?|$)|logo|icon|sprite|banner/i.test(url) || found.has(url)) return;
    found.set(url, { url, title, from: page && URL.canParse(page) ? new URL(page).hostname.replace(/^www\./, "") : "من النت" });
  };
  // الصور الرئيسية أدق بكثير من اللي جوّا الصفحات. وصف الصورة بيكرر كلمات البحث حتى لو الصورة غلط، فما بنوخذه
  for (const i of data.images ?? []) add(i, "", null);
  const main = found.size;
  for (const r of data.results ?? []) for (const i of (r.images ?? []).slice(0, 2)) add(i, String(r.title ?? ""), r.url);
  return { main, found: [...found.values()] };
}
/** [{url, title, from}]. الإنجليزي أول لأنه نتايجه أكثر، وإذا ما طلع صور بنجرب الاسم زي ما هو. count بتنادى قبل كل بحث */
export async function webPictures(name, count) {
  if (!config.searchKey) return [];
  const all = new Map();
  for (const query of new Set([english(name), name].filter(Boolean))) {
    count();
    const { main, found } = await search(query);
    for (const f of found) if (!all.has(f.url)) all.set(f.url, f);
    if (main >= 2) break;
  }
  return [...all.values()];
}
