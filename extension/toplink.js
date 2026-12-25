// بصفحة TopLink: بيخلي زر "حدّث هسا" يشتغل
const mark = () => { document.documentElement.dataset.sync = chrome.runtime.getManifest().version; };
if (document.documentElement) mark();
document.addEventListener("DOMContentLoaded", mark);
window.addEventListener("toplink-sync", () => { chrome.runtime.sendMessage({ type: "run" }).catch(() => {}); });
