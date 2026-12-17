// The service worker imports this module, and a service worker has no `window`, so
// this file must not import anything that reads it.

/** The caches in which service workers before plan 0026 kept the API's responses. */
export const OLD_API_CACHE_NAMES = ["api-cache-v2", "api-cache", "taigu"];
