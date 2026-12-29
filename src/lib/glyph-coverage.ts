import type { Root, RootContent } from "hast";
import { displayText, uncovered } from "../receiver/font.ts";
import { decodeMailTarget } from "./email.ts";

/** Check the built HTML layer after the display's punctuation mapping. */
export function checkGlyphs(file: string, page: Root): void {
  const problems: string[] = [];
  function check(value: string) {
    const text = displayText(value).trim();
    for (const ch of uncovered(text)) {
      const i = text.indexOf(ch);
      const nearby = text.slice(Math.max(0, i - 24), i + ch.length + 24);
      const code = ch
        .codePointAt(0)!
        .toString(16)
        .toUpperCase()
        .padStart(4, "0");
      problems.push(
        `- ${file}: ${JSON.stringify(ch)} (U+${code}) near ${JSON.stringify(nearby)}`,
      );
    }
  }

  function walk(node: Root | RootContent) {
    if (node.type === "text") check(node.value);
    if (node.type === "element") {
      for (const [name, value] of Object.entries(node.properties)) {
        if (typeof value !== "string") continue;
        if (name === "dataMail") {
          const { to, subject } = decodeMailTarget(value);
          check(to);
          check(subject);
        } else if (name === "dataCfBeacon") {
          // The analytics payload is JSON. Check its token without JSON syntax.
          const { token } = JSON.parse(value) as { token: string };
          check(token);
        } else if (name === "alt" || /^data[^a-z]/.test(name)) {
          // HAST normalizes data-* attributes to properties such as dataLead.
          check(value);
        }
      }
      if (node.tagName === "script" || node.tagName === "style") return;
    }
    if ("children" in node) node.children.forEach(walk);
  }

  walk(page);
  if (problems.length)
    throw new Error(
      `The display's font lacks these characters:\n${problems.join("\n")}`,
    );
}
