// What more than one channel layout draws.
import { displayLabel, displayText } from "../font.ts";
import { defaultPath } from "../../i18n/locales.ts";
import { channelOf, type ChannelId } from "../../lib/channels.ts";
import type { Line } from "../layout.ts";

export function readPage(document: Document, pathname: string) {
  const main = document.querySelector("main")!;
  const path = defaultPath(pathname);
  return {
    main,
    path,
    channel: channelOf(path),
    signal: main.dataset.signal !== "none",
    heading: main.querySelector("h1"),
    channelLink: (id: ChannelId) =>
      document.querySelector<HTMLAnchorElement>(
        `header nav a[data-channel="${id}"]`,
      ) ?? undefined,
    languages: [
      ...document.querySelectorAll<HTMLAnchorElement>("footer nav a[hreflang]"),
    ],
    control: (name: "sound" | "plain" | "display") =>
      document.querySelector<HTMLButtonElement>(
        `button[data-control="${name}"]`,
      ),
  };
}

export type Page = ReturnType<typeof readPage>;

/** How long a waiting cursor or print head shows, and then hides. */
export const BLINK_MS = 480;

/** An element's text as the display draws it, trimmed. */
export const textOf = (element: Element | null | undefined) =>
  displayText(element?.textContent ?? "").trim();

export function backLink({ signal, channel, path, channelLink }: Page) {
  return signal && channel && path !== channel.path
    ? channelLink(channel.id)
    : undefined;
}

/** A page inside a channel, as a project or a post, starts with the way back
 * to its channel's list: `◄` and the channel's name, its real link. */
export function backLine(page: Page): Line | null {
  const link = backLink(page);
  if (!link) return null;
  return {
    segments: [
      {
        text: `◄ ${displayLabel(link.textContent)}`,
        brightness: 0.85,
        target: link,
      },
    ],
  };
}
