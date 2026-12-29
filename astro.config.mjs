import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";
import assert from "node:assert/strict";
import { rename, rmdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { SITE_URL } from "./src/config.ts";
import { DEFAULT_LOCALE, LOCALES } from "./src/i18n/locales.ts";

// Shared builds run outside the channel-model tests' process. Check the
// same globals where discovery actually renders the cards.
const domGlobals = () =>
  ["HTMLElement", "Node"].map((name) =>
    Object.getOwnPropertyDescriptor(globalThis, name),
  );

/** Moves each language's NO SIGNAL page from `/<locale>/404/` to
 * `/<locale>/404.html`, beside the default locale's `/404.html`. */
const noSignalPages = {
  name: "no-signal-pages",
  hooks: {
    "astro:build:done": async ({ dir }) => {
      for (const locale of LOCALES.filter((l) => l !== DEFAULT_LOCALE)) {
        const folder = new URL(`${locale}/404/`, dir);
        await rename(
          fileURLToPath(new URL("index.html", folder)),
          fileURLToPath(new URL(`${locale}/404.html`, dir)),
        );
        await rmdir(fileURLToPath(folder));
      }
    },
  },
};

export default defineConfig({
  site: SITE_URL,
  output: "static",
  trailingSlash: "always",
  // keep HTML-aware whitespace compression, so inline elements on separate
  // lines keep the space between them
  compressHTML: true,
  prefetch: false,
  integrations: [
    react(),
    noSignalPages,
    {
      name: "discovery",
      hooks: {
        "astro:build:done": async ({ dir }) => {
          const before =
            process.env.SITE_PROJECTS === "fixture" && domGlobals();
          const { buildDiscovery } =
            await import("./src/lib/discovery-build.ts");
          await buildDiscovery(dir);
          if (before)
            assert.deepEqual(
              domGlobals(),
              before,
              "the card build leaves DOM globals alone",
            );
        },
      },
    },
  ],
  vite: {
    plugins: [tailwindcss()],
    // the published posts' folder (src/data/posts.ts); only a test's build
    // points it elsewhere
    define: {
      __POSTS_DIRECTORY__: JSON.stringify(
        fileURLToPath(new URL("./posts/", import.meta.url)),
      ),
    },
  },
});
