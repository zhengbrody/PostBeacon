import { describe, expect, it } from "vitest";
import { extractPage } from "@/lib/pageExtract";

describe("page extraction", () => {
  it("reads title, description, headings and visible text", () => {
    const page = extractPage(
      `<!doctype html><html><head><title> Fallback </title>
       <meta property="og:title" content=" Acme &amp; Co ">
       <meta name="description" content=" Invoices in a minute ">
       <meta property="og:description" content="ignored"></head>
       <body><nav><a href="/pricing">Pricing</a></nav>
       <h1>Send <b>invoices</b>\n faster</h1><h2> </h2><h3>Plans</h3><h4>Not a heading here</h4>
       <p>One &copy; two</p><!-- a comment --></body></html>`
    );
    expect(page).toEqual({
      title: "Acme & Co",
      description: "Invoices in a minute",
      headings: ["Send invoices faster", "Plans"],
      fullText: "Pricing Send invoices faster PlansNot a heading here One © two",
    });
  });

  it("falls back in the same order a selector did", () => {
    expect(extractPage('<meta property="og:title" content=""><title>T</title>').title).toBe(
      "T"
    );
    // The first element carrying the key decides, even when it has no content.
    expect(
      extractPage(
        '<meta property="og:title"><meta property="og:title" content="x"><title>T</title>'
      ).title
    ).toBe("T");
    expect(extractPage("<title>A</title><title>B</title>").title).toBe("A");
    expect(
      extractPage(
        '<meta name="description" content=""><meta property="og:description" content="og">'
      ).description
    ).toBe("og");
    expect(extractPage('<meta name="og:title" content="wrong key">').title).toBe("");
    expect(
      extractPage('<META NAME="description" CONTENT="caps"><H2>Caps</H2>')
    ).toMatchObject({
      description: "caps",
      headings: ["Caps"],
    });
  });

  it("leaves out script, style, noscript and svg subtrees", () => {
    const page = extractPage(
      `<body><svg><title>icon</title><text>drawn</text></svg><noscript><h1>Enable JS</h1></noscript>
       <style>.a{}</style><h1><svg><title>i</title></svg>Real</h1><h3>a<script>x()</script>b</h3><p>shown</p></body>`
    );
    expect(page.title).toBe("");
    expect(page.headings).toEqual(["Real", "ab"]);
    expect(page.fullText).toBe("Realabshown");
  });

  it("keeps template content, raw-text elements and repaired markup readable", () => {
    expect(
      extractPage("<body><template><h2>tpl</h2>in</template><p>out</p></body>")
    ).toMatchObject({ headings: ["tpl"], fullText: "tplinout" });
    expect(extractPage("<textarea><h1>raw</h1></textarea>")).toMatchObject({
      headings: [],
      fullText: "<h1>raw</h1>",
    });
    expect(extractPage("<p>open<div>nested<h1>h<h2>h2</div>tail").headings).toEqual([
      "h",
      "h2",
    ]);
    expect(extractPage("<frameset><frame src=a></frameset>").fullText).toBe("");
    expect(extractPage("")).toEqual({
      title: "",
      description: "",
      headings: [],
      fullText: "",
    });
  });

  it("stops at thirty headings", () => {
    const html = Array.from({ length: 40 }, (_, i) => `<h2>h${i}</h2>`).join("");
    const { headings } = extractPage(html);
    expect(headings).toHaveLength(30);
    expect(headings[29]).toBe("h29");
  });

  it("survives input that crashed or overflowed the previous parser stack", () => {
    // GHSA-wp8c-jm64-5g84: two consecutive low surrogates threw a RangeError.
    expect(extractPage("<body><p>a\uDC00\uDC00b</p></body>").fullText).toContain("a");
    // 3,000 nested elements overflowed the recursive text walk.
    const deep = "<div>".repeat(3000) + "deep<h1>found</h1>" + "</div>".repeat(3000);
    expect(extractPage(deep)).toMatchObject({ headings: ["found"], fullText: "deepfound" });
  });

  it("reads nested headings in opening order and in linear time", () => {
    expect(extractPage("<h1><div>a<h2>b</h2><h3> </h3></div>c</h1>").headings).toEqual([
      "ab c",
      "b",
    ]);
    // 20,000 nested whitespace-only headings took about six seconds when each
    // heading re-read its own subtree.
    const started = performance.now();
    const page = extractPage("<h1><div>".repeat(20000) + " ");
    expect(page.headings).toEqual([]);
    expect(performance.now() - started).toBeLessThan(2000);
    // With text, the thirty outermost headings each carry it.
    expect(extractPage("<h1><div>".repeat(5000) + "x").headings).toEqual(
      Array(30).fill("x")
    );
  });
});
