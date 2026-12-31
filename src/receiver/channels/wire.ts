// The wire on the display, as round 13 settles it (prototype/VERDICTS.md): a
// teleprinter. The list sits in columns, the title left and the date right,
// grouped under the year with no header line, the titles in the posts' text
// column and the ► in the margin; an untranslated post shows EN, and with
// no posts the wire reads NO TRAFFIC. The print head waits under the last
// dispatch. Whatever the wire shows after a tune prints row by row, a head
// running ahead of the text.
import { displayLabel } from "../font.ts";
import { wrapText } from "../draw.ts";
import {
  textLines,
  type ChannelLayout,
  type Grid,
  type LayoutContext,
  type Line,
} from "../layout.ts";
import { rowReveal } from "./row-reveal.ts";
import { BLINK_MS, backLine, textOf } from "./common.ts";

/** How long the teleprinter takes to print a row. */
export const PRINT_ROW_MS = 38;

export function readWire(main: HTMLElement) {
  return {
    article: main.querySelector<HTMLElement>("article"),
    empty: displayLabel(main.querySelector(".empty")?.textContent),
    years: [...main.querySelectorAll(".year")].map((section) => ({
      year: textOf(section.querySelector("h2")),
      posts: [...section.querySelectorAll("li")].map((item) => ({
        link: item.querySelector<HTMLAnchorElement>("a[href]"),
        date: displayLabel(item.querySelector("time")?.textContent),
        language: displayLabel(item.querySelector(".language")?.textContent),
      })),
    })),
  };
}

/** The list's lines `width` wide: each year, then its posts a row apart. A
 * title that doesn't fit beside its date wraps above it. */
function listLines(
  { empty, years }: ReturnType<typeof readWire>,
  width: number,
): Line[] {
  const blank = { segments: [] };
  const lines: Line[] = empty
    ? [{ segments: [{ text: empty, brightness: 0.8 }] }, blank]
    : [];
  years.forEach(({ year, posts }, i) => {
    if (i > 0) lines.push(blank);
    lines.push({ segments: [{ text: year, brightness: 0.4 }] }, blank);
    for (const { link, date, language } of posts) {
      if (!link) continue;
      const mark = language ? `${language}  ` : "";
      const right = mark.length + date.length;
      const titles = wrapText(displayLabel(link.textContent), width).map(
        // the titles, as round 13 draws them, are not underlined
        (text) => ({ text, brightness: 0.78, target: link, underline: false }),
      );
      const beside =
        titles.length === 1 && titles[0]!.text.length <= width - right - 3
          ? titles.pop()!
          : null;
      lines.push(
        ...titles.map((title) => ({ segments: [title] })),
        {
          segments: [
            ...(beside ? [beside] : []),
            {
              text: " ".repeat(width - (beside?.text.length ?? 0) - right),
              brightness: 0,
            },
            ...(mark ? [{ text: mark, brightness: 0.5 }] : []),
            { text: date, brightness: 0.38 },
          ],
        },
        blank,
      );
    }
  });
  return lines;
}

export function wireLayout(context: LayoutContext): ChannelLayout {
  let printAt: number | null = null;
  let printedRow = -1;
  let dispatches: Line[] | null = null;

  const reveal = (grid: Grid, now: number) =>
    rowReveal(grid, now, printAt, PRINT_ROW_MS, "cell");

  return {
    claims: (page) => page.signal && page.channel?.id === "wire",
    lines(page, width) {
      const wire = readWire(page.main);
      if (!wire.article) {
        dispatches = listLines(wire, width);
        return dispatches;
      }
      dispatches = null;
      const back = backLine(page);
      return [
        ...(back ? [back, { segments: [] }] : []),
        ...textLines(wire.article, width),
      ];
    },
    mask: (grid, now) => reveal(grid, now)?.mask ?? null,
    draw(grid, _page, now) {
      const { top, bottom, left } = grid.body;
      if (dispatches) {
        const hovered = grid.hover;
        if (hovered && hovered !== document.activeElement) {
          const index = dispatches.findIndex((line) =>
            line.segments.some((segment) => segment.target === hovered),
          );
          const row = top + index - grid.scroll;
          if (index >= 0 && row >= top && row <= bottom)
            grid.put(left - 2, row, "►", 1);
        }
        const r = top + dispatches.length - grid.scroll;
        if (
          r >= top &&
          r <= bottom &&
          (grid.still || Math.floor(now / BLINK_MS) % 2 === 0)
        )
          grid.put(left, r, "█", 0.45);
      }
      const head = reveal(grid, now)?.head;
      if (head) {
        grid.saw("print");
        const { col, row, text, brightness } = head;
        grid.put(col, row, text, brightness, undefined, { overMask: true });
        if (row !== printedRow) {
          printedRow = row;
          context.sound.click(0.12);
        }
      }
    },
    enter(_page, from, now) {
      // a tune prints the page; the intro has its own arrival
      printAt = from ? now : null;
      printedRow = -1;
    },
    next(grid, now) {
      return (
        reveal(grid, now)?.pace ??
        (dispatches && !grid.still ? BLINK_MS - (now % BLINK_MS) : null)
      );
    },
  };
}
