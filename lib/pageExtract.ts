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

/**
 * Elements under `root` in document order, without the skipped subtrees.
 * Iterative, so a deeply nested page cannot exhaust the call stack.
 */
function* walk(root: Node): Generator<Node> {
  const stack: Node[] = [root];
  while (stack.length) {
    const node = stack.pop() as Node;
    if (isElement(node) && SKIPPED.has(node.tagName)) continue;
    yield node;
    const children = childrenOf(node);
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
  }
}

function textOf(root: Node): string {
  let out = "";
  for (const node of walk(root))
    if (node.nodeName === "#text" && "value" in node) out += node.value;
  return out;
}

function attr(element: Element, name: string): string | undefined {
  return element.attrs.find((a) => a.name === name)?.value;
}

/** Pull the signal a model needs out of a page's HTML: one pass, no selectors. */
export function extractPage(html: string): PageExtract {
  const document = parse(html);
  const meta = new Map<string, string | undefined>();
  const headings: string[] = [];
  let title: string | undefined;
  let body: Element | undefined;

  for (const node of walk(document)) {
    if (!isElement(node)) continue;
    const tag = node.tagName;
    if (tag === "meta") {
      // The first element carrying each key decides, as a selector would.
      for (const key of [
        `property:${attr(node, "property")}`,
        `name:${attr(node, "name")}`,
      ])
        if (!meta.has(key)) meta.set(key, attr(node, "content"));
    } else if (tag === "title") {
      title ??= textOf(node);
    } else if (tag === "body") {
      body ??= node;
    } else if (HEADINGS.has(tag) && headings.length < MAX_HEADINGS) {
      const text = textOf(node).trim().replace(/\s+/g, " ");
      if (text) headings.push(text);
    }
  }

  return {
    title: (meta.get("property:og:title") || title || "").trim(),
    description: (
      meta.get("name:description") ||
      meta.get("property:og:description") ||
      ""
    ).trim(),
    headings,
    fullText: body ? textOf(body).replace(/\s+/g, " ").trim() : "",
  };
}
