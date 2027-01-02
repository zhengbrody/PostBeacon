// @vitest-environment jsdom
import { idleOutreach, idleRound, idleWeeklyTask } from "./helpers/weeklyTask";
import { act, createElement, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResultsView } from "@/components/app/ResultsView";
import { WEEK_SOURCE_NOTE } from "@/components/app/results/ProgressSummary";
import { WATCH_QUESTION } from "@/components/app/results/TodayTab";
import { initialFlowState } from "@/hooks/launchFlowReducer";
import { NOTHING_RUNNING } from "@/lib/agentInbox";
import { DEMO_PROJECT } from "@/lib/demo";
import { defaultSuccessContract } from "@/lib/successContract";
import { verdictFor } from "@/lib/today";
import type { Experiment, Outcome, Round, WorkspaceState } from "@/lib/types";

/**
 * M30.1 Home, rendered from the real ResultsView: one task with a plain
 * headline per state, the week in the founder's own numbers, the New update
 * entry, and the merged Results surface under its old ids.
 */
type Props = ComponentProps<typeof ResultsView>;
const H = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * H).toISOString();
const contract = { ...defaultSuccessContract("Signups / installs"), minimumResult: 3 };
const twitter = DEMO_PROJECT.result.content.find((item) => item.platformId === "twitter")!;

const outcome = (
  checkpoint: Outcome["checkpoint"],
  values: Partial<Outcome> = { signups: 5, impressions: 400 }
): Outcome => {
  const value = {
    id: `o-${checkpoint}`,
    checkpoint,
    recordedAt: ago(1),
    ...values,
  } as Outcome;
  value.verdict = verdictFor(value, {
    platformName: twitter.platformName,
    angle: "one-line setup",
    successContract: contract,
  });
  return value;
};
const experiment = (hours: number, outcomes: Outcome[] = []): Experiment => ({
  id: "e1",
  platformId: "twitter",
  platformName: twitter.platformName,
  community: "",
  angle: "one-line setup",
  variant: twitter.posts[0].hook,
  hypothesis: "",
  publishedAt: ago(hours),
  status: outcomes.length ? "analyzed" : "live",
  postIdx: 0,
  outcomes,
  successContract: contract,
});
const workspace = (
  experiments: Experiment[] = [],
  patch: Partial<WorkspaceState> = {}
): WorkspaceState => ({ experiments, taskLog: [], successContract: contract, ...patch });
const draftRound: Round = {
  id: "r1",
  revision: 1,
  status: "draft",
  change: "Shipped CSV export",
  availability: "public",
  audience: "a",
  tryAction: "t",
  question: "q",
  createdAt: ago(2),
  updatedAt: ago(1),
};

const baseProps = (): Props => ({
  surface: "today",
  onSurface: vi.fn(),
  agentSurface: null,
  result: DEMO_PROJECT.result,
  strategy: DEMO_PROJECT.strategy,
  profile: DEMO_PROJECT.profile,
  facts: DEMO_PROJECT.facts,
  analysisReceipt: null,
  workspace: workspace(),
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

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
  vi.unstubAllGlobals();
});

async function mount(patch: Partial<Props> = {}) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const props = { ...baseProps(), ...patch };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const render = async () => {
    await act(async () => root.render(createElement(ResultsView, props)));
  };
  await render();
  unmount = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  const shown = (node: Element) => !node.closest("[hidden]");
  const all = (selector: string) => [...container.querySelectorAll(selector)].filter(shown);
  const text = () => container.textContent ?? "";
  const button = (label: string) => {
    const node = all("button").find((item) => item.textContent?.startsWith(label));
    if (!node) throw new Error(`Missing button ${label}`);
    return node as HTMLButtonElement;
  };
  /** The filled buttons on screen: a screen has one primary action. */
  const filled = () =>
    all("button")
      .filter((item) => item.className.includes("bg-accent-600 text-white"))
      .map((item) => item.textContent);
  const tile = (label: string) =>
    [...all("dt").find((item) => item.textContent === label)!.parentElement!.children]
      .slice(1)
      .map((item) => item.textContent);
  return {
    container,
    props,
    all,
    text,
    button,
    filled,
    tile,
    headline: () => container.querySelector('h3[id="home-task"]')?.textContent,
    status: () => container.querySelector('h3[id="home-task"] + p')?.textContent,
    set: async (next: Partial<Props>) => {
      Object.assign(props, next);
      await render();
    },
  };
}

describe("Home: the one task, per state", () => {
  it("a ready draft: the headline, the channel, and the draft's own primary action", async () => {
    const ui = await mount();
    expect(ui.headline()).toBe("Your next post is ready");
    expect(ui.status()).toMatch(/^.+ · (Ready to review|A channel you have not tried)$/);
    expect(
      ui.container.querySelector('[role="group"][aria-label^="Draft for"]')
    ).not.toBeNull();
    expect(ui.filled()).toHaveLength(1);
  });

  it("a check that is open: 'Add your 24h results' with one primary button", async () => {
    const ui = await mount({ workspace: workspace([experiment(25)]) });
    expect(ui.headline()).toBe("Add your 24h results");
    expect(ui.status()).toBe("X / Twitter · 24h check is open");
    expect(ui.filled()).toEqual(["Add 24h results"]);
  });

  it("waiting: no primary button, and the post is said to be the founder's own", async () => {
    const ui = await mount({ workspace: workspace([experiment(30, [outcome("24h")])]) });
    expect(ui.headline()).toBe("Waiting for results on X / Twitter");
    expect(ui.status()).toMatch(/^Posted by you · 72h check opens in /);
    expect(ui.filled()).toEqual([]);
  });

  it("waiting: Copilot can be asked what to watch for; the question is written, not sent", async () => {
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    const ui = await mount({ workspace: workspace([experiment(30, [outcome("24h")])]) });
    const ask = ui.button("✦ What should I watch for?");
    expect(ask.textContent).toContain("1 model request if you send it");
    await act(async () => ask.click());
    expect(ui.props.onAskCopilot).toHaveBeenCalledTimes(1);
    const [prompt, platformId] = vi.mocked(ui.props.onAskCopilot).mock.calls[0];
    expect(prompt).toContain(WATCH_QUESTION);
    expect(prompt).toContain("Do not invent results.");
    expect(platformId).toBe("twitter");
    expect(fetched).not.toHaveBeenCalled();
    expect(ui.filled()).toEqual([]);
  });

  it("the deciding result is in: choose what's next, on Results", async () => {
    const ui = await mount({
      workspace: workspace([experiment(80, [outcome("24h"), outcome("72h")])]),
    });
    expect(ui.headline()).toBe("Choose what's next");
    expect(ui.status()).toBe("X / Twitter · The deciding result is in");
    await act(async () => ui.button("Choose the follow-up").click());
    expect(ui.props.onSurface).toHaveBeenCalledWith("results");
  });

  it("never more than one filled button on Home, in any of these states", async () => {
    for (const state of [
      workspace(),
      workspace([experiment(25)]),
      workspace([experiment(30, [outcome("24h")])]),
      workspace([experiment(80, [outcome("24h"), outcome("72h")])]),
    ]) {
      const ui = await mount({ workspace: state });
      expect(ui.filled().length).toBeLessThanOrEqual(1);
      await unmount?.();
      unmount = undefined;
    }
  });

  it("names the product and the goal above the task", async () => {
    const ui = await mount();
    const header = ui.container.querySelector("h2")!;
    expect(header.textContent).toBe(DEMO_PROJECT.profile.name);
    expect(header.parentElement?.textContent).toContain(
      "Goal: Signups / installs: at least 3 within 72 hours"
    );
  });
});

describe("Home: New update", () => {
  const field = (ui: Awaited<ReturnType<typeof mount>>) =>
    ui.container.querySelector<HTMLInputElement>("#home-update")!;
  const type = async (input: HTMLInputElement | HTMLTextAreaElement, value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!.call(
        input,
        value
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };

  it("hands what was typed to the update form, with no request and nothing recorded", async () => {
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    const ui = await mount();
    expect(field(ui).placeholder).toBe("What changed since your last update?");
    await type(field(ui), "  Shipped CSV export  ");
    await act(async () => ui.button("New update").click());
    const row = ui.all('section[aria-labelledby="today-tools"] button[aria-expanded]')[1];
    expect(row.textContent).toContain("Announce an update");
    expect(row.getAttribute("aria-expanded")).toBe("true");
    const change = ui.container.querySelector<HTMLTextAreaElement>('[id$="-change"]')!;
    expect(change.value).toBe("Shipped CSV export");
    expect(fetched).not.toHaveBeenCalled();
    expect(ui.props.onActTask).not.toHaveBeenCalled();
    expect(ui.props.onPublishExperiment).not.toHaveBeenCalled();
  });

  it("a sentence typed for one project is not in the form of the next, nor in the example", async () => {
    const ui = await mount();
    await type(field(ui), "SECRET-A shipped for Acme");
    await act(async () => ui.button("New update").click());
    const change = () =>
      ui.container.querySelector<HTMLTextAreaElement>('[id$="-change"]')!.value;
    expect(change()).toBe("SECRET-A shipped for Acme");
    // The first save of this same plan keeps what is in the form.
    await ui.set({ projectId: "A" });
    expect(change()).toBe("SECRET-A shipped for Acme");
    // Another project, then the example.
    await ui.set({ projectId: "B", result: { ...DEMO_PROJECT.result } });
    expect(change()).toBe("");
    await ui.set({ demo: true });
    expect(ui.text()).not.toContain("SECRET-A");
  });

  it("another project opened while this one had no id yet is another project", async () => {
    const ui = await mount();
    await type(field(ui), "SECRET-A shipped for Acme");
    await act(async () => ui.button("New update").click());
    await ui.set({ projectId: "B", result: { ...DEMO_PROJECT.result } });
    expect(ui.container.querySelector<HTMLTextAreaElement>('[id$="-change"]')!.value).toBe(
      ""
    );
  });

  it("a second sentence asks before it replaces what the founder typed in the form", async () => {
    const ui = await mount();
    await act(async () => ui.button("New update").click());
    const change = () =>
      ui.container.querySelector<HTMLTextAreaElement>('[id$="-change"]')!;
    await type(change(), "My own careful sentence");
    const audience = ui.container.querySelector<HTMLInputElement>('[id$="-audience"]')!;
    await type(audience, "People who export weekly");
    await type(field(ui), "Shipped CSV export");
    await act(async () => ui.button("New update").click());
    // Nothing the founder typed is gone, and the choice is theirs.
    expect(change().value).toBe("My own careful sentence");
    expect(ui.container.querySelector<HTMLInputElement>('[id$="-audience"]')!.value).toBe(
      "People who export weekly"
    );
    expect(ui.text()).toContain("Replace it with “Shipped CSV export”?");
    await act(async () => ui.button("Replace with this").click());
    expect(change().value).toBe("Shipped CSV export");
    expect(ui.container.querySelector<HTMLInputElement>('[id$="-audience"]')!.value).toBe(
      "People who export weekly"
    );
  });

  it("an empty entry still opens the form, empty", async () => {
    const ui = await mount();
    await act(async () => ui.button("New update").click());
    expect(ui.container.querySelector<HTMLTextAreaElement>('[id$="-change"]')!.value).toBe(
      ""
    );
  });

  it("an update already open: 'Continue your update', and no second one can be started", async () => {
    const ui = await mount({ workspace: workspace([], { rounds: [draftRound] }) });
    expect(field(ui)).toBeNull();
    await act(async () => ui.button("Continue your update").click());
    const row = ui.all('section[aria-labelledby="today-tools"] button[aria-expanded]')[1];
    expect(row.getAttribute("aria-expanded")).toBe("true");
  });

  it("a read-only project has no entry at all", async () => {
    const ui = await mount({ readOnly: true });
    expect(field(ui)).toBeNull();
    expect(ui.all("button").some((item) => item.textContent === "New update")).toBe(false);
  });
});

describe("Home and Results: this week", () => {
  it("nothing entered reads 'Not recorded', never 0", async () => {
    const ui = await mount({ workspace: workspace([experiment(30)]) });
    expect(ui.tile("Published")[0]).toBe("1");
    for (const label of ["Replies", "Product trials", "Paying customers"])
      expect(ui.tile(label)[0]).toBe("Not recorded");
    expect(ui.text()).toContain(WEEK_SOURCE_NOTE);
  });

  it("a zero the founder entered reads 0", async () => {
    const ui = await mount({
      workspace: workspace([experiment(30, [outcome("24h", { replies: 0, signups: 0 })])]),
    });
    expect(ui.tile("Replies")[0]).toBe("0");
    // Signups are named as signups beside trials; they are not counted as trials.
    expect(ui.tile("Product trials")).toEqual([
      "Not recorded",
      "Signups you recorded on posts: 0",
    ]);
  });

  it("typed revenue never becomes a customer count", async () => {
    const ui = await mount({
      workspace: workspace([experiment(30, [outcome("24h", { revenue: 120 })])]),
    });
    expect(ui.tile("Paying customers")).toEqual([
      "Not recorded",
      "Revenue you reported: $120",
    ]);
  });

  it("Results opens with the same numbers", async () => {
    const state = workspace([experiment(30, [outcome("24h", { replies: 4 })])]);
    const home = await mount({ workspace: state });
    const onHome = ["Published", "Replies", "Product trials", "Paying customers"].map(
      home.tile
    );
    await home.set({ surface: "results" });
    expect(
      ["Published", "Replies", "Product trials", "Paying customers"].map(home.tile)
    ).toEqual(onHome);
  });
});

describe("Results: one surface under the old ids too", () => {
  it.each(["results", "timeline", "review"] as const)(
    "%s: numbers, then status and history, then what next",
    async (surface) => {
      const ui = await mount({
        surface,
        workspace: workspace([experiment(30, [outcome("24h")])]),
      });
      const text = ui.text();
      const order = ["Published", "History", "What worked", "What next"].map((part) =>
        text.indexOf(part)
      );
      expect(order.every((at) => at >= 0)).toBe(true);
      expect([...order].sort((a, b) => a - b)).toEqual(order);
      // Home's task is not on this surface.
      expect(ui.headline()).toBeUndefined();
    }
  );

  it("prints the same next step Home shows", async () => {
    const state = workspace([experiment(25)]);
    const ui = await mount({ workspace: state, surface: "results" });
    expect(ui.text()).toContain("Record 24h results — X / Twitter");
    await act(async () => ui.button("Add 24h results").click());
    expect(ui.props.onSurface).toHaveBeenCalledWith("today");
  });
});

describe("Home: agent activity", () => {
  it("with no record, says so and does not claim work", async () => {
    const ui = await mount({
      demo: true,
      strategy: { ...DEMO_PROJECT.strategy, meta: undefined },
      result: {
        ...DEMO_PROJECT.result,
        content: DEMO_PROJECT.result.content.map((item) => ({ ...item, meta: undefined })),
      },
    });
    const section = ui.container.querySelector('section[aria-labelledby="home-agent"]')!;
    expect(section.textContent).toContain(NOTHING_RUNNING);
    expect(section.textContent).not.toContain("Working");
  });

  it("shows at most three events", async () => {
    const ui = await mount();
    const events = ui.all('section[aria-labelledby="home-agent"] li');
    expect(events.length).toBeLessThanOrEqual(3);
  });
});
