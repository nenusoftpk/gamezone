const CACHE_NAME = "gaming-zone-static-v2";
const STATIC_PATHS = [
  "/manifest.webmanifest",
  "/login",
  "/account",
  "/audit",
  "/board",
  "/cafe-orders",
  "/cash",
  "/checkout",
  "/customers",
  "/dashboard",
  "/employees",
  "/expenses",
  "/history",
  "/inventory",
  "/loans",
  "/packages",
  "/refund-requests",
  "/refunds",
  "/reports",
  "/revenue",
  "/sell-package",
  "/settings",
  "/stations",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => Promise.all(
    STATIC_PATHS.map((path) => cache.add(path).catch((error) => {
      console.warn("Could not pre-cache offline page:", path, error?.name || "UnknownError");
    })),
  )));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key.startsWith("gaming-zone-static-") && key !== CACHE_NAME)
        .map((key) => caches.delete(key)),
    )),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/_next/image")
    || url.pathname.startsWith("/images/") || url.pathname === "/manifest.webmanifest") {
    event.respondWith(caches.match(request).then(async (cached) => {
      if (cached) return cached;
      return fetch(request).then(async (response) => {
        if (response.ok) {
          try {
            const cache = await caches.open(CACHE_NAME);
            await cache.put(request, response.clone());
          } catch (error) {
            console.warn("Could not cache offline asset:", error?.name || "UnknownError");
          }
        }
        return response;
      });
    }));
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then(async (response) => {
      if (response.ok) {
        try {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, response.clone());
        } catch (error) {
          console.warn("Could not cache offline page:", error?.name || "UnknownError");
        }
      }
      return response;
    }).catch(async () => (await caches.match(request)) || (await caches.match("/board")) || (await caches.match("/login")) || Response.error()));
  }
});
