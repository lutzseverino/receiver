// The built site, for the tests that read or serve it. The full run shares
// its two standard builds. Other builds belong to the requesting process.
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertBuildGlobals, domGlobals } from "./dom-globals.ts";
import "./fixture.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));

export type BuiltSite = {
  dir: string;
  /** Every built HTML file, by its path under the output, such as
   * `es/projects/index.html`. */
  pages: string[];
  read(file: string): string;
};

/** The test posts, which only a test's build publishes. */
export const FIXTURE_POSTS = path.join(root, "test/fixtures/posts/");

const built = new Map<string, Promise<BuiltSite>>();
const ownedDirectories = new Set<string>();

function cleanBuilds() {
  for (const dir of ownedDirectories)
    rmSync(dir, { recursive: true, force: true });
  ownedDirectories.clear();
}

process.once("exit", cleanBuilds);

function buildDirectory() {
  const work = mkdtempSync(path.join(root, "node_modules/.site-build-"));
  ownedDirectories.add(work);
  return work;
}

/** Node runs this before forking test files. Publish only finished builds
 * and let the parent own their output until all the children have exited. */
export async function globalSetup(freshFixtureBuild = false) {
  const nodeEnv = process.env.NODE_ENV;
  try {
    let published: string;
    if (freshFixtureBuild) {
      published = path.join(buildDirectory(), "dist");
      cpSync(path.join(root, "dist"), published, { recursive: true });
    } else {
      published = (await buildSite(undefined)).dir;
    }
    const fixtures = await buildSite(FIXTURE_POSTS);
    process.env.RECEIVER_TEST_PUBLISHED_DIR = published;
    process.env.RECEIVER_TEST_FIXTURE_DIR = fixtures.dir;
  } catch (error) {
    cleanBuilds();
    throw error;
  } finally {
    // Astro defaults NODE_ENV to production during a build. Keep the
    // runner's environment for tests that start Astro's development server.
    if (nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = nodeEnv;
  }
}

/** The site built for production, or with `posts`, a folder of test posts,
 * in place of the published ones. */
export function builtSite({
  posts,
}: { posts?: string } = {}): Promise<BuiltSite> {
  const key = posts ?? "";
  let site = built.get(key);
  if (!site) {
    const sharedDir =
      posts === undefined
        ? process.env.RECEIVER_TEST_PUBLISHED_DIR
        : posts === FIXTURE_POSTS
          ? process.env.RECEIVER_TEST_FIXTURE_DIR
          : undefined;
    site = sharedDir
      ? Promise.resolve().then(() => readSite(sharedDir))
      : buildSite(posts);
    built.set(key, site);
  }
  return site;
}

async function buildSite(posts: string | undefined): Promise<BuiltSite> {
  const before = domGlobals();
  const { build } = await import("astro");
  const work = buildDirectory();
  const dir = path.join(work, "dist");
  await build({
    root,
    outDir: dir,
    cacheDir: path.join(work, "astro"),
    logLevel: "error",
    vite: {
      cacheDir: path.join(work, "vite"),
      ...(posts && { define: { __POSTS_DIRECTORY__: JSON.stringify(posts) } }),
    },
  });
  assertBuildGlobals(before);
  return readSite(dir);
}

function readSite(dir: string): BuiltSite {
  const pages = readdirSync(dir, { recursive: true, encoding: "utf8" })
    .map((file) => file.split(path.sep).join("/"))
    .filter((file) => file.endsWith(".html"))
    .sort();
  return {
    dir,
    pages,
    read: (file) => readFileSync(path.join(dir, file), "utf8"),
  };
}

/** The URL path a built page is served at: `es/projects/index.html` at
 * `/es/projects/`, `es/404.html` as it is. */
export function pagePath(file: string): string {
  return `/${file.replace(/(^|\/)index\.html$/, "$1")}`;
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8",
};

/** Serves the built site on this machine as GitHub Pages does: a folder's
 * `index.html`, and `/404.html` with status 404 for any missing address.
 * With `scripts: false`, a content security policy stops every page script,
 * as a browser without JavaScript would, while a test's own DevTools
 * evaluation still runs. It stops with the test process. */
export async function serveSite(
  site: BuiltSite,
  { scripts = true }: { scripts?: boolean } = {},
): Promise<string> {
  const server: Server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? "/", "http://localhost");
    const file = path.join(
      site.dir,
      decodeURIComponent(pathname).endsWith("/")
        ? `${pathname}index.html`
        : pathname,
    );
    let body: Buffer;
    let status = 200;
    try {
      if (!file.startsWith(site.dir)) throw new Error("outside the site");
      body = readFileSync(file);
    } catch {
      body = readFileSync(path.join(site.dir, "404.html"));
      status = 404;
    }
    response.writeHead(status, {
      "content-type":
        TYPES[status === 404 ? ".html" : path.extname(file)] ??
        "application/octet-stream",
      ...(scripts ? {} : { "content-security-policy": "script-src 'none'" }),
    });
    response.end(body);
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  // the server never keeps the test process alive
  server.unref();
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
