// عملية لحالها لقص الخلفية: الموديل بياخد حوالي 700MB، وبيطلع من الذاكرة لما تسكّر.
// الموديل ISNet (Apache-2.0): https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx
import ort from "onnxruntime-node";
import sharp from "sharp";
import { cutout } from "./photo-mask.js";

const SIZE = 1024, OUT = 720;
let session;
const segment = () => session ??= ort.InferenceSession.create(process.argv[2], { intraOpNumThreads: 2, interOpNumThreads: 1, enableCpuMemArena: false, enableMemPattern: false });

import { box } from "./enhance.js";
import { studio } from "./studio.js";

async function clean(bytes, branded) {
  const { data: rgb, info: { width, height } } = await sharp(bytes, { limitInputPixels: 25_000_000 }).rotate()
    .resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).toColourspace("srgb").removeAlpha().raw().toBuffer({ resolveWithObject: true });
  if (branded) { const face = box(rgb,width,height); if (face) return studio(face); }
  const small = await sharp(rgb, { raw: { width, height, channels: 3 } }).resize(SIZE, SIZE, { fit: "fill" }).raw().toBuffer();
  let max = 1;
  for (const v of small) if (v > max) max = v;
  const plane = SIZE * SIZE, input = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) for (let c = 0; c < 3; c++) input[c * plane + i] = small[i * 3 + c] / max - 0.5;
  const net = await segment();
  const guess = (await net.run({ [net.inputNames[0]]: new ort.Tensor("float32", input, [1, 3, SIZE, SIZE]) }))[net.outputNames[0]].data;
  const mask = await sharp(Buffer.from(Uint8Array.from(guess, (v) => Math.max(0, Math.min(255, v * 255)))), { raw: { width: SIZE, height: SIZE, channels: 1 } })
    .resize(width, height, { fit: "fill" }).extractChannel(0).raw().toBuffer();
  const cut = cutout(rgb, mask, width, height, branded);
  if (!cut) return null;
  if (branded) return studio(cut);
  return sharp(cut.data, { raw: { width: cut.side, height: cut.side, channels: 3 } }).resize(OUT, OUT, { withoutEnlargement: true }).jpeg({ quality: 86 }).toBuffer();
}

process.on("message", async ({ id, bytes, branded }) => {
  try { process.send({ id, photo: await clean(bytes, branded) }); } catch (e) { process.send({ id, error: e.message }); }
});
process.on("disconnect", () => process.exit());
