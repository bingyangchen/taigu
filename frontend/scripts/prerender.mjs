// Prerenders the public pages after `vite build`.

import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { build } from "vite";

const BUILD_DIR = path.resolve("build");

// Inside this project, so that Node finds the packages the SSR bundle imports. If this were
// in node_modules, a build in the dev container would create frontend/node_modules on the
// host.
const SSR_DIR = path.join(BUILD_DIR, ".prerender");

try {
  await build({
    logLevel: "warn",
    build: { ssr: "src/prerender.tsx", outDir: SSR_DIR, copyPublicDir: false },
  });
  const { PRERENDERED_PATHS, makePageHtml } = await import(
    pathToFileURL(path.join(SSR_DIR, "prerender.js")).href
  );
  const template = await readFile(path.join(BUILD_DIR, "index.html"), "utf8");
  for (const pagePath of PRERENDERED_PATHS) {
    const html = makePageHtml(template, pagePath);
    const outputFile = `${pagePath.slice(1)}.html`;
    await writeFile(path.join(BUILD_DIR, outputFile), html);
    console.log(
      `✔ ${pagePath} -> build/${outputFile} (${Buffer.byteLength(html)} bytes)`,
    );
  }
} finally {
  await rm(SSR_DIR, { recursive: true, force: true });
}
