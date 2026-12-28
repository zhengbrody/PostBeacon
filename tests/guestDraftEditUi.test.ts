// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GuestPreviewResult } from "@/lib/types";

const preview: GuestPreviewResult = {
  source: { url: "https://cronwise.dev/", hostname: "cronwise.dev" },
  product: {
    name: "Cronwise",
    tagline: "Cron monitoring for small teams",
    valueProp: "Alerts when a scheduled job misses its run",
    audience: "Developers who run cron jobs",
  },
  channel: {
    platformId: "twitter",
    platformName: "X / Twitter",
    score: 82,
    rationale: "Developers discuss failed jobs there.",
    angle: "The silent failure.",
  },
  draft: {
    hook: "A cron job that fails silently is worse than one that crashes.",
    body: "Cronwise alerts the team when a scheduled job misses its run.",
    imageSuggestion: "",
    bestTime: "",
    caveats: "",
    truthCheck: "passed",
  },
  provenance: {
    analysis: { provider: "openai", model: "test" },
    scoring: [{ provider: "openai", model: "test" }],
    content: { provider: "openai", model: "test" },
  },
};

const mocks = vi.hoisted(() => ({
  track: vi.fn(),
  providers: vi.fn(),
  guestPreview: vi.fn(),
}));
vi.mock("@vercel/analytics/react", () => ({ track: mocks.track }));
vi.mock("@/lib/api", () => ({
  api: { providers: mocks.providers, guestPreview: mocks.guestPreview },
}));
vi.mock("@/lib/supabase/client", () => ({ getSupabase: () => null }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: unknown }) =>
    createElement("a", { href }, children as never),
}));

import { AuthScreen } from "@/components/app/AuthScreen";
import { FAQ } from "@/components/landing/FAQ";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { loadPreviewHandoff } from "@/lib/previewHandoff";
import { lintVoice } from "@/lib/voice";

const SECRET = "Already trusted by 10k users.";
const storage = new Map<string, string>();
const stubStorage = () => {
  storage.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
};
let fetchSpy: ReturnType<typeof vi.fn>;
let writeText: ReturnType<typeof vi.fn>;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  stubStorage();
  mocks.track.mockReset();
  mocks.providers.mockReset().mockResolvedValue({
    providers: ["openai"],
    guestPreview: {
      enabled: true,
      primaryProvider: "openai",
      eligibleFallbackProviders: [],
      deepseek: { priorWarningRequired: false },
    },
  });
  mocks.guestPreview.mockReset().mockResolvedValue(preview);
  fetchSpy = vi.fn(() => Promise.reject(new Error("no network in this test")));
  vi.stubGlobal("fetch", fetchSpy);
  writeText = vi.fn(() => Promise.resolve());
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
});
afterEach(() => vi.unstubAllGlobals());

async function mount() {
  const node = document.createElement("div");
  document.body.append(node);
  const root = createRoot(node);
  await act(async () => {
    root.render(createElement(AuthScreen));
  });
  return {
    node,
    async close() {
      await act(async () => root.unmount());
      node.remove();
    },
  };
}
const button = (node: HTMLElement, label: string) =>
  Array.from(node.querySelectorAll("button")).find((b) => b.textContent === label);
async function click(node: HTMLElement, label: string) {
  const target = button(node, label);
  expect(target, `missing ${label}`).toBeTruthy();
  await act(async () => target!.click());
}
async function type(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const bodyField = (node: HTMLElement) =>
  node.querySelector<HTMLTextAreaElement>("textarea#f-post")!;

async function mountWithPreview() {
  const view = await mount();
  await type(
    view.node.querySelector<HTMLInputElement>("#guest-preview-url")!,
    "cronwise.dev"
  );
  await click(view.node, "Preview my next move →");
  expect(bodyField(view.node).value).toBe(preview.draft.body);
  return view;
}

describe("signed-out preview draft: edit, check, copy, restore", () => {
  it("copies the untouched draft and says so", async () => {
    const view = await mountWithPreview();
    expect(button(view.node, "Restore the original")).toBeUndefined();
    await click(view.node, "Copy draft");
    expect(writeText).toHaveBeenCalledWith(
      `${preview.draft.hook}\n\n${preview.draft.body}`
    );
    expect(view.node.textContent).toContain("Copied. Paste it into the platform");
    await view.close();
  });

  it("an edit that passes the truth check can be copied as edited", async () => {
    const view = await mountWithPreview();
    await type(bodyField(view.node), "Cronwise tells the team when a job misses its run.");
    expect(button(view.node, "Copy draft")!.disabled).toBe(false);
    expect(view.node.textContent).toContain("Your edit of the draft");
    await click(view.node, "Copy draft");
    expect(writeText).toHaveBeenCalledWith(
      `${preview.draft.hook}\n\nCronwise tells the team when a job misses its run.`
    );
    await view.close();
  });

  it("an edit that fails the truth check locks Copy, shows the issue and keeps the text", async () => {
    const view = await mountWithPreview();
    const edited = `${preview.draft.body}\n\n${SECRET}`;
    await type(bodyField(view.node), edited);
    expect(button(view.node, "Copy draft")!.disabled).toBe(true);
    expect(view.node.querySelector('[role="alert"]')!.textContent).toContain(
      "Performance or traction number is unsupported"
    );
    expect(view.node.querySelector('[role="alert"]')!.textContent).toContain(SECRET);
    expect(view.node.textContent).toContain("Your edit needs a fix");
    expect(bodyField(view.node).value).toBe(edited);
    expect(writeText).not.toHaveBeenCalled();
    await view.close();
  });

  it("Restore the original brings back the server draft and unlocks Copy", async () => {
    const view = await mountWithPreview();
    await type(bodyField(view.node), SECRET);
    await click(view.node, "Restore the original");
    expect(bodyField(view.node).value).toBe(preview.draft.body);
    expect(button(view.node, "Copy draft")!.disabled).toBe(false);
    expect(view.node.textContent).toContain("Truth check passed");
    expect(loadPreviewHandoff()?.edit).toBeUndefined();
    await view.close();
  });

  it("says so when the clipboard refuses", async () => {
    writeText.mockRejectedValueOnce(new Error("denied"));
    const view = await mountWithPreview();
    await click(view.node, "Copy draft");
    expect(view.node.textContent).toContain(
      "Copy failed. Select the draft text and copy it by hand."
    );
    expect(view.node.textContent).not.toContain("Copied.");
    await view.close();
  });

  it("the edit survives a reload from the browser handoff", async () => {
    const first = await mountWithPreview();
    await type(bodyField(first.node), "Cronwise tells the team when a job misses its run.");
    await first.close();
    const second = await mount();
    expect(bodyField(second.node).value).toBe(
      "Cronwise tells the team when a job misses its run."
    );
    expect(button(second.node, "Restore the original")).toBeTruthy();
    await second.close();
  });

  it("no edit, copy or restore reaches the network, analytics or the URL", async () => {
    const view = await mountWithPreview();
    const href = window.location.href;
    const tracked = mocks.track.mock.calls.length;
    await type(bodyField(view.node), `${preview.draft.body}\n\n${SECRET}`);
    await type(bodyField(view.node), "Cronwise tells the team when a job misses its run.");
    await click(view.node, "Copy draft");
    await click(view.node, "Restore the original");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mocks.guestPreview).toHaveBeenCalledTimes(1);
    expect(mocks.providers).toHaveBeenCalledTimes(1);
    expect(mocks.track.mock.calls.length).toBe(tracked);
    expect(JSON.stringify(mocks.track.mock.calls)).not.toMatch(/Cronwise|10k|job/);
    expect(window.location.href).toBe(href);
    await view.close();
  });
});

describe("landing copy for the short path", () => {
  const how = renderToStaticMarkup(createElement(HowItWorks));
  const faq = renderToStaticMarkup(createElement(FAQ));

  it("states the boundary: signed in, by hand, nothing sent", () => {
    expect(how).toContain("once you are signed in");
    expect(how).toContain("PostBeacon sends nothing and contacts nobody.");
    expect(faq).toContain("I shipped an update. Do I need a full plan to tell people?");
    expect(faq).toContain("you post and send it by hand: PostBeacon sends nothing.");
  });

  it("uses no banned marketing phrase and promises no outcome", () => {
    const text = `${how} ${faq}`.replace(/<[^>]+>/g, " ");
    expect(lintVoice(text)).toEqual([]);
    expect(text).not.toMatch(
      /\b(?:pricing|per month|guarantee[ds]?|more customers|revenue)\b/i
    );
  });
});
