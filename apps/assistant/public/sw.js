/* Banns service worker: keeps the app shell available offline.
   Pages are fetched fresh when the network answers; assets are served from cache and refreshed behind the scenes. */
const CACHE = "banns-shell-v3";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(["./index.html"])).then(() => self.skipWaiting()));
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
  if (/^\/(api|night)\//.test(new URL(request.url).pathname)) return;
  const keep = (response) => {
    if (response.ok) {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(request, copy));
    }
    return response;
  };
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then(keep).catch(() => caches.match(request).then((hit) => hit || caches.match("./index.html"))));
    return;
  }
  event.respondWith(caches.match(request).then((hit) => hit || fetch(request).then(keep)));
});

self.addEventListener("push", event => {
  const body = event.data?.json()?.body;
  event.waitUntil(self.registration.showNotification("Banns · Night Watch", {
    body: typeof body === "string" ? body : "Check Banns", icon: "./icon-192.png", tag:"banns-watch", renotify:true,
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({type:"window",includeUncontrolled:true});
    const tab = tabs.find(t => {
      const query = new URL(t.url).searchParams;
      return query.get("view")==="watch" && query.get("server")==="1";
    });
    if (tab) {
      tab.postMessage({type:"banns-open-watch"});
      return tab.focus();
    }
    return self.clients.openWindow(new URL("./?view=watch&server=1",self.registration.scope).href);
  })());
});
