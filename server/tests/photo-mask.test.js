import test from "node:test";
import assert from "node:assert/strict";
import { cutout } from "../src/photo-mask.js";

test("قص الخلفية: المنتج بالنص على أبيض، والأغراض الصغيرة وراه بتروح", () => {
  const W = 40, H = 30, mask = new Uint8Array(W * H), rgb = Buffer.alloc(W * H * 3, 90);
  const box = (x0, y0, w, h) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) mask[y * W + x] = 255; };
  box(20, 5, 10, 20);
  box(0, 0, 3, 3);
  const { data, side } = cutout(rgb, mask, W, H);
  assert.equal(side, 23);
  const dark = Array.from({ length: side * side }, (_, i) => data[i * 3]).filter((v) => v === 90).length;
  assert.equal(dark, 200);
  assert.equal(data[0], 255);
  assert.equal(data[(11 * side + 11) * 3], 90);
  assert.equal(cutout(rgb, new Uint8Array(W * H), W, H), null);
});
