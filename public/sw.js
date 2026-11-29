/* Platoric service worker.
 *
 * Scope:
 *  - precache the offline fallback page, manifest, and icons
 *  - cache static assets and non-authenticated public QR menu pages
 *  - serve the offline page when a navigation cannot reach the network
 *
 * Authenticated app pages and API responses are intentionally NOT cached:
 * shared tablets must not leave a previous user's data in a shared cache.
 * Staff outbox and menu snapshots live in per-browser IndexedDB and are purged
 * on sign-out instead.
 */
const VERSION = "platoric-v2";
const CORE = [
  "/offline",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(CORE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== VERSION).map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  const isPublicMenuPage =
    url.pathname === "/r" || url.pathname.startsWith("/r/");

  if (request.mode === "navigate") {
    // A QR scan or refresh is a navigation, so it must use the same cache as
    // the in-app fetches below. Authenticated pages still fall back to the
    // generic offline page and are never stored on a shared tablet.
    const fromNetwork = fetch(request).then((response) => {
      if (response.ok && isPublicMenuPage) {
        const copy = response.clone();
        caches.open(VERSION).then((cache) => cache.put(request, copy));
      }
      return response;
    });
    event.respondWith(
      fromNetwork.catch(() =>
        isPublicMenuPage
          ? caches.match(request).then((cached) => cached || caches.match("/offline"))
          : caches.match("/offline"),
      ),
    );
    return;
  }

  const isStaticAsset =
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/manifest.webmanifest";

  if (isStaticAsset) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) {
          return cached;
        }
        return fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(VERSION).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      }),
    );
    return;
  }

  // Only public QR menu pages are eligible. Never cache /app, /orders, /api,
  // or any other authenticated route on a shared tablet.
  if (isPublicMenuPage) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(VERSION).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() =>
          caches.match(request).then((cached) => cached || caches.match("/offline")),
        ),
    );
  }
});
