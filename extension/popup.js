const SITES = {
  telelink: ["تيلي لينك", "https://b1.linkpay.ps/*", "https://b1.linkpay.ps/home/"],
  platform: ["المنصة", "https://business.jawwalpay.ps/*", "https://business.jawwalpay.ps/merchant/index"],
  farahnet: ["فرح نت", "http://213.6.16.41/*", "http://213.6.16.41/resellers/_app/"],
};
const add = (parent, tag, text, cls = "") => { const e = document.createElement(tag); e.textContent = text; e.className = cls; parent.append(e); return e; };
const all = document.getElementById("all");

async function show() {
  const states = await chrome.storage.local.get(Object.keys(SITES)), box = document.getElementById("sites");
  box.replaceChildren();
  for (const [p, [name, match, open]] of Object.entries(SITES)) {
    const s = states[p] ?? {}, site = add(box, "div", "", "site"), top = add(site, "div", "", "top");
    add(top, "span", name);
    if (s.balance != null) add(top, "span", `${s.balance} ₪`);
    const problem = { signed_out: "طلّعك من الحساب. سجّل دخول من جديد.", closed: "الموقع مش مفتوح.", toplink: s.detail, error: s.detail }[s.problem];
    add(site, "div", s.running ? "بيتحدث..." : problem || (s.synced ? "آخر تحديث " + new Date(s.synced).toLocaleTimeString("ar", { hour: "numeric", minute: "2-digit" }) : "لسا ما تحدّث"), "state" + (problem && !s.running ? " bad" : ""));
    if (["signed_out", "closed"].includes(s.problem) && !s.running) add(site, "button", "افتح الموقع").onclick = async () => {
      const [tab] = await chrome.tabs.query({ url: match });
      if (tab) await chrome.tabs.update(tab.id, { active: true }); else await chrome.tabs.create({ url: open });
    };
  }
  all.disabled = Object.values(states).some((s) => s.running);
}
all.onclick = () => chrome.runtime.sendMessage({ type: "run" });
chrome.storage.onChanged.addListener(show);
void show();
