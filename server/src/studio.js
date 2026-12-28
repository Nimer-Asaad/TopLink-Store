import { repair, restore } from "./enhance.js";
import {cleanMargins,trimShoulders} from "./margins.js";
import sharp from "sharp";
import { readFileSync } from "node:fs";

const background = readFileSync(new URL("./studio.png", import.meta.url));
export async function studio({data,side,mask}) {
  if (mask) await repair(data,side,mask);
  trimShoulders(data,side);
  cleanMargins(data,side);
  const item = await sharp(await restore({data,side}), { raw: { width: 880, height: 880, channels: 4 } })
    .resize(880).modulate({ brightness: 1.04 }).sharpen({ sigma: 0.8 }).png().toBuffer();
  const reflection = await sharp(item).extract({ left: 0, top: 739, width: 880, height: 88 }).flip()
    .blur(2).composite([{ input: Buffer.from('<svg width="880" height="88"><defs><linearGradient id="fade" x2="0" y2="1"><stop stop-opacity=".22"/><stop offset="1" stop-opacity="0"/></linearGradient></defs><rect width="880" height="88" fill="url(#fade)"/></svg>'), blend: "dest-in" }]).png().toBuffer();
  const scene = sharp(background).resize(1024,1024).composite([{ input: item, left: 72, top: 108 }, { input: reflection, left: 72, top: 936 }]);
  for (const quality of [92, 84, 70, 55]) {
    const bytes = await scene.clone().jpeg({ quality }).toBuffer();
    if (bytes.length <= 335000) return bytes;
  }
  throw new Error("الصورة كبيرة");
}
