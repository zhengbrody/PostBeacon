// @vitest-environment jsdom
import { act, createElement, type ComponentProps, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) =>
    createElement("a", { href }, children),
}));

import { InlinePostWorkbench } from "@/components/app/results/InlinePostWorkbench";
import { UrlStep } from "@/components/app/UrlStep";
import { HowItWorks, STEPS } from "@/components/landing/HowItWorks";
import {
  ALREADY_POSTED_LABEL,
  BEST_FIRST_TEST_LABEL,
  PRODUCT_URL_LABEL,
  PUBLISH_QUESTION,
  RECORD_POST_LABEL,
  TRUTH_CHECK_PASSED_LABEL,
  addResultsLabel,
} from "@/lib/appLabels";
import { DEMO_PROJECT } from "@/lib/demo";

/**
 * The landing page quotes control wording "In the app". Each quote is a
 * constant the app renders, so a rename in /app changes the landing page too.
 */
let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
  vi.unstubAllGlobals();
});

async function mount(node: ReturnType<typeof createElement>) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(node));
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  return container;
}

describe("the landing page quotes the app's own labels", () => {
  it("every quoted label is one of the app's constants, in the order of the work", () => {
    expect(STEPS.map((step) => step.label)).toEqual([
      PRODUCT_URL_LABEL,
      BEST_FIRST_TEST_LABEL,
      TRUTH_CHECK_PASSED_LABEL,
      PUBLISH_QUESTION,
      addResultsLabel("24h"),
      undefined,
    ]);
  });

  it("prints each of them after 'In the app:'", async () => {
    const page = await mount(createElement(HowItWorks));
    const quoted = [...page.querySelectorAll("li p span")].map((node) => node.textContent);
    expect(quoted).toEqual(STEPS.flatMap((step) => (step.label ? [step.label] : [])));
    // The button that no longer exists is not quoted.
    expect(page.textContent).not.toContain("I published it");
    expect(page.textContent).not.toContain("Record results");
  });
});

describe("the app renders those constants", () => {
  it("the URL step labels its field with the quoted wording", async () => {
    const step = await mount(
      createElement(UrlStep, {
        url: "",
        setUrl: vi.fn(),
        provider: "openai",
        setProvider: vi.fn(),
        availProviders: ["openai"],
        loading: false,
        onAnalyze: vi.fn(),
        onDemo: vi.fn(),
      })
    );
    expect(step.querySelector('label[for="url"]')?.textContent).toBe(PRODUCT_URL_LABEL);
  });

  it("the draft card shows the truth check, then asks the quoted question after a copy", async () => {
    vi.stubGlobal("navigator", {
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
    const content = DEMO_PROJECT.result.content[0];
    const props: ComponentProps<typeof InlinePostWorkbench> = {
      content: {
        ...content,
        posts: [
          { ...content.posts[0], hook: "A cron monitor.", body: "Review a sample job." },
        ],
      },
      facts: DEMO_PROJECT.facts,
      profile: DEMO_PROJECT.profile,
      posted: {},
      loading: false,
      onUpdatePost: vi.fn(),
      onProposeRewrite: vi.fn(),
      onPublish: vi.fn(),
      onAskCopilot: vi.fn(),
      onOpenCampaigns: vi.fn(),
    };
    const card = await mount(createElement(InlinePostWorkbench, props));
    const button = (label: string) =>
      [...card.querySelectorAll("button")].find((node) => node.textContent === label);
    expect(card.textContent).toContain(TRUTH_CHECK_PASSED_LABEL);
    // Before a copy or an open the question is not asked; the quiet route is there.
    expect(card.textContent).not.toContain(PUBLISH_QUESTION);
    expect(button(ALREADY_POSTED_LABEL)).toBeDefined();
    expect(button(RECORD_POST_LABEL)).toBeUndefined();

    await act(async () => button("Copy draft")!.click());
    expect(card.querySelector(`[aria-label="${PUBLISH_QUESTION}"]`)).not.toBeNull();
    await act(async () => button(RECORD_POST_LABEL)!.click());
    expect(props.onPublish).toHaveBeenCalledTimes(1);
  });

  it("an open check's button is the quoted one", () => {
    expect(addResultsLabel("24h")).toBe("Add 24h results");
    expect(addResultsLabel()).toBe("Add results");
  });
});
