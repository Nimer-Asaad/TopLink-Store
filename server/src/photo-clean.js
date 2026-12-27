// قص خلفية صور المنتجات على نفس السيرفر: صورة صورة بالدور، والعملية بتسكّر بعد دقيقتين بدون شغل
import fs from "node:fs";
import { fork } from "node:child_process";
import { config } from "./config.js";

const WAIT = 60_000, IDLE = 120_000, MAX_WAITING = 20;
let child = null, idle = null, line = Promise.resolve(), waiting = 0, last = 0;

export const canClean = () => !!config.backgroundModel && fs.existsSync(config.backgroundModel);

function worker() {
  if (child) return child;
  const mine = fork(new URL("./photo-worker.js", import.meta.url), [config.backgroundModel], { serialization: "advanced", execArgv: [] });
  mine.on("error", (e) => console.error("قص الخلفية:", e.message));
  mine.on("exit", () => { if (child === mine) child = null; });
  mine.setMaxListeners(MAX_WAITING);
  return (child = mine);
}
const stop = () => { child?.kill("SIGKILL"); child = null; };

function ask(bytes, branded) {
  clearTimeout(idle);
  const mine = worker(), id = ++last;
  return new Promise((resolve, reject) => {
    const done = (f, v) => { clearTimeout(timer); mine.off("message", heard); mine.off("exit", died); f(v); };
    const heard = (m) => { if (m.id === id) m.error ? done(reject, new Error(m.error)) : done(resolve, m.photo); };
    const died = () => done(reject, new Error("العملية وقفت"));
    const timer = setTimeout(() => { stop(); done(reject, new Error("طوّلت")); }, WAIT);
    mine.on("message", heard);
    mine.on("exit", died);
    mine.send({ id, bytes, branded }, (e) => e && done(reject, e));
  }).finally(() => { clearTimeout(idle); idle = setTimeout(stop, IDLE); idle.unref(); });
}

/** صورة data:image/jpeg بتدخل، ونفس النوع بيطلع: المنتج لحاله على أبيض */
export async function cleanPhoto(photo, branded = false) {
  const bytes = Buffer.from(String(photo ?? "").match(/^data:image\/jpeg;base64,([\w+/=]+)$/)?.[1] ?? "", "base64");
  if (bytes[0] !== 255 || bytes[1] !== 216) throw new Error("صورة غير صالحة");
  if (!canClean()) throw new Error("قص الخلفية مش مركّب على السيرفر");
  if (waiting >= MAX_WAITING) throw new Error("في صور كثير بتستنى، جرّب بعد شوي");
  waiting++;
  const mine = line.then(() => ask(bytes, branded));
  line = mine.catch(() => {});
  let clean;
  try { clean = await mine; } catch (e) {
    console.error("قص الخلفية:", e.message);
    throw new Error("ما زبط قص الخلفية");
  } finally { waiting--; }
  if (!clean) throw new Error("ما قدرت أميّز المنتج من الخلفية");
  return "data:image/jpeg;base64," + Buffer.from(clean).toString("base64");
}
