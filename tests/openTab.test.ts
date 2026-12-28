// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openInNewTab } from "@/lib/openTab";

const HREF = "https://x.com/compose/post";
afterEach(() => vi.unstubAllGlobals());

describe("openInNewTab", () => {
  it("reports a blocked popup instead of assuming a tab opened", () => {
    const open = vi.fn(() => null);
    vi.stubGlobal("open", open);
    expect(openInNewTab(HREF)).toBe(false);
    expect(open).toHaveBeenCalledWith("", "_blank");
    vi.stubGlobal("open", () => {
      throw new Error("blocked");
    });
    expect(openInNewTab(HREF)).toBe(false);
  });

  it("cuts the new tab off from this page and sends it on without a referrer", () => {
    const tab = {
      opener: window as Window | null,
      document: document.implementation.createHTMLDocument("tab"),
      location: { href: "" },
    };
    const clicked = vi.spyOn(HTMLAnchorElement.prototype, "click");
    vi.stubGlobal("open", () => tab);
    expect(openInNewTab(HREF)).toBe(true);
    expect(tab.opener).toBeNull();
    const link = tab.document.querySelector("a")!;
    expect(link.href).toBe(HREF);
    expect(link.rel).toBe("noreferrer");
    expect(clicked).toHaveBeenCalledTimes(1);
    expect(tab.location.href).toBe("");
  });

  it("still sends the tab there when the empty tab cannot be scripted", () => {
    const tab = {
      opener: window as Window | null,
      get document(): Document {
        throw new Error("no access");
      },
      location: { href: "" },
    };
    vi.stubGlobal("open", () => tab);
    expect(openInNewTab(HREF)).toBe(true);
    expect(tab.location.href).toBe(HREF);
  });
});
