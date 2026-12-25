// نقل منتجات التاجر A to Z (atoz.ps) مع صورهم للمخزون والمتجر.
//   npm run import-atoz                  بيسأل عن رقم وكلمة سر حساب المحل عندهم (ما بينحفظوا)
//   npm run import-atoz -- --shop 2      لمحل محدد
//   npm run import-atoz -- --from f.json المنتجات والأسعار من ملف جاهز، والوصف من الموقع بدون حساب
// سعر البيع = السعر اللي بيشوفه أي زائر عندهم، والتكلفة = سعر الجملة بحساب المحل.
// بينعاد بأي وقت: بيضيف الجديد وبيحدّث الأسعار، وما بيلمس اللي غيّره المحل بنفسه.
import { createHash } from "node:crypto";
import fs from "node:fs";
import { access, mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const SITE = process.env.ATOZ_SITE || "https://atoz.ps";
const SUPPLIER = "atoz";
const PAGE = 50;
const TRIES = 4;
const REQUEST_MS = 60_000;
const IMAGE_WIDTH = 640;

const PRICE = "price_range{minimum_price{final_price{value currency}}} small_image{url}";
const QUERY = `query($page:Int!){products(filter:{},pageSize:${PAGE},currentPage:$page){total_count items{uid sku name stock_status ${PRICE} short_description{html} categories{name url_path level position}
  ... on ConfigurableProduct{configurable_options{attribute_code label position} variants{attributes{code label} product{uid sku name stock_status ${PRICE}}}}}}}`;

const clean = (s) => s.replace(/\s+/g, " ").trim();

/** الموقع فهم الطلب ورفضه؛ الإعادة ما بتفيد */
export class Refused extends Error {}

async function retry(job) {
  for (let i = 1; ; i++) {
    try {
      return await job();
    } catch (e) {
      if (i === TRIES || e instanceof Refused) throw e;
      await sleep(1000 * 2 ** i);
    }
  }
}

async function ask(query, variables, token) {
  const response = await fetch(`${SITE}/api/graphql`, {
    method: "POST", signal: AbortSignal.timeout(REQUEST_MS),
    headers: { "content-type": "application/json", store: "ar", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ query, variables }),
  });
  const answer = await response.json().catch(() => null);
  if (answer?.errors?.length) throw new Refused(answer.errors.map((e) => e.message).join("; "));
  if (!response.ok || !answer?.data) throw new Error(`${SITE}: ${response.status}`);
  return answer.data;
}

export async function signIn(mobile, password) {
  const number = `972${mobile.replace(/\D/g, "").replace(/^(00)?972/, "").replace(/^0+/, "")}`;
  const { customLoginCustomer: made } = await retry(() => ask(
    "mutation($input:CustomerLoginInput!){customLoginCustomer(input:$input){customer_token}}",
    { input: { mobile_number: number, password, provider: "Mobile" } }));
  if (!made?.customer_token) throw new Refused("A to Z ما قبل الرقم وكلمة السر");
  return made.customer_token;
}

/** بينفّذ job على كل القائمة، كم واحد مع بعض، وبيحافظ على الترتيب */
async function each(list, atOnce, job) {
  const out = [];
  let next = 0;
  await Promise.all([...Array(atOnce)].map(async () => {
    while (next < list.length) {
      const i = next++;
      out[i] = await job(list[i]);
    }
  }));
  return out;
}

export async function checkWholesale(token) {
 const page = async auth => (await ask(QUERY, {page:1}, auth)).products.items;
 const [publicRows, privateRows] = await Promise.all([page(),page(token)]);
 if(!combine(publicRows,privateRows).some(row=>row.cost<row.sell)) throw Error("تعذر التحقق من أسعار الجملة");
}

async function readAll(token) {
  const page = (n) => retry(() => ask(QUERY, { page: n }, token)).then((d) => d.products);
  const first = await page(1);
  const rest = await each([...Array(Math.ceil(first.total_count / PAGE) - 1)].map((_, i) => i + 2), 3, page);
  const products = [first, ...rest].flatMap((p) => p.items);
  // نص قائمة كان بيشيل النص الثاني من المتجر
  if (products.length !== first.total_count || new Set(products.map(p=>p.uid)).size !== first.total_count) throw new Error(`وصل ${products.length} منتج من ${first.total_count}. ما تغيّر إشي، جرّب مرة ثانية.`);
  return products;
}

/** الرقم جوّا "MzIyMjQ=?store=ar" بيضل نفسه حتى لو تغيّر الاسم أو الكود */
const idOf = (p) => `${SUPPLIER}-${Buffer.from(p.uid.split("?")[0], "base64").toString().replace(/\D/g, "")}`;
const imageOf = (p) => p.small_image?.url?.split("?")[0] || null;
const priceOf = (p) => {
  const { value, currency } = p.price_range.minimum_price.final_price;
  if (currency !== "ILS") throw new Error(`${p.sku}: السعر بعملة ${currency}`);
  return Math.round(value * 100);
};

/** بالموقع مجموعة تصنيفات ثانية نصها إنجليزي؛ أول تصنيف رئيسي للمنتج هو من المجموعة الأساسية */
function categoryOf(p) {
  const list = p.categories ?? [];
  const top = list.find((c) => c.level === 2);
  const sub = top && list.find((c) => c.level === 3 && c.url_path.startsWith(`${top.url_path}/`));
  return [clean(top?.name ?? "متنوع"), clean(sub?.name ?? top?.name ?? "متنوع")];
}

const ENTITIES = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"' };
const plain = (html) => clean(html.replace(/<[^>]+>/g, " ").replace(/&(\w+);/g, (all, name) => ENTITIES[name] ?? " ")
  .replace(/&#(\d+);/g, (all, code) => String.fromCodePoint(Number(code))));
/** جوّا الوصف سطر أبيض مخفي فيه كلمات بحث: بناخده لحاله */
export function detailsOf(p) {
  const hidden = [];
  const visible = (p.short_description?.html ?? "").replace(/<span style="[^"]*color:\s*#fff(?:fff)?\b[^"]*">(.*?)<\/span>/gis, (_all, words) => {
    hidden.push(words);
    return " ";
  });
  return { description: plain(visible).slice(0, 1500), keywords: plain(hidden.join(" ")).slice(0, 1500) };
}

const itemsOf = (p) => (p.variants?.length ? p.variants.flatMap((v) => v.product ?? []) : [p]);

/** القائمة اللي بيشوفها أي زائر جنب قائمة حساب المحل */
export function combine(seen, mine) {
  const cost = new Map(mine.flatMap(itemsOf).map((p) => [p.sku, priceOf(p)]));
  const used = new Set();
  return seen.flatMap((p) => {
    const options = [...(p.configurable_options ?? [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    const [category, subcategory] = categoryOf(p);
    const card = { card: idOf(p), cardName: clean(p.name), cardImage: imageOf(p), category, subcategory, options: options.map((o) => clean(o.label)), ...detailsOf(p) };
    const variants = p.variants?.length
      ? p.variants.flatMap((v) => (v.product ? [{ item: v.product, attributes: v.attributes }] : []))
      : [{ item: p, attributes: [] }];
    return variants.flatMap(({ item, attributes }) => {
      const wholesale = cost.get(item.sku);
      const id = idOf(item);
      if (wholesale === undefined || used.has(id)) return [];
      used.add(id);
      const choice = options.map((o) => clean(attributes.find((a) => a.code === o.attribute_code)?.label ?? ""));
      return [{
        ...card, id, sku: item.sku, sell: priceOf(item), cost: wholesale, image: imageOf(item) ?? card.cardImage, choice,
        name: [card.cardName, ...choice.filter(Boolean)].join(" - "),
        available: item.stock_status === "IN_STOCK" && p.stock_status === "IN_STOCK",
      }];
    });
  });
}

const EXTENSIONS = { "image/webp": "webp", "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif" };
const exists = (file) => access(file).then(() => true, () => false);

/** بيحفظ الصورة مرة وحدة باسم من رابطها. null إذا الموقع ما عطاها. */
async function savePicture(source, folder) {
  const name = `${SUPPLIER}-${createHash("sha256").update(source).digest("hex").slice(0, 20)}`;
  for (const ext of Object.values(EXTENSIONS)) if (await exists(path.join(folder, `${name}.${ext}`))) return `/api/images/${name}.${ext}`;
  try {
    return await retry(async () => {
      const response = await fetch(`${SITE}/_next/image?${new URLSearchParams({ url: source, w: `${IMAGE_WIDTH}`, q: "75" })}`,
        { headers: { accept: "image/webp" }, signal: AbortSignal.timeout(REQUEST_MS) });
      const ext = EXTENSIONS[response.headers.get("content-type")?.split(";")[0] ?? ""];
      if (response.status === 404 || response.status === 400) throw new Refused("no picture");
      if (!response.ok || !ext) throw new Error(`picture: ${response.status}`);
      const file = path.join(folder, `${name}.${ext}`);
      // باسم ثاني لحد ما تكمل، مشان ما تضل صورة نصها ناقص
      await writeFile(`${file}.part`, Buffer.from(await response.arrayBuffer()));
      await rename(`${file}.part`, file);
      return `/api/images/${name}.${ext}`;
    });
  } catch {
    return null;
  }
}

async function readSite(folder) {
  const lines = createInterface({ input: process.stdin });
  const input = lines[Symbol.asyncIterator]();
  const answer = async (question) => {
    process.stdout.write(question);
    return String((await input.next()).value ?? "").trim();
  };
  const mobile = await answer("A to Z mobile number: ");
  const password = await answer("A to Z password (shown while typing): ");
  lines.close();
  if (!mobile || !password) throw new Error("لازم الرقم وكلمة السر");

  const token = await signIn(mobile, password);
  return downloadCatalog(folder, token);
}

export async function downloadCatalog(folder, token) {
  await mkdir(folder, {recursive:true});
  const seen = await readAll();
  const entries = combine(seen, await readAll(token));
  const total = seen.flatMap(itemsOf).length;
  if (entries.length < total * 0.95) throw new Error(`بس ${entries.length} من ${total} إلهم سعر جملة. ما تغيّر إشي.`);
  const cheaper = entries.filter((e) => e.cost < e.sell).length;
  if (!cheaper) throw new Error("هاد الحساب ما بيشوف أسعار جملة. ما تغيّر إشي.");
  console.log(`${new Set(entries.map((e) => e.card)).size} products, ${entries.length} with every colour, model and size. ${cheaper} have a wholesale price below the selling price.`);

  const sources = [...new Set(entries.flatMap((e) => [e.image, e.cardImage]).filter(Boolean))];
  let done = 0;
  const pictures = new Map(await each(sources, 8, async (s) => {
    const saved = await savePicture(s, folder);
    if (++done % 250 === 0 || done === sources.length) console.log(`Pictures: ${done} / ${sources.length}`);
    return [s, saved];
  }));
  const missing = [...pictures.values()].filter((p) => !p).length;
  if (missing) console.log(`Pictures missing: ${missing} (run it again to try them once more)`);
  const pictureOf = (s) => (s && pictures.get(s)) || null;
  return entries.map((e) => ({ ...e, image: pictureOf(e.image), cardImage: pictureOf(e.cardImage) }));
}

async function main() {
  const { values } = parseArgs({ options: { shop: { type: "string" }, from: { type: "string" } } });
  const { config } = await import("../src/config.js");
  const { listShops, getShop } = await import("../src/business/shops.js");
  const { saveSupplierCatalog } = await import("../src/business/supplier-catalog.js");
  const shops = listShops();
  const shop = values.shop ? getShop(Number(values.shop)) : shops.length === 1 ? shops[0] : null;
  if (!shop) throw new Error(`حدد المحل: --shop <رقم>. الموجود: ${shops.map((s) => `${s.id} (${s.name})`).join("، ") || "ولا محل"}`);
  await mkdir(config.imagesDir, { recursive: true });
  let entries;
  if (values.from) {
    entries = JSON.parse(fs.readFileSync(values.from, "utf8"));
    // الوصف وكلمات البحث معروضين للكل، فما بدهم حساب
    const details = new Map((await readAll()).map((p) => [idOf(p), detailsOf(p)]));
    entries = entries.map((e) => ({ ...e, ...details.get(e.card) }));
  } else entries = await readSite(config.imagesDir);
  if (!entries.length) throw new Error("القائمة فاضية");
  const count = saveSupplierCatalog(shop.id, { name: "A to Z", prefix: SUPPLIER }, entries);
  console.log(`DONE. New: ${count.added}, changed: ${count.changed}, no longer at A to Z: ${count.gone}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
