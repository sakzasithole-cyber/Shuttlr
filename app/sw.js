// Always tries the network first, so event dates stay current. The saved copy is for no signal.
const CACHE = "shuttlr-app-12";
const FILES = ["/app/", "/app/app.css", "/app/app.js", "/app/map.js", "/app/venues.json", "/app/events.json", "/app/manifest.webmanifest", "/assets/config.js", "/assets/db.js", "/assets/site.js", "/assets/places.js", "/assets/game.js", "/assets/overpass.woff2", "/assets/favicon.svg"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith("shuttlr-app-") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || !FILES.includes(url.pathname)) return;
  e.respondWith(fetch(e.request).then(res => {
    if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(url.pathname, copy))); }
    return res;
  }).catch(async () => (await caches.match(url.pathname)) || Response.error()));
});
