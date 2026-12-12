// The files a client gets without running JavaScript: index.html, which every URL
// other than a prerendered public page returns, and the files for crawlers.

import { expect, test } from "vitest";

import indexHtml from "../index.html?raw";
import robotsTxt from "../public/robots.txt?raw";
import sitemapXml from "../public/sitemap.xml?raw";

const WELCOME_TITLE = "Taigu | 台股記帳 | 專業投資組合管理，精準損益計算與績效追蹤";

const indexPage = new DOMParser().parseFromString(indexHtml, "text/html");

function getMetaContent(property: string): string | null | undefined {
  return indexPage
    .querySelector(`meta[property="${property}"]`)
    ?.getAttribute("content");
}

test("[PUB-R7.2] returns the welcome page's metadata and only the JavaScript notice for /", () => {
  expect(indexPage.title).toBe(WELCOME_TITLE);
  expect(getMetaContent("og:title")).toBe(WELCOME_TITLE);
  expect(indexPage.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(
    "https://taigu.tw/welcome",
  );
  expect(getMetaContent("og:url")).toBe("https://taigu.tw/welcome");
  expect(indexPage.body.textContent?.trim()).toBe(
    "Taigu 需要啟用 JavaScript 才能運作，請在瀏覽器設定中開啟。",
  );
  expect(indexPage.getElementById("root")?.innerHTML).toBe("");
});

test("[PUB-R8.1] returns the cover image and structured data for /", () => {
  expect(getMetaContent("og:image")).toBe("https://taigu.tw/cover.jpg");
  expect(getMetaContent("og:image:width")).toBe("1200");
  expect(getMetaContent("og:image:height")).toBe("900");
  expect(getMetaContent("og:site_name")).toBe("Taigu");

  const structuredData = [
    ...indexPage.querySelectorAll('script[type="application/ld+json"]'),
  ].map((script) => JSON.parse(script.textContent ?? ""));
  const typeToData = Object.fromEntries(
    structuredData.map((data) => [data["@type"], data]),
  );
  expect(
    typeToData.WebApplication.offers.map(
      ({ name, price, priceCurrency }: Record<string, string>) => ({
        name,
        price,
        priceCurrency,
      }),
    ),
  ).toEqual([
    { name: "Free", price: "0", priceCurrency: "TWD" },
    { name: "Standard", price: "65", priceCurrency: "TWD" },
  ]);
  expect(typeToData.Organization).toMatchObject({
    name: "Taigu",
    logo: "https://taigu.tw/logo-l.png",
    email: "taigu.tw@gmail.com",
  });
});

test("[PUB-R9.1] blocks the login and the pages that need login in robots.txt", () => {
  const lines = robotsTxt.split("\n").filter((line) => line.trim() !== "");

  expect(lines).toEqual([
    "User-agent: *",
    "Allow: /",
    "Disallow: /login",
    "Disallow: /settings",
    "Disallow: /records",
    "Disallow: /plans",
    "Disallow: /market",
    "Disallow: /market-index",
    "Disallow: /search",
    "Disallow: /earning-analysis",
    "Disallow: /handling-fee",
    "Sitemap: https://taigu.tw/sitemap.xml",
  ]);
});

test("[PUB-R10.1] lists the three public pages in the sitemap", () => {
  const sitemap = new DOMParser().parseFromString(sitemapXml, "application/xml");

  expect([...sitemap.querySelectorAll("loc")].map((loc) => loc.textContent)).toEqual([
    "https://taigu.tw/welcome",
    "https://taigu.tw/privacy-policy",
    "https://taigu.tw/terms-of-service",
  ]);
});
