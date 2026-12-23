/**
 * الشركة والنوع من اسم المنتج، لأن A to Z وOvi وLogix ما بيعطوهن لحالهن. المنتج الجديد بيدخل الفلتر لحاله.
 * التقليد (كوبي ون، أو "مع لوجو"، أو Class-A) ما بينحط تحت اسم الشركة الأصلية.
 */
const BRANDS = [
  "YESIDO", "FANTECH", "EARLDOM", "LITO", "SING-E", "MECHANIC", "Blackview", "X-SCOOT", "ONIKUMA", "WUW", "JBL", "HyperX", "ADATA", "TP-Link", "Mercusys",
  "DJI", "Xiaomi", "eufy", "OtterBox", "RELIFE", "SUNSHINE", "LDNIO", "GP", "BQZ", "FINEBLUE", "SUNY", "LANBi", "TNI-U", "JEQANG", "VIPBEN", "GO-DES",
  "QUICK", "BRODU", "VWK", "GREATNICE", "KANATA", "GAOLEMA", "ARRANCO", "Gear4", "ROYAL", "NEEPHO", "Anker", "Asus", "C-Data", "MEMO", "KBroad", "HOTMAI", "HUAYU", "MEIDOU", "BASELINE", "Blue Spectrum",
  "BOXU", "SOLMA", "Kingston", "Crucial", "EPSON", "Xprinter", "HAIXUN", "Dahua", "AOC", "Philips", "SOONBOX", "WAXIBA", "XBSONTEC", "ZUNTUO", "Gaosiio", "CHAO LAI", "JOYTAM", "Kalobee",
  "DOOGEE", "MODIO", "Sparx", "Lenovo", "Acer", "MSI", "Celebrat", "OVLENG", "iMICE", "Kemai", "MEIER", "QIHE",
];
const word = (b: string) => new RegExp(`(^|[^a-z0-9])${b}([^a-z0-9]|$)`, "i");
const BRAND_RULES: [string, RegExp][] = [
  ["MOXOM", /موكسوم|(^|[^a-z0-9])moxom([^a-z0-9]|$)/i],
  ["Xiaomi", /^شاومي/],
  ["Samsung", /سامسونج أصلي|^جهاز .*Samsung/],
  ["Apple", /^جهاز .*(iPhone|iPad)/],
  ["Xiaomi", /^جهاز .*(Redmi|POCO)/],
  ["TECNO", /^جهاز .*TECNO/],
  ["Infinix", /^جهاز .*Infinix/],
  ["HONOR", /^جهاز .*HONOR/],
  ["itel", /^جهاز .*itel/],
  ["ZTE", /^جهاز .*ZTE/],
  // "متوافق مع طابعات HP" مش من HP
  ["HP", /^(جهاز|طابعة|شاشة) .*HP /],
  ...BRANDS.map((b): [string, RegExp] => [b, word(b)]),
];
const COPIED = /لوجو|مبكت|class[- ]?[a-c]/i;

interface Named { name: string; brand?: string | null; original?: false }
export function brandOf({ name, brand, original }: Named) {
  if (original === false || COPIED.test(name)) return "";
  return brand || (BRAND_RULES.find(([, r]) => r.test(name))?.[0] ?? "");
}

const KIND_RULES: [string, RegExp][] = [
  ["طابعات وكاشير وباركود", /^(طابعة|حبر|رول|قارئ باركود|حامل قارئ|درج كاشير|كيبل طابعة|لاصق شفاف)/],
  ["شاشات كمبيوتر", /^شاشة (كمبيوتر|ألعاب)/],
  ["كاميرات مراقبة", /^كاميرا مراقبة(?!.*Dash)/],
  ["ساعات مكتب ومنبهات", /^ساعة (مكتب|منبه)/],
  ["حمايات شاشة وكاميرا", /^حماية (شاشة|عدسة|زجاج)|^لاصق (شاشة|زجاج|برايفسي|حماية)/],
  ["كفرات وحمايات ظهر", /^(حماية|كفر|ظهر|دفتر|بيت|غطاء)/],
  ["ساعات ذكية", /^ساعة/],
  ["أحزمة ساعات", /^(حزام|سوار)/],
  ["سماعات", /^سماع/],
  ["سبيكرات وراديو", /^(سبيكر|راديو|ساوند)/],
  ["ميكروفونات", /^ميكروفون/],
  ["بوربانك", /بوربانك|باور ?بانك/],
  ["شواحن", /^(شاحن|محطة شحن|قاعدة شحن|رأس شاحن)/],
  ["كوابل", /^(كيبل|مجموعة كوابل|كوابل|سلك)/],
  ["تحويلات", /^(تحويلة|محول|موسع|دونجل)/],
  ["حمالات وستاندات", /^(حمالة|حامل|ستاند|لوحة)/],
  ["تصوير وإضاءة", /^(رنج|رينج|كاميرا|عصا|إضاءة|مصباح)/],
  ["ماوس وكيبورد", /^(ماوس|كيبورد|باد|طقم .*كيبورد)/],
  ["ألعاب وأيدي تحكم", /^(يد تحكم|كفوف|أكمام|لعبة)|^مروحة.*لألعاب/],
  ["بطاريات", /^بطاري/],
  ["راوتر وشبكات", /راوتر|نطاق|سويتش شبكة|^مودم|^فلاشة (ويرلس|TP-Link|MERCUSYS)/i],
  ["تخزين وفلاشات", /هارديسك|SSD|^فلاشة|^ذاكرة|^رام /i],
  ["صيانة ولحام", /(^|\s)لحام|كاوية|مفك|صيانة|مجهر|الصيانة|MECHANIC|RELIFE|SUNSHINE|VWK/],
  ["حلاقة وعناية", /حلاقة|تشذيب|الشعر|مساج/],
  ["ريموتات وتلفزيون", /ريموت|TV/],
  ["موبايلات وتابلت وكمبيوتر", /^جهاز (تابلت|موبايل|جوال|كمبيوتر|لابتوب)/],
  ["ديكور وهدايا", /^(فواحة|لمبة|بندول|ديكور)/],
  ["أجهزة منزلية وشخصية", /^(مكنسة|مكواة بخار|غلاية|صاعق بعوض|جهاز ترطيب|خلاط|فرامة|قلاية|مطحنة|ماكينة (صنع|إزالة)|مجفف|فرشاة أسنان|ستريتنر|مروحة|منفاخ|وسادة)/],
  ["كراسي ومكاتب وصناديق كمبيوتر", /^(كرسي|مكتب|صندوق كمبيوتر)/],
  ["أقلام لمس", /^قلم/],
  ["ايرتاج", /ايرتاج/],
  ["شنط وحقائب", /^(حقيبة|شنطة)/],
];
export const kindOf = (name: string) => KIND_RULES.find(([, r]) => r.test(name))?.[0] ?? "متنوع";

/** كل قيمة وكم منتج إلها، الأكثر أول */
export function tally(values: string[]) {
  const n = new Map<string, number>();
  for (const v of values) if (v) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
