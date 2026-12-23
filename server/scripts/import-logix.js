// قراءة منتجات logix-mobile.com وحفظ صورها. قراءة بس من موقعهم، وبهدوء لأنه بيوقف إذا انقرأ بسرعة.
// سعر البيع = السعر اللي بيشوفه أي زائر، والتكلفة = السعر بحساب الجملة. التشغيل من server/src/logix-sync.js.
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { CROPPED, tidy } from "./logix-products.js";

const SITE = "https://logix-mobile.com";
export const PREFIX = "logix";
const PAUSE = Number(process.env.LOGIX_PAUSE ?? 2000);
const TRIES = 3, MAX_PAGES = 100, MAX_IMAGES = 10;
const IMAGE = /^\/uploads\/products\/[\w.-]+\.(webp|jpe?g|png)$/;
const TYPES = { "image/webp": "webp", "image/jpeg": "jpg", "image/png": "png" };
const cropsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "logix-pictures");

const clean = (s) => String(s ?? "").replace(/[\u200e\u200f]/g, "").replace(/\s+/g, " ").trim();
const ENTITIES = { quot: '"', apos: "'", lt: "<", gt: ">", amp: "&", nbsp: " " };
const unescape = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (whole, hex, dec, name) =>
  hex || dec ? String.fromCodePoint(parseInt(hex || dec, hex ? 16 : 10)) : ENTITIES[name] ?? whole);
const text = (html) => clean(unescape(html.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]*>/g, "")));
/** "1,450.00" أو 1450 -> أغورة */
const agorot = (v) => Math.round(Number(String(v ?? "").replace(/,/g, "")) * 100) || 0;
const picture = (url) => { const p = String(url ?? "").split("?")[0]; return IMAGE.test(p) ? p : null; };

async function request(url, options = {}, pause = PAUSE) {
  await sleep(pause);
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(SITE + url, { redirect: "manual", signal: AbortSignal.timeout(40_000), ...options });
      if (res.status >= 500 || res.status === 429) throw new Error(`${url}: ${res.status}`);
      return res;
    } catch (e) {
      if (i === TRIES || options.method === "POST") throw e;
      await sleep(PAUSE * 10 * i);
    }
  }
}

/** كروت صفحة من القائمة -> [{id, slug, name, variants: [{id, name, price, wholesale, stock, image}]}] */
export function readCards(html) {
  return html.split('<article class="product-card"').slice(1).map((card) => {
    const data = /data-product='([^']*)'/.exec(card)?.[1], slug = /slug=([^"&]+)/.exec(card)?.[1];
    if (!data || !slug) throw new Error("كرت ناقص");
    const p = JSON.parse(unescape(data));
    if (!Number.isSafeInteger(Number(p.id)) || !Array.isArray(p.variants)) throw new Error("كرت ناقص");
    return {
      id: Number(p.id), slug: unescape(slug), name: clean(p.name),
      variants: p.variants.map((v) => ({
        id: Number(v.id), name: clean(v.variant_name), price: agorot(v.price), wholesale: v.is_wholesale === true || v.is_wholesale === 1,
        stock: Number(v.stock_quantity) > 0, image: picture(v.image_url),
      })),
    };
  });
}

async function listPage(n, cookie) {
  const res = await request(`/shop.php?partial=1&page=${n}`, { headers: { "x-requested-with": "XMLHttpRequest", ...(cookie ? { cookie } : {}) } });
  if (res.status !== 200) throw new Error(`القائمة ${n}: ${res.status}`);
  const page = await res.json();
  if (page.ok === false || typeof page.html !== "string") throw new Error(`القائمة ${n}: رد غير مفهوم`);
  return readCards(page.html);
}

/** بيشوف الحساب أسعار الجملة؟ مش كل منتج إله سعر جملة، فبنشوف أول أربع صفحات */
export async function seesWholesale(cookie) {
  for (let n = 1; n <= 4; n++) {
    if (hasWholesale(await listPage(n, cookie))) return true;
  }
  return false;
}
export const hasWholesale = (products) => products.some((p) => p.variants.some((v) => v.wholesale));

/** كل المنتجات. القائمة بتخلص لما تيجي صفحة بدون كروت جديدة. */
export async function readAll(cookie) {
  const out = new Map();
  for (let n = 1; n <= MAX_PAGES; n++) {
    const fresh = (await listPage(n, cookie)).filter((p) => !out.has(p.id));
    if (!fresh.length) break;
    for (const p of fresh) out.set(p.id, p);
  }
  return [...out.values()];
}

/** صفحة المنتج: كل صوره وشرحه وتصنيفه */
export async function readDetails(slug) {
  const res = await request(`/product.php?slug=${encodeURIComponent(slug)}`);
  if (res.status === 404) return { images: [], description: "", category: "" }; // انشال وإحنا بنقرأ
  if (res.status !== 200) throw new Error(`${slug}: ${res.status}`);
  const html = await res.text();
  if (!html.includes('class="product-detail"')) throw new Error(`${slug}: صفحة ناقصة`);
  return {
    images: [...new Set([...html.matchAll(/class="gallery-thumb[^"]*"\s+data-image="([^"]+)"/g)].map((m) => picture(unescape(m[1]))).filter(Boolean))],
    description: tidy(text(/<p class="product-description">([\s\S]*?)<\/p>/.exec(html)?.[1] ?? "")),
    category: /class="breadcrumbs"[\s\S]*?shop\.php\?category=([\w-]+)/.exec(html)?.[1] ?? "",
  };
}

const COLORS = { اسود: "أسود", ابيض: "أبيض", ازرق: "أزرق", احمر: "أحمر", اخضر: "أخضر", اخصر: "أخضر", اصفر: "أصفر", زهري: "زهري", burgunde: "خمري" };
const choiceName = (s) => /^\d+(\.\d+)?m$/i.test(s) ? `${parseFloat(s)} م` : s.replace(/[^\s]+/g, (w) => COLORS[w.toLowerCase()] ?? w);
const optionLabel = (names) => names.every((n) => / م$/.test(n)) ? "الطول" : names.every((n) => /\d/.test(n)) ? "المقاس" : "اللون";

/** رقم ثابت للموديل من أرقامهم، وأرقام بس لأنه البوت والروابط بيعتمدوا عليه */
export const itemId = (product, variant) => `${PREFIX}-${product}${String(variant).padStart(6, "0")}`;

/** seen = اللي بيشوفه أي زائر، mine = نفس القائمة بحساب الجملة. المنتج اللي ما إله سعر جملة تكلفته سعره العادي. */
export function combine(seen, mine, aboutOf) {
  const cost = new Map(mine.flatMap((p) => p.variants.map((v) => [v.id, v.price])));
  return seen.flatMap((p) => {
    const about = aboutOf(p.id);
    if (!about) return [];
    const rows = p.variants.filter((v) => v.price > 0 && cost.get(v.id) > 0);
    const names = rows.map((v) => choiceName(v.name) || "عادي");
    const label = optionLabel(names);
    return rows.map((v, i) => {
      const name = names.indexOf(names[i]) === i ? names[i] : `${names[i]} (${i + 1})`;
      const choice = rows.length > 1 ? [name] : [];
      return {
        id: itemId(p.id, v.id), card: `${PREFIX}-${p.id}`, cardName: about.name, name: [about.name, ...choice].join(" - "),
        sku: `LX${p.id}`, category: about.category, subcategory: about.subcategory, how: about.how, description: about.description,
        keywords: clean(p.name), sell: v.price, cost: cost.get(v.id), available: v.stock, options: choice.length ? [label] : [], choice, picture: v.image,
      };
    });
  });
}

/** نفس نموذج الدخول بموقعهم، برقم الجوال */
export async function signIn(phone, password) {
  const cookies = new Map();
  const keep = (res) => res.headers.getSetCookie().forEach((c) => {
    const [pair] = c.split(";"), at = pair.indexOf("=");
    if (at > 0) cookies.set(pair.slice(0, at), pair.slice(at + 1));
  });
  const headers = () => ({ cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join("; ") });
  const first = await request("/login.php");
  keep(first);
  const csrf = /name="csrf"[^>]*value="([^"]*)"/.exec(await first.text())?.[1];
  if (!csrf) throw new Error("صفحة الدخول عندهم تغيّرت");
  const res = await request("/login.php", {
    method: "POST", body: new URLSearchParams({ csrf: unescape(csrf), phone, password }), headers: { ...headers(), origin: SITE, referer: SITE + "/login.php" },
  });
  keep(res);
  const to = res.headers.get("location") ?? "";
  if (!(res.status >= 300 && res.status < 400) || /login\.php/.test(to)) {
    // مش كل موقع بيحوّل بعد الدخول: إذا صفحة الدخول ما عادت تطلب كلمة سر، فإحنا جوّا
    const again = await request("/login.php", { headers: headers() });
    keep(again);
    if (again.status === 200 && /name="password"/.test(await again.text())) throw Object.assign(new Error("Logix ما قبل الرقم وكلمة السر"), { refused: true });
  }
  return headers().cookie;
}

async function keepPicture(bytes, type, folder) {
  const name = `${PREFIX}-${createHash("sha256").update(bytes).digest("hex").slice(0, 20)}.${type}`;
  const file = path.join(folder, name);
  if (!(await fs.access(file).then(() => true, () => false))) {
    await fs.writeFile(`${file}.part`, bytes);
    await fs.rename(`${file}.part`, file);
  }
  return `/api/images/${name}`;
}
async function download(url, folder) {
  try {
    const res = await request(url, {}, PAUSE / 2);
    const type = TYPES[res.headers.get("content-type")?.split(";")[0]];
    return res.status === 200 && type ? await keepPicture(Buffer.from(await res.arrayBuffer()), type, folder) : null;
  } catch {
    return null;
  }
}

/** ملف logix.json: لكل كرت صوره وشرح الاستعمال، وfrom = من أي رابط إجت كل صورة */
export const known = async (galleryDir) => JSON.parse(await fs.readFile(path.join(galleryDir, "logix.json"), "utf8").catch((e) => {
  if (e.code === "ENOENT") return "{}";
  throw e;
}));

/**
 * بيحفظ الصور والشرح والمنتجات. picturesOf(id) = روابط صور منتج جديد، والكرت اللي صوره عنا بيضل بصوره.
 * نفس الصورة مرفوعة عندهم أكثر من مرة، فالاسم من محتواها وما بتتكرر.
 */
export async function save(shopId, entries, { imagesDir, galleryDir, saveSupplierCatalog, keep, picturesOf }) {
  await fs.mkdir(imagesDir, { recursive: true });
  await fs.mkdir(galleryDir, { recursive: true });
  const details = { ...keep };
  let pictures = 0, missing = 0;
  for (const card of new Set(entries.map((e) => e.card))) {
    const id = Number(card.slice(PREFIX.length + 1));
    const { how } = entries.find((e) => e.card === card);
    let { images = [], from = {} } = keep[card] ?? {};
    if (!images.length && CROPPED.has(id)) {
      images = [await keepPicture(await fs.readFile(path.join(cropsDir, `${id}.webp`)), "webp", imagesDir)];
    } else if (!images.length) {
      from = {};
      for (const url of (picturesOf(id) ?? []).slice(0, MAX_IMAGES)) {
        pictures++;
        const saved = await download(url, imagesDir);
        if (saved) from[url] = saved;
        else missing++;
      }
      images = [...new Set(Object.values(from))];
    }
    details[card] = { images, from, tabs: how.length ? [{ title: "كيف تستعمله", lines: how }] : [] };
  }
  const file = path.join(galleryDir, "logix.json");
  await fs.writeFile(`${file}.part`, JSON.stringify(details));
  await fs.rename(`${file}.part`, file);
  const count = saveSupplierCatalog(shopId, { name: "Logix", prefix: PREFIX }, entries.map(({ how: _h, picture: own, ...e }) => {
    const { images, from } = details[e.card];
    return { ...e, image: from[own] ?? images[0] ?? null, cardImage: images[0] ?? null };
  }));
  return { ...count, pictures, missing };
}
