// A post's Markdown body: checked against the constructs the wire carries and
// rendered to the HTML layer. It parses with GitHub's extensions, so a table,
// a footnote or strikethrough is recognized and refused rather than read as
// plain text. The wire carries paragraphs, headings, unordered and ordered
// lists, block quotes, fenced code blocks, links and images; emphasis, strong
// and inline code pass too, kept in the HTML layer and drawn as plain text on
// the display. Anything else fails the build, naming the file and construct.
import { toHtml } from "hast-util-to-html";
import type { Definition, Image, ImageReference, Nodes } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { toHast } from "mdast-util-to-hast";
import { toMarkdown } from "mdast-util-to-markdown";
import { gfm } from "micromark-extension-gfm";
import { visit } from "unist-util-visit";

/** An image as the HTML layer shows it: the dithered file and its size. */
export type RenderedImage = { src: string; width: number; height: number };

export type PostMarkdown = {
  /** Each image's URL as the Markdown writes it, once each, in order. */
  images: readonly string[];
  /** The body as HTML for the HTML layer, each image replaced by its
   * dithered version. Its top headings are h2s, under the post's title. */
  render(images: ReadonlyMap<string, RenderedImage>): string;
  alternate(images: ReadonlyMap<string, RenderedImage>, page: URL): string;
};

// the node types the wire carries; the rest are refused by `construct()`
const CARRIED = new Set<Nodes["type"]>([
  "root",
  "paragraph",
  "heading",
  "list",
  "listItem",
  "blockquote",
  "code",
  "link",
  "linkReference",
  "image",
  "imageReference",
  "definition",
  "text",
  "emphasis",
  "strong",
  "inlineCode",
]);

/** What a refused node is, in words, or `undefined` when the wire carries
 * it. `inList` says whether a list holds it, at any depth; `source` is the
 * node's own Markdown. */
function construct(
  node: Nodes,
  inList: boolean,
  source: string,
): string | undefined {
  switch (node.type) {
    case "table":
    case "tableRow":
    case "tableCell":
      return "a table";
    case "footnoteDefinition":
    case "footnoteReference":
      return "a footnote";
    case "html":
      return "raw HTML";
    case "delete":
      return "strikethrough";
    case "thematicBreak":
      return "a thematic break";
    case "break":
      return "a hard line break";
    case "list":
      return inList ? "a nested list" : undefined;
    case "listItem":
      return typeof node.checked === "boolean" ? "a task list item" : undefined;
    case "code":
      // a fenced block's Markdown starts at its fence, an indented one's at
      // its indentation
      return /^(`{3,}|~{3,})/.test(source)
        ? undefined
        : "an indented code block";
    default:
      return CARRIED.has(node.type) ? undefined : `a ${node.type} construct`;
  }
}

/** Reads `markdown`, the body of the post `file`. It throws, naming `file`
 * and every construct the wire doesn't carry, with its line. */
export function readPostMarkdown(file: string, markdown: string): PostMarkdown {
  const tree = fromMarkdown(markdown, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  });

  const refused: string[] = [];
  const check = (node: Nodes, inList: boolean) => {
    const { start, end } = node.position ?? {};
    const name = construct(
      node,
      inList,
      markdown.slice(start?.offset ?? 0, end?.offset ?? 0),
    );
    // a refused node's own parts, such as a table's cells, are its own
    if (name) refused.push(`line ${start?.line ?? "?"}: ${name}`);
    else if ("children" in node)
      for (const child of node.children)
        check(child as Nodes, inList || node.type === "list");
  };
  check(tree, false);
  if (refused.length > 0)
    throw new Error(
      `${file} uses what the wire doesn't carry (${refused.join("; ")}). Posts take paragraphs, headings, lists, block quotes, fenced code blocks, links and images, with emphasis, strong and inline code.`,
    );

  const definitions = new Map<string, Definition>();
  visit(tree, "definition", (node) => {
    if (!definitions.has(node.identifier))
      definitions.set(node.identifier, node);
  });
  const imageTypes = ["image", "imageReference"] as const;
  const imageReferences = new Set<string>();
  const images = new Set<string>();
  const imageSource = (node: Image | ImageReference) =>
    node.type === "image" ? node : definitions.get(node.identifier);
  visit(tree, imageTypes, (node) => {
    const source = imageSource(node);
    if (!source) return;
    if (node.type === "imageReference") imageReferences.add(node.identifier);
    images.add(source.url);
  });

  const renderedImage = (
    url: string,
    images: ReadonlyMap<string, RenderedImage>,
  ) => {
    const image = images.get(url);
    if (!image) throw new Error(`${file}: the image ${url} isn't rendered`);
    return image;
  };
  return {
    images: [...images],
    render(rendered) {
      const copy = structuredClone(tree);
      // the post's title is its page's h1: its top headings become h2s
      let top = 6;
      visit(copy, "heading", (node) => {
        top = Math.min(top, node.depth);
      });
      visit(copy, "heading", (node) => {
        node.depth = Math.min(6, node.depth + 2 - top) as typeof node.depth;
      });
      visit(copy, imageTypes, (node, index, parent) => {
        const source = imageSource(node);
        if (!source || !parent || index === undefined) return;
        const { src, width, height } = renderedImage(source.url, rendered);
        parent.children[index] = {
          type: "image",
          url: src,
          title: source.title,
          alt: node.alt,
          position: node.position,
          data: { hProperties: { width, height } },
        };
      });
      return toHtml(toHast(copy));
    },
    alternate(rendered, page) {
      const copy = structuredClone(tree);
      const references = new Set(imageReferences);
      visit(copy, ["image", "link", "definition"] as const, (node) => {
        const image =
          node.type === "image" ||
          (node.type === "definition" && references.delete(node.identifier));
        const url = image ? renderedImage(node.url, rendered).src : node.url;
        node.url = new URL(url, page).href;
      });
      return toMarkdown(copy);
    },
  };
}

/** A post's reading time in minutes, as round 13's `parsePost` computed it:
 * the body's words outside ``` code blocks, divided by 200, rounded, at
 * least 1. */
export function readingMinutes(body: string): number {
  const words = body
    .trim()
    .replace(/```[\s\S]*?```/g, "")
    .split(/\s+/).length;
  return Math.max(1, Math.round(words / 200));
}
