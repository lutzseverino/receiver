// The display's font and its coverage of the built HTML layer.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fromHtml } from "hast-util-from-html";
import { encodeMailTarget } from "../src/lib/email.ts";
import { checkGlyphs } from "../src/lib/glyph-coverage.ts";
import { bigText } from "../src/receiver/draw.ts";
import { displayText, glyph, uncovered } from "../src/receiver/font.ts";
import { builtSite, FIXTURE_POSTS } from "./support/site.ts";

test("typographic punctuation maps to ASCII", () => {
  assert.equal(
    displayText("“Quoted” — ‘aside’ – and… more"),
    "\"Quoted\" - 'aside' - and... more",
  );
});

test("the font covers letters, digits, the approved Spanish and Catalan glyphs, and the mapped punctuation", () => {
  assert.deepEqual(
    uncovered(
      "Jasper Lutz Severino: ¿qué? ¡sí! «año» Ñ ç Ç l·l 1º 2ª à è ò ú ü ï — “x” …",
    ),
    [],
  );
});

test("the font lacks emoji, tildes and braces", () => {
  assert.deepEqual(uncovered("a ~ {b} 😀 ~"), ["~", "{", "}", "😀"]);
});

test("large text reports one fallback for a supplementary character and keeps both cells", () => {
  const fallbacks = new Set<string>();
  const draw = (text: string) => {
    const dots: number[][] = [];
    bigText(
      {
        glyph: (ch) => glyph(ch, (missing) => fallbacks.add(missing)),
        plot: (x, y, brightness) => dots.push([x, y, brightness]),
      },
      text,
      2,
      0,
      0,
      1,
      { p: 0.6, seed: 1 },
    );
    return dots;
  };
  assert.deepEqual(draw("A😀B"), draw("A??B"));
  assert.deepEqual([...fallbacks], ["😀"]);
});

test("parsed page text, alt and data values report missing glyphs with context", () => {
  const page = fromHtml(
    `<script data-label="Script ☃ label">Unrendered {</script>
    <style data-label="Style ☂ label">Unrendered }</style>
    <script data-cf-beacon='{"token":"Beacon ♠ token"}'></script>
    <p data-lead="Lead &#x2192; here">A snowman &#9731; here</p>
    <img alt="An umbrella ☂ here">
    <button data-off="Toggle &#126; here" data-2="Status &clubs; here">Sound</button>
    <form data-mail="${encodeMailTarget({ to: "a@example.com", subject: "Mail 😀 here" })}"></form>`,
    { fragment: true },
  );
  assert.throws(
    () => checkGlyphs("es/404.html", page),
    (error: Error) => {
      assert.match(error.message, /es\/404\.html/);
      const problems = error.message.split("\n").slice(1);
      const expected = [
        ['"☃" (U+2603)', "Script ☃ label"],
        ['"☂" (U+2602)', "Style ☂ label"],
        ['"♠" (U+2660)', "Beacon ♠ token"],
        ['"☃" (U+2603)', "A snowman ☃ here"],
        ['"→" (U+2192)', "Lead → here"],
        ['"☂" (U+2602)', "An umbrella ☂ here"],
        ['"~" (U+007E)', "Toggle ~ here"],
        ['"♣" (U+2663)', "Status ♣ here"],
        ['"😀" (U+1F600)', "Mail 😀 here"],
      ] as const;
      assert.equal(problems.length, expected.length, error.message);
      for (const [glyph, nearby] of expected)
        assert.ok(
          problems.some(
            (line) => line.includes(glyph) && line.includes(nearby),
          ),
          error.message,
        );
      return true;
    },
  );
});

test("the built site covers localized NO SIGNAL pages and fixture posts", async () => {
  const { pages } = await builtSite({ posts: FIXTURE_POSTS });
  for (const page of [
    "ca/404.html",
    "es/404.html",
    "blog/long-wave/index.html",
  ])
    assert.ok(pages.includes(page), page);
});

test("a real build rejects unsupported text on a rendered post page", async () => {
  const posts = await mkdtemp(path.join(tmpdir(), "receiver-glyphs-"));
  try {
    await writeFile(
      path.join(posts, "glyph-probe.md"),
      "---\ntitle: Glyph probe\ndate: 2026-10-28\nsummary: A fixture post.\ntags: [fixture]\n---\n\nA snowman ☃ here.\n",
    );
    await assert.rejects(builtSite({ posts }), (error: Error) => {
      assert.match(error.message, /blog\/glyph-probe\/index\.html/);
      assert.match(error.message, /"☃" \(U\+2603\)/);
      assert.match(error.message, /A snowman ☃ here/);
      return true;
    });
  } finally {
    await rm(posts, { recursive: true, force: true });
  }
});
