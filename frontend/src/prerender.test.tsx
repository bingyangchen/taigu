import { expect, test } from "vitest";

// The source of build/index.html, which the build changes only in its script and
// style tags.
import indexHtml from "../index.html?raw";
import { makePageHtml } from "./prerender";

test("[PUB-R7.1] prerenders the terms of service with their own metadata", () => {
  const page = new DOMParser().parseFromString(
    makePageHtml(indexHtml, "/terms-of-service"),
    "text/html",
  );

  const section = [...page.querySelectorAll("#root h2")].find(
    (heading) => heading.textContent === "服務中斷或終止",
  );
  expect(section?.nextElementSibling?.textContent).toContain(
    "本網站可能因系統維護、升級或其他原因而暫時中斷服務",
  );
  expect(page.title).toBe("服務條款 | Taigu");
  expect(page.querySelector('meta[property="og:title"]')?.getAttribute("content")).toBe(
    "服務條款 | Taigu",
  );
  expect(page.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(
    "https://taigu.tw/terms-of-service",
  );
  expect(page.querySelector('meta[property="og:url"]')?.getAttribute("content")).toBe(
    "https://taigu.tw/terms-of-service",
  );
  expect(page.querySelector('meta[name="robots"]')).toBeNull();
});
