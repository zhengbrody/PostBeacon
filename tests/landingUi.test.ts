// M30 landing: the promise, the real workflow, the honesty lines, and the page
// metadata and share card reading the same headline.
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({
    href,
    className,
    children,
  }: {
    href: string;
    className?: string;
    children: ReactNode;
  }) => createElement("a", { href, className }, children),
}));
vi.mock("next/font/google", () => ({ Inter: () => ({ variable: "font" }) }));
vi.mock("@vercel/analytics/next", () => ({ Analytics: () => null }));
vi.mock("@/components/app/SignIn", () => ({ SignIn: () => null }));
// The two deployment switches the page's wording depends on.
const deployment = vi.hoisted(() => ({ preview: false, buffer: false }));
vi.mock("@/lib/privacy", async (original) => ({
  ...(await original<typeof import("@/lib/privacy")>()),
  guestPreviewConfigured: () => deployment.preview,
  bufferPublishingDisclosed: () => deployment.buffer,
}));

import LandingPage from "@/app/page";
import { metadata } from "@/app/layout";
import { alt as shareCardAlt } from "@/app/opengraph-image";
import { Boundaries } from "@/components/landing/Boundaries";
import {
  HEADLINE,
  PRIMARY_CTA,
  SECONDARY_CTA,
  SITE_DESCRIPTION,
  SITE_TITLE,
  SUBLINE,
} from "@/components/landing/copy";
import { Hero } from "@/components/landing/Hero";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { PLATFORMS } from "@/lib/platforms";
import { providerFallbackNotice } from "@/lib/privacy";
import { lintVoice } from "@/lib/voice";

const html = (node: Parameters<typeof renderToStaticMarkup>[0]) =>
  renderToStaticMarkup(node);
const text = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
const page = () => html(createElement(LandingPage));

afterEach(() => {
  deployment.preview = false;
  deployment.buffer = false;
});

describe("the promise", () => {
  it("leads with the chosen headline and one sentence on who and what", () => {
    const hero = text(html(createElement(Hero)));
    expect(HEADLINE.join(" ")).toBe("You built it. Now get people to try it.");
    expect(hero).toContain("You built it.");
    expect(hero).toContain("Now get people to try it.");
    expect(hero).toContain("For independent founders who build with AI coding tools");
    expect(hero).toContain(SUBLINE);
    expect(SUBLINE).toContain("you send yourself");
    expect(SUBLINE.match(/[.!?](\s|$)/g)).toHaveLength(1);
  });

  it("does not ship the second option", () => {
    expect(text(page())).not.toMatch(/customer conversation/i);
  });

  it("sends the primary button to the preview and the secondary to the example", () => {
    const hero = html(createElement(Hero));
    expect(PRIMARY_CTA).toEqual({ label: "Try with my product", href: "/app" });
    expect(SECONDARY_CTA).toEqual({ label: "See how it works", href: "/app?demo=1" });
    expect(hero).toMatch(/<a href="\/app"[^>]*>Try with my product<\/a>/);
    expect(hero).toMatch(/<a href="\/app\?demo=1"[^>]*>See how it works<\/a>/);
  });

  it("states the beta is free and shows no pricing section", () => {
    const all = page();
    expect(text(all)).toContain("Free during the beta.");
    expect(all).not.toContain('id="pricing"');
    expect(text(all)).not.toMatch(/\$\s?\d|per month|\/mo\b|upgrade/i);
  });
});

describe("metadata and the share card", () => {
  it("carry the same headline and description as the page", () => {
    expect(SITE_TITLE).toBe("PostBeacon — You built it. Now get people to try it.");
    expect(SITE_DESCRIPTION).toBe(
      "For independent founders who build with AI coding tools. PostBeacon turns a product update into a post or a message you send yourself, then helps you learn from what comes back."
    );
    expect(metadata.title).toBe(SITE_TITLE);
    expect(metadata.description).toBe(SITE_DESCRIPTION);
    expect(metadata.openGraph?.title).toBe(SITE_TITLE);
    expect(metadata.openGraph?.description).toBe(SITE_DESCRIPTION);
    expect(metadata.twitter?.title).toBe(SITE_TITLE);
    expect(shareCardAlt).toBe(SITE_TITLE);
  });
});

describe("the workflow as it exists", () => {
  it("shows the six steps in order", () => {
    const how = text(html(createElement(HowItWorks)));
    const titles = [
      "Paste your product URL",
      "Get one concrete suggestion",
      "Edit a truth-checked draft",
      "Post it yourself",
      "Record what happened",
      "Get the next step",
    ];
    const at = titles.map((t) => how.indexOf(t));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it("says the first steps work signed out only when the preview is configured", () => {
    expect(text(html(createElement(HowItWorks)))).not.toContain("before you sign in");
    deployment.preview = true;
    const on = text(html(createElement(HowItWorks)));
    expect(on).toContain("The first three steps work before you sign in");
    expect(on).toContain("within a visitor limit");
  });

  it("names the approved schedule only when that feature is disclosed", () => {
    const off = text(page());
    expect(off).not.toContain("Buffer");
    expect(off).toContain("Nothing is posted automatically.");
    expect(off).toContain("PostBeacon never posts for you.");
    deployment.buffer = true;
    const on = text(page());
    expect(on).not.toContain("Nothing is posted automatically");
    expect(on).not.toContain("never posts for you");
    expect(on).toContain("Nothing is posted without your approval");
    expect(on).toContain("approve its exact text, Buffer account and schedule");
  });
});

describe("what is not claimed", () => {
  it("keeps the four honesty lines on the page", () => {
    const limits = text(html(createElement(Boundaries)));
    expect(limits).toContain("Nothing is posted automatically");
    expect(limits).toContain("No promise of customers or income");
    expect(limits).toContain("Results are what you record");
    expect(limits).toContain(
      "PostBeacon fetches your page server-side and sends its text to the selected AI model."
    );
    expect(limits).toContain(providerFallbackNotice());
    expect(html(createElement(Boundaries))).toContain('href="/privacy"');
  });

  it("invents no testimonial, customer, count or money figure", () => {
    const all = text(page());
    expect(all).not.toMatch(/testimonial|trusted by|loved by|join \d|customers say/i);
    expect(all).not.toMatch(
      /\b\d[\d,.]*\s?(?:k|m)?\+?\s(?:users|founders|teams|customers)\b/i
    );
    expect(all).not.toMatch(/[$€£]\s?\d|\bMRR\b|\bARR\b/);
    expect(all).not.toMatch(
      /\b(?:guaranteed?|autonomous|on autopilot|posts? (?:it )?for you automatically)\b/i
    );
    // The only counts on the page are the platform catalog, 24 and 72 hours,
    // the steps and the year.
    expect(all).toContain(`scores ${PLATFORMS.length} platforms`);
  });

  it("uses no banned marketing phrase anywhere on the page", () => {
    expect(lintVoice(text(page()))).toEqual([]);
  });
});

describe("type and layout", () => {
  it("has one filled button in the first screen and one in the footer", () => {
    const filled =
      page().match(/<a [^>]*class="[^"]*bg-accent-600 [^"]*"[^>]*>[^<]*/g) ?? [];
    expect(filled.map((m) => m.replace(/^.*>/, ""))).toEqual([
      "Try with my product",
      "Try with my product",
    ]);
    expect(page().indexOf("<footer")).toBeLessThan(page().lastIndexOf("bg-accent-600 "));
  });

  it("gives every link and question a 44 px target", () => {
    const all = page();
    const controls = all.match(/<a [^>]*>/g) ?? [];
    expect(controls.length).toBeGreaterThan(8);
    for (const c of controls) expect(c).toContain("min-h-11");
    expect(all.match(/<summary/g)).toHaveLength(
      all.match(/flex min-h-11 items-center justify-between/g)?.length ?? 0
    );
  });

  it("uses brand tokens only and adds no gradient or glow", () => {
    const all = page();
    expect(all).not.toMatch(/violet-|text-gradient|bg-grid|bg-gradient|shadow-\[|blur-3xl/);
  });

  it("writes headings in sentence case", () => {
    const headings = [...page().matchAll(/<h[1-3][^>]*>(.*?)<\/h[1-3]>/g)].map((m) =>
      text(m[1]).trim()
    );
    expect(headings.length).toBeGreaterThan(8);
    for (const h of headings) {
      const words = h.split(" ").slice(1);
      const capitalised = words.filter(
        (w, i) => /^[A-Z][a-z]/.test(w) && !/[.?]$/.test(words[i - 1] ?? "x")
      );
      expect(capitalised.filter((w) => !/^(PostBeacon|URL|Now)/.test(w))).toEqual([]);
    }
  });
});
