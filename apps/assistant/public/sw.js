/* Banns service worker: keeps the app shell available offline.
   Pages are fetched fresh when the network answers; assets are served from cache and refreshed behind the scenes. */
const CACHE = "banns-shell-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(["./"])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  const keep = (response) => {
    if (response.ok) {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(request, copy));
    }
    return response;
  };
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then(keep).catch(() => caches.match(request).then((hit) => hit || caches.match("./"))));
    return;
  }
  event.respondWith(caches.match(request).then((hit) => hit || fetch(request).then(keep)));
});
