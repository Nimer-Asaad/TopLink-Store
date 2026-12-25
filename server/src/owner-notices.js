// أخبار التحديث الليلي لصاحب المتجر، بتروح لواتسابه عن طريق البوت.
import { config } from "./config.js";
import { all, one, run } from "./db.js";
import { signedPost } from "./order-webhook.js";
import { PAUSE } from "./supplier-sync.js";
import { localTime } from "./util.js";

/**
 * أخبار لصاحب المتجر عن طريق البوت، من الساعة 9 الصبح مش بنص الليل. واتساب بيرفضها إذا إله يوم ما كتب للبوت،
 * فبنجرب كل نص ساعة لمدة يوم. وبكل الأحوال الخبر ظاهر بصفحة الإدارة.
 */
export async function sendNotices(now = Date.now()) {
  if (!config.storeOrdersUrl || !config.storeBotKey) return;
  // كل الأخبار عن A to Z وOvi وLogix، وحلها من صفحة الإعدادات
  const page = process.env.PUBLIC_APP_URL ? `\n${process.env.PUBLIC_APP_URL.trim().replace(/\/+$/, "")}/settings#` : "";
  for (const { id, shop, text } of all("SELECT * FROM owner_notices WHERE sent=0 AND tried < ? AND created > datetime('now','-1 day') ORDER BY id LIMIT 5", now - PAUSE)) {
    if (localTime(one("SELECT timezone FROM shops WHERE id=?", shop).timezone, new Date(now)) < "09:00") continue;
    run("UPDATE owner_notices SET tried=? WHERE id=?", now, id);
    try {
      const res = await signedPost(config.storeOrdersUrl.replace(/\/$/, "") + "/notice", { id: `shop-${id}`, text: text + (page && page + (text.includes("Logix") ? "logix" : text.startsWith("A to Z") ? "atoz" : "ovi")) });
      if ((await res.json()).told === true) run("UPDATE owner_notices SET sent=1 WHERE id=?", id);
    } catch (e) {
      console.error("خبر لصاحب المتجر ما وصل للبوت:", e.message);
    }
  }
}
