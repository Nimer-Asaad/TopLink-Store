// صور وشرح لمنتجات المحل نفسه، من ملف جاهز. ما بيلمس اللي حطه صاحب المحل بإيده.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { all, run } from "../db.js";
import { recorded } from "./undo.js";

/** المسافات الزيادة بالاسم ما بتفرق */
const plain = (name) => String(name).trim().replace(/\s+/g, " ");
/** رسومات لقطع الصيانة (شاشة، بطارية، قاعدة شحن...) لما ما يكون في صورة للقطعة نفسها */
const partPictures = fileURLToPath(new URL("../../scripts/part-pictures", import.meta.url));
const PHOTO = /^[\w-]+\.(webp|jpg|png)$/;

/** الرسمة التوضيحية بتتبدّل بصورة حقيقية. غيرها بيتبدّل بس إذا لسا متل ما عبّيناه: الصورة متل was_image والشرح متل was */
const drawing = (url) => /\/part-\w+\.jpg$/.test(url || "");

/** list: [{id, name, image, about, was, was_image, notes}]، وnotes ملاحظة لصاحب المحل بينبحث فيها. image = ملف بمجلد photosDir أو part-pictures، أو موجود أصلاً بـ imagesDir */
export function fillProducts(shopId, list, { imagesDir, photosDir, dryRun = false }) {
  const own = new Map(all(
    `SELECT id, name, image_url, about, notes FROM products p WHERE shop_id = ? AND active = 1
     AND NOT EXISTS (SELECT 1 FROM store_items WHERE product_id = p.id)`, shopId).map((p) => [p.id, p]));
  const stats = { pictures: 0, texts: 0, gone: 0, renamed: 0, kept: 0 };
  const work = [], copies = new Map();
  for (const { id, name, image, about, was, was_image, notes } of list) {
    const p = own.get(id);
    if (!p) { stats.gone++; continue; }
    if (plain(p.name) !== plain(name)) { stats.renamed++; continue; }
    if (image) {
      if (!PHOTO.test(image)) throw new Error(`اسم صورة غلط: ${image}`);
      const live = path.join(imagesDir, image);
      if (!fs.existsSync(live)) {
        const fresh = [photosDir, partPictures].filter(Boolean).map((dir) => path.join(dir, image)).find((file) => fs.existsSync(file));
        if (!fresh) throw new Error(`الصورة مش موجودة: ${image}`);
        copies.set(fresh, live);
      }
    }
    const url = image && "/api/images/" + image;
    const picture = url && url !== p.image_url && (!p.image_url || drawing(p.image_url) || p.image_url === "/api/images/" + was_image) ? url : null;
    const text = about && about !== p.about && (!p.about || p.about === was) ? about : null;
    const note = notes && !p.notes ? notes : null;
    if (!picture && !text && !note) { stats.kept++; continue; }
    if (picture) stats.pictures++;
    if (text) stats.texts++;
    work.push([picture, text, note, id]);
  }
  if (dryRun || !work.length) return stats;
  for (const [from, to] of copies) fs.copyFileSync(from, to);
  recorded(shopId, { title: "صور وشرح لمنتجات المحل" }, () => {
    for (const w of work) run("UPDATE products SET image_url = COALESCE(?, image_url), about = COALESCE(?, about), notes = COALESCE(?, notes), updated_at = datetime('now') WHERE id = ?", ...w);
  });
  return stats;
}
