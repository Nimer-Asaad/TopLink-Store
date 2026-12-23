import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";
const run = promisify(execFile);
export const liveGallery = path.join(path.dirname(config.imagesDir), "gallery");
let busy = false;
export async function refreshGallery() {
  if (busy) return;
  busy = true;
  let dir;
  try {
    const last = await fs.stat(path.join(liveGallery, "0.json")).catch(() => null);
    // أقل من يوم كامل: المزامنة كل يوم بنفس الساعة، والصور بتخلص بعدها بدقايق
    if (last && Date.now() - last.mtimeMs < 20 * 3600000) return;
    dir = await fs.mkdtemp(path.join(path.dirname(config.imagesDir), "gallery-stage-"));
    const script = (name, ...args) =>
      run(process.execPath, [fileURLToPath(new URL("../scripts/" + name + ".mjs", import.meta.url)), ...args], {
        timeout: 900000,
      });
    const raw = path.join(dir, "raw.json"),
      inventory = path.join(dir, "files.txt");
    await script("fetch-gallery", dir);
    await script("cache-gallery", raw, config.imagesDir);
    await fs.writeFile(inventory, (await fs.readdir(config.imagesDir)).join("\n"));
    await script("build-gallery", raw, inventory, dir);
    await fs.mkdir(liveGallery, { recursive: true });
    for (let i = 0; i < 50; i++) await fs.access(path.join(dir, i + ".json"));
    for (let i = 0; i < 50; i++) await fs.rename(path.join(dir, i + ".json"), path.join(liveGallery, i + ".json"));
  } catch {
    console.error("AtoZ gallery refresh failed; retaining previous gallery");
  } finally {
    busy = false;
    if (dir) await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
