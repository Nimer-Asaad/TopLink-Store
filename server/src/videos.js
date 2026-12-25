// فيديو المنتج: بيوصل من المتصفح قطع صغيرة (nginx بيرفض الملف الكبير مرة وحدة)، وبعدها ffmpeg بيعمله
// mp4 خفيف بيشتغل على كل الأجهزة: 720p، أول دقيقة، بدون مكان التصوير، وصورة غلاف. واحد واحد بالدور.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import ffmpeg from "ffmpeg-static";
import { config } from "./config.js";

const exec = promisify(execFile);
export const videosDir = path.join(path.dirname(config.imagesDir), "videos");
const MB = 1024 * 1024;
const MAX_SIZE = 300 * MB, SECONDS = 60, DAY = 86400_000;
/** السيرفر عليه مواقع ثانية، فما بنعبّي الهارد */
const KEEP_FREE = 5 * 1024 * MB;
const NAME = /^(\d+)-[0-9a-f-]{36}$/;

/** id -> { size, state: "uploading" | "working" | "ready" | "failed", error } */
const jobs = new Map();
let line = Promise.resolve();

const part = (id) => path.join(videosDir, id + ".part");
const ready = (id) => fs.existsSync(path.join(videosDir, id + ".mp4"));
const url = (id) => `/api/videos/${id}.mp4`;

function jobOf(shopId, id) {
  const job = NAME.exec(id)?.[1] === String(shopId) && jobs.get(id);
  if (!job) throw new Error("انقطع رفع الفيديو، جرّب من جديد");
  return job;
}

export function startVideo(shopId, size) {
  if (!ffmpeg || !fs.existsSync(ffmpeg)) throw new Error("تجهيز الفيديو مش مركّب على السيرفر");
  if (!Number.isSafeInteger(size) || size < 1) throw new Error("ملف الفيديو فاضي");
  if (size > MAX_SIZE) throw new Error(`الفيديو كبير، أكثر إشي ${MAX_SIZE / MB} ميجا`);
  fs.mkdirSync(videosDir, { recursive: true });
  const disk = fs.statfsSync(videosDir);
  if (disk.bavail * disk.bsize < KEEP_FREE + size) throw new Error("ما في مساحة كافية على السيرفر");
  // رفع ما كمل
  for (const name of fs.readdirSync(videosDir))
    if (name.endsWith(".part") && Date.now() - fs.statSync(path.join(videosDir, name)).mtimeMs > DAY) fs.rmSync(path.join(videosDir, name), { force: true });
  const id = `${shopId}-${randomUUID()}`;
  fs.writeFileSync(part(id), "");
  jobs.set(id, { size, state: "uploading" });
  return { id };
}

/** at = من وين بتبلّش القطعة. القطعة اللي وصلت وانعادت (قطع النت) ما بتنكتب مرتين. */
export function addPart(shopId, id, { at, data }) {
  const job = jobOf(shopId, id), bytes = Buffer.from(String(data ?? ""), "base64"), have = fs.statSync(part(id)).size;
  if (job.state !== "uploading" || !bytes.length) throw new Error("قطعة فيديو غير صالحة");
  if (at === have) {
    if (have + bytes.length > job.size) throw new Error("قطعة فيديو غير صالحة");
    fs.appendFileSync(part(id), bytes);
  } else if (at + bytes.length !== have) throw new Error("انقطع رفع الفيديو، جرّب من جديد");
  return { have: fs.statSync(part(id)).size };
}

export function finishVideo(shopId, id) {
  const job = jobOf(shopId, id);
  if (job.state === "uploading") {
    if (fs.statSync(part(id)).size !== job.size) throw new Error("الفيديو ما وصل كله، جرّب من جديد");
    job.state = "working";
    line = line.then(() => convert(id)).then(() => { job.state = "ready"; }, (e) => {
      console.error("تجهيز فيديو:", String(e.stderr || e.message).trim().split("\n").at(-1).slice(0, 300));
      Object.assign(job, { state: "failed", error: "ما قدرنا نجهّز هاد الفيديو. جرّب فيديو ثاني." });
    }).finally(() => fs.rmSync(part(id), { force: true }));
  }
  return videoState(shopId, id);
}

export function videoState(shopId, id) {
  const { state, error } = jobOf(shopId, id);
  return { state, error, url: state === "ready" ? url(id) : undefined };
}

/** للحفظ على المنتج: رابط فيديو جاهز لنفس المحل */
export function checkVideo(shopId, link) {
  const id = /^\/api\/videos\/([\w-]+)\.mp4$/.exec(link)?.[1];
  if (!id || NAME.exec(id)?.[1] !== String(shopId) || !ready(id)) throw new Error("فيديو غير صالح");
  return link;
}

const run = (args) => exec("nice", ["-n", "15", ffmpeg, "-hide_banner", "-nostdin", "-y", ...args], { timeout: 900_000, maxBuffer: 4 * MB });

async function convert(id) {
  const from = part(id), to = path.join(videosDir, id), draft = to + ".part.mp4";
  // file بس: ملف فيديو بيأشر على ملفات أو روابط ثانية ما بينفتح
  const safe = ["-protocol_whitelist", "file", "-threads", "2"];
  const about = await run([...safe, "-i", from]).catch((e) => e.stderr || "");
  if (!/Stream #.*Video:/.test(about) || /^Input #0, (hls|concat|image2)/m.test(about)) throw new Error("مش فيديو");
  // فيديو الآيفون HDR بيطلع باهت بدون هاد
  const colors = /arib-std-b67|smpte2084/.test(about) ? "zscale=t=linear:npl=100,format=gbrpf32le,tonemap=hable:desat=0,zscale=p=bt709:t=bt709:m=bt709:r=tv," : "";
  try {
    await run([...safe, "-i", from, "-t", String(SECONDS), "-map", "0:v:0", "-map", "0:a:0?", "-map_metadata", "-1", "-map_chapters", "-1",
      "-vf", `scale='if(gt(iw,ih),min(1280,iw),-2)':'if(gt(iw,ih),-2,min(1280,ih))',${colors}scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1,format=yuv420p`,
      "-fpsmax", "30", "-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-maxrate", "2500k", "-bufsize", "5000k", "-threads", "2",
      "-c:a", "aac", "-b:a", "96k", "-ac", "2", "-movflags", "+faststart", "-f", "mp4", draft]);
    await run([...safe, "-i", draft, "-frames:v", "1", "-q:v", "4", "-f", "mjpeg", to + ".jpg"]);
    fs.renameSync(draft, to + ".mp4");
  } finally {
    fs.rmSync(draft, { force: true });
  }
}
