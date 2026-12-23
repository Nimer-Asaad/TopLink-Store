import { createHash } from "node:crypto";
import { readFile, writeFile, access, rename, mkdir } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import path from "node:path";

const [source, folder] = process.argv.slice(2);
const products = JSON.parse(await readFile(source, "utf8"));
const urls = [
  ...new Set(products.flatMap((p) => p.media_gallery.filter((m) => !m.disabled).map((m) => m.url.split("?")[0]))),
];
await mkdir(folder, { recursive: true });
let done = 0,
  failed = 0;
async function cache(url) {
  if (!url.startsWith("https://atoz.ps/media/catalog/product/")) throw Error("Invalid image URL");
  const hash = createHash("sha256").update(url).digest("hex").slice(0, 20);
  const base = path.join(folder, "atoz-" + hash);
  for (const ext of ["webp", "jpg", "png", "gif", "avif"]) {
    if (
      await access(base + "." + ext).then(
        () => true,
        () => false,
      )
    )
      return;
  }
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30000), redirect: "error" });
      const ext = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
        "image/gif": "gif",
        "image/avif": "avif",
      }[r.headers.get("content-type")?.split(";")[0]];
      if (!ext || !r.ok) throw Error("status " + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      if (!buf.length) throw Error("empty");
      await writeFile(base + ".gallery-part", buf);
      await rename(base + ".gallery-part", base + "." + ext);
      return;
    } catch (e) {
      if (attempt === 3) throw e;
      await wait(attempt * 1500);
    }
  }
}
let i = 0;
await Promise.all(
  Array.from({ length: 6 }, async () => {
    while (i < urls.length) {
      const url = urls[i++];
      try {
        await cache(url);
      } catch (e) {
        failed++;
        console.error(url, e.message);
      }
      if (++done % 250 === 0) console.log(done, urls.length, failed);
      await wait(80);
    }
  }),
);
console.log("done", done, failed);
if (failed) process.exitCode = 1;
