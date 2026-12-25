// بصفحات المواقع: بيخبّر الإضافة إنه في حدا بيشتغل هون هسا. الوقت بس، بدون شو انكبس ولا شو انكتب.
(() => {
  if (globalThis.toplinkActivity) return;
  globalThis.toplinkActivity = true;
  let last = 0;
  const used = (e) => {
    if (!e.isTrusted || Date.now() - last < 5000) return;
    last = Date.now();
    try { chrome.runtime.sendMessage({ type: "used" }).catch(() => {}); } catch { /* الإضافة تحدّثت، والصفحة لسا قديمة */ }
  };
  for (const type of ["pointerdown", "keydown"]) addEventListener(type, used, { capture: true, passive: true });
})();
