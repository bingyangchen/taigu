/// <reference types="vitest/config" />

import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import autoprefixer from "autoprefixer";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

// The oldest version of each browser the app supports, which are Vite's default build
// target.
const browserToMinVersion = {
  chrome: "111",
  edge: "111",
  firefox: "114",
  safari: "16.4",
  ios: "16.4",
};

// The dev images install the packages in /node_modules, outside this directory; Cloudflare
// Pages installs them inside it.
const NODE_MODULES_DIR = path.resolve(
  createRequire(import.meta.url).resolve("vite/package.json"),
  "../..",
);

export default defineConfig({
  // By default, Vite keeps its cache in node_modules in this directory. In dev, that would
  // create frontend/node_modules on the host.
  cacheDir: path.join(NODE_MODULES_DIR, ".vite"),
  plugins: [
    react(),
    VitePWA({
      strategies: "injectManifest",
      srcDir: "src",

      // Installed PWAs keep the worker at this URL and scope; a new URL would leave
      // them on the old worker.
      filename: "service-worker.ts",
      injectRegister: false,
      manifest: false,
      injectManifest: {
        // The page registers the worker as a classic script.
        rollupFormat: "iife",
        globPatterns: ["index.html", "assets/**/*"],

        // Videos stay on the network, and fonts are cached as pages use them
        // (architecture.md「Service Worker 的更新」).
        globIgnores: ["**/*.mp4", "**/*.woff2"],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      },
    }),
  ],
  css: {
    // The build's CSS minifier adds vendor prefixes, but the dev server does not
    // minify, so without this Safari would ignore properties such as `user-select`
    // during development.
    postcss: {
      plugins: [
        autoprefixer({
          overrideBrowserslist: Object.entries(browserToMinVersion).map(
            ([browser, version]) =>
              // Browserslist calls iOS Safari `ios_saf`.
              `${browser === "ios" ? "ios_saf" : browser} >= ${version}`,
          ),
        }),
      ],
    },
    preprocessorOptions: {
      // Every stylesheet loads the design tokens with `@use "styles" as ds;`.
      scss: { loadPaths: [fileURLToPath(new URL("./src", import.meta.url))] },
    },
  },

  build: {
    target: Object.entries(browserToMinVersion).map(
      ([browser, version]) => `${browser}${version}`,
    ),
    outDir: "build",
    sourcemap: false,
  },
  server: {
    host: "0.0.0.0",
    port: 3000,
    strictPort: true,

    // The browser loads the fonts from their package, and the dev server refuses to serve
    // files outside this directory unless they are allowed.
    fs: { allow: [".", NODE_MODULES_DIR] },

    // The reverse proxy forwards requests with its upstream name as the Host header.
    allowedHosts: ["frontend"],

    // The browser reaches the dev server through the HTTPS reverse proxy.
    hmr: { clientPort: 443 },
  },
  preview: {
    host: "0.0.0.0",
    port: 3000,
    strictPort: true,
    allowedHosts: ["frontend"],
  },
  test: {
    environment: "jsdom",
    setupFiles: ["src/setupTests.ts"],

    // Vitest skips CSS by default, and tokens.ts reads the design tokens from this
    // module's :export block, so tests would read empty tokens without it.
    css: { include: [/src\/styles\/tokens\.module\.scss$/] },

    // The cache keys a module on its own source, so a changed token in a Sass partial
    // would leave tests reading the tokens.module.scss compiled before the change.
    fsModuleCache: false,

    // The files scripts/sdd/frontend_scenarios.cjs counts as tests, so every scenario
    // a test claims also runs.
    include: [
      "src/**/__tests__/**/*.{js,jsx,ts,tsx}",
      "src/**/*.{spec,test}.{js,jsx,ts,tsx}",
    ],
    mockReset: true,

    // By default Vitest starts a worker for every core but one, which, with the main
    // process transforming modules for all of them and Docker's VM sharing the cores
    // with the host, left each test several times slower: the full suite took 51 s and
    // its slowest test 2.7 s, against 25 s and 0.4 s with half the cores.
    maxWorkers: "50%",

    // Every `vi.stubGlobal` is undone before the next test starts, so a forgotten
    // unstub leaks nothing, and a stub made in `beforeAll` never reaches a test.
    unstubGlobals: true,

    // Likewise every `vi.stubEnv`, such as a time zone or `NODE_ENV`.
    unstubEnvs: true,
  },
});
