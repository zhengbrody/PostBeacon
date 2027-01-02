// @vitest-environment jsdom
import { idleOutreach, idleRound, idleWeeklyTask } from "./helpers/weeklyTask";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, createElement, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResultsView } from "@/components/app/ResultsView";
import { PublishDialog } from "@/components/app/results/PublishDialog";
import { initialFlowState } from "@/hooks/launchFlowReducer";
import { DEMO_PROJECT } from "@/lib/demo";
import { defaultSuccessContract } from "@/lib/successContract";

/**
 * M30.2: recording a post is a short form. What the experiment freezes at
 * publish is prefilled under "Advanced details" and is the same whether or
 * not the founder opens it.
 */
type Props = ComponentProps<typeof PublishDialog>;
const twitter = DEMO_PROJECT.result.content.find((item) => item.platformId === "twitter")!;
const rec = DEMO_PROJECT.strategy.recommendations.find(
  (item) => item.platformId === "twitter"
)!;
const contract = defaultSuccessContract("Signups / installs");
const NO_COMPARISON = "Intended variable only; no controlled comparison claimed.";

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
  vi.unstubAllGlobals();
});

async function mount(patch: Partial<Props> = {}) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const props: Props = {
    content: twitter,
    facts: DEMO_PROJECT.facts,
    profile: DEMO_PROJECT.profile,
    rec,
    successContract: contract,
    defaultPostIdx: 0,
    onConfirm: vi.fn(),
    onClose: vi.fn(),
    ...patch,
  };
  await act(async () => root.render(createElement(PublishDialog, props)));
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  const dialog = container.querySelector('[role="dialog"]') as HTMLElement;
  const visibleText = () => {
    const copy = dialog.cloneNode(true) as HTMLElement;
    copy.querySelectorAll("[hidden]").forEach((node) => node.remove());
    return copy.textContent ?? "";
  };
  const button = (label: string) => {
    const node = [...dialog.querySelectorAll("button")].find(
      (item) => (item.getAttribute("aria-label") ?? item.textContent) === label
    );
    if (!node) throw new Error(`Missing button ${label}`);
    return node;
  };
  const click = (label: string) => act(async () => button(label).click());
  const setField = async (label: string, value: string) => {
    const input = [...dialog.querySelectorAll("label")]
      .find((item) => item.textContent === label)
      ?.parentElement?.querySelector("input");
    if (!input) throw new Error(`Missing field ${label}`);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        input,
        value
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  return { container, dialog, props, visibleText, button, click, setField };
}

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;

describe("the publish record, by default", () => {
  it("shows the platform, the selected draft, the link, the times and one confirm", async () => {
    const ui = await mount({
      content: {
        ...twitter,
        posts: [
          twitter.posts[0],
          { ...twitter.posts[0], hook: "How do you notice a dead cron job?" },
        ],
      },
      defaultPostIdx: 1,
    });
    const text = ui.visibleText();
    expect(text).toContain("Record your post on X / Twitter");
    expect(text).toContain("Version B");
    expect(text).toContain("How do you notice a dead cron job?");
    expect(text).toContain("Link to the post (optional)");
    expect(text).toContain("Publishednow");
    expect(text).toMatch(/Next checktomorrow at .+ · then on .+ at /);
    expect(text).toContain("PostBeacon doesn’t post for you.");
    for (const folded of [
      "Experiment contract",
      "Success rule",
      "What variable are you testing?",
      "Community / venue",
      "Angle you led with",
      "Which draft did you post?",
      NO_COMPARISON,
      "Prepare",
      "Measure",
    ])
      expect(text).not.toContain(folded);
    expect(ui.button("Advanced details⌄").getAttribute("aria-expanded")).toBe("false");
    expect(words(text)).toBeLessThanOrEqual(90);
    const footer = ui.button("Record this post").parentElement!;
    expect([...footer.querySelectorAll("button")].map((node) => node.textContent)).toEqual([
      "Record this post",
      "Cancel",
    ]);
  });

  it("a long draft is previewed, and shown whole on request", async () => {
    const body = `${"A plain sentence about cron jobs. ".repeat(12)}The end.`;
    const ui = await mount({
      content: { ...twitter, platformId: "reddit", posts: [{ ...twitter.posts[0], body }] },
    });
    expect(ui.visibleText()).not.toContain("The end.");
    expect(words(ui.visibleText())).toBeLessThanOrEqual(90);
    await ui.click("Show full draft");
    expect(ui.visibleText()).toContain("The end.");
  });

  it("sends the prefilled details without Advanced ever being opened", async () => {
    const ui = await mount();
    await ui.click("Record this post");
    expect(ui.props.onConfirm).toHaveBeenCalledTimes(1);
    expect(ui.props.onConfirm).toHaveBeenCalledWith({
      community: rec.venue ?? rec.bestMove ?? "",
      angle: rec.angle,
      postIdx: 0,
      variant: twitter.posts[0].hook,
      trackedUrl: "",
      variable: "exploratory",
      heldConstant: NO_COMPARISON,
    });
  });

  it("Advanced details holds the same values, editable, with the contract", async () => {
    const ui = await mount();
    await ui.click("Advanced details⌄");
    const text = ui.visibleText();
    for (const part of [
      "Experiment contract",
      "Audience / venue",
      "Success rule",
      "Snapshot on publish",
      NO_COMPARISON,
    ])
      expect(text).toContain(part);
    await ui.setField("Community / venue (where exactly)", "  r/selfhosted ");
    await ui.setField("Link to the post (optional)", "https://x.com/me/status/1");
    await ui.click("Record this post");
    expect(ui.props.onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({
        community: "r/selfhosted",
        angle: rec.angle,
        trackedUrl: "https://x.com/me/status/1",
        variable: "exploratory",
      })
    );
  });

  it("gates stay in view: an unsafe link, a blocked draft, an already recorded draft", async () => {
    const ui = await mount();
    await ui.setField("Link to the post (optional)", "javascript:alert(1)");
    expect(ui.visibleText()).toContain("Use a complete http:// or https:// URL");
    expect(ui.button("Record this post").disabled).toBe(true);
    await cleanup?.();

    const blocked = await mount({
      content: {
        ...twitter,
        posts: [{ ...twitter.posts[0], body: "Trusted by 90000 users." }],
      },
    });
    expect(blocked.visibleText()).toContain("Fix 1 truth issue");
    expect(blocked.button("Record this post").disabled).toBe(true);
    await blocked.click("Record this post");
    expect(blocked.props.onConfirm).not.toHaveBeenCalled();
    await cleanup?.();

    const tracked = await mount({ publishedPostIndices: [0] });
    expect(tracked.visibleText()).toContain("This draft is already tracked.");
    expect(tracked.button("Record this post").disabled).toBe(true);
  });

  it("the example says it is an example and keeps its own button", async () => {
    const ui = await mount({ demo: true });
    expect(ui.visibleText()).toContain("Simulate a post on X / Twitter");
    expect(ui.visibleText()).toContain("Nothing is posted, sent to a model, or saved.");
    expect(ui.button("Simulate publish").disabled).toBe(false);
  });
});

describe("the dialog itself", () => {
  it("is opaque, labelled and scrollable, with the confirm outside the scrolling part", async () => {
    const ui = await mount();
    expect(ui.dialog.getAttribute("aria-modal")).toBe("true");
    const title = document.getElementById(ui.dialog.getAttribute("aria-labelledby") ?? "");
    expect(title?.textContent).toBe("Record your post on X / Twitter");
    const classes = ui.dialog.className.split(/\s+/);
    expect(classes).toContain("bg-surface");
    expect(classes.some((name) => name.startsWith("bg-surface/"))).toBe(false);
    const scroller = ui.dialog.querySelector(".overflow-y-auto")!;
    expect(scroller.contains(ui.button("Record this post"))).toBe(false);
    expect(scroller.contains(ui.button("Advanced details⌄"))).toBe(true);
  });

  it("closes on Escape, on the backdrop and on Close; a click inside does not", async () => {
    const ui = await mount();
    await act(async () => ui.dialog.click());
    expect(ui.props.onClose).not.toHaveBeenCalled();
    await act(async () => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      );
    });
    expect(ui.props.onClose).toHaveBeenCalledTimes(1);
    await act(async () => (ui.dialog.parentElement as HTMLElement).click());
    expect(ui.props.onClose).toHaveBeenCalledTimes(2);
    await ui.click("Close");
    expect(ui.props.onClose).toHaveBeenCalledTimes(3);
    await ui.click("Cancel");
    expect(ui.props.onClose).toHaveBeenCalledTimes(4);
    expect(ui.props.onConfirm).not.toHaveBeenCalled();
  });

  it("takes the focus, keeps Tab inside and gives the focus back", async () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const ui = await mount();
    expect(document.activeElement).toBe(ui.dialog);
    const tab = (shiftKey = false) =>
      act(async () => {
        document.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Tab",
            shiftKey,
            bubbles: true,
            cancelable: true,
          })
        );
      });
    await tab();
    expect(document.activeElement).toBe(ui.button("Close"));
    await tab(true);
    expect(document.activeElement).toBe(ui.button("Cancel"));
    await tab();
    expect(document.activeElement).toBe(ui.button("Close"));
    // Nothing inside the closed Advanced panel is a stop.
    const hidden = ui.dialog.querySelector("[hidden] input, [hidden] select");
    expect(hidden).not.toBeNull();
    await cleanup?.();
    cleanup = undefined;
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});

describe("readable and still (M30 review)", () => {
  const SMALL = /(^|\s)(text-xs|text-\[(9|10|11|12)px\])(\s|$)/;
  const small = (root: HTMLElement) =>
    [...root.querySelectorAll<HTMLElement>("*")]
      .filter((node) => SMALL.test(node.getAttribute("class") ?? ""))
      .map((node) => node.textContent);

  it("no text in the record dialog is under 13 px, the unsafe-link error included", async () => {
    const ui = await mount();
    await ui.setField("Link to the post (optional)", "javascript:alert(1)");
    await ui.click("Advanced details⌄");
    const alert = ui.dialog.querySelector('[role="alert"]')!;
    expect(alert.textContent).toContain("Use a complete http:// or https:// URL");
    expect(alert.className).toContain("text-[13px]");
    expect(small(ui.dialog)).toEqual([]);
  });

  it("the page behind cannot scroll while the dialog is open, and can again after", async () => {
    document.body.style.overflow = "";
    await mount();
    expect(document.body.style.overflow).toBe("hidden");
    await cleanup?.();
    cleanup = undefined;
    expect(document.body.style.overflow).toBe("");
  });

  it("reduced motion is honoured by one global rule", () => {
    const css = readFileSync(resolve(__dirname, "../app/globals.css"), "utf8");
    const rule = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(rule).toMatch(/^@media \(prefers-reduced-motion: reduce\) \{\s*\*,/);
    expect(rule).toContain("animation-duration: 0.01ms !important");
    expect(rule).toContain("transition-duration: 0.01ms !important");
    expect(rule).toContain("scroll-behavior: auto !important");
  });
});

describe("what the experiment freezes at publish", () => {
  type ViewProps = ComponentProps<typeof ResultsView>;
  const viewProps = (): ViewProps => ({
    surface: "today",
    onSurface: vi.fn(),
    agentSurface: null,
    result: DEMO_PROJECT.result,
    strategy: DEMO_PROJECT.strategy,
    profile: DEMO_PROJECT.profile,
    facts: DEMO_PROJECT.facts,
    analysisReceipt: null,
    workspace: { experiments: [], taskLog: [], successContract: contract },
    memory: initialFlowState.memory,
    posted: {},
    launchDate: "",
    setLaunchDate: vi.fn(),
    loading: false,
    demo: false,
    onReset: vi.fn(),
    onAskCopilot: vi.fn(),
    emailRemindersAvailable: false,
    onToggleEmailReminders: vi.fn(),
    onTogglePosted: vi.fn(),
    onRegenerate: vi.fn(),
    onProposeRewrite: vi.fn(),
    onUpdatePost: vi.fn(),
    onUpdateStrategy: vi.fn(),
    onUpdateRecommendation: vi.fn(),
    onUpdateScheduleItem: vi.fn(),
    onRemoveScheduleItem: vi.fn(),
    onAddScheduleItem: vi.fn(),
    onRemoveChannel: vi.fn(),
    onAddChannel: vi.fn(),
    onRetryFailed: vi.fn(),
    onActTask: vi.fn(),
    onPublishExperiment: vi.fn(),
    onRecordOutcome: vi.fn(),
    onStopExperiment: vi.fn(),
    onGenerateVariant: vi.fn(),
    onPlanExperiment: vi.fn(),
    onPreparePlanned: vi.fn(),
    onCancelPlanned: vi.fn(),
    productUrl: DEMO_PROJECT.url,
    provider: "openai",
    onResearchOpportunities: vi.fn(),
    onClearOpportunityResearch: vi.fn(),
    onQueueOpportunity: vi.fn(),
    weeklyTask: idleWeeklyTask(),
    outreach: idleOutreach(),
    round: idleRound(),
    growthAgent: {
      runs: [],
      enabled: false,
      checking: false,
      error: "",
      busy: false,
      refresh: vi.fn(),
      start: vi.fn(),
      resume: vi.fn(),
      cancel: vi.fn(),
    },
    onReviewAgent: vi.fn(),
    projectId: "",
    onCompleteSetup: vi.fn(),
    onSaveProject: vi.fn(),
  });

  it("is the same record as before the dialog was shortened, and only after the confirm", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const props = viewProps();
    await act(async () => root.render(createElement(ResultsView, props)));
    cleanup = async () => {
      await act(async () => root.unmount());
      container.remove();
    };
    const click = (label: string) =>
      act(async () =>
        [...container.querySelectorAll("button")]
          .find((node) => node.textContent === label && !node.closest("[hidden]"))!
          .click()
      );
    // Copying asks; it creates nothing.
    await click("Copy draft");
    expect(container.textContent).toContain("Did you publish it?");
    expect(props.onPublishExperiment).not.toHaveBeenCalled();
    await click("Yes, record this post");
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(props.onPublishExperiment).not.toHaveBeenCalled();
    await click("Record this post");
    const publish = vi.mocked(props.onPublishExperiment);
    expect(publish).toHaveBeenCalledTimes(1);
    const [experiment] = publish.mock.calls[0];
    expect(experiment).toMatchObject({
      platformId: "twitter",
      postIdx: 0,
      community: rec.venue ?? rec.bestMove ?? "",
      angle: rec.angle,
      variant: twitter.posts[0].hook,
      status: "live",
      outcomes: [],
      successContract: contract,
    });
    expect(experiment.trackedUrl).toBeUndefined();
    expect(experiment.snapshot).toEqual({
      audience: DEMO_PROJECT.profile.audience,
      publisherVoice: DEMO_PROJECT.profile.publisherVoice ?? "brand",
      facts: DEMO_PROJECT.facts,
      draft: twitter.posts[0],
      variable: "exploratory",
      heldConstant: NO_COMPARISON,
      successContract: contract,
    });
    expect(Date.now() - Date.parse(experiment.publishedAt)).toBeLessThan(5_000);
  });
});
