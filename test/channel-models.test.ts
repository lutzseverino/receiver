import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { textLines } from "../src/receiver/layout.ts";

import { LOCALES, localePath, type SiteLocale } from "../src/i18n/locales.ts";
import { CHANNELS } from "../src/lib/channels.ts";
import {
  backLine,
  backLink,
  readPage,
} from "../src/receiver/channels/common.ts";
import { readHome } from "../src/receiver/channels/home.ts";
import { readProjects } from "../src/receiver/channels/projects.ts";
import { readReply } from "../src/receiver/channels/reply.ts";
import { readWire } from "../src/receiver/channels/wire.ts";
import { builtSite, FIXTURE_POSTS, pagePath } from "./support/site.ts";

const parsePage = (html: string, pathname: string) =>
  readPage(parseHTML(html).document as unknown as Document, pathname);

const domGlobals = () =>
  ["HTMLElement", "Node"].map((name) =>
    Object.getOwnPropertyDescriptor(globalThis, name),
  );

test("the generic display layout draws linked text in Node without installing DOM globals", () => {
  const before = domGlobals();
  const { document } = parseHTML(
    '<main><p>Read <a href="/blog/">the wire</a>.</p></main>',
  );
  const main = document.querySelector("main") as unknown as HTMLElement;
  const lines = textLines(main, 40);
  assert.equal(
    lines[0]?.segments.map((segment) => segment.text).join(""),
    "Read the wire.",
  );
  assert.equal(
    lines[0]?.segments.find((segment) => segment.target)?.target,
    main.querySelector("a"),
  );
  assert.deepEqual(domGlobals(), before);
});

test("the channel key finds the real back link in reordered navigation", () => {
  const html =
    '<header><nav><a data-channel="wire" href="/es/blog/">Cable</a><a data-channel="home" href="/es/">Inicio</a><a data-channel="reply" href="/es/contact/">Respuesta</a><a data-channel="projects" href="/es/projects/">Proyectos</a></nav></header><main><h1>A project</h1></main>';
  const page = parsePage(html, "/es/projects/example/");
  const target = page.main.ownerDocument.querySelector(
    'a[href="/es/projects/"]',
  );
  assert.ok(target);
  assert.equal(page.channelLink("projects"), target);
  assert.equal(backLink(page), target);
  assert.equal(backLine(page)?.segments[0]?.target, target);
  assert.equal(backLink(parsePage(html, "/es/projects/")), undefined);
  const missing = html.replace("<main>", '<main data-signal="none">');
  assert.equal(
    backLink(parsePage(missing, "/es/projects/missing/")),
    undefined,
  );
});

test("the project stack keeps punctuation within an item and stays inline in cards", () => {
  const { main } = parsePage(
    '<main><h1>A project</h1><p class="tagline">Tools</p><dl><div data-fact="stack"><dt>Stack</dt><dd><ul class="stack"> <li> <span>Tools · Runtime, v2</span>  ·  </li><li> <span>C++</span> </li> </ul></dd></div></dl></main>',
    "/projects/example/",
  );
  assert.deepEqual(readProjects(main).detail?.stack, [
    "Tools · Runtime, v2",
    "C++",
  ]);
  assert.ok(
    textLines(main, 40).some(
      (line) =>
        line.segments.map((segment) => segment.text).join("") ===
        "Tools · Runtime, v2 · C++",
    ),
  );
});

test("reply draws only the paragraphs marked for its display", () => {
  const { main } = parsePage(
    '<main><p class="name">Name</p><p data-reply-words>On the display</p><p>Plain page only</p><p data-reply-words>Also on the display</p></main>',
    "/contact/",
  );
  assert.deepEqual(readReply(main).words, [
    "On the display",
    "Also on the display",
  ]);
});

for (const posts of [undefined, FIXTURE_POSTS]) {
  const build = posts ? "with fixture posts" : "with the empty wire";
  test(`every built HTML page ${build} supplies a complete display model`, async (t) => {
    const beforeBuild = domGlobals();
    const site = await builtSite({ posts });
    assert.deepEqual(
      domGlobals(),
      beforeBuild,
      "the card build leaves DOM globals alone",
    );
    const paths = new Set(site.pages.map(pagePath));
    for (const file of site.pages) {
      await t.test(file, () => {
        const pathname = pagePath(file);
        const html = site.read(file);
        const page = parsePage(html, pathname);
        const locale = page.main.ownerDocument.documentElement
          .lang as SiteLocale;
        const noSignal = file.endsWith("404.html");
        assert.ok(page.heading?.textContent?.trim(), "page heading");
        assert.equal(page.signal, !noSignal);
        for (const channel of CHANNELS) {
          const link = page.channelLink(channel.id);
          assert.ok(link && link.textContent?.trim(), `${channel.id} label`);
          assert.equal(
            link.getAttribute("href"),
            localePath(locale, channel.path),
          );
        }
        for (const name of ["sound", "plain", "display"] as const) {
          const button = page.control(name);
          assert.ok(button && button.textContent?.trim(), `${name} control`);
          if (name === "sound")
            assert.ok(button.dataset.on?.trim() && button.dataset.off?.trim());
        }
        const available = LOCALES.filter((other) =>
          paths.has(localePath(other, page.path)),
        );
        assert.deepEqual(
          page.languages.map((link) => link.getAttribute("hreflang")),
          available,
        );
        for (const [i, link] of page.languages.entries()) {
          const other = available[i]!;
          const href = link.getAttribute("href");
          assert.ok(href && link.textContent?.trim());
          const target = new URL(href, `https://example.test${pathname}`);
          assert.equal(target.searchParams.get("locale"), other);
          assert.equal(target.pathname, localePath(other, page.path));
          assert.equal(
            link.getAttribute("aria-current") === "page",
            other === locale,
          );
        }
        if (noSignal) {
          assert.equal(page.channel, undefined);
          assert.ok(textLines(page.main, 40).length);
          return;
        }

        assert.ok(page.channel, "channel");
        const list = page.path === page.channel.path;
        switch (page.channel.id) {
          case "home": {
            const { words, log } = readHome(page.main);
            assert.ok(words.length, "name");
            assert.ok(log.length && log.every(Boolean), "log");
            break;
          }
          case "projects": {
            const { detail, projects, openLabel } = readProjects(page.main);
            if (list) {
              assert.equal(detail, null);
              assert.ok(
                projects.length && openLabel,
                "project entries and OPEN label",
              );
            } else {
              assert.ok(detail, "project detail");
              assert.equal(projects.length, 0);
            }
            for (const project of detail ? [detail] : projects) {
              assert.ok(
                project.name && project.tagline,
                "project name and tagline",
              );
              assert.ok(
                project.stack.length && project.stack.every(Boolean),
                "stack items",
              );
              for (const key of ["since", "release", "updated"]) {
                const fact = project.facts.find((fact) => fact.key === key);
                assert.ok(fact?.label && fact.value, key);
              }
              assert.ok(project.source?.getAttribute("href"), "project source");
              if (list)
                assert.ok(
                  paths.has(project.open?.getAttribute("href") ?? ""),
                  "project detail link",
                );
            }
            break;
          }
          case "wire": {
            const { article, empty, years } = readWire(page.main);
            if (!list) {
              assert.ok(article && textLines(article, 40).length, "post body");
            } else if (!posts) {
              assert.ok(empty, "empty wire message");
              assert.equal(years.length, 0);
            } else {
              assert.ok(years.length && !empty && !article, "wire year list");
              for (const { year, posts } of years) {
                assert.ok(year && posts.length);
                for (const { link, date, language } of posts) {
                  assert.ok(
                    link && link.textContent?.trim() && date,
                    "post title and date",
                  );
                  assert.ok(
                    paths.has(link.getAttribute("href") ?? ""),
                    "post link",
                  );
                  if (link.hasAttribute("hreflang"))
                    assert.ok(language, "language mark");
                }
              }
            }
            break;
          }
          case "reply": {
            const { name, words, ways, message, send, status, portrait } =
              readReply(page.main);
            assert.ok(
              name && words.length >= 2 && words.every(Boolean),
              "reply name and words",
            );
            assert.ok(
              ways.length >= 2 && ways.every((way) => way.label && way.address),
              "reply addresses",
            );
            assert.ok(
              message && send?.textContent?.trim() && status && portrait,
              "transmit box and portrait",
            );
            break;
          }
        }
      });
    }
  });
}
