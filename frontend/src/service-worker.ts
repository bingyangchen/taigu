/// <reference lib="webworker" />

import { clientsClaim } from "workbox-core";
import { ExpirationPlugin } from "workbox-expiration";
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from "workbox-precaching";
import { registerRoute } from "workbox-routing";
import { CacheFirst, StaleWhileRevalidate } from "workbox-strategies";

import { PRERENDERED_PATHS } from "./publicPages";
import { OLD_API_CACHE_NAMES } from "./utils/cache";

declare const self: ServiceWorkerGlobalScope;

const VERSION = "2026.12.17.01";
console.log(`Service worker version: ${VERSION}`);

clientsClaim();

cleanupOutdatedCaches();

// vite-plugin-pwa replaces `self.__WB_MANIFEST` with the URLs of the build output.
precacheAndRoute(self.__WB_MANIFEST);

const fileExtensionRegexp = new RegExp("/[^/?]+\\.[^/]+$");

// These routes have prerendered HTML files with their own metadata, so they
// must reach the network instead of being fulfilled by the app shell.
const prerenderedPaths = new Set<string>(PRERENDERED_PATHS);
registerRoute(({ request, url }) => {
  const isNavigate = request.mode === "navigate";
  const isApiRoute = url.pathname.startsWith("/_");
  const isAsset = fileExtensionRegexp.test(url.pathname);
  const isPrerendered = prerenderedPaths.has(url.pathname);
  return isNavigate && !isApiRoute && !isAsset && !isPrerendered;
}, createHandlerBoundToURL("/index.html"));

// Videos are not cached (architecture.md「Service Worker 的更新」).
const IMAGE_CACHE_NAME = "images";
registerRoute(
  ({ url }) =>
    url.origin === self.location.origin &&
    (url.pathname.endsWith(".png") ||
      url.pathname.endsWith(".jpg") ||
      url.pathname.endsWith(".svg") ||
      url.pathname.endsWith(".webp")),
  new StaleWhileRevalidate({
    cacheName: IMAGE_CACHE_NAME,
    plugins: [new ExpirationPlugin({ maxEntries: 50 })],
  }),
);

// Font files are not precached (architecture.md「Service Worker 的更新」). Their
// names carry a content hash, so a cached file never goes stale. The limit is above
// the font's file count (118 at version 5.3.2), so after an upgrade the old
// version's files age out without evicting the current ones.
const FONT_CACHE_NAME = "fonts";
registerRoute(
  ({ url }) => url.origin === self.location.origin && url.pathname.endsWith(".woff2"),
  new CacheFirst({
    cacheName: FONT_CACHE_NAME,
    // A dropped font file is downloaded again when a page needs it.
    plugins: [new ExpirationPlugin({ maxEntries: 150, purgeOnQuotaError: true })],
  }),
);

self.addEventListener("message", (event) => {
  // Pages of a frontend from before plan 0026 ask this before every request and stop
  // when no answer comes within 2 seconds. Such a page can run under this worker: the
  // old worker answers a navigation with its precached frontend, and this worker then
  // takes the page over, which reloads only if it was already listening for the
  // update. "isolated" is true of a worker that caches no API response. Keep it for
  // good, since a browser that has not opened Taigu for a long time may still hold
  // the old frontend. See docs/plans/archive/0026-remove-api-cache.md.
  if (event.data?.type === "CHECK_ACCOUNT_CACHE") {
    event.ports[0]?.postMessage("isolated");
  }
  if (event.data?.type === "CLEAR_ACCOUNT_DATA") {
    event.waitUntil(
      (async () => {
        const clients = await self.clients.matchAll({
          type: "window",
          includeUncontrolled: true,
        });
        await Promise.all(
          clients.map(async (client) => {
            if (event.source && "id" in event.source && client.id === event.source.id) {
              return;
            }
            await client.navigate("/login");
          }),
        );
        await deleteOldApiCaches();
        event.ports[0]?.postMessage("cleared");
      })(),
    );
  }
});

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(Promise.all([deleteOldApiCaches(), deleteCachedVideos()]));
});

/**
 * Deletes the API responses that workers before plan 0026 cached, which may hold the
 * last account's data. On activation, because a browser keeps them until a worker
 * deletes them; again when the account data is cleared, because a replaced worker
 * still writes the answers to the requests it sent before. Keep it for good: a
 * browser that has not opened Taigu for a long time still holds them. See
 * docs/plans/archive/0026-remove-api-cache.md.
 */
async function deleteOldApiCaches(): Promise<void> {
  await Promise.all(OLD_API_CACHE_NAMES.map((name) => caches.delete(name)));
}

// Workers before 2026.11.27.01 also cached videos with the images, which nothing
// reads any more.
async function deleteCachedVideos(): Promise<void> {
  const cache = await caches.open(IMAGE_CACHE_NAME);
  const requests = await cache.keys();
  await Promise.all(
    requests
      .filter((request) => new URL(request.url).pathname.endsWith(".mp4"))
      .map((request) => cache.delete(request)),
  );
}
