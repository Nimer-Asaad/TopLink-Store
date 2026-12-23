import { createHash } from "node:crypto";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { detailsOf } from "./import-atoz.js";

const [source, manifest, out] = process.argv.slice(2);
const files = new Map(
  readFileSync(manifest, "utf8")
    .split(/\r?\n/)
    .filter((f) => /^atoz-[a-f0-9]{20}\.(webp|jpg|png|avif|gif)$/.test(f))
    .map((f) => [f.split(".")[0], f]),
);
const text = (html) => detailsOf({ short_description: { html } }).description;
function sections(html) {
  const clean = html
    .replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<ul[^>]*role="tablist"[^>]*>[\s\S]*?<\/ul>/gi, "");
  const parts = clean.split(/<div[^>]*data-tab-name="([^"]*)"[^>]*>/i);
  const result = [];
  for (let i = 0; i < parts.length; i += 2) {
    const lines = parts[i]
      .split(/<\/?(?:li|p|br|tr|div|h[1-6])\b[^>]*>/i)
      .map(text)
      .filter(Boolean);
    if (!lines.length) continue;
    const title = text(parts[i - 1] || "المواصفات");
    result.push({
      title: /^(نظرة عامة|Overview)$/i.test(title) ? "المواصفات" : title === "Others" ? "تفاصيل إضافية" : title,
      lines,
    });
  }
  return result;
}
const groups = new Map();
let count = 0,
  missing = 0,
  pictures = 0,
  reviews = 0,
  empty = 0;
for (const p of JSON.parse(readFileSync(source, "utf8"))) {
  const id = Buffer.from(p.uid.split("?")[0], "base64").toString();
  if (!/^\d+$/.test(id)) throw Error("Invalid product id");
  const bucket = Number(id) % 50;
  if (!groups.has(bucket)) groups.set(bucket, {});
  const group = groups.get(bucket);
  const key = "atoz-" + id;
  if (group[key]) throw Error("Repeated " + key);
  const images = [
    ...new Set(
      p.media_gallery
        .filter((m) => !m.disabled)
        .sort((a, b) => a.position - b.position)
        .map((m) => {
          const url = m.url.split("?")[0];
          const file = files.get("atoz-" + createHash("sha256").update(url).digest("hex").slice(0, 20));
          if (!file) {
            missing++;
            return null;
          }
          return "/api/images/" + file;
        })
        .filter(Boolean),
    ),
  ];
  const tabs = sections(p.description.html);
  const comments = p.reviews.items.map((r) => ({ title: r.summary, body: r.text, stars: r.average_rating / 20 }));
  group[key] = { images, tabs, comments, count: p.review_count, stars: Math.round(p.rating_summary / 2) / 10 };
  pictures += images.length;
  reviews += comments.length;
  if (!tabs.length) empty++;
  count++;
}
console.log({ count, missing, pictures, reviews, empty });
if (missing || !count) throw Error("Incomplete gallery. Check the image directory before publishing.");
mkdirSync(out, { recursive: true });
for (const [bucket, group] of groups) writeFileSync(join(out, bucket + ".json"), JSON.stringify(group, null, 1) + "\n");
