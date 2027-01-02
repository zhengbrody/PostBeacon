// @vitest-environment jsdom
import { idleOutreach, idleRound, idleWeeklyTask } from "./helpers/weeklyTask";
import { act, createElement, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResultsView } from "@/components/app/ResultsView";
import { initialFlowState } from "@/hooks/launchFlowReducer";
import { DEMO_PROJECT } from "@/lib/demo";
import { defaultSuccessContract } from "@/lib/successContract";
import type { Experiment } from "@/lib/types";

/**
 * M29.1: Today folds what explains and moves what the agent works, and never
 * what warns, blocks or is due. "Shown" here means: not inside a `hidden`
 * panel.
 */
type Props = ComponentProps<typeof ResultsView>;

const baseProps = (): Props => ({
  surface: "today",
  onSurface: vi.fn(),
  agentSurface: null,
  result: DEMO_PROJECT.result,
  strategy: DEMO_PROJECT.strategy,
  profile: DEMO_PROJECT.profile,
  facts: DEMO_PROJECT.facts,
  analysisReceipt: null,
  workspace: {
    experiments: [],
    taskLog: [],
    successContract: defaultSuccessContract("Signups / installs"),
  },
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
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const props = { ...baseProps(), ...patch };
  const render = async (next: Partial<Props> = {}) => {
    Object.assign(props, next);
    await act(async () => root.render(createElement(ResultsView, props)));
  };
  await render();
  unmount = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  const shown = (node: Element) => !node.closest("[hidden]");
  const all = (selector: string) => [...container.querySelectorAll(selector)];
  /** Text of everything that is not inside a closed panel. */
  const visibleText = () => {
    const copy = container.cloneNode(true) as HTMLElement;
    copy.querySelectorAll("[hidden]").forEach((node) => node.remove());
    return copy.textContent ?? "";
  };
  const button = (label: string) => {
    const node = all("button").find((item) => item.textContent?.startsWith(label));
    if (!node) throw new Error(`Missing button ${label}`);
    return node as HTMLButtonElement;
  };
  const rows = (id: string) =>
    all(`section[aria-labelledby="${id}"] button`)
      .filter(shown)
      .map((node) => node.textContent ?? "");
  return { props, render, shown, all, visibleText, button, rows };
}

describe("Today in the prepare state", () => {
  it("shows the draft and one action row; the explanation and extras are closed", async () => {
    const ui = await mount();
    // The draft and its actions come first; the lifecycle bar, the improve
    // actions and the explanation follow them.
    const actions = [
      "Review & open X",
      "Copy draft",
      "Edit draft",
      "I already posted this",
    ];
    for (const label of actions) expect(ui.shown(ui.button(label))).toBe(true);
    const draft = ui.all('[role="group"][aria-label^="Draft for"]')[0];
    const follows = (node: Element) =>
      Boolean(draft.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING);
    for (const label of [...actions, "Improve", "Why this move"])
      expect(follows(ui.button(label))).toBe(true);
    expect(follows(ui.all('ol[aria-label="Progress of this post"]')[0])).toBe(true);
    expect(
      ui.button("I already posted this").compareDocumentPosition(ui.button("Improve")) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    for (const label of [
      "Make it sound more natural",
      "Change the opening",
      "Rewrite this draft",
      "Open in Campaigns",
    ])
      expect(ui.shown(ui.button(label))).toBe(false);
    const text = ui.visibleText();
    expect(text).toContain("Truth check passed");
    expect(text).toContain("You post it by hand; nothing is published automatically.");
    expect(text).toContain("Why this move");
    expect(text).not.toContain("Experiment contract");
    expect(text).not.toContain("Share kit");
    expect(text).not.toContain("you are reminded when");

    await act(async () => ui.button("Why this move").click());
    const opened = ui.visibleText();
    for (const part of ["Experiment contract", "Why this draft", "Share kit"])
      expect(opened).toContain(part);
    // The composer's draft-in-URL notice is on screen before it can be pressed.
    expect(text).toContain("browser history");
    await act(async () => ui.button("Improve").click());
    expect(ui.shown(ui.button("Rewrite this draft"))).toBe(true);
  });

  it("keeps the three founder tools on Home and the agent's three on Agent", async () => {
    const ui = await mount();
    expect(ui.rows("today-tools")).toEqual([
      "Product taskNot startedOpen",
      "Announce an updateNot startedOpen",
      "People to contactNo one addedOpen",
    ]);
    expect(ui.rows("agent-tools")).toEqual([]);
    await ui.render({ surface: "agent" });
    expect(ui.rows("agent-tools").map((row) => row.replace(/(Open|Close)$/, ""))).toEqual([
      "Trial invitationNot started",
      "Daily searchFictional example",
      "Scheduled postingFictional example",
    ]);
    expect(ui.all('section[aria-labelledby="today-tools"]')).toEqual([]);
  });

  it("puts the reminders line on Results", async () => {
    const ui = await mount({ surface: "results", emailRemindersAvailable: true });
    expect(ui.visibleText()).toContain(
      "In this app you are reminded when a 24h or 72h check opens."
    );
    const toggle = ui.all('input[type="checkbox"]').filter(ui.shown)[0] as HTMLInputElement;
    await act(async () => toggle.click());
    expect(ui.props.onToggleEmailReminders).toHaveBeenCalledWith(true, expect.anything());
  });
});

describe("what Today never folds", () => {
  it("a blocked truth check: the issues, the locks and the repair entry are on screen", async () => {
    // Today's move in the example is the X draft: add a traction claim to it.
    const content = DEMO_PROJECT.result.content.map((channel) =>
      channel.platformId === "twitter"
        ? {
            ...channel,
            posts: channel.posts.map((post) => ({
              ...post,
              body: `${post.body}\n\nAlready trusted by 10k users.`,
            })),
          }
        : channel
    );
    const ui = await mount({ result: { ...DEMO_PROJECT.result, content } });
    const alert = ui.all('[role="alert"]').filter(ui.shown)[0];
    expect(alert.textContent).toContain("Fix 1 truth issue");
    expect(alert.textContent).toContain("Already trusted by 10k users.");
    expect(ui.button("Copy draft").disabled).toBe(true);
    expect(ui.button("I already posted this").disabled).toBe(true);
    expect(ui.shown(ui.button("Repair issues with Copilot"))).toBe(true);
    expect(ui.shown(ui.button("Fix this draft"))).toBe(true);
    expect(ui.visibleText()).not.toContain("Truth check passed");
  });

  it("a due check-in: the record action is the move, and its form opens in place", async () => {
    const [first] = DEMO_PROJECT.result.content;
    const experiment: Experiment = {
      id: "live-1",
      platformId: first.platformId,
      platformName: first.platformName,
      community: "",
      angle: "One relatable story",
      variant: "A",
      hypothesis: "It will produce signups within 72h",
      publishedAt: new Date(Date.now() - 30 * 60 * 60 * 1000).toISOString(),
      status: "live",
      postIdx: 0,
      outcomes: [],
    };
    const ui = await mount({
      workspace: { ...baseProps().workspace, experiments: [experiment] },
      posted: { [`${first.platformId}-0`]: true },
    });
    expect(ui.shown(ui.button("Add 24h results"))).toBe(true);
    await act(async () => ui.button("Add 24h results").click());
    // The card's heading is the decision's primary, whatever editor is open.
    expect(ui.visibleText()).toContain("Add your 24h results");
    expect(ui.visibleText()).not.toContain("Record results and get the read");
    expect(ui.shown(ui.button("Save results"))).toBe(true);
  });

  it("agent work that waits for the founder is Home's task, said once", async () => {
    const run = {
      id: "run-1",
      projectId: "p1",
      status: "ready",
      phase: "ready",
      provider: "openai",
      interrupted: false,
      canResume: false,
      modelAttempted: true,
      sourceCount: 1,
      checkedSources: 1,
      updatedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      input: {
        mode: "product-led",
        sources: [],
        brief: { audience: "a", task: "t", feedback: "f" },
      },
    } as never;
    const ui = await mount({
      demo: false,
      projectId: "p1",
      growthAgent: { ...baseProps().growthAgent, enabled: true, runs: [run] },
    });
    // Finished agent work is the next step, so it is Home's task: it is not
    // listed a second time as waiting.
    const task = ui.all('h3[id="home-task"]')[0].textContent!;
    expect(task).toMatch(/agent|research|task/i);
    expect(ui.rows("home-agent").filter((row) => row.endsWith("Waiting for you"))).toEqual(
      []
    );
    await act(async () => ui.button("See all in Agent").click());
    expect(ui.props.onSurface).toHaveBeenCalledWith("agent");
  });

  it("a request in flight is the only thing that says the agent is working", async () => {
    const ui = await mount();
    expect(ui.visibleText()).not.toContain("Running now:");
    await ui.render({ growthAgent: { ...baseProps().growthAgent, busy: true } });
    expect(ui.visibleText()).toContain("Running now: Sending your research task request");
    await ui.render({ growthAgent: baseProps().growthAgent, loading: true });
    expect(ui.visibleText()).toContain("Running now:");
    await ui.render({ loading: false });
    expect(ui.visibleText()).not.toContain("Running now:");
  });

  it("a plan without a goal: Home says setup is needed, Agent holds the setup card", async () => {
    const ui = await mount({ workspace: { experiments: [], taskLog: [] }, demo: false });
    expect(ui.rows("today-tools")).toEqual([
      "Product taskNot startedOpen",
      "Announce an updateNot startedOpen",
    ]);
    expect(ui.shown(ui.button("Finish setup"))).toBe(false);
    // Home names it, and the row lands on the card it is about.
    expect(ui.rows("home-agent")).toContain("Agent toolsSetup needed");
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    await act(async () => ui.button("Agent toolsSetup needed").click());
    expect(ui.props.onSurface).toHaveBeenCalledWith("agent");
    await ui.render({ surface: "agent" });
    await act(async () => new Promise<void>((done) => setTimeout(done, 0)));
    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Agent setup");
    // Agent says what is missing, once as its objective and once where the tools go.
    expect(ui.visibleText()).toContain("No goal set yet");
    expect(ui.all('[aria-label="Agent setup"]')).toHaveLength(1);
    expect(ui.shown(ui.button("Finish setup"))).toBe(true);
    await act(async () => ui.button("Finish setup").click());
    expect(ui.props.onCompleteSetup).toHaveBeenCalledTimes(1);
  });
});

describe("agent tools that need the founder reach Home (M30 review)", () => {
  it("a project with no id yet: 'Save this project first'", async () => {
    const ui = await mount({ demo: false, projectId: "" });
    expect(ui.rows("home-agent")).toContain("Agent toolsSave this project first");
  });

  it("an agent load error is named, and its row opens the tool's own row", async () => {
    const ui = await mount({
      demo: false,
      projectId: "p1",
      growthAgent: { ...baseProps().growthAgent, enabled: true, error: "Could not load." },
    });
    expect(ui.rows("home-agent")).toContain("Trial invitationNeeds attention");
    Element.prototype.scrollIntoView = vi.fn();
    await act(async () => ui.button("Trial invitationNeeds attention").click());
    expect(ui.props.onSurface).toHaveBeenCalledWith("agent");
    await ui.render({ surface: "agent" });
    const row = ui
      .all('section[aria-labelledby="agent-tools"] button[aria-expanded]')
      .find((node) => node.textContent?.startsWith("Trial invitation"));
    expect(row?.getAttribute("aria-expanded")).toBe("true");
  });

  it("a tool that is only working is not listed as waiting", async () => {
    const ui = await mount({
      demo: false,
      projectId: "p1",
      growthAgent: { ...baseProps().growthAgent, enabled: true, busy: true },
    });
    expect(ui.rows("home-agent").some((row) => row.includes("Working"))).toBe(false);
  });
});

describe("review fixes", () => {
  it("F2: the task's Open Agent on an unsaved project saves, then goes to Agent in one click", async () => {
    const research = { ...DEMO_PROJECT.result, schedule: [] };
    const onSaveProject = vi.fn().mockResolvedValue(true);
    const ui = await mount({ demo: false, result: research, onSaveProject });
    await act(async () => ui.button("Open Agent").click());
    expect(onSaveProject).toHaveBeenCalledTimes(1);
    expect(ui.props.onSurface).toHaveBeenCalledWith("agent");
  });

  it("F2: a failed save stays on Home", async () => {
    const research = { ...DEMO_PROJECT.result, schedule: [] };
    const onSaveProject = vi.fn().mockResolvedValue(false);
    const ui = await mount({ demo: false, result: research, onSaveProject });
    await act(async () => ui.button("Open Agent").click());
    expect(onSaveProject).toHaveBeenCalledTimes(1);
    expect(ui.props.onSurface).not.toHaveBeenCalled();
  });

  it("F3: Improve and Why this move close when the move changes, not on a re-render", async () => {
    const ui = await mount();
    const open = () =>
      ["Improve", "Why this move"].map((label) =>
        ui.button(label).getAttribute("aria-expanded")
      );
    await act(async () => ui.button("Improve").click());
    await act(async () => ui.button("Why this move").click());
    await act(async () => ui.button("Edit draft").click());
    // An unrelated re-render and the project's first save change nothing.
    await ui.render({ loading: true });
    await ui.render({ loading: false, demo: true, projectId: "first-save" });
    expect(open()).toEqual(["true", "true"]);
    expect(ui.all("textarea").filter(ui.shown)).toHaveLength(2);
    // The first draft is recorded as posted: the next draft is a new move.
    await ui.render({ posted: { "twitter-0": true } });
    expect(open()).toEqual(["false", "false"]);
    // Another project with the same move ids is a new move too.
    await act(async () => ui.button("Improve").click());
    await ui.render({ projectId: "another-project" });
    expect(open()).toEqual(["false", "false"]);
  });
});
