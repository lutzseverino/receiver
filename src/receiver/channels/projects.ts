// Projects on the display, as round 13 settles it (prototype/VERDICTS.md):
// the split, the list on the left and, beside it, a preview card that hugs
// the selected project, its tagline capped at 4 lines, then its facts, its
// README lead when there is room, and OPEN, VISIT SITE and SOURCE. On a
// short display the card drops its inner blank rows and the lead goes, as
// the owner chose (lutzseverino/receiver#10). The pointer selects a project
// only when it moves onto one; keyboard focus selects the project it is in.
// On a phone the list stands alone, each project with its tagline. A
// project's page shows its hero, its facts, its links and its lead. Moving
// between the list and a project rewrites the display row by row, the same
// both ways.
import { displayLabel, displayText } from "../font.ts";
import {
  bigWidth,
  clip,
  ellipsis,
  fit,
  frame,
  step,
  wrapItems,
  wrapText,
} from "../draw.ts";
import {
  textLines,
  type ChannelLayout,
  type Grid,
  type LayoutContext,
  type Line,
  type Scroller,
} from "../layout.ts";
import { backLine, textOf, type Page } from "./common.ts";
import { rowReveal } from "./row-reveal.ts";

/** RDS's programme service name: 8 characters, which a project's page
 * shows in the header, and the junk they decode from. */
const PS_LENGTH = 8;
const JUNK = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#*";

/** How long the row wipe takes, and the selection's arrival in blocks. */
export const WIPE_MS = 560;
const SELECT_MS = 240;

type Fact = { key: string; label: string; value: string; dated: boolean };

/** The build packs the square in rows of bits, high bit first. */
function readLogo(encoded?: string) {
  if (!encoded) return null;
  const bits = atob(encoded);
  const size = Math.sqrt(bits.length * 8);
  return { bits, size, rows: size / 8, cols: Math.ceil(size / 5) };
}

type Logo = NonNullable<ReturnType<typeof readLogo>>;

function paintLogo(grid: Grid, logo: Logo, x: number, y: number) {
  const { bits, size } = logo;
  for (let i = 0; i < size * size; i++)
    if (bits.charCodeAt(i >> 3) & (128 >> (i & 7)))
      grid.plot(x + (i % size), y + Math.floor(i / size), 0.95);
}

/** A project as its page's HTML carries it. */
type Project = {
  element: Element;
  open: HTMLAnchorElement | null;
  name: string;
  logo: Logo | null;
  narrowLogo: Logo | null;
  onAir: string | null;
  tagline: string;
  facts: Fact[];
  stack: string[];
  site: HTMLAnchorElement | null;
  source: HTMLAnchorElement | null;
  lead: string;
};

function readProject(element: Element): Project {
  const open = element.querySelector<HTMLAnchorElement>(":scope > a[href]");
  const title = open ?? element.querySelector(":scope > h1");
  const image = title?.querySelector<HTMLImageElement>("img[data-logo]");
  return {
    element,
    logo: readLogo(image?.dataset.logo),
    narrowLogo: readLogo(image?.dataset.narrow),
    open,
    name: textOf(title),
    onAir: displayLabel(element.querySelector(".on-air")?.textContent) || null,
    tagline: textOf(element.querySelector(".tagline")),
    stack: [...element.querySelectorAll(".stack > li")].map((item) =>
      textOf(item.querySelector(":scope > span")),
    ),
    facts: [
      ...element.querySelectorAll<HTMLElement>(
        "[data-fact]:not([data-fact=stack])",
      ),
    ].map((fact) => ({
      key: fact.dataset.fact!,
      label: displayLabel(fact.querySelector("dt")?.textContent),
      value: textOf(fact.querySelector("dd")),
      dated: fact.querySelector("time") !== null,
    })),
    site: element.querySelector<HTMLAnchorElement>('[data-link="site"]'),
    source: element.querySelector<HTMLAnchorElement>('[data-link="source"]'),
    lead: displayText((element as HTMLElement).dataset.lead ?? "").trim(),
  };
}

export function readProjects(main: HTMLElement) {
  const entries = main.querySelector<HTMLElement>(":scope > .entries");
  const empty = main.querySelector(":scope > .empty");
  return {
    projects: [...(entries?.querySelectorAll(":scope > li") ?? [])].map(
      readProject,
    ),
    openLabel: displayLabel(entries?.dataset.open) || null,
    empty: displayLabel(empty?.textContent),
    detail: entries || empty ? null : readProject(main),
    lead: main.querySelector<HTMLElement>(":scope > .lead"),
  };
}

/** The stack and the year it began, as the card's and the hero's meta. */
const metaItems = ({ stack, facts }: Project) =>
  [
    ...stack,
    ...facts
      .filter(({ key }) => key === "since")
      .map(({ label, value }) => `${label} ${value}`),
  ].map((item) => item.toUpperCase());

/** The latest release and the last update; a project without a release
 * says so on its own. */
const factItems = (project: Project) =>
  project.facts
    .filter(({ key }) => key === "release" || key === "updated")
    .map((found) =>
      (found.dated
        ? `${found.label} ${found.value}`
        : found.value
      ).toUpperCase(),
    );

/** The links a project offers, as the display labels them. */
function linkItems(project: Project, open: string | null) {
  return [
    ...(open && project.open ? [{ label: open, target: project.open }] : []),
    ...[project.site, project.source]
      .filter((link) => link !== null)
      .map((link) => ({ label: displayLabel(link.textContent), target: link })),
  ].map(({ label, target }) => ({ text: `${label} ►`, target }));
}

/** `items` laid out from cell 0 in rows `width` wide, `gap` apart. */
function linkRows<T extends { text: string }>(items: T[], width: number) {
  for (const gap of [5, 3]) {
    const rows: { item: T; col: number }[][] = [[]];
    let col = 0;
    for (const item of items) {
      if (col > 0 && col + item.text.length > width) {
        rows.push([]);
        col = 0;
      }
      rows.at(-1)!.push({ item, col });
      col += item.text.length + gap;
    }
    if (rows.length === 1 || gap === 3) return rows;
  }
  return [];
}

/** The split's geometry for `cols` cells: its width, its left edge and
 * the list's width. */
function split(cols: number) {
  const W = Math.min(cols - 4, 112);
  const narrow = W < 60;
  return {
    W,
    x0: Math.floor((cols - W) / 2),
    narrow,
    lw: narrow ? W : Math.min(30, Math.floor(W * 0.36)),
  };
}

/** Fit the preview's name, tagline and logo between the frame and meta.
 * `available` includes the two blank rows around the facts. */
function preview(
  project: Project,
  width: number,
  available: number,
  logo = project.logo,
) {
  const textWidth = logo ? width - logo.cols - 2 : width;
  const nameLines = wrapText(project.name.toUpperCase(), textWidth);
  // One pad above and below, plus one between each pair of text blocks.
  const height = (tags: number, pad: number) =>
    2 * pad + Math.max(logo?.rows ?? 0, nameLines.length + tags + 2 * pad);
  const minimum = height(1, 0);
  if (logo && minimum > available)
    return preview(project, width, available, null);

  // Close the gap below the frame first, then the one above the links.
  const gaps = project.logo ? Math.max(0, Math.min(2, available - minimum)) : 2;
  const room = available - gaps;
  const tagLines = wrapText(project.tagline, textWidth);
  // Drop the inner blank rows before cutting the tagline below two lines.
  const pad = height(Math.min(2, tagLines.length), 1) <= room ? 1 : 0;
  const limit = Math.max(1, Math.min(4, room - 4 * pad - nameLines.length));
  if (tagLines.length > limit) {
    tagLines.length = limit;
    tagLines[limit - 1] = ellipsis(tagLines[limit - 1]!, textWidth);
  }
  return {
    logo,
    nameLines,
    tagLines,
    pad,
    gaps,
    rows: height(tagLines.length, pad),
  };
}

/** A project's hero: its name, large when it fits, its tagline and its
 * meta; rows count from its top. */
function hero(project: Project, width: number) {
  // the cells between the frame's edge and the words, fewer on a phone
  const inset = width < 30 ? 2 : 3;
  width -= 2 * inset;
  const beside =
    project.logo && width - project.logo.cols - 3 >= 24 ? project.logo : null;
  const logo = beside ?? project.narrowLogo;
  const indent = beside ? beside.cols + 3 : 0;
  width -= indent;
  const name = project.name.toUpperCase();
  const scale = bigWidth(name, 2) <= width * 5 ? 2 : 1;
  const nameLines = scale === 2 ? [name] : wrapText(name, width);
  const tagAt = scale === 2 ? 3 : nameLines.length + 1;
  const tagLines = wrapText(project.tagline, width);
  const metaAt = tagAt + tagLines.length + 1;
  const metaLines = wrapItems(metaItems(project), width);
  const words = metaAt + metaLines.length;
  const above = logo && !beside ? logo.rows + 1 : 0;
  const rows = above + Math.max(words, beside?.rows ?? 0);
  return {
    logo,
    inset,
    indent,
    textAt: beside ? Math.floor((rows - words) / 2) : above,
    logoY: beside ? (rows * 8 - beside.size) / 2 : 0,
    scale,
    nameLines,
    tagAt,
    tagLines,
    metaAt,
    metaLines,
    rows,
  };
}

/** The project a link opens, by its repository's name. */
const idOf = (path: string) => path.split("/").filter(Boolean).at(-1) ?? null;

export function projectsLayout(context: LayoutContext): ChannelLayout {
  /** The selected project, by its repository's name, and when. */
  let selected: string | null = null;
  let selectedAt = -Infinity;
  const listScroll: Scroller = { at: 0, most: 0 };
  /** Whether the next draw brings the selection into view. */
  let follow = true;
  let lastFit = "";
  let lastHover: HTMLElement | null = null;
  let lastFocus: Element | null = null;
  let wipeAt: number | null = null;
  let model: ReturnType<typeof readProjects>;
  const isList = (page: Page) => page.path === page.channel?.path;

  function select(path: string | null, now: number) {
    if (path === selected) return;
    selected = path;
    selectedAt = now;
    context.sound.click(0.35);
  }

  const reveal = (grid: Grid, now: number) =>
    rowReveal(grid, now, wipeAt, WIPE_MS, "row");

  function drawList(grid: Grid, now: number) {
    const { projects, openLabel, empty } = model;
    const { top, bottom } = grid.body;
    const view = bottom - top + 1;
    const L = split(grid.cols);
    if (projects.length === 0) {
      grid.put(L.x0, top, empty, 0.8);
      return;
    }

    // the selection: the project the pointer moved onto, or the one focus
    // is in; else the one last selected
    const focused = document.activeElement;
    const indexOf = (element: Element | null) =>
      element
        ? projects.findIndex((project) => project.element.contains(element))
        : -1;
    if (grid.hover !== lastHover) {
      lastHover = grid.hover;
      const i = indexOf(grid.hover);
      if (i >= 0 && grid.hover === projects[i]!.open)
        select(idOf(projects[i]!.open!.pathname), now);
    }
    if (focused !== lastFocus) {
      lastFocus = focused;
      const i = indexOf(focused);
      if (i >= 0) {
        select(idOf(projects[i]!.open?.pathname ?? ""), now);
        follow = true;
      }
    }
    let sel = projects.findIndex(
      (p) => idOf(p.open?.pathname ?? "") === selected,
    );
    if (sel < 0) {
      sel = 0;
      selected = idOf(projects[0]!.open?.pathname ?? "");
    }
    // a phone too short for a blank row after each project closes them up,
    // except while focus may be on links that take that row
    const per =
      L.narrow && (projects.length * 3 <= view || indexOf(focused) >= 0)
        ? 3
        : 2;
    // The selection comes into view when focus moves, the page is entered or
    // the rows change; between those, the visitor scrolls the list freely,
    // never past its end.
    const fits = `${per} ${view}`;
    if (follow || fits !== lastFit) {
      const a0 = sel * per;
      const a1 = a0 + per - 1;
      if (a0 - 1 < listScroll.at) listScroll.at = a0 - 1;
      else if (a1 + 1 >= listScroll.at + view) listScroll.at = a1 + 2 - view;
    }
    follow = false;
    lastFit = fits;
    listScroll.most = Math.max(0, projects.length * per - view);
    listScroll.at = Math.max(0, Math.min(listScroll.at, listScroll.most));

    const A = clip(grid, top, bottom);
    projects.forEach((project, i) => {
      const r = top + i * per - listScroll.at;
      const on = i === sel;
      const label = `${String(i + 1).padStart(2, "0")} ${project.name.toUpperCase()}`;
      const hot = grid.hover === project.open;
      if (project.open) A.region(L.x0, L.x0 + L.lw - 1, r, project.open);
      if (on) A.put(L.x0, r, "►", 1);
      A.put(
        L.x0 + 2,
        r,
        fit(label, L.lw - 2),
        on ? 1 : hot ? 0.8 : 0.55,
        project.open ?? undefined,
        // the list's names, as round 13 draws them, are not underlined
        { mark: L.x0, underline: false },
      );
      // ON AIR: a dot beside the name, or the words on a phone, under it
      // when they don't fit beside it
      const after = L.x0 + 2 + Math.min(label.length, L.lw - 2) + 1;
      const beside =
        !L.narrow || after + 1 + (project.onAir ?? "").length <= L.x0 + L.W;
      if (project.onAir && beside)
        A.put(after, r, L.narrow ? ` ${project.onAir}` : " ●", on ? 0.9 : 0.5);
      if (!L.narrow) return;
      // on a phone, the tagline under each name, or the project's links
      // while focus is on one of them
      const links = linkItems(project, null);
      if (links.some((link) => link.target === focused)) {
        const rows = linkRows(links, L.W - 2);
        rows.forEach((row, rowIndex) => {
          for (const { item, col } of row)
            A.put(
              L.x0 + 2 + col,
              r + 1 + rowIndex,
              item.text,
              item.target === focused ? 1 : 0.8,
              item.target,
            );
        });
        return;
      }
      const under = project.onAir && !beside ? `${project.onAir} · ` : "";
      const tagline = fit(project.tagline, L.W - 5 - under.length);
      // the words stand alone where they leave the tagline no room
      if (under)
        A.put(
          L.x0 + 5,
          r + 1,
          tagline ? under : project.onAir!,
          on ? 0.9 : 0.5,
        );
      A.put(L.x0 + 5 + under.length, r + 1, tagline, 0.45);
      if (project.open) A.region(L.x0, L.x0 + L.W - 1, r + 1, project.open);
    });
    if (L.narrow) return;

    // the preview: a card that hugs the project, then what else there is
    // to know about it
    const project = projects[sel]!;
    const c0 = L.x0 + L.lw + 2;
    const c1 = L.x0 + L.W - 1;
    const w = c1 - c0 + 1;
    const hot = grid.hover !== null && grid.hover === project.open;
    // The links keep the last rows of the body.
    const links = linkRows(linkItems(project, openLabel), w - 1);
    const linksAt = bottom - links.length + 1;
    const iw = w - 6;
    const metaLines = wrapItems(metaItems(project), iw);
    const factLines = wrapItems(factItems(project), w - 1);
    // Reserve the frame, meta, facts and actions. The logo shares the
    // name and tagline rows, never the full-width meta below them.
    const available =
      view - 2 - metaLines.length - factLines.length - links.length;
    const { logo, nameLines, tagLines, pad, gaps, rows } = preview(
      project,
      iw,
      available,
    );
    const r0 = top;
    const r1 = r0 + 1 + rows + metaLines.length;
    const last = linksAt - (gaps ? 2 : 1);
    const card = clip(grid, top, last);
    const B = clip(
      grid,
      top,
      last,
      grid.still ? 1 : step((now - selectedAt) / SELECT_MS, 6),
      sel * 11 + 1,
    );
    frame(
      card,
      c0,
      r0,
      c1,
      r1,
      hot ? 1 : 0.5,
      project.onAir
        ? [
            {
              col: c1 - 2 - project.onAir.length,
              text: ` ${project.onAir} `,
              brightness: 0.9,
            },
          ]
        : [],
    );
    let y = r0 + 1 + pad;
    if (logo) paintLogo(B, logo, (c1 - 2) * 5 - logo.size, y * 8);
    for (const line of nameLines) B.put(c0 + 3, y++, line, 1);
    y += pad;
    for (const line of tagLines) B.put(c0 + 3, y++, line, 0.8);
    y = r1 - pad - metaLines.length;
    for (const line of metaLines) B.put(c0 + 3, y++, line, 0.42);
    if (project.open)
      for (let r = r0; r <= r1; r++) card.region(c0, c1, r, project.open);
    let r = r1 + (gaps === 2 ? 2 : 1);
    for (const line of factLines) B.put(c0 + 1, r++, line, 0.45);
    // the lead fills what room there is above the links, two lines or more;
    // a compact card leaves none
    const room = linksAt - 1 - (r + 1);
    if (project.lead && pad && room >= 2) {
      const lead = wrapText(project.lead, w - 1);
      lead
        .slice(0, room)
        .forEach((line, i) =>
          B.put(
            c0 + 1,
            r + 1 + i,
            i === room - 1 && lead.length > room ? ellipsis(line, w - 1) : line,
            0.66,
          ),
        );
    }
    links.forEach((row, i) => {
      for (const { item, col } of row)
        A.put(
          c0 + 1 + col,
          linksAt + i,
          item.text,
          grid.hover === item.target || focused === item.target ? 1 : 0.8,
          item.target,
        );
    });
  }

  function drawHero(grid: Grid, project: Project) {
    const { top, bottom, left, width } = grid.body;
    const H = hero(project, width);
    const last = H.logo
      ? Math.min(bottom, top + grid.reveal - grid.scroll - 1)
      : bottom;
    const A = clip(grid, top, last);
    const r0 = top + 2 - grid.scroll;
    frame(
      A,
      left,
      r0,
      left + width - 1,
      r0 + H.rows + 3,
      0.6,
      project.onAir
        ? [
            {
              col: left + width - 2 - project.onAir.length,
              text: ` ${project.onAir} `,
              brightness: 0.9,
            },
          ]
        : [],
    );
    if (H.logo)
      paintLogo(A, H.logo, (left + H.inset) * 5, (r0 + 2) * 8 + H.logoY);
    const x = left + H.inset + H.indent;
    const y = r0 + 2 + H.textAt;
    if (H.scale === 2) A.big(H.nameLines[0]!, 2, x * 5, y * 8, 1);
    else H.nameLines.forEach((line, i) => A.put(x, y + i, line, 1));
    H.tagLines.forEach((line, i) => A.put(x, y + H.tagAt + i, line, 0.8));
    H.metaLines.forEach((line, i) => A.put(x, y + H.metaAt + i, line, 0.42));
  }

  return {
    claims: (page) => page.signal && page.channel?.id === "projects",
    lines(page, width) {
      model = readProjects(page.main);
      const { detail: project, lead } = model;
      if (!project) return [];
      // a project's page: the way back, the hero, painted over the rows
      // left for it, then the facts, the links and the lead
      const H = hero(project, width);
      const lines: Line[] = [];
      const blank = () => lines.push({ segments: [] });
      const back = backLine(page);
      if (back) lines.push(back);
      blank();
      for (let i = 0; i < H.rows + 4; i++) blank();
      blank();
      for (const line of wrapItems(factItems(project), width))
        lines.push({ segments: [{ text: line, brightness: 0.45 }] });
      blank();
      for (const row of linkRows(linkItems(project, null), width)) {
        const segments: Line["segments"] = [];
        let c = 0;
        for (const { item, col } of row) {
          if (col > c)
            segments.push({ text: " ".repeat(col - c), brightness: 0 });
          segments.push({
            text: item.text,
            brightness: 0.9,
            target: item.target,
          });
          c = col + item.text.length;
        }
        lines.push({ segments });
      }
      if (lead) {
        blank();
        lines.push(...textLines(lead, width));
      }
      return lines;
    },
    scroller: () => (model.detail ? null : listScroll),
    mask: (grid, now) => reveal(grid, now)?.mask ?? null,
    // a project's page names the project, decoding while the wipe runs
    name(grid, _page, now) {
      if (!model.detail) return null;
      const name = displayLabel(model.detail.name)
        .slice(0, PS_LENGTH)
        .trimEnd();
      const wipe = reveal(grid, now);
      if (!wipe) return name;
      return [...name]
        .map((ch, i) =>
          ch === " " || wipe.progress > (i + 1) / (name.length + 2)
            ? ch
            : JUNK[Math.floor(Math.random() * JUNK.length)],
        )
        .join("");
    },
    draw(grid, _page, now) {
      if (!model.detail) drawList(grid, now);
      else drawHero(grid, model.detail);
      const wipe = reveal(grid, now);
      if (wipe) {
        grid.saw("wipe");
        if (wipe.head) {
          const { col, row, text, brightness } = wipe.head;
          grid.put(col, row, text, brightness, undefined, { overMask: true });
        }
      }
    },
    enter(page, from, now) {
      lastHover = null;
      lastFocus = document.activeElement;
      follow = true;
      // a project opened or left: the list keeps it selected
      if (!isList(page)) selected = idOf(page.path);
      else if (from?.channel?.id === "projects" && !isList(from))
        selected = idOf(from.path);
      wipeAt =
        from?.channel?.id === "projects" && from.path !== page.path
          ? now
          : null;
      if (wipeAt !== null) context.sound.click(0.5);
    },
    next(grid, now) {
      return (
        reveal(grid, now)?.pace ??
        (!grid.still && now - selectedAt < SELECT_MS ? 40 : null)
      );
    },
  };
}
