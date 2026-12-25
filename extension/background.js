// كل ربع ساعة: بيقرأ تقرير كل موقع من صفحته المفتوحة وبيحفظه بـ TopLink من صفحة TopLink المفتوحة.
// ما بيحفظ كلمات سر وما بيدخل على الحسابات: إذا الموقع طلّعك بينبهك، وإنت بتدخل.
const SITES = {
  telelink: { name: "تيلي لينك", match: "https://b1.linkpay.ps/*", open: "https://b1.linkpay.ps/home/", reports: "https://b1.linkpay.ps/operations/", bills: "https://b1.linkpay.ps/invoice-reports/" },
  platform: { name: "المنصة", match: "https://business.jawwalpay.ps/*", open: "https://business.jawwalpay.ps/merchant/index" },
  farahnet: { name: "فرح نت", match: "http://213.6.16.41/*", open: "http://213.6.16.41/resellers/_app/" },
};
const TOPLINK = "https://toplink.ovimobile.net/*";
const STUCK = 12 * 60_000;

/** يوم المحل، n = قبل كم يوم */
const day = (n = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hebron" }).format(new Date(Date.now() - n * 86_400_000));
const load = async (p) => (await chrome.storage.local.get(p))[p] ?? {};
const save = async (p, change) => { await chrome.storage.local.set({ [p]: { ...(await load(p)), ...change } }); };

chrome.runtime.onInstalled.addListener(async () => {
  chrome.alarms.create("sync", { periodInMinutes: 15, delayInMinutes: 1 });
  if (!(await load("used")).since) await save("used", { since: Date.now() });
  // الصفحات اللي كانت مفتوحة قبل التركيب
  for (const { match } of Object.values(SITES)) for (const tab of await chrome.tabs.query({ url: match, discarded: false }))
    await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ["activity.js"] }).catch(() => {});
});
chrome.runtime.onStartup.addListener(() => { chrome.alarms.create("sync", { periodInMinutes: 15, delayInMinutes: 1 }); });
chrome.alarms.onAlarm.addListener((a) => {
  const p = a.name.replace(/^(soon|back)-/, "");
  void (SITES[p] ? run(p, true, a.name.startsWith("back-")).catch((e) => problem(p, "error", e.message)) : runAll());
});

const runAll = () => Promise.all(Object.keys(SITES).map((p) => run(p).catch((e) => problem(p, "error", e.message))));

/**
 * أول مرة: من أول الشهر. بعدها: من يومين قبل آخر نجاح، مشان الإلغاء المتأخر يوصل.
 * المنصة بطيئة: بتبلّش من مبارح، وبتقرأ 3 أيام بالكثير كل مرة لحد ما تلحق. بعدها بترجع لورا لأول الشهر (behind).
 */
function period(p, until) {
  if (p !== "platform") return { from: until ? [until, day(2)].sort()[0] : day().slice(0, 8) + "01", to: day() };
  const from = until ?? day(1), limit = new Date(Date.parse(from + "T12:00:00Z") + 2 * 86_400_000).toISOString().slice(0, 10);
  return { from, to: [limit, day()].sort()[0] };
}

/** أيام من أول الشهر لسا ما انقرأت، 3 كل مرة، من الأحدث للأقدم. null = كله مقروء */
function behind(p, s) {
  const since = s.since ?? s.until, first = day().slice(0, 8) + "01";
  if (p !== "platform" || s.until !== day() || since <= first) return null;
  const back = (n) => new Date(Date.parse(since + "T12:00:00Z") - n * 86_400_000).toISOString().slice(0, 10);
  return { from: [back(3), first].sort()[1], to: back(1) };
}

/** صفحة نامت (كروم بيفرّغها) لازم تتحمّل. غير هيك ما بنلمس صفحة ممكن يكون بيشتغل عليها. */
async function awake(tab) {
  if (!tab.discarded) return tab;
  await chrome.tabs.reload(tab.id);
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const now = await chrome.tabs.get(tab.id);
    if (now.status === "complete" && !now.discarded) return now;
  }
  throw new Error("الصفحة ما فتحت");
}

/** تيلي لينك ما بيعطي كل تقرير إلا من صفحته: بنفتحها بصفحة لحالها ورا، وبنضل نقرأ منها. */
async function reportsTab(url, tabs) {
  const ready = url ? tabs.filter((t) => t.url?.startsWith(url)) : tabs;
  if (ready.length) return awake(ready.find((t) => !t.discarded) ?? ready[0]);
  const { id } = await chrome.tabs.create({ url, active: false, windowId: tabs[0].windowId });
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const tab = await chrome.tabs.get(id);
    if (tab.status === "complete") return tab;
  }
  throw new Error("صفحة التقارير ما فتحت");
}

/** في حدا بيشتغل ع الموقع من هالجهاز. بنحفظ الوقت 4 أيام، وبعد ما يهدا بنسحب عمليات اليوم. */
async function used(p) {
  const now = Date.now(), times = ((await load("used"))[p] ?? []).filter((t) => now - t < 4 * 86_400_000);
  if (now - (times.at(-1) ?? 0) > 30_000) await save("used", { [p]: [...times, now] });
  chrome.alarms.create("soon-" + p, { delayInMinutes: 0.75 });
}

const NEAR = 4 * 60_000;
/** true = انعملت وحدا بيشتغل ع الموقع من هالكروم، false = لأ، null = قبل ما نبلّش نراقب */
function here(at, times, since) {
  // الوقت بالتقرير بتوقيت المحل
  const local = (t) => Date.parse(new Date(t).toLocaleString("sv-SE", { timeZone: "Asia/Hebron" }).replace(" ", "T") + "Z"), when = Date.parse(at.replace(" ", "T") + ":00Z");
  if (times.some((t) => Math.abs(local(t) - when) <= NEAR)) return true;
  return since && when - local(since) > NEAR ? false : null;
}

/** quick = عمليات اليوم بس، إذا اللي قبله مقروء. back = أيام من أول الشهر لسا ما انقرأت */
async function run(p, quick = false, back = false) {
  const s = await load(p);
  if (s.running && Date.now() - s.running < STUCK) return;
  const old = back ? behind(p, s) : null;
  if (back && !old) return;
  const tabs = await chrome.tabs.query({ url: SITES[p].match });
  if (!tabs.length) return problem(p, "closed");
  await save(p, { running: Date.now(), tab: 0 });
  // أول مرة بنقرأ الفواتير: من أول الشهر
  const fresh = !!SITES[p].bills && !s.bills;
  const tab = await reportsTab(SITES[p].reports, tabs);
  await chrome.tabs.update(tab.id, { autoDiscardable: false });
  await save(p, { running: Date.now(), tab: tab.id, ...(old ?? (quick && s.until === day() && !fresh ? { from: day(), to: day() } : period(p, fresh ? null : s.until))) });
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["readers.js", "site.js"] });
}

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (m.type === "run") void runAll();
  if (m.type === "used") {
    const p = Object.keys(SITES).find((k) => sender.url?.startsWith(SITES[k].match.slice(0, -1)));
    if (p) void used(p);
  }
  if (m.type === "job") {
    void jobOf(sender.tab?.id).then(reply);
    return true;
  }
  if (m.type === "read") void arrived(m, sender.tab?.id).catch((e) => problem(m.provider, "error", e.message));
});

async function jobOf(tabId) {
  for (const provider of Object.keys(SITES)) {
    const s = await load(provider);
    if (s.running && s.tab === tabId) return { provider, from: s.from, to: s.to };
  }
  return null;
}

async function arrived({ provider, from, to, result, signedOut, error }, tabId) {
  if (!SITES[provider] || (await load(provider)).tab !== tabId) return;
  if (!result) return problem(provider, signedOut ? "signed_out" : "error", error);
  const bills = SITES[provider].bills ? await readBills(provider, from, to) : null;
  if (bills?.signedOut) return problem(provider, "signed_out");
  if (bills?.ops) result.ops.push(...bills.ops);
  const seen = await load("used");
  for (const o of result.ops) o.here = here(o.at, seen[provider] ?? [], seen.since);
  const sent = await send({ provider, from, to, bills: !!bills?.ops, ...result });
  if (sent) return problem(provider, "toplink", sent);
  // الشحنات انحفظت، والفواتير بترجع تنقرأ من نفس اليوم المرة الجاي
  if (bills?.error) return problem(provider, "error", "الفواتير: " + bills.error);
  const s = await load(provider);
  await save(provider, { running: 0, problem: "", detail: "", until: [s.until ?? to, to].sort()[1], since: [s.since ?? s.until ?? from, from].sort()[0], bills: !!bills, synced: Date.now(), balance: result.balance });
  if (behind(provider, await load(provider))) chrome.alarms.create("back-" + provider, { delayInMinutes: 1 });
  await badge();
}

/** فواتير تيلي لينك من صفحتها: { ops } أو { signedOut } أو { error } */
async function readBills(p, from, to) {
  let tab;
  try {
    tab = await reportsTab(SITES[p].bills, await chrome.tabs.query({ url: SITES[p].match }));
    await chrome.tabs.update(tab.id, { autoDiscardable: false });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["readers.js"] });
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id }, args: [from, to],
      func: async (from, to) => {
        try { return { ops: await toplinkReaders.telelinkBills(from, to) }; }
        catch (e) { return e instanceof toplinkReaders.SignedOut ? { signedOut: true } : { error: e.message }; }
      },
    });
    if (!result) throw new Error("ما انقرأت");
    if (result.error) await chrome.tabs.reload(tab.id);
    return result;
  } catch (e) {
    // صفحة ما فتحت بتضل على غلط كروم: بنحمّلها للمرة الجاي
    if (tab) await chrome.tabs.reload(tab.id).catch(() => {});
    return { error: e.message };
  }
}

/** بيبعث من صفحة TopLink نفسها، بدخولك إنت عليها. بيرجّع الغلط أو "" */
async function send(body) {
  const tabs = await chrome.tabs.query({ url: TOPLINK });
  if (!tabs.length) return "افتح موقع TopLink";
  const tab = await awake(tabs.find((t) => !t.discarded) ?? tabs[0]);
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id }, args: [body],
    func: async (body) => {
      try {
        const res = await fetch("/api/pos/provider-sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        if (res.status === 401) return "سجّل دخول بـ TopLink";
        if (!res.ok) return (await res.json().catch(() => ({}))).error || `TopLink رد بخطأ ${res.status}`;
        window.dispatchEvent(new Event("toplink-synced"));
        return "";
      } catch { return "ما وصلنا لـ TopLink"; }
    },
  });
  return result ?? "ما وصلنا لـ TopLink";
}

/** فتحت الموقع أو رجعت دخلت أو حدّثت الصفحة وهي بتنقرأ: بنقرأ على طول بدل ما نستنى ربع ساعة */
chrome.tabs.onUpdated.addListener(async (id, info, tab) => {
  if (info.status !== "complete" || !tab.url) return;
  const p = Object.keys(SITES).find((k) => tab.url.startsWith(SITES[k].match.slice(0, -1)));
  if (!p || /login|\/resellers\/?$/.test(new URL(tab.url).pathname)) return;
  const s = await load(p), cut = s.tab === id && (s.running || s.problem === "error");
  if (cut) await save(p, { running: 0 });
  if (cut || ["closed", "signed_out"].includes(s.problem)) await run(p).catch((e) => problem(p, "error", e.message));
});

/** kind: signed_out | closed | toplink | error */
async function problem(p, kind, detail = "") {
  const before = await load(p);
  await save(p, { running: 0, problem: kind, detail });
  await badge();
  if (before.problem === kind) return;
  if (kind === "signed_out") chrome.notifications.create(p, { type: "basic", iconUrl: "icon.png", title: `${SITES[p].name} طلّعك من الحساب`, message: "سجّل دخول من جديد، والتقارير بترجع تتحدث لحالها.", requireInteraction: true });
  if (kind !== "toplink") await send({ provider: p, problem: kind });
}
chrome.notifications.onClicked.addListener(async (p) => {
  if (!SITES[p]) return;
  const [tab] = await chrome.tabs.query({ url: SITES[p].match });
  if (tab) { await chrome.tabs.update(tab.id, { active: true }); await chrome.windows.update(tab.windowId, { focused: true }); }
  else await chrome.tabs.create({ url: SITES[p].open });
  chrome.notifications.clear(p);
});

async function badge() {
  const all = await Promise.all(Object.keys(SITES).map(load));
  await chrome.action.setBadgeBackgroundColor({ color: "#d92d20" });
  await chrome.action.setBadgeText({ text: all.some((s) => s.problem) ? "!" : "" });
}
