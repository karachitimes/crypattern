const SHELL_CACHE = "crypattern-shell-v3";
// The face engine (about 15 MB) and cry detector (about 10 MB) rarely change, so they have
// their own cache and are downloaded only when first used. Bump this name if vendor/ changes.
const VENDOR_CACHE = "crypattern-vendor-1";
const NETWORK_TIMEOUT_MS = 3000;

const PRECACHE_URLS = [
  "./",
  "./index.html",
  "./styles.css",
  "./i18n.js",
  "./clues.js",
  "./cry-pattern.js",
  "./soothe.js",
  "./db.js",
  "./audio-features.js",
  "./classifier.js",
  "./cry-detector.js",
  "./face-reader.js",
  "./cry-replay.js",
  "./app.js",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS.map((url) => new Request(url, { cache: "reload" }))))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  const keep = [SHELL_CACHE, VENDOR_CACHE];
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("crypattern-") && !keep.includes(key))
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

async function fetchAndStore(request, cacheName) {
  const response = await fetch(request);
  if (response.status === 200 && response.type === "basic") {
    const cache = await caches.open(cacheName);
    await cache.put(request, response.clone());
  }
  return response;
}

async function cacheFirst(request) {
  return (await caches.match(request)) || fetchAndStore(request, VENDOR_CACHE);
}

// Network first, so a new upload to GitHub reaches installed phones on the next open.
async function networkFirst(request) {
  const network = fetchAndStore(request, SHELL_CACHE);
  network.catch(() => {});
  const timeout = new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT_MS, null));
  const quick = await Promise.race([network, timeout]).catch(() => null);
  if (quick) {
    return quick;
  }
  const cached =
    (await caches.match(request)) ||
    (request.mode === "navigate" ? await caches.match("./index.html") : null);
  return cached || network.catch(() => new Response("Offline", { status: 503, statusText: "Offline" }));
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) {
    return;
  }
  event.respondWith(url.pathname.includes("/vendor/") ? cacheFirst(request) : networkFirst(request));
});
