/* Service Worker — app code é network-first (sempre fresco online),
 * libs grandes (vendor) são cache-first, API nunca é cacheada.
 * Bump CACHE para invalidar tudo. */
const CACHE = "dashboard-financeiro-v1";
const CORE = ["./", "index.html", "manifest.webmanifest", "assets/css/styles.css", "assets/img/icon.svg"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled(CORE.map((u) => c.add(u)))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.startsWith("/api/")) return; // dados sempre na rede

  // libs estáveis: cache-first
  if (url.pathname.indexOf("/vendor/") >= 0) {
    e.respondWith(
      caches.match(req).then((cached) => cached || fetch(req).then((res) => {
        if (res && res.ok) {
          const cp = res.clone();
          caches.open(CACHE).then((c) => c.put(req, cp));
        }
        return res;
      }))
    );
    return;
  }

  // app (HTML/CSS/JS): network-first, cai para cache offline
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200) {
          const cp = res.clone();
          caches.open(CACHE).then((c) => c.put(req, cp));
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || (req.mode === "navigate" ? caches.match("index.html") : undefined)))
  );
});
