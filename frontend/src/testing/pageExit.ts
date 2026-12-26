import { onTestFinished } from "vitest";

/**
 * Records the URLs that the page sends the browser to by assigning `window.location`,
 * such as Google's authorization page, or by calling `location.replace` or
 * `location.reload`, which loads the current URL again, and keeps the test on its page.
 * A browser forwards the assignment to `location.href`; under Vitest it would instead
 * replace `window.location` with the string, which breaks the router, and jsdom does
 * not load another page on `replace` or `reload`. Stops when the test ends.
 */
export function recordPageExits(): string[] {
  const descriptor = Object.getOwnPropertyDescriptor(window, "location");
  if (!descriptor?.configurable) throw new Error("window.location cannot be replaced");
  const location = window.location;
  const urls: string[] = [];
  // An empty target, since a proxy cannot answer for `location`'s own `replace` and
  // `reload`, which jsdom makes read-only.
  const recordedLocation = new Proxy({} as Location, {
    get: (_target, key) => {
      if (key === "replace") {
        return (url: string | URL) => {
          urls.push(String(url));
        };
      }
      if (key === "reload") return () => urls.push(location.href);
      const value: unknown = Reflect.get(location, key, location);
      return typeof value === "function" ? value.bind(location) : value;
    },
    set: (_target, key, value) => Reflect.set(location, key, value, location),
  });
  Object.defineProperty(window, "location", {
    configurable: true,
    get: () => recordedLocation,
    set: (url: string | URL) => {
      urls.push(String(url));
    },
  });
  onTestFinished(() => {
    Object.defineProperty(window, "location", descriptor);
  });
  return urls;
}
