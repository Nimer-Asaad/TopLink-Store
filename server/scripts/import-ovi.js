// نقل منتجات ovimobile.net مع صورها وموديلاتها للمتجر.
// المتجر بيعمل هالشي لحاله كل ليلة إذا الحساب مربوط (server/src/ovi-sync.js). هاد الأمر لليدوي:
//   npm run import-ovi              بيسأل عن إيميل وكلمة سر حساب الجملة عندهم (ما بينحفظوا)
//   npm run import-ovi -- --shop 2  لمحل محدد
// سعر البيع = السعر اللي بيشوفه أي زائر، والتكلفة = السعر بحساب الجملة. قراءة بس من موقعهم.
// بينعاد بأي وقت: بيضيف الجديد وبيحدّث الأسعار والتوفر، وما بيلمس اللي غيّره المحل بنفسه.
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { describe } from "./ovi-products.js";

const SITE = process.env.OVI_SITE || "https://ovimobile.net";
const PREFIX = "ovi";
const PAUSE = Number(process.env.OVI_PAUSE ?? 300); // موقع شغال لناس ثانيين، فصفحة صفحة
const TRIES = 3;
const MAX_IMAGES = 10;
const IMAGE = /^https:\/\/res\.cloudinary\.com\/[\w-]+\/image\/upload\//;

const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
export const number = (sku) => Number(/^OVI0*(\d{1,6})$/.exec(sku)?.[1] ?? 0);

/** البيانات بتيجي جوّا الصفحة بقطع نص */
const payload = (html) => [...html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)].map((m) => JSON.parse(m[1])).join("");

/** بيقرأ كائن JSON كامل من مكانه بالنص */
function objectAt(text, start) {
  let depth = 0, quoted = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === "\\") i++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return JSON.parse(text.slice(start, i + 1));
  }
  throw new Error("صفحة ناقصة");
}

/** صفحة المنتج -> {sku, title, price, wholesale, stock, models, images, ...} */
export function readProduct(html, sku) {
  const text = payload(html);
  for (const m of text.matchAll(/\{"productId":/g)) {
    const p = objectAt(text, m.index);
    if (p.sku !== sku || !Number.isSafeInteger(p.priceCents)) continue;
    const gallery = text.indexOf('{"images":[');
    const images = gallery < 0 ? [] : objectAt(text, gallery).images;
    return {
      sku, title: clean(p.title), description: typeof p.description === "string" && !p.description.startsWith("$") ? clean(p.description) : "",
      category: clean(p.categoryName), price: p.priceCents, wholesale: !!(p.isWholesale || p.isSuperWholesale), stock: p.totalStock > 0,
      models: p.inventoryTrackingMode === "DEVICE_MODEL_COLOR" ? p.deviceColorVariants.map((v) => ({
        id: v.id, stock: v.stock > 0, brand: clean(v.brand?.name), model: clean(v.model?.name), color: clean(v.color?.name) })) : [],
      images: [...new Set(images.filter((i) => i.mediaType === "IMAGE" && IMAGE.test(i.url)).map((i) => i.url))].slice(0, MAX_IMAGES),
    };
  }
  throw new Error(`${sku}: ما قدرنا نقرأ الصفحة`);
}

export function readList(html) {
  const text = payload(html);
  return [...new Set([...text.matchAll(/"sku":"(OVI\d+)"/g)].map((m) => m[1]))];
}

const BRANDS = { Apple: "آيفون", Samsung: "سامسونج", Xiaomi: "شاومي", Tecno: "تكنو", HONOR: "هونر", iPad: "تابلت" };
const COLORS = { كزاز: "لامع", مط: "مط", شفاف: "شفاف", ابيض: "أبيض", مشكل: "ألوان متنوعة" };
const modelName = (v) => v.model.replace(/^UCB to micro$/, "USB to micro").replace(/^Xs MAX$/, "iPhone Xs Max");
/** آيفون X أقدم من 11، مع إنه الحرف بييجي بعد الرقم */
const age = (model) => model.replace(/\bX(?=[sR]?\b)/, "10");
const newestFirst = (a, b) => age(b).localeCompare(age(a), "en", { numeric: true, sensitivity: "base" });

/** خيارات الكرت: الخيار اللي إله قيمة وحدة ما بينعرض */
function choices(models) {
  const real = models.filter((v) => v.brand !== "ALL");
  if (!real.length) return { options: [], rows: [] };
  const all = [
    ["نوع الجوال", (v) => BRANDS[v.brand] ?? v.brand],
    [real.every((v) => v.brand === "MEIDOU") ? "نوع الكيبل" : "الموديل", modelName],
    ["النوع", (v) => COLORS[v.color] ?? v.color],
  ].filter(([, of]) => new Set(real.map(of)).size > 1);
  const order = [...Object.values(BRANDS)];
  const rank = (v) => { const i = order.indexOf(BRANDS[v.brand] ?? v.brand); return i < 0 ? order.length : i; };
  const rows = [...real].sort((a, b) => rank(a) - rank(b) || newestFirst(modelName(a), modelName(b)) || a.color.localeCompare(b.color));
  return { options: all.map(([label]) => label), rows: rows.map((v) => ({ ...v, choice: all.map(([, of]) => of(v)) })) };
}

/** رقم ثابت للموديل، مشان الكرت ورابطه والسلة ما يتغيروا بين نقل ونقل */
const itemId = (n, id) => `${PREFIX}-${n}${String(parseInt(createHash("sha256").update(id).digest("hex").slice(0, 10), 16) % 1e8).padStart(8, "0")}`;

/** seen = اللي بيشوفه أي زائر، mine = نفس القائمة بحساب الجملة */
export function combine(seen, mine, aboutOf = describe) {
  const cost = new Map(mine.map((p) => [p.sku, p]));
  const used = new Set();
  return seen.flatMap((p) => {
    const n = number(p.sku), own = cost.get(p.sku);
    const about = aboutOf(n);
    if (!about || !own?.wholesale || !(p.price > 0) || !(own.price > 0)) return [];
    const images = about.only ? p.images.filter((url) => about.only.some((name) => url.includes(name))) : p.images;
    if (about.only && !images.length) return [];
    const card = {
      card: `${PREFIX}-${n}`, cardName: about.name, category: about.category, subcategory: about.subcategory, how: about.how,
      description: about.description, keywords: clean(`${p.title} ${p.sku} Ovi`), sell: p.price, cost: own.price, images,
    };
    const { options, rows } = choices(p.models);
    const items = rows.length
      ? rows.map((v) => ({ ...card, id: itemId(n, v.id), sku: p.sku, options, choice: v.choice, name: [card.cardName, ...v.choice].join(" - "), available: v.stock }))
      : [{ ...card, id: card.card, sku: p.sku, options: [], choice: [], name: card.cardName, available: p.stock }];
    for (const i of items) {
      if (used.has(i.id)) throw new Error(`رقم مكرر: ${i.id}`);
      used.add(i.id);
    }
    return items;
  });
}

async function page(url, cookie, options = {}) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(SITE + url, { redirect: "manual", signal: AbortSignal.timeout(30_000), ...options, headers: { ...(cookie ? { cookie } : {}), ...options.headers } });
      if (res.status >= 500) throw new Error(`${url}: ${res.status}`);
      return res;
    } catch (e) {
      if (i === TRIES || options.method === "POST") throw e;
      await sleep(1000 * 2 ** i);
    }
  }
}
const htmlOf = async (url, cookie) => {
  const res = await page(url, cookie);
  if (res.status !== 200) throw new Error(`${url}: ${res.status}`);
  return res.text();
};

const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** نفس نموذج الدخول بموقعهم */
export async function signIn(email, password) {
  const first = await page("/login");
  const cookies = new Map();
  const keep = (res) => res.headers.getSetCookie().forEach((c) => {
    const [pair] = c.split(";"), at = pair.indexOf("=");
    if (at > 0) cookies.set(pair.slice(0, at), pair.slice(at + 1));
  });
  const jar = () => [...cookies].map(([k, v]) => `${k}=${v}`).join("; ");
  keep(first);
  const form = /<form[^>]*>(?:(?!<\/form>).)*name="password"(?:(?!<\/form>).)*<\/form>/s.exec(await first.text())?.[0];
  if (!form) throw new Error("صفحة الدخول عندهم تغيّرت");
  const body = new FormData();
  for (const [input] of form.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) {
    body.append(unescape(/name="([^"]*)"/.exec(input)?.[1] ?? ""), unescape(/value="([^"]*)"/.exec(input)?.[1] ?? ""));
  }
  body.append("email", email);
  body.append("password", password);
  const res = await page("/login", jar(), { method: "POST", body, headers: { origin: SITE } });
  keep(res);
  if (!(res.status >= 300 && res.status < 400)) throw Object.assign(new Error("Ovi ما قبل الإيميل وكلمة السر"), { refused: true });
  return jar();
}

export const firstPage = async () => readList(await htmlOf("/products?page=1"));

export async function readAll(cookie, skus) {
  let list = skus;
  if (!list) {
    list = [];
    for (let n = 1; n <= 100; n++) {
      const fresh = readList(await htmlOf(`/products?page=${n}`)).filter((s) => !list.includes(s));
      if (!fresh.length) break;
      list.push(...fresh);
      await sleep(PAUSE);
    }
  }
  const out = [];
  for (const sku of list) {
    out.push(readProduct(await htmlOf(`/products/${sku}`, cookie), sku));
    if (out.length % 30 === 0) console.log(`  ${out.length} / ${list.length}`);
    await sleep(PAUSE);
  }
  return out;
}

async function savePicture(url, folder) {
  const name = `${PREFIX}-${createHash("sha256").update(url).digest("hex").slice(0, 20)}.webp`;
  const file = path.join(folder, name);
  if (await fs.access(file).then(() => true, () => false)) return `/api/images/${name}`;
  try {
    const res = await fetch(url.replace("/upload/", "/upload/w_900,h_900,c_limit,q_auto,f_webp/"), { signal: AbortSignal.timeout(60_000) });
    if (!res.ok || !res.headers.get("content-type")?.startsWith("image/webp")) return null;
    await fs.writeFile(`${file}.part`, Buffer.from(await res.arrayBuffer()));
    await fs.rename(`${file}.part`, file);
    return `/api/images/${name}`;
  } catch {
    return null;
  }
}

/** الكروت اللي صورها محفوظة عنا */
export async function known(galleryDir) {
  const text = await fs.readFile(path.join(galleryDir, "ovi.json"), "utf8").catch((e) => {
    if (e.code === "ENOENT") return "{}";
    throw e;
  });
  return JSON.parse(text);
}

/**
 * بيحفظ الصور والشرح والمنتجات. صور وشرح كل كرت بملف ovi.json جنب ملفات A to Z.
 * keep = الكروت الموجودة: بتضل بصورها، لأنه صورة جديدة عندهم ممكن يكون عليها ماركة وما حدا شافها.
 */
export async function save(shopId, entries, { imagesDir, galleryDir, saveSupplierCatalog, keep = {} }) {
  await fs.mkdir(imagesDir, { recursive: true });
  await fs.mkdir(galleryDir, { recursive: true });
  const pictures = new Map(), details = { ...keep };
  const seen = new Set();
  for (const e of entries) {
    if (seen.has(e.card)) continue;
    seen.add(e.card);
    const tabs = e.how.length ? [{ title: "كيف تستعمله", lines: e.how }] : [];
    if (keep[e.card]?.images.length) {
      details[e.card] = { images: keep[e.card].images, tabs };
      continue;
    }
    const saved = await Promise.all(e.images.map((url) => savePicture(url, imagesDir)));
    e.images.forEach((url, i) => pictures.set(url, saved[i]));
    details[e.card] = { images: e.images.map((u) => pictures.get(u)).filter(Boolean), tabs };
  }
  const missing = [...pictures.values()].filter((p) => !p).length;
  const file = path.join(galleryDir, "ovi.json");
  await fs.writeFile(`${file}.part`, JSON.stringify(details));
  await fs.rename(`${file}.part`, file);
  const count = saveSupplierCatalog(shopId, { name: "Ovi Mobile", prefix: PREFIX }, entries.map(({ images: _i, how: _h, ...e }) => {
    const image = details[e.card].images[0] ?? null;
    return { ...e, image, cardImage: image };
  }));
  return { ...count, pictures: pictures.size, missing };
}

/** كلمة السر ما بتظهر وهي بتنكتب: readline بيكتب على مخرج منّا، وبنسكّره وقتها */
export async function ask(input = process.stdin, screen = process.stdout) {
  let hidden = false;
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!hidden) screen.write(chunk);
      done();
    },
  });
  const lines = createInterface({ input, output, terminal: input.isTTY });
  try {
    const email = clean(await lines.question("Ovi email: "));
    screen.write("Ovi password (hidden while typing): ");
    hidden = true;
    const password = await lines.question("");
    screen.write("\n");
    if (!email || !password) throw new Error("لازم الإيميل وكلمة السر");
    return [email, password];
  } finally {
    lines.close();
  }
}

async function main() {
  const { values } = parseArgs({ options: { shop: { type: "string" } } });
  const { listShops, getShop } = await import("../src/business/shops.js");
  const { updateOvi } = await import("../src/ovi-sync.js");
  const shops = listShops();
  const shop = values.shop ? getShop(Number(values.shop)) : shops.length === 1 ? shops[0] : null;
  if (!shop) throw new Error(`حدد المحل: --shop <رقم>. الموجود: ${shops.map((s) => `${s.id} (${s.name})`).join("، ") || "ولا محل"}`);
  const cookie = await signIn(...await ask());
  console.log("Signed in. Reading prices, this takes a few minutes...");
  const done = await updateOvi(shop.id, cookie).catch((e) => {
    throw new Error(e.message === "incomplete" ? "القراءة ناقصة. ما تغيّر إشي." : e.message || "هاد الحساب ما بيشوف أسعار جملة. ما تغيّر إشي.");
  });
  console.log(`DONE. New: ${done.added}, changed: ${done.changed}, no longer at Ovi: ${done.gone}, pictures missing: ${done.missing}, waiting for your look: ${done.found}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
