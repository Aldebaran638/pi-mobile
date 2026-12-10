/* Vite stamps BUILD and PRECACHE from the production output. No dev install. */
const BUILD = "__PI_BUILD__";
const PRECACHE = /* PI_PRECACHE */ [];
const THEMES = /* PI_THEMES */ [];
const PREFIX = "pi-mobile-vite-";
const CACHE = PREFIX + BUILD;
const staticPaths = new Set([...PRECACHE, ...THEMES]);

self.addEventListener("install", (event) => {
  if (!PRECACHE.length) return;
  event.waitUntil(caches.open(CACHE)
    .then(async cache => {
      await cache.addAll(PRECACHE.map(path => new Request(path, {cache:"reload"})));
      await Promise.allSettled(THEMES.map(path => cache.add(new Request(path, {cache:"reload"}))));
    }));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith(PREFIX) && key !== CACHE)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (event) => {
  const {request} = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  const canonical = (url.pathname === "/index.html" ? "/" : url.pathname) + url.search;
  if (!staticPaths.has(canonical)) return;
  const useCacheFirst = canonical.startsWith("/assets/");
  const cached = () => caches.open(CACHE).then(cache => cache.match(canonical));
  event.respondWith(useCacheFirst ? cached().then(hit => hit ?? fetch(request))
    : fetch(request).catch(async () => (await cached()) ?? Response.error()));
});
