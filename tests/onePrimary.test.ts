// @vitest-environment jsdom
import { idleOutreach, idleRound, idleWeeklyTask } from "./helpers/weeklyTask";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResultsView } from "@/components/app/ResultsView";
import { STICKY_PRIMARY } from "@/components/app/results/InlinePostWorkbench";
import { initialFlowState } from "@/hooks/launchFlowReducer";
import { DEMO_PROJECT } from "@/lib/demo";
import { defaultSuccessContract } from "@/lib/successContract";
import { verdictFor } from "@/lib/today";

const H = 3_600_000;
const ago = (h: number) => new Date(Date.now() - h * H).toISOString();
const contract = { ...defaultSuccessContract("Signups / installs"), minimumResult: 3 };
const twitter = DEMO_PROJECT.result.content.find((i) => i.platformId === "twitter")!;
const outcome = (checkpoint: any, values: any = { signups: 5, impressions: 400 }) => {
  const v: any = { id: `o-${checkpoint}`, checkpoint, recordedAt: ago(1), ...values };
  v.verdict = verdictFor(v, {
    platformName: twitter.platformName,
    angle: "a",
    successContract: contract,
  });
  return v;
};
const exp = (hours: number, outcomes: any[] = []): any => ({
  id: "e1",
  platformId: "twitter",
  platformName: twitter.platformName,
  community: "",
  angle: "a",
  variant: twitter.posts[0].hook,
  hypothesis: "",
  publishedAt: ago(hours),
  status: outcomes.length ? "analyzed" : "live",
  postIdx: 0,
  outcomes,
  successContract: contract,
});
const ws = (e: any[] = [], patch: any = {}) => ({
  experiments: e,
  taskLog: [],
  successContract: contract,
  ...patch,
});
const round: any = {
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
const base = (): any => ({
  surface: "today",
  onSurface: vi.fn(),
  agentSurface: null,
  result: DEMO_PROJECT.result,
  strategy: DEMO_PROJECT.strategy,
  profile: DEMO_PROJECT.profile,
  facts: DEMO_PROJECT.facts,
  analysisReceipt: null,
  workspace: ws(),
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
const blockedResult = {
  ...DEMO_PROJECT.result,
  content: DEMO_PROJECT.result.content.map((c) => ({
    ...c,
    posts: c.posts.map((p) => ({
      ...p,
      body: "Trusted by 90000 users. Try [insert URL].",
    })),
  })),
};
const states: Record<string, any> = {
  ready: {},
  blocked: { result: blockedResult },
  due: { workspace: ws([exp(25)]) },
  waiting: { workspace: ws([exp(30, [outcome("24h")])]) },
  recorded: { workspace: ws([exp(80, [outcome("24h"), outcome("72h")])]) },
  // The deciding check recorded zero with no views: no follow-up is recommended.
  silent: {
    workspace: ws([
      exp(80, [outcome("24h", { signups: 0 }), outcome("72h", { signups: 0 })]),
    ]),
  },
  round: { workspace: ws([], { rounds: [round] }), round: { ...idleRound(), round } },
  readonly: { readOnly: true },
  example: { demo: true },
};

/**
 * M30: a screen has at most one filled button, on every destination and in
 * every state of the work. Closed rows and hidden panels are not on screen.
 */
const SURFACES = ["today", "agent", "plan", "results"] as const;
let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
  vi.unstubAllGlobals();
});
async function show(patch: any, surface: string) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () =>
    root.render(createElement(ResultsView, { ...base(), ...patch, surface }))
  );
  unmount = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  const filled = [...container.querySelectorAll("button,a")]
    .filter(
      (node) =>
        !node.closest("[hidden]") &&
        !node.closest("details:not([open])") &&
        node.className.includes("bg-accent-600 text-white")
    )
    .map((node) => node.textContent);
  return { container, filled };
}

describe("one filled button per screen", () => {
  for (const [name, patch] of Object.entries(states))
    for (const surface of SURFACES)
      it(`${name} · ${surface}`, async () => {
        const { filled } = await show(patch, surface);
        expect(filled.length).toBeLessThanOrEqual(1);
      });

  it("Home's filled button is the task's own, and a wait has none", async () => {
    expect((await show(states.ready, "today")).filled).toEqual(["Review & open X ↗"]);
    await unmount?.();
    expect((await show(states.blocked, "today")).filled).toEqual(["Fix this draft"]);
    await unmount?.();
    expect((await show(states.due, "today")).filled).toEqual(["Add 24h results"]);
    await unmount?.();
    expect((await show(states.waiting, "today")).filled).toEqual([]);
    await unmount?.();
    // An open update: its card is open below and holds the filled button.
    expect((await show(states.round, "today")).filled).toEqual(["Draft the invitation"]);
  });

  it("on Results the follow-up choice is filled, the pointer to it is not", async () => {
    const { filled } = await show(states.recorded, "results");
    expect(filled).toEqual(["Same place, new opening · recommended"]);
  });

  it("with no recommended follow-up, Results' What next holds the filled button", async () => {
    const home = await show(states.silent, "today");
    expect(home.filled).toHaveLength(1);
    await unmount?.();
    const { container, filled } = await show(states.silent, "results");
    expect(filled).toHaveLength(1);
    const next = [...container.querySelectorAll("h2")].find(
      (heading) => heading.textContent === "What next"
    )!;
    const button = next.parentElement!.querySelector("button")!;
    expect(button.className).toContain("bg-accent-600 text-white");
    expect(filled[0]).toBe(button.textContent);
    expect(container.textContent).not.toContain("· recommended");
  });
});

describe("the move card's floating button", () => {
  it("is pinned to the viewport: no ancestor of it is transformed or filtered", async () => {
    const { container } = await show(states.ready, "today");
    const bar = [...container.querySelectorAll("div")].find((node) =>
      node.className.includes("max-sm:fixed")
    )!;
    expect(bar.className).toContain(STICKY_PRIMARY);
    for (
      let node = bar.parentElement;
      node && node !== document.body;
      node = node.parentElement
    )
      expect(node.className).not.toMatch(
        /(^|\s)(transform|filter|backdrop-|perspective|will-change|contain-|scale-|rotate-|translate-|blur)/
      );
  });

  it("leaves the Copilot launcher's corner free", () => {
    // 7.5rem reserved on the right: the launcher is 1rem from the edge and
    // at most 6rem wide below `sm`.
    expect(STICKY_PRIMARY).toContain("max-sm:pr-[7.5rem]");
    expect(STICKY_PRIMARY).toContain(
      "max-sm:bottom-[calc(3.5625rem+env(safe-area-inset-bottom))]"
    );
  });
});

describe("one filled button, in the states the review found (M30 review)", () => {
  const filledIn = (root: ParentNode) =>
    [...root.querySelectorAll("button,a")]
      .filter(
        (node) =>
          !node.closest("[hidden]") &&
          !node.closest("details:not([open])") &&
          !node.closest("[inert]") &&
          node.className.includes("bg-accent-600 text-white")
      )
      .map((node) => node.textContent);
  /** Opens every closed row on screen, as a founder exploring would. */
  const openRows = async (container: HTMLElement) => {
    for (let pass = 0; pass < 3; pass += 1) {
      const closed = [
        ...container.querySelectorAll<HTMLButtonElement>('button[aria-expanded="false"]'),
      ].filter((node) => !node.closest("[hidden]") && !node.disabled);
      if (!closed.length) return;
      for (const row of closed) await act(async () => row.click());
    }
  };
  const handedOver = {
    ...round,
    status: "confirmed" as const,
    invitation: {
      publicPost: "CSV export is live. Try one report and tell me if the columns match.",
      directMessage: "I added CSV export. Could you try one report?",
      source: "manual" as const,
    },
    handoff: { postedAt: ago(30) },
  };

  it("an open update and a due check together", async () => {
    const { filled } = await show(
      {
        workspace: ws([exp(25)], { rounds: [round] }),
        round: { ...idleRound(), round },
      },
      "today"
    );
    expect(filled).toEqual(["Add 24h results"]);
  });

  it("a due update check-in as Home's task has the filled button", async () => {
    const { filled } = await show(
      {
        workspace: ws([], { rounds: [handedOver] }),
        round: { ...idleRound(), round: handedOver },
      },
      "today"
    );
    expect(filled).toHaveLength(1);
  });

  it.each([
    ["Home", {}, "today"],
    ["Home, a check due", { workspace: ws([exp(25)]) }, "today"],
    ["the example's Agent page", { demo: true }, "agent"],
    ["Agent, a check due", { workspace: ws([exp(25)]) }, "agent"],
  ])("%s with every row opened", async (_, patch, surface) => {
    const { container } = await show(patch, surface);
    await openRows(container);
    expect(filledIn(container).length).toBeLessThanOrEqual(1);
  });

  it("the record dialog over the question row", async () => {
    const { container } = await show({}, "today");
    const press = async (label: string) => {
      const node = [...container.querySelectorAll("button")].find(
        (item) => !item.closest("[hidden]") && item.textContent?.startsWith(label)
      );
      if (!node) throw new Error(`Missing ${label}`);
      await act(async () => node.click());
    };
    vi.spyOn(window, "open").mockReturnValue(null);
    Object.assign(navigator, { clipboard: { writeText: vi.fn(async () => {}) } });
    await press("Review & open X");
    await press("Yes, record this post");
    vi.restoreAllMocks();
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    // The question row is still on the page behind, and is not filled.
    expect(container.textContent).toContain("Did you publish it?");
    expect(filledIn(container)).toEqual(["Record this post"]);
  });
});

describe("one <h1> per workspace surface (M30 review)", () => {
  it.each([
    ["today", DEMO_PROJECT.profile.name],
    ["agent", "Agent"],
    ["plan", "Campaigns"],
    ["results", "Results"],
  ])("%s", async (surface, title) => {
    const { container } = await show({}, surface);
    const headings = [...container.querySelectorAll("h1")].filter(
      (node) => !node.closest("[hidden]")
    );
    expect(headings.map((node) => node.textContent)).toEqual([title]);
  });
});

describe("no control label under 13 px (M30 review)", () => {
  const SMALL = /(^|\s)(text-xs|text-\[(9|10|11|12)px\])(\s|$)/;

  it("the example strip's buttons and 'Compare'", async () => {
    const twoDrafts = {
      ...DEMO_PROJECT.result,
      content: DEMO_PROJECT.result.content.map((c) =>
        c.platformId === "twitter"
          ? { ...c, posts: [c.posts[0], { ...c.posts[0], hook: "Why now?" }] }
          : c
      ),
    };
    const { container } = await show({ demo: true, result: twoDrafts }, "today");
    const strip = container.querySelector('[aria-label="Example walkthrough"]');
    const buttons = [
      ...(strip?.querySelectorAll("button") ?? []),
      ...[...container.querySelectorAll("button")].filter(
        (node) => node.textContent === "Compare"
      ),
    ];
    expect(buttons.length).toBeGreaterThanOrEqual(3);
    expect(buttons.map((node) => node.textContent)).toContain("Compare");
    for (const node of buttons) expect(node.className).not.toMatch(SMALL);
  });
});
