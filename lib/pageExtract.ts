import { parse, type DefaultTreeAdapterTypes } from "parse5";

type Node = DefaultTreeAdapterTypes.Node;
type Element = DefaultTreeAdapterTypes.Element;

export interface PageExtract {
  title: string;
  description: string;
  headings: string[];
  /** The whole visible text, whitespace collapsed; the caller bounds it. */
  fullText: string;
}

/** Subtrees that never hold copy a reader sees. */
const SKIPPED = new Set(["script", "style", "noscript", "svg"]);
const HEADINGS = new Set(["h1", "h2", "h3"]);
const MAX_HEADINGS = 30;

function isElement(node: Node): node is Element {
  return "tagName" in node;
}

/** Children in document order; a template's content counts as its children. */
function childrenOf(node: Node): Node[] {
  const own = "childNodes" in node ? node.childNodes : [];
  return "content" in node ? [...node.content.childNodes, ...own] : own;
}

interface Span {
  start: number;
  end: number;
}

function attr(element: Element, name: string): string | undefined {
  return element.attrs.find((a) => a.name === name)?.value;
}

/**
 * Pull the signal a model needs out of a page's HTML. One iterative pass and
 * no selectors: every node is visited once and every heading is a span of the
 * same text buffer, so neither depth nor nested headings can make it slow.
 */
export function extractPage(html: string): PageExtract {
  const chunks: string[] = [];
  let length = 0; // characters of text seen so far
  let ink = 0; // text nodes seen so far that hold more than whitespace
  const meta = new Map<string, string | undefined>();
  const headings: (Span & { order: number })[] = [];
  let entered = 0;
  let title: Span | undefined;
  let titleSeen = false;
  let body: Span | undefined;
  let bodySeen = false;

  // A frame with `close` runs after the node's whole subtree has been read.
  const stack: { node: Node; close?: () => void }[] = [{ node: parse(html) }];
  while (stack.length) {
    const { node, close } = stack.pop()!;
    if (close) {
      close();
      continue;
    }
    if (node.nodeName === "#text" && "value" in node) {
      chunks.push(node.value);
      length += node.value.length;
      if (/\S/.test(node.value)) ink++;
      continue;
    }
    if (isElement(node)) {
      const tag = node.tagName;
      if (SKIPPED.has(tag)) continue;
      const start = length;
      if (tag === "meta") {
        // The first element carrying each key decides, as a selector would.
        for (const key of [
          `property:${attr(node, "property")}`,
          `name:${attr(node, "name")}`,
        ])
          if (!meta.has(key)) meta.set(key, attr(node, "content"));
      } else if (tag === "title" && !titleSeen) {
        titleSeen = true;
        stack.push({ node, close: () => (title = { start, end: length }) });
      } else if (tag === "body" && !bodySeen) {
        bodySeen = true;
        stack.push({ node, close: () => (body = { start, end: length }) });
      } else if (HEADINGS.has(tag)) {
        const order = entered++;
        const inkBefore = ink;
        stack.push({
          node,
          // A heading with nothing but whitespace is never kept, so never cut.
          close: () => {
            if (ink > inkBefore) headings.push({ start, end: length, order });
          },
        });
      }
    }
    const children = childrenOf(node);
    for (let i = children.length - 1; i >= 0; i--) stack.push({ node: children[i] });
  }

  const text = chunks.join("");
  const cut = (span: Span | undefined) => (span ? text.slice(span.start, span.end) : "");
  return {
    title: (meta.get("property:og:title") || cut(title) || "").trim(),
    description: (
      meta.get("name:description") ||
      meta.get("property:og:description") ||
      ""
    ).trim(),
    // Nested headings close inside out; a reader meets them in opening order.
    headings: headings
      .sort((a, b) => a.order - b.order)
      .slice(0, MAX_HEADINGS)
      .map((span) => cut(span).trim().replace(/\s+/g, " ")),
    fullText: cut(body).replace(/\s+/g, " ").trim(),
  };
}
