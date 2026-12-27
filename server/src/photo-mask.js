// من قناع الموديل لصورة المنتج لحاله على أبيض. المتجر كله JPG، فالخلفية بيضا مش شفافة.
const SOFT = 32, SOLID = 160, MARGIN = 0.06;

/** بيرجّع {data, side}: صورة مربعة RGB فيها المنتج بالنص، أو null إذا ما تميّز المنتج */
export function cutout(rgb, mask, width, height, transparent = false) {
  const label = new Int32Array(mask.length), parts = [null], queue = new Int32Array(mask.length);
  for (let start = 0; start < mask.length; start++) {
    if (mask[start] < SOFT || label[start]) continue;
    const n = parts.length, part = { solid: 0, x0: width, x1: 0, y0: height, y1: 0 };
    let end = 0;
    const add = (i) => { if (mask[i] >= SOFT && !label[i]) { label[i] = n; queue[end++] = i; } };
    add(start);
    for (let at = 0; at < end; at++) {
      const i = queue[at], x = i % width, y = (i - x) / width;
      if (mask[i] >= SOLID) part.solid++;
      if (x < part.x0) part.x0 = x;
      if (x > part.x1) part.x1 = x;
      if (y < part.y0) part.y0 = y;
      if (y > part.y1) part.y1 = y;
      if (x) add(i - 1);
      if (x < width - 1) add(i + 1);
      if (y) add(i - width);
      if (y < height - 1) add(i + width);
    }
    parts.push(part);
  }
  const biggest = Math.max(0, ...parts.map((p) => p?.solid ?? 0));
  if (biggest < mask.length * 0.005) return null;
  // القطعة الكبيرة، ومعها اللي زيها بالحجم (سماعتين مثلاً). الباقي أغراض وراها.
  const keep = parts.map((p) => !!p && p.solid >= biggest * (transparent ? 1 : 0.15)), kept = parts.filter((_, n) => keep[n]);
  const x0 = Math.min(...kept.map((p) => p.x0)), x1 = Math.max(...kept.map((p) => p.x1)), y0 = Math.min(...kept.map((p) => p.y0)), y1 = Math.max(...kept.map((p) => p.y1));
  const w = x1 - x0 + 1, h = y1 - y0 + 1, side = Math.ceil(Math.max(w, h) / (1 - 2 * MARGIN));
  const left = (side - w) >> 1, top = (side - h) >> 1, channels = transparent ? 4 : 3, data = Buffer.alloc(side * side * channels, transparent ? 0 : 255);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const from = (y0 + y) * width + x0 + x;
    if (!keep[label[from]]) continue;
    // الحافة الخفيفة لونها من الخلفية، فبنخففها أكثر
    const alpha = Math.min(1, Math.max(0, (mask[from] - SOFT) / (230 - SOFT))), to = ((top + y) * side + left + x) * channels;
    if (transparent) {
      for (let c = 0; c < 3; c++) data[to + c] = rgb[from * 3 + c];
      data[to + 3] = Math.round(255 * alpha);
      continue;
    }
    for (let c = 0; c < 3; c++) data[to + c] = Math.round(rgb[from * 3 + c] * alpha + 255 * (1 - alpha));
  }
  return { data, side };
}
