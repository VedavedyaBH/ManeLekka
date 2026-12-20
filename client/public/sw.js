// ManeLekka service worker: makes the app installable and opens it without a network.
// Pages load from the network first, so a new deploy shows up right away; the cached copy is only
// a fallback when offline. API calls (/api) are never cached: money data always comes fresh.
const CACHE = "manelekka-v1";

self.addEventListener("install", (event) => {
    event.waitUntil(caches.open(CACHE).then((c) => c.add("/")));
    self.skipWaiting();
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches
            .keys()
            .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
            .then(() => self.clients.claim()),
    );
});

self.addEventListener("fetch", (event) => {
    const { request } = event;
    const url = new URL(request.url);
    if (request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api")) return;
    if (request.mode === "navigate") {
        // The app page: network first, keep a copy, fall back to it offline.
        event.respondWith(
            fetch(request)
                .then((res) => {
                    const copy = res.clone();
                    caches.open(CACHE).then((c) => c.put("/", copy));
                    return res;
                })
                .catch(() => caches.match("/")),
        );
    } else if (url.pathname.startsWith("/assets/")) {
        // Built files have a hash in their name, so a cached copy is always the right one.
        event.respondWith(
            caches.match(request).then(
                (hit) =>
                    hit ||
                    fetch(request).then((res) => {
                        const copy = res.clone();
                        caches.open(CACHE).then((c) => c.put(request, copy));
                        return res;
                    }),
            ),
        );
    }
});
