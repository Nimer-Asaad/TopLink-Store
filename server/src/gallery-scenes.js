// شو صور العرض المناسبة لكل نوع منتج. النوع بينعرف من اسم المنتج، وإذا مش مبيّن من قسمه.
const ALONE = "The item alone, three-quarter hero view on a reflective navy studio surface.";
const CLOSE = "Close-up of the item alone, showing its material, edges and details.";
const parts = (what) => ({ what, scenes: [["لحالها", ALONE], ["تفاصيلها", CLOSE]] });

// الترتيب مهم: "كفر سماعة" كفر، و"كيبل شاحن" كيبل، و"لزقة شاشة" حماية مش شاشة
const KINDS = [
  [/باور\s*بان|بور\s*بان|بطاري[ةه]\s*متنقل|شاحن\s*متنقل|power\s*bank/i, { what: "power bank", scenes: [
    ["لحاله", ALONE],
    ["مركّب على الجهاز", "The power bank charging a modern smartphone: attached to the back of the phone if it is a magnetic model, otherwise connected to it with a cable."],
    ["أثناء الاستخدام", "Lifestyle photo of a person in a cafe holding a smartphone while the power bank charges it."]] }],
  [/حماي[ةه]\s*(?:ال)?(?:كامير|عدس)|(?:لزق[ةه]|واقي)\s*(?:ال)?(?:كامير|عدس)|^عدس[ةه]|lens\s*(?:protector|glass)/i, { what: "phone camera lens protector", scenes: [
    ["لحالها", ALONE],
    ["أثناء التركيب", "Close-up of fingers carefully placing the lens protector over the rear cameras of a smartphone."],
    ["بعد التركيب", "Close-up of the rear cameras of a smartphone with the lens protector fitted precisely."]] }],
  [/حماي[ةه]|لزق[ةه]|لزقات|واقي|جلاس|زجاج|برايفسي|screen\s*(?:protector|guard)|tempered|privacy/i, { what: "phone screen protector", scenes: [
    ["لحالها", "The thin screen protector alone, standing at an angle so that its edges catch the light, on a reflective navy studio surface."],
    ["أثناء التركيب", "Close-up of two hands lowering the screen protector onto the front of a smartphone, half aligned."],
    ["بعد التركيب", "A smartphone lying at an angle with the screen protector fitted edge to edge on its display."]] }],
  [/كفر|جفر|جراب|غطا[ءي]?(?:\s|$)|\bcover\b|(?<!charging )\bcase\b/i, { what: "protective case", scenes: [
    ["لحاله", "The empty case alone, back view at three-quarter angle on a reflective navy studio surface."],
    ["مركّب على الجهاز", "The case fitted on the device that it is made for, seen from the back, with every cutout aligned."],
    ["بإيد شخص", "Lifestyle photo of a person's hand holding the device with the case fitted on it, the back of the case facing the camera."]] }],
  [/كيبل|كابل|كبل|وصل[ةه]\s*شح|سلك\s*شح|\bcable\b/i, { what: "charging cable", scenes: [
    ["مفتوح", "The cable alone, uncoiled in one loose loop with both connectors visible, on a reflective navy studio surface."],
    ["تفاصيل الأطراف", "Macro close-up of the two connectors of the cable side by side, with exactly the same connector types as in the reference."],
    ["موصول بالجهاز", "The cable plugged into the charging port of a matching device on a desk."]] }],
  [/سبيكر|مكبر\s*صوت|سماع[ةه]\s*(?:خارجي|كبير)|speaker/i, { what: "portable speaker", scenes: [
    ["لحاله", ALONE],
    ["تفاصيله", CLOSE],
    ["أثناء الاستخدام", "Lifestyle photo of the speaker playing on a table while friends relax in the background."]] }],
  [/سماع[ةه]\s*(?:ال)?ر[اأ]س|هيدفون|هيدسيت|headphone|headset|over.?ear/i, { what: "over-ear headphones", scenes: [
    ["لحالها", ALONE],
    ["تفاصيلها", CLOSE],
    ["أثناء الاستخدام", "Lifestyle photo of a person wearing the headphones over the ears."]] }],
  [/سماع[ةه]?\s*(?:سلك|سلكي)|سلكي[ةه]|wired/i, { what: "wired earphones", scenes: [
    ["لحالها", ALONE],
    ["تفاصيل الأطراف", "Macro close-up of the plug and the earpieces, with exactly the same plug type as in the reference."],
    ["بالأذن", "Lifestyle photo of a person wearing one earpiece in the ear, side view."]] }],
  [/سماع|[إاأ]?يربود|airpod|earbud|earphone|\bbuds\b|\btws\b/i, { what: "wireless earbuds", scenes: [
    ["خارج العلبة", "The two earbuds outside their charging case, standing next to it on a reflective navy studio surface."],
    ["داخل علبة الشحن", "The open charging case with both earbuds sitting inside it."],
    ["بالأذن", "Lifestyle photo of a person wearing one earbud correctly in the ear, side view."]] }],
  [/ماوس|\bmouse\b/i, { what: "computer mouse", scenes: [
    ["لحاله", ALONE],
    ["على المكتب", "The mouse on a tidy modern desk next to a laptop."],
    ["أثناء الاستخدام", "Close-up of a person's hand using the mouse on a desk."]] }],
  [/كيبورد|لوح[ةه]\s*مفاتيح|keyboard/i, { what: "keyboard", scenes: [
    ["لحاله", ALONE],
    ["على المكتب", "The keyboard on a tidy modern desk in front of a monitor."],
    ["أثناء الاستخدام", "Close-up of a person's hands typing on the keyboard."]] }],
  [/ستاند|حامل|\bholder\b|\bstand\b|\bmount\b/i, { what: "phone holder", scenes: [
    ["لحاله", ALONE],
    ["والجهاز عليه", "The holder with a smartphone held in it, in the place that it is made for: a car or a desk."],
    ["أثناء الاستخدام", "Lifestyle photo of a person using a smartphone that sits in the holder."]] }],
  [/شاحن|ر[اأ]س\s*شح|\bcharger\b|\badapter\b/i, { what: "charger", scenes: [
    ["لحاله", ALONE],
    ["موصول", "The charger in the power source that it is made for, a wall socket or a car socket, with exactly the same plug and ports as in the reference."],
    ["أثناء الاستخدام", "Lifestyle photo of a smartphone charging from the charger on a bedside table."]] }],
  [/ساع[ةه]|\bwatch\b/i, { what: "smartwatch", scenes: [
    ["لحالها", ALONE],
    ["تفاصيلها", CLOSE],
    ["على الإيد", "Lifestyle photo of the watch worn on a person's wrist."]] }],
  // قطع الصيانة: الزبون ما بيستعملها بإيده، فبس القطعة نفسها
  [/شاش[ةه]|\blcd\b|\boled\b/i, parts("replacement phone screen")],
  [/بطاري[ةه]|\bbattery\b/i, parts("replacement phone battery")],
  [/فلات|سوكت|مدخل\s*شح|\bflex\b/i, parts("phone spare part")],
];
const OTHER = { what: "product", scenes: [
  ["لحاله", ALONE],
  ["تفاصيله", CLOSE],
  ["أثناء الاستخدام", "Natural lifestyle photo of a person using the item for its real purpose in a modern setting."]] };

/** -> { what, scenes: [[الاسم اللي بيشوفه صاحب المحل، وصف المشهد]] } */
export function scenesFor({ name, category }) {
  for (const text of [name, category]) {
    const kind = KINDS.find(([words]) => words.test(String(text ?? "").trim()));
    if (kind) return kind[1];
  }
  return OTHER;
}

export const promptFor = ({ what }, scene) =>
  `Photograph the actual ${what} from the reference image. If the reference shows retail packaging, show the ${what} pictured on it, outside its packaging. ` +
  "Preserve its exact design, shape, color, connectors, proportions and features. No packaging, no added features, no text, no watermark, no collage. " +
  `Dark navy surroundings with soft electric blue highlights. Keep the upper left corner empty. ${scene}`;
