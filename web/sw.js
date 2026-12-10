const CACHE = "pi-mobile-v196";
const SHELL = [
	"/",
	"/app.js",
	"/styles.css",
	"/themes/emerald.js",
	"/themes/amber.js",
	"/themes/violet.js",
	"/themes/tno-1962.js",
	"/themes/tno-neural-1962.js?v=3",
	"/themes/comic-atelier.js",
	"/manifest.webmanifest",
	"/icon-192.png",
	"/icon-512.png",
	"/icon-maskable-512.png",
	"/apple-touch-icon.png",
];

self.addEventListener("install", (e) => {
	e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
	e.waitUntil(
		caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
	);
});

self.addEventListener("fetch", (e) => {
	const url = new URL(e.request.url);
	if (e.request.method !== "GET" || url.pathname.startsWith("/api/") || url.pathname === "/ws") return;
	const ext = url.pathname.slice(url.pathname.lastIndexOf(".") + 1);
	// network-first for the shell (HTML) and code, so edits reach the phone immediately;
	// cache is only the offline fallback. Icons/manifest may stay cache-first.
	const codeLike = ext === "js" || ext === "css" || ext === "html" || url.pathname === "/";
	if (codeLike) {
		// network-first so code updates reach the phone; cache fallback for offline
		e.respondWith(
			fetch(e.request).then((res) => {
				if (res.ok) {
					const clone = res.clone();
					caches.open(CACHE).then((c) => c.put(e.request, clone));
				}
				return res;
			}).catch(() => caches.match(e.request).then((hit) => hit || Response.error()))
		);
		return;
	}
	e.respondWith(
		caches.match(e.request).then((hit) => {
			if (hit) return hit;
			return fetch(e.request).then((res) => {
				if (res.ok && url.origin === location.origin) {
					const clone = res.clone();
					caches.open(CACHE).then((c) => c.put(e.request, clone));
				}
				return res;
			});
		})
	);
});
