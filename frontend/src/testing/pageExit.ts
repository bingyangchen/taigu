import { onTestFinished } from "vitest";

/**
 * Records the URLs that the page sends the browser to by assigning `window.location`,
 * such as Google's authorization page, and keeps the test on its page. A browser
 * forwards the assignment to `location.href`; under Vitest it would instead replace
 * `window.location` with the string, which breaks the router. Stops when the test
 * ends.
 */
export function recordPageExits(): string[] {
  const descriptor = Object.getOwnPropertyDescriptor(window, "location");
  if (!descriptor?.configurable) throw new Error("window.location cannot be replaced");
  const location = window.location;
  const urls: string[] = [];
  Object.defineProperty(window, "location", {
    configurable: true,
    get: () => location,
    set: (url: string | URL) => {
      urls.push(String(url));
    },
  });
  onTestFinished(() => {
    Object.defineProperty(window, "location", descriptor);
  });
  return urls;
}
