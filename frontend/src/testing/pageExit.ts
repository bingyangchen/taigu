import { onTestFinished } from "vitest";

/**
 * Records the URLs that the page sends the browser to, and keeps the test on its page:
 * by assigning `window.location`, such as Google's authorization page, by calling
 * `location.assign`, `location.replace` or `location.reload`, which loads the current
 * URL again, or by a click on a link that the router leaves to the browser. A browser
 * forwards the assignment to `location.href`; under Vitest it would instead replace
 * `window.location` with the string, which breaks the router, and jsdom loads no other
 * page for the rest. Stops when the test ends.
 */
export function recordPageExits(): string[] {
  const descriptor = Object.getOwnPropertyDescriptor(window, "location");
  if (!descriptor?.configurable) throw new Error("window.location cannot be replaced");
  const location = window.location;
  const urls: string[] = [];
  // An empty target, since a proxy cannot answer for `location`'s own `assign`,
  // `replace` and `reload`, which jsdom makes read-only.
  const recordedLocation = new Proxy({} as Location, {
    get: (_target, key) => {
      if (key === "assign" || key === "replace") {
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
  // On the window, so that the router has already prevented the clicks it handles.
  const recordFollowedLink = (event: MouseEvent): void => {
    const link = (event.target as Element).closest("a");
    if (!link || event.defaultPrevented) return;
    event.preventDefault();
    urls.push(link.href);
  };
  window.addEventListener("click", recordFollowedLink);
  onTestFinished(() => {
    window.removeEventListener("click", recordFollowedLink);
    Object.defineProperty(window, "location", descriptor);
  });
  return urls;
}
