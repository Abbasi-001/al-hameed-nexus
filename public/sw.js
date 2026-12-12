/* Al-Hameed Nexus service worker: offline FALLBACK PAGE only.
   It never caches pages, API responses, documents or any business data (those are private and must always come live from the server). */
const CACHE = "nexus-offline-v1";
const SHELL = ["/offline.html", "/offline.css", "/icons/icon-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.mode !== "navigate") return; // everything else goes straight to the network, untouched
  event.respondWith(fetch(req).catch(() => caches.match("/offline.html")));
});