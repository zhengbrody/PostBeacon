// @vitest-environment jsdom
import { idleOutreach, idleRound, idleWeeklyTask } from "./helpers/weeklyTask";
import { act, createElement, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResultsView } from "@/components/app/ResultsView";
import { initialFlowState } from "@/hooks/launchFlowReducer";
import { deriveCampaigns } from "@/lib/campaigns";
import { DEMO_PROJECT } from "@/lib/demo";
import { defaultSuccessContract } from "@/lib/successContract";
import { verdictFor } from "@/lib/today";
import type { Experiment, Outcome, Round, WorkspaceState } from "@/lib/types";

/**
 * M30 review (B1): Campaigns leads with the posts and updates themselves, as
 * a projection over the plan and the founder's records. Nothing is stored.
 */
type Props = ComponentProps<typeof ResultsView>;
const H = 3_600_000;
const NOW = new Date();
const ago = (hours: number) => new Date(NOW.getTime() - hours * H).toISOString();
const contract = { ...defaultSuccessContract("Signups / installs"), minimumResult: 3 };
const result = DEMO_PROJECT.result;
const twitter = result.content.find((item) => item.platformId === "twitter")!;

const outcome = (checkpoint: Outcome["checkpoint"], signups: number): Outcome => {
  const value = {
    id: `o-${checkpoint}`,
    checkpoint,
    recordedAt: ago(1),
    signups,
    impressions: 400,
  } as Outcome;
  value.verdict = verdictFor(value, {
    platformName: twitter.platformName,
    angle: "one-line setup",
    successContract: contract,
  });
  return value;
};
const experiment = (
  id: string,
  hours: number,
  outcomes: Outcome[] = [],
  over: Partial<Experiment> = {}
): Experiment => ({
  id,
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
  ...over,
});
const round = (over: Partial<Round>): Round => ({
  id: "r1",
  revision: 1,
  status: "draft",
  change: "CSV export for every report",
  availability: "public",
  audience: "people who build reports",
  tryAction: "Export one report",
  question: "Did the columns match?",
  createdAt: ago(5),
  updatedAt: ago(5),
  ...over,
});
const workspace = (over: Partial<WorkspaceState> = {}): WorkspaceState => ({
  experiments: [],
  taskLog: [],
  successContract: contract,
  ...over,
});
const derive = (state: WorkspaceState, posted: Record<string, boolean> = {}) =>
  deriveCampaigns({ result, workspace: state, posted }, NOW);

describe("deriveCampaigns", () => {
  it("a fresh plan: one 'Draft ready' row per channel, nothing past, no update", () => {
    const campaigns = derive(workspace());
    expect(campaigns.current).toHaveLength(result.content.length);
    for (const row of campaigns.current) {
      expect(row.status).toMatch(/^Draft ready/);
      expect(row.target.kind).toBe("draft");
      expect(row.attention).toBe(false);
    }
    expect(campaigns.past).toEqual([]);
    expect(campaigns.updates).toEqual([]);
  });

  it("a post that waits names its next check and claims no result", () => {
    const [row] = derive(workspace({ experiments: [experiment("e1", 2)] }), {
      "twitter-0": true,
    }).current;
    expect(row.status).toMatch(/^Posted by you · 24h check opens in /);
    expect(row.status).not.toMatch(/result|reached|missed/);
    expect(row.target).toEqual({ kind: "result", experimentId: "e1" });
  });

  it("a due check leads the list and opens that check", () => {
    const [row] = derive(workspace({ experiments: [experiment("e1", 30)] })).current;
    expect(row).toMatchObject({
      status: "Posted by you · 24h check is open",
      attention: true,
      actionLabel: "Add 24h results",
      target: { kind: "record", experimentId: "e1", checkpoint: "24h" },
    });
  });

  it("a 24h first signal keeps the post current; the 72h result makes it past, in plain words", () => {
    const first = derive(
      workspace({ experiments: [experiment("e1", 30, [outcome("24h", 5)])] })
    );
    expect(first.past).toEqual([]);
    expect(first.current[0].status).toMatch(/72h check opens in/);
    const done = derive(
      workspace({
        experiments: [experiment("e1", 80, [outcome("24h", 5), outcome("72h", 5)])],
      })
    );
    expect(done.past).toHaveLength(1);
    expect(done.past[0].status).toBe("72h result: target reached");
    expect(done.past[0].status).not.toMatch(/supported|promising|no-signal|verdict/);
    expect(done.current.some((row) => row.id === "post:e1")).toBe(false);
  });

  it("a stopped post and an archived one are past, and say which", () => {
    const campaigns = derive(
      workspace({
        experiments: [experiment("e1", 50, [], { status: "stopped" })],
        archivedExperiments: [experiment("old", 400, [outcome("72h", 0)])],
      })
    );
    expect(campaigns.past.map((row) => row.status)).toEqual([
      "Stopped by you",
      "Earlier plan · 72h result: target not reached",
    ]);
  });

  it("a draft that was posted is not offered again as 'Draft ready'", () => {
    const campaigns = derive(workspace({ experiments: [experiment("e1", 2)] }), {
      "twitter-0": true,
    });
    const drafts = campaigns.current.filter(
      (row) => row.target.kind === "draft" && row.target.platformId === "twitter"
    );
    for (const row of drafts)
      expect(row.target).not.toMatchObject({ platformId: "twitter", postIdx: 0 });
  });

  it("updates: each state says only what the founder recorded", () => {
    const states = (rounds: Round[]) =>
      derive(workspace({ rounds })).updates.map((row) => row.status);
    expect(states([round({})])).toEqual(["Started, no wording yet"]);
    expect(states([round({ status: "confirmed" })])).toEqual([
      "Confirmed, not posted or sent yet",
    ]);
    expect(
      states([round({ status: "confirmed", handoff: { postedAt: ago(30) } })])
    ).toEqual(["Posted or sent by you · 24h check-in is open"]);
    expect(states([round({ status: "archived" })])).toEqual(["Archived"]);
    expect(derive(workspace({ rounds: [round({})] })).updates[0].title).toBe(
      "“CSV export for every report”"
    );
  });

  it("changes nothing it is given", () => {
    const state = workspace({
      experiments: [experiment("e1", 30)],
      rounds: [round({})],
    });
    const before = JSON.stringify(state);
    derive(state);
    expect(JSON.stringify(state)).toBe(before);
  });
});

const baseProps = (): Props => ({
  surface: "plan",
  onSurface: vi.fn(),
  agentSurface: null,
  result,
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
  demo: true,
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
  Element.prototype.scrollIntoView = vi.fn();
  const props = { ...baseProps(), ...patch };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const render = async (next: Partial<Props> = {}) => {
    Object.assign(props, next);
    await act(async () => root.render(createElement(ResultsView, props)));
  };
  await render();
  unmount = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  const rows = (label: string) =>
    [
      ...container.querySelectorAll<HTMLButtonElement>(`ul[aria-label="${label}"] button`),
    ].filter((node) => !node.closest("[hidden]"));
  const visibleText = () => {
    const copy = container.cloneNode(true) as HTMLElement;
    copy.querySelectorAll("[hidden]").forEach((node) => node.remove());
    return copy.textContent ?? "";
  };
  const settle = () => act(async () => new Promise<void>((done) => setTimeout(done, 40)));
  return { container, props, render, rows, visibleText, settle };
}

describe("the Campaigns surface", () => {
  it("opens on the campaigns; the strategy report waits behind one closed row", async () => {
    const ui = await mount({
      workspace: workspace({ experiments: [experiment("e1", 30)] }),
    });
    expect(ui.container.querySelectorAll("h1")).toHaveLength(1);
    expect(ui.container.querySelector("h1")?.textContent).toBe("Campaigns");
    expect(ui.rows("In progress")[0].textContent).toContain(
      "Posted by you · 24h check is open"
    );
    const library = [...ui.container.querySelectorAll("button")].find((node) =>
      node.textContent?.startsWith("Strategy and all drafts")
    )!;
    expect(library.getAttribute("aria-expanded")).toBe("false");
    // The report is not in the first read.
    expect(ui.visibleText()).not.toContain("⬇ Markdown");
    expect(ui.container.textContent).toContain("⬇ Markdown");
    await act(async () => library.click());
    expect(library.getAttribute("aria-expanded")).toBe("true");
    expect(
      [...ui.container.querySelectorAll('[role="tab"], button')].some(
        (node) => !node.closest("[hidden]") && node.textContent?.startsWith("Content")
      )
    ).toBe(true);
  });

  it("a due row opens that check on Home; nothing is recorded by opening it", async () => {
    const ui = await mount({
      workspace: workspace({ experiments: [experiment("e1", 30)] }),
    });
    await act(async () => ui.rows("In progress")[0].click());
    expect(ui.props.onSurface).toHaveBeenCalledWith("today");
    await ui.render({ surface: "today" });
    await ui.settle();
    expect(ui.visibleText()).toContain("24h");
    expect(
      ui.container.querySelector("form, [role='dialog'], [role='group']")
    ).not.toBeNull();
    expect(ui.props.onRecordOutcome).not.toHaveBeenCalled();
  });

  it("a draft row opens that draft on Home", async () => {
    const ui = await mount();
    const row = ui
      .rows("In progress")
      .find((node) => node.textContent?.startsWith(twitter.platformName))!;
    expect(row.textContent).toContain("Open draft");
    await act(async () => row.click());
    expect(ui.props.onSurface).toHaveBeenCalledWith("today");
    await ui.render({ surface: "today" });
    await ui.settle();
    expect(
      ui.container.querySelector('[role="group"][aria-label^="Draft for"]')
    ).not.toBeNull();
    expect(ui.props.onPublishExperiment).not.toHaveBeenCalled();
  });

  it("a past row opens Results; an update row opens the update", async () => {
    const ui = await mount({
      workspace: workspace({
        experiments: [experiment("e1", 80, [outcome("24h", 5), outcome("72h", 5)])],
        rounds: [round({})],
      }),
    });
    expect(ui.rows("Past posts")[0].textContent).toContain("72h result: target reached");
    await act(async () => ui.rows("Updates")[0].click());
    expect(ui.props.onSurface).toHaveBeenLastCalledWith("today");
    await act(async () => ui.rows("Past posts")[0].click());
    expect(ui.props.onSurface).toHaveBeenLastCalledWith("results");
  });
});
