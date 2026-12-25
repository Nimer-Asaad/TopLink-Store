// المجدول: كل دقيقة بنشيّك كل محل حسب توقيته (morning_time / report_time).
// ما استعملنا node-cron لأنه كل محل إله توقيت وساعات مختلفة؛ والـ job_runs بتضمن إنه
// كل شغلة بتصير مرة وحدة باليوم حتى لو السيرفر رجع اشتغل.
import { localDate, localTime } from "./util.js";
import { judgeNew } from "./business/matches.js";
import { allShops, runOnce, sendDailySummary, sendMorningBrief } from "./notifications.js";

/** شغّل اللي لازم يصير هلق لكل المحلات. بيرجع شو انعمل (مفيد للاختبار) */
export async function tick(now = new Date()) {
  const done = [];
  for (const shop of allShops()) {
    try {
      const t = localTime(shop.timezone, now);
      const d = localDate(shop.timezone, now);
      // تذكير الصبح: من وقت morning_time لحد وقت التقرير (إذا السيرفر اشتغل متأخر ما منبعته بالليل)
      if (t >= shop.morning_time && t < shop.report_time && runOnce(shop.id, "morning", d)) {
        await sendMorningBrief(shop, now);
        done.push({ shop: shop.id, job: "morning", date: d });
      }
      if (t >= shop.report_time && runOnce(shop.id, "daily_report", d)) {
        await sendDailySummary(shop, d);
        done.push({ shop: shop.id, job: "daily_report", date: d });
      }
    } catch (e) {
      console.error(`[scheduler] shop ${shop.id}:`, e.message);
    }
  }
  return done;
}

/** مرة بالليل، بعد تحديث الموردين: مقارنة منتجات المحل الجديدة بمنتجاتهم. ما بتتعلق بـ SCHEDULER_ENABLED لأنها ما بتبعث رسائل */
export async function matchNew(now = new Date()) {
  for (const shop of allShops()) {
    const t = localTime(shop.timezone, now);
    if (t >= "03:00" && t < "08:00" && runOnce(shop.id, "match_new", localDate(shop.timezone, now))) {
      const n = await judgeNew(shop.id);
      if (n) console.log(`[matches] انفحص ${n} منتج`);
    }
  }
}

let timer = null;
export function startScheduler(intervalMs = 60_000) {
  if (timer) return;
  const loop = () => tick().catch((e) => console.error("[scheduler]", e.message));
  loop();
  timer = setInterval(loop, intervalMs);
  timer.unref?.();
  console.log("⏰ المجدول شغّال (تذكير الصبح + تقرير آخر اليوم)");
}

export function stopScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
}
