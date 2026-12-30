# Development

This guide covers setting up, validating, and maintaining this repository.

## Setup and validation

The repository root is the site, an Astro project built to static HTML.
[ADR 0001](../adr/0001-draw-real-pages-on-the-display.md) records its
architecture: every channel is a real page whose HTML layer reads on its own
in the plain style.

Prerequisites:

- Git.
- Node.js 24 or 26.
- pnpm 11, the version `package.json`'s `packageManager` names.
- Chrome or Chromium, which the browser tests drive. They find
  `google-chrome-stable`, `google-chrome`, `chromium` or `chromium-browser` on
  `PATH`, or the macOS app; set `SITE_BROWSER` to another executable.

After cloning, install the site's dependencies and the pinned Repository
Standards CLI from the repository root:

```sh
pnpm install
npm ci --ignore-scripts --prefix .repo-standards/runtime
```

The site uses these tools: Astro 7 with React 19 for static rendering,
Tailwind CSS 4 and shadcn CLI 4 (Base UI) for the form controls, mdast and
sharp for the posts' Markdown and their build-time dithered images, TypeScript 6
checked with `astro check`, oxlint 1, Prettier 3 with
`prettier-plugin-astro`, Node's test runner, `node --test`, and axe-core for
the accessibility audit. Commands, from the repository root:

| Command                             | What it does                                                          |
| ----------------------------------- | --------------------------------------------------------------------- |
| `pnpm dev`                          | Serves the site at `http://localhost:4321`, with the pseudo-locale.   |
| `pnpm build`                        | Builds the static site into `dist/`.                                  |
| `pnpm preview`                      | Serves `dist/`.                                                       |
| `pnpm check`                        | Type-checks the site with `astro check`.                              |
| `pnpm lint`                         | Lints with oxlint; warnings fail.                                     |
| `pnpm format`, `pnpm format:check`  | Formats, or checks the formatting of, the site's files with Prettier. |
| `pnpm test`                         | Runs `test/*.test.ts` with concurrency based on available CPUs.       |
| `pnpm ui:add <component...>`        | Adds shadcn components to `src/components/ui/`.                       |
| `pnpm ui:update`                    | Refreshes the installed shadcn components.                            |
| `pnpm ui:check`                     | Fails when `src/components/ui/` differs from its recorded checksums.  |
| `pnpm i18n:source <locale> <id...>` | Records that the named translations are current.                      |

Before requesting review, run both checks from the repository root; each must
pass:

```sh
pnpm validate
.repo-standards/runtime/node_modules/.bin/repo-standards check --json
```

`pnpm validate` runs `ui:check`, `check`, `lint` and `format:check` in parallel
and waits for all four to pass. It then runs `pnpm test --build`, which runs
`pnpm build` before the tests. With `SITE_PROJECTS=fixture`, tests take a
private copy of that fresh `dist/` for the published pages. With live project
data, tests build their own published pages from the fixture. The `Validate`
workflow runs on Node.js 24 and 26 for every pull request.

## Projects

The projects channel shows the repositories `src/data/projects.yaml` lists,
in its order; an entry is a public repository as `owner/repo`, with
`featured: true` for the one that carries the ON AIR mark. Every build and
development server reads each one's README on its default branch and its
GitHub metadata. The README's header gives the name (its `<h1>` or level-1
heading), the tagline (its first `<p>`) and the stack (its `img.shields.io`
badges' alt text); the paragraphs after the header give the lead. GitHub
gives the latest release, the last push, the homepage and the creation year.
A README without a tagline shows the repository's description, and one
without a name the repository's name.

To show a logo, commit the image in `src/assets/logos/` and set `logo` to
its filename in the allowlist entry, for example `logo: repo-standards.png`.
Choose a light mark on a transparent background for the dark plain page.
The build crops to the lit shape and embeds the plain image and the display's
dots in the HTML. A missing file or one that cannot be decoded as an image
fails the build, naming the file and repository. Omit `logo` to leave the
preview card and hero entirely to the words. README images, badges and
avatars never supply a logo.

The build uses the `GITHUB_TOKEN` its environment provides, as workflows do;
without one, GitHub's unauthenticated limit of 60 requests an hour applies,
and a build makes three requests per project. A missing or private repository,
a failed request, or a project with neither a tagline nor a description
fails the build, naming the repository. An archived repository is left out,
with a warning naming it.

With `SITE_PROJECTS=fixture`, as the `Validate` workflow sets it, `pnpm build`
and `pnpm dev` read the committed fixture in `test/fixtures/github/` instead: the five repositories' READMEs as
of 2026-11-01 and their GitHub metadata as of 2026-11-02.

## Tests

The tests use Node's test runner with no test framework. `scripts/test.ts`
starts the longer browser files first, with each file in its own process.
Standalone `pnpm test` builds the site once with published posts and once
with fixture posts. Test files share the two outputs for reads and serving.
Each run owns fresh temporary outputs under `node_modules/` and removes them
on exit. A direct `node --test test/<name>.test.ts` builds what that file
needs. A test supplying its own posts folder always runs a local build,
including the tests that expect a build to fail.

Each successful test build checks that the global property descriptors of
`HTMLElement` and `Node` survive the full Astro build unchanged. When validation
reuses the published fixture output, it preloads the check in the `pnpm build`
process. Reading the finished files in a test cannot detect a leak in the
builder.

Headless Chromium renders WebGL in software. Competing browsers can push the
first frame past the 1,500 ms startup deadline. The runner and
`receiver.test.ts` both use Node's `availableParallelism()`, including when
Receiver runs directly. Receiver takes one file slot and opens a browser per
active group. Each other browser file opens one browser.

| Available CPUs | Concurrent files | Concurrent Receiver groups | Peak browsers |
| -------------- | ---------------- | -------------------------- | ------------- |
| 1–7            | 1                | 1                          | 1             |
| 8–11           | 2                | 1                          | 2             |
| 12–15          | 3                | 2                          | 4             |
| 16 or more     | 4                | 3                          | 6             |

Every built or served site reads the projects from the fixture, and no test
reaches GitHub. `readme.test.ts` and `projects.test.ts` check what each README
and GitHub answer gives a project, and how the allowlist and failures are
handled. `build.test.ts` reads the built HTML: every route in every locale,
its `lang`, headings, landmarks and navigation, its canonical and `hreflang`
links, the projects and their pages, the absence of the channel
frequencies, the email address and unlisted repositories, and the deferred
analytics beacon with its configured public token. `plain-pages.test.ts`, `reply.test.ts` and
`language.test.ts` drive a headless browser through the Chrome DevTools
Protocol over Node's own WebSocket (`test/support/browser.ts`), with no
browser package. They check every page without JavaScript at 320, 360 and
390 px and on a desktop, audit every page with axe-core's WCAG 2.2 A and AA
rules, and exercise the reply page's script and the first-visit language
redirect. For each width the plain-page checks navigate one tab through all
pages, loading a fresh document for each. The layout checks disable JavaScript.
The audit uses separate tabs and a content security policy that stops page
scripts, since axe needs the tab's timers.

The production build has no posts, as the site launches. `wire.test.ts`
uses the build from the test posts in `test/fixtures/posts/` to check
the wire, the post pages, their dithered image and the feeds,
parsing each feed as XML in the browser, and that the production build holds
none of them. `posts.test.ts` checks each construct a post may and may not use,
the front matter, translations, reading time and the dithering itself.

A classic inline head script covers eligible full loads with the display's
near-black background until the first completed draw. The HTML layer remains
in the accessibility tree. Keyboard focus during startup reveals the plain
page. Recovery runs independently of the receiver download: detected failures
reveal immediately, and a stalled attempt is abandoned 1,500 ms after the
head gate activates, at the first runnable opportunity. Late imports and
workers cannot cover the recovered page; DISPLAY permits an explicit retry.
The `receiver:gate`, `receiver:first-frame` and `receiver:plain` performance
marks record the handoff and recovery. `startup.test.ts` exercises startup
stalls, cancellation, focus, first draw and post-start failure in the browser.

The receiver rasterises its dots, light map and unchanged WebGL shader in an
OffscreenCanvas worker where available. Layout, input and stepped effect
scheduling stay on the page. Only the newest pending frame is presented, so
a slow renderer cannot queue obsolete intro frames. Browsers without
OffscreenCanvas use the same raster and shader on the page; a worker that
cannot start leaves the HTML layer readable.

`receiver.test.ts` drives the receiver on the display, which the headless
browser draws with software WebGL: the intro and its skipping, tuning and
history, the keyboard and the pointer, NO SIGNAL, reduced motion, the plain
page without WebGL, the remembered settings in every storage state, the
loop's sleep, the 80 KB gzipped budget for the site's JavaScript, and the
audit with the display running. Up to three groups of receiver checks run
in parallel, each with its own browser and profile. The display audit
always distributes all 60 page and width pairs across three groups, even
when the groups run one at a time. The receiver tests
read the display through its `inspect()`, driven by `test/support/display.ts`.
Inspection records the characters drawn with the fallback glyph, including
in script-drawn chrome. The receiver tests check that ordinary frames use none.
`channels.test.ts` uses the site with test posts and checks each
channel's layout on the display: home's log and its reception effect's idle
rate, the projects split, its preview card and the row wipe, the wire's
columns and its teleprinter, reply filling the display at every width,
keyboard focus in each layout, reduced motion and the audit of the wire's
pages. `row-reveal.test.ts` checks the wire and projects reveals' visible
cells, head positions and pacing in Node without a browser.
`portrait.test.ts` checks the reply portrait's build-time dithering.
`glyphs.test.ts` covers the font's punctuation mapping and the build's glyph
coverage check.

## Translations

The site follows repo-standards.com's model, its
[ADR 0030](https://github.com/lutzseverino/repo-standards/blob/main/docs/adr/0030-localize-the-site-through-mf2-catalogs.md):
English at the root, Spanish and Catalan under `/es/` and `/ca/` with the
English paths. Every interface string is a MessageFormat 2 message in
`src/i18n/messages/<locale>/<area>.json`, and longer text is a Markdown file
in `src/i18n/prose/<locale>/`. Pages reach both only through
`format(locale, id, values)` in `src/i18n/format.ts`, where a prose file's ID
is `prose.<name>`; it throws on any gap instead of falling back.

An English message is a plain string; a Spanish or Catalan one is
`{ "message": ..., "source": ... }`, where `source` is the hash of the English
message it translates, and a translated prose file records the hash of the
whole English file in its front matter. To change a string, change it in all
three languages in the same pull request, then record each translation you
updated with `pnpm i18n:source <locale> <area.key | prose/name>...`.
`translations.test.ts` fails on a missing, extra or stale translation. The
owner reviews the three languages of every interface string before merge.

The display's dot font (`src/receiver/font.ts`) maps typographic dashes,
quotes and ellipses to ASCII. After rendering, `pnpm build` checks the text,
image alt text and data attributes of every built HTML page, skipping script
and style code and decoding the reply page's mail target. A missing glyph
fails the build with the page, character, code point and nearby text. The check
uses discovery's HTML parse and covers copy where it appears on the page.

The development server also serves a pseudo-locale, `en-XA`, under `/en-xa/`:
every text wrapped in `⟦ ⟧` and padded by about 30%, so text that skipped the
catalogs or overflows its box shows. It is never built.

## Posts

A post is a Markdown file in `posts/`, published when it merges: there is no
draft flag. `<slug>.md` is the post, in English; `<slug>.es.md` and
`<slug>.ca.md` are its optional translations. Every file opens with the same
front matter, and a translation keeps its post's date:

```markdown
---
title: Long wave
date: 2026-10-28
summary: One sentence for the feed and the page's description.
tags: [design]
---
```

A post may use paragraphs, headings, unordered and ordered lists, block
quotes, fenced code blocks, links and images, with emphasis, strong and inline
code; the display draws those last three as plain text. Anything else, such as
a table, a footnote, raw HTML, a nested list or an indented code block, fails
the build, naming the file, the construct and its line. An image is a file
beside the posts, such as `![The dial at night](./images/dial.png)`; the build
dithers it to the display's two colours at the size the display shows it and
serves it at `/blog/<slug>/<name>.png`. The wire's interface text, the empty
state, the EN mark, the month abbreviations and the reading time, is in the
`wire` catalogs.

Each language has an RSS 2.0 feed at `/rss.xml`, `/es/rss.xml` and
`/ca/rss.xml`, with the posts its wire lists in full; every page's head links
its language's feed. Tests build the site from `test/fixtures/posts/` through
`builtSite({ posts })` in `test/support/site.ts`; no other build reads them.

## The portrait

Reply's portrait is `src/assets/portrait.png`, the owner's photo with its
background removed. The build Atkinson-dithers it (`src/lib/portrait.ts`) at
every size the display draws it, 40 to 152 dots square in steps of a row,
and serves each at `/portrait/<size>.png`; the reply page shows the largest.
To change the portrait, replace the file with another cutout on a
transparent background, square or with the face in its upper part.

## Generated shadcn source

`src/components/ui/` holds unmodified shadcn registry output, and
`registry-manifest.json` its checksums; never edit, format or rename those
files by hand. Pages import the components through `src/components/app/`, and
styling shared by every component of a kind targets its `data-slot` in
`src/styles/global.css`.

## Discovery

The shared head reads the page's title, description, locale and optional
project or post into Open Graph, Twitter and escaped JSON-LD. After HTML is
built, `src/lib/discovery-build.ts` writes robots, the sitemap with
reciprocal language links, `llms.txt`, Markdown alternates for pages without
an endpoint, cards and icons. Routes and page copy come from that build,
including fixture posts in tests. NO SIGNAL pages have alternates and cards
but remain outside the sitemap.

Markdown alternates use `/index.md` for home and `<page>.md` elsewhere,
including `/es.md` and `/ca.md` for those home pages. They all stay English:
an Astro endpoint writes each post's alternate from the English post's
parsed Markdown and published images, including at the paths of its
translations. Other pages use the English HTML layer's `main`. Reply uses
only a link to `/contact/`. Its card likewise omits the address. Cards are
1200×630 PNGs, using the receiver's generic text layout and shared dot
glyphs; long pages show the opening screen. The localized manifest and card
alt text use the `copy` catalogs. `discovery.test.ts` checks the published
files and rejects all three address forms in agent surfaces, structured data
and feeds.

## Deployment

`.github/workflows/deploy-site.yml` builds on pushes to `main` and daily at
04:23 UTC. The build reads live project data with the built-in GitHub token;
only Validate uses fixtures. Build and deploy share the `github-pages`
concurrency group without cancelling a run in progress. A failed build leaves
the previous deployment live.

The build job has `contents: read` and `pages: read`; deploy has `pages: write`
and `id-token: write`. After a successful deploy, a separate job with only
`actions: write` reads this run's workflow ID and enables it through GitHub's
API. It makes no commits and uses no repository secrets. Failure of that step
fails the run; failure of the build or deploy skips it. The owner should enable
GitHub Actions email notifications for failed workflows. Enabling an active
workflow is not documented to reset GitHub's 60-day inactivity clock: a dated
follow-up under `/srv/dev/projects/handoffs/receiver/` checks its state and
continuing scheduled runs 60 days after the first deploy.

Pages uses the Actions source and `lutzseverino.com` as its custom domain in
repository settings, with no `CNAME` file. HTTPS enforcement follows certificate
issuance. Account steps for the owner's supervised local Codex computer-use
agent are in
`/srv/dev/projects/handoffs/receiver/deploy-account-steps-2026-11-02.md`:
GitHub account domain verification **before** Cloudflare serving DNS records,
then Web Analytics before merge; Search Console and Bing sitemap submission
only after deployment. The public analytics token is committed to
`src/config.ts` before merge. Delete the account handoff after its steps are
reported complete. Issue #13 stays open until deployment, the first scheduled
run, analytics, search-console reports and deployed Lighthouse checks are
recorded.
