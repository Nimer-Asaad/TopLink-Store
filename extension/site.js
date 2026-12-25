// بينحط بصفحة الموقع بعد readers.js. بيقرأ لحاله وبيبعث النتيجة لما يخلص، لأن المنصة بتطوّل.
(() => {
  if (globalThis.toplinkReading) return;
  globalThis.toplinkReading = true;
  const say = (m) => chrome.runtime.sendMessage(m).catch(() => {});
  chrome.runtime.sendMessage({ type: "job" }).then(async (job) => {
    if (!job) return;
    try {
      await say({ type: "read", ...job, result: await toplinkReaders[job.provider](job.from, job.to) });
    } catch (e) {
      await say({ type: "read", ...job, signedOut: e instanceof toplinkReaders.SignedOut, error: e.name === "TimeoutError" ? "الموقع بطيء وما رد" : e.message === "Failed to fetch" ? "ما وصلنا للموقع" : e.message });
    }
  }).finally(() => { globalThis.toplinkReading = false; });
})();
