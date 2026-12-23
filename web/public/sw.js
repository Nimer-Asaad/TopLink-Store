const CACHE = "toplink-static-v1";
self.addEventListener("install", (event) =>
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(["/offline.html", "/mark.png"]))),
);
self.addEventListener("fetch", (event) => {
  const u = new URL(event.request.url);
  if (u.origin !== location.origin || event.request.method !== "GET") return;
  if (event.request.mode === "navigate" && u.pathname.startsWith("/store/"))
    event.respondWith(fetch(event.request).catch(() => caches.match("/offline.html")));
  if (u.pathname.startsWith("/assets/"))
    event.respondWith(
      caches.open(CACHE).then(async (c) => {
        const hit = await c.match(event.request);
        if (hit) return hit;
        const r = await fetch(event.request);
        if (r.ok && !r.headers.get("content-type")?.includes("text/html")) await c.put(event.request, r.clone());
        return r;
      }),
    );
});
