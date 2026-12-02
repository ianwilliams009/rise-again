// Rise & Thrive service worker: makes the finder work offline once loaded.
//
// Strategy: stale-while-revalidate for this site's own files.
//  - Install: download every file in PRECACHE, so the whole finder works
//    offline after the first visit.
//  - Fetch: answer at once from the cache (fast on weak signal), and fetch a
//    fresh copy in the background for next time. With no cached copy, go to
//    the network.
//  - Other sites (WhatsApp, DBJ, grant pages) are never cached or touched.
//
// When to change VERSION: when PRECACHE changes (a file added, removed or
// renamed). Edits to existing files reach users on their next visit anyway.
// tests/offline.test.js checks PRECACHE lists every file the app needs.
// Nothing personal ever passes through here: the app sends no requests with
// answers, names or numbers.

const VERSION = "v4";
const CACHE = `build-back-${VERSION}`;

const PRECACHE = [
  "./",
  "index.html",
  "styles.css",
  "manifest.webmanifest",
  "icon.svg",
  "dbj-logo.jpg",
  "storm.jpg",
  "src/app.js",
  "src/answers.js",
  "src/dom.js",
  "src/home-view.js",
  "src/matcher.js",
  "src/result.js",
  "src/result-view.js",
  "src/t.js",
  "data/programmes.json",
  "data/ui.json",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      // cache: "reload" skips the browser's HTTP cache so the copies are fresh.
      .then((cache) => cache.addAll(PRECACHE.map((url) => new Request(url, { cache: "reload" }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  // Remove caches from older versions.
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("build-back-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // other sites: browser handles them

  // Any page address opens the finder (it has one page).
  const key = req.mode === "navigate" ? "index.html" : req;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(key, { ignoreSearch: true });

    const fresh = fetch(req)
      .then((res) => {
        if (res.ok && res.type === "basic") cache.put(key, res.clone());
        return res;
      })
      .catch(() => null);

    if (cached) {
      event.waitUntil(fresh); // refresh in the background for next time
      return cached;
    }
    return (await fresh) ?? new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain" } });
  })());
});
