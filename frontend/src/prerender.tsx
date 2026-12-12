// Entry of the SSR build that scripts/prerender.mjs runs in Node, so the pages it
// renders must not read browser-only globals while their modules load or render.

import type { ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router-dom";

import { PAGE_META_TAGS } from "./components/PageMeta/PageMeta";
import PrivacyPolicy from "./pages/PrivacyPolicy/PrivacyPolicy";
import TermsOfService from "./pages/TermsOfService/TermsOfService";
import Welcome from "./pages/Welcome/Welcome";
import { type PrerenderedPath } from "./publicPages";
import Env from "./utils/env";

const pathToPage: Record<PrerenderedPath, ReactElement> = {
  "/welcome": <Welcome />,
  "/privacy-policy": <PrivacyPolicy />,
  "/terms-of-service": <TermsOfService />,
};

export { PRERENDERED_PATHS } from "./publicPages";

// For a tree without <html>, React emits the hoisted <title>, <meta>, and <link> tags
// before the rest of the markup, starting with a preload link for each image.
const LEADING_HEAD_TAGS = /^(?:<title>[^<]*<\/title>|<(?:meta|link)\b[^>]*\/>)*/;
const IMAGE_PRELOAD = /<link rel="preload" as="image"[^>]*\/>/g;

type PageMetaTag = (typeof PAGE_META_TAGS)[number];

// Matches the tag with the line break and indentation before it.
function makeTagPattern(tag: PageMetaTag): RegExp {
  const element =
    "attribute" in tag
      ? `<${tag.tagName}\\b[^>]*\\b${tag.attribute}="${tag.value}"[^>]*>`
      : `<${tag.tagName}>[^<]*</${tag.tagName}>`;
  return new RegExp(`(?:\\n[ \\t]*)?${element}`, "g");
}

function countMatches(html: string, pattern: RegExp): number {
  return html.match(pattern)?.length ?? 0;
}

function replaceOnce(html: string, search: string, replacement: string): string {
  if (html.split(search).length !== 2) {
    throw new Error(`Expected exactly one ${search} in index.html`);
  }
  return html.replace(search, () => replacement);
}

function renderPage(path: PrerenderedPath): string {
  return renderToString(
    <StaticRouter location={path}>{pathToPage[path]}</StaticRouter>,
  );
}

/**
 * Renders the public page at `pagePath` into `template`, the built index.html: the
 * page's own metadata replaces the template's, and its markup fills `#root`.
 */
export function makePageHtml(template: string, pagePath: PrerenderedPath): string {
  const renderedPage = renderPage(pagePath);
  // The pattern also matches an empty prefix, so it always matches.
  const headTags = (renderedPage.match(LEADING_HEAD_TAGS) as RegExpMatchArray)[0];
  const body = renderedPage.slice(headTags.length);
  let html = template;
  for (const tag of PAGE_META_TAGS) html = html.replace(makeTagPattern(tag), "");

  // React adds a preload for every image, so below-the-fold images would compete with
  // the app's scripts, which render the page again anyway.
  html = replaceOnce(html, "</head>", `${headTags.replace(IMAGE_PRELOAD, "")}</head>`);
  html = replaceOnce(html, '<div id="root"></div>', `<div id="root">${body}</div>`);

  const head = html.slice(0, html.indexOf("</head>"));
  const canonical = `<link rel="canonical" href="${Env.siteOrigin}${pagePath}"/>`;
  if (
    countMatches(head, /<title>/g) !== 1 ||
    countMatches(html, /rel="canonical"/g) !== 1
  ) {
    throw new Error(`${pagePath} must have exactly one title and one canonical URL`);
  }
  if (!head.includes(canonical)) {
    throw new Error(
      `${pagePath} must declare ${Env.siteOrigin}${pagePath} as its canonical URL`,
    );
  }
  if (html.includes('name="robots"')) {
    throw new Error(`${pagePath} is public, so it must not carry a robots meta tag`);
  }
  return html;
}
