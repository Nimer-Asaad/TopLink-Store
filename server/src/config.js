import "dotenv/config";
import path from "node:path";

const env = (k, d) => (process.env[k] && process.env[k].trim()) || d;

export const config = {
  port: Number(env("PORT", 3000)),
  dbPath: env("DB_PATH", "./data/shop.db"),
  // صور منتجات التجار (ملفات). الافتراضي: مجلد images جنب قاعدة البيانات
  imagesDir: path.resolve(env("IMAGES_DIR", path.join(path.dirname(env("DB_PATH", "./data/shop.db")), "images"))),
  // موديل قص خلفية صور المنتجات (isnet-general-use.onnx). فاضي = بدون قص
  backgroundModel: env("BACKGROUND_MODEL_PATH", ""),
  adminToken: env("ADMIN_TOKEN", ""),
  // سر بوت الواتساب الخارجي مشان يسجّل طلبات (POST /api/bot-orders). فاضي = مسكّر
  storeBotKey: env("STORE_BOT_KEY", ""),
  // وين منبعت طلبات الموقع مشان البوت يوصّلها لصاحب المحل على الواتساب
  storeOrdersUrl: env("STORE_ORDERS_URL", ""),
  // مهلة التراجع قبل ما البوت يخبّر الزبون بمرحلة الطلب
  stageHoldSeconds: Number(env("STAGE_HOLD_SECONDS", "10")),

  // مقارنة منتجات الموردين بالذكاء (business/matches.js). بدون مفتاح: بس الأسماء المتطابقة والأجوبة المحفوظة
  matchKey: env("MATCH_GEMINI_KEY", ""),
  matchModels: env("MATCH_MODELS", "gemini-3.5-flash-lite,gemini-3.1-flash-lite").split(","),
  matchDaily: Number(env("MATCH_DAILY", 30)), // أكثر عدد طلبات باليوم
  // صور وشرح للمنتجات (business/finds.js): بنفس مفتاح المقارنة. البحث بالنت بمفتاح Tavily، وبدونه بيدوّر بصورنا وصور الموردين بس
  searchKey: env("PICTURE_SEARCH_KEY", ""),
  findDaily: Number(env("FIND_DAILY", 100)), // طلبات الذكاء باليوم
  findMonthly: Number(env("FIND_MONTHLY", 300)), // عمليات البحث بالشهر

  // Claude
  modelOwner: env("MODEL_OWNER", "claude-haiku-5-5"),
  modelCustomer: env("MODEL_CUSTOMER", "claude-haiku-5-5"),
  modelSupplier: env("MODEL_SUPPLIER", "claude-haiku-5-5"),
  effortOwner: env("EFFORT_OWNER", "medium"),
  effortCustomer: env("EFFORT_CUSTOMER", "low"),
  effortSupplier: env("EFFORT_SUPPLIER", "low"),
  maxToolRounds: Number(env("MAX_TOOL_ROUNDS", 10)),

  // واتساب (Meta Cloud API)
  waVerifyToken: env("WHATSAPP_VERIFY_TOKEN", ""),
  waAppSecret: env("WHATSAPP_APP_SECRET", ""),
  waApiVersion: env("WHATSAPP_API_VERSION", "v23.0"),
  // true = ما في إرسال حقيقي، كل الرسايل بتظهر بالمحاكي بس
  simulate: env("SIMULATE", "true") === "true",
  // قالب عام (Template) للرسايل برّا نافذة الـ 24 ساعة — لازم يكون معتمد عند ميتا وفيه متغيّر واحد {{1}}
  waTemplateName: env("WHATSAPP_TEMPLATE_NAME", ""),
  waTemplateLang: env("WHATSAPP_TEMPLATE_LANG", "ar"),

  // تيليغرام (اختياري لإشعارات صاحب المحل)
  telegramBotToken: env("TELEGRAM_BOT_TOKEN", ""),
  // true = صاحب المحل بيقدر يحكي مع البوت من تيليغرام كمان (long polling)
  telegramPolling: env("TELEGRAM_POLLING", "false") === "true",

  // المجدول (تذكير الصبح + تقرير آخر اليوم)
  schedulerEnabled: env("SCHEDULER_ENABLED", "true") === "true",

  // محادثة جديدة إذا الشخص غاب أكثر من هيك (ساعات) أو المحادثة طولت كثير
  sessionIdleHours: Number(env("SESSION_IDLE_HOURS", 6)),
  sessionMaxMessages: Number(env("SESSION_MAX_MESSAGES", 120)),
};
