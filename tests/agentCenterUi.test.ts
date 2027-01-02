// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AgentCenter,
  READ_ONLY_REFUSAL,
  type AgentCenterProps,
} from "@/components/app/agent/AgentCenter";
import { NOTHING_RUNNING } from "@/lib/agentInbox";
import { emptyMemory } from "@/lib/copilotActions";
import { decideNextMove } from "@/lib/nextMove";
import type {
  GenerateResult,
  MarketingStrategy,
  Round,
  SuccessContract,
  WeeklyTask,
  WorkspaceState,
} from "@/lib/types";

/**
 * M30.3: the Agent surface as the founder meets it. One filled button, real
 * verbs, a box that shows where it leads before it goes there, and no claim of
 * work that is not running.
 */
const now = new Date("2027-01-01T12:00:00Z");
const ago = (hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString();
const contract: SuccessContract = {
  primaryGoal: "Free signups",
  primarySignal: "signups",
  minimumResult: 3,
  evaluationWindow: "72h",
};
const strategy = {
  recommendations: [
    {
      platformId: "twitter",
      platformName: "X / Twitter",
      priority: "high",
      score: 90,
      angle: "a",
      bestMove: "Post",
      venue: "",
    },
  ],
} as unknown as MarketingStrategy;
const result = {
  content: [
    {
      platformId: "twitter",
      platformName: "X / Twitter",
      posts: [{ hook: "Cron jobs fail quietly", body: "Body" }],
    },
  ],
  schedule: [
    { day: 1, platformId: "twitter", platformName: "X / Twitter", action: "Post" },
  ],
} as unknown as GenerateResult;
const round = {
  id: "r1",
  revision: 4,
  status: "draft",
  change: "Added CSV export",
  availability: "public",
  audience: "people who asked",
  tryAction: "Export one report",
  question: "Was it right?",
  invitation: { directMessage: "It is there now.", source: "agent", factIds: [] },
  createdAt: ago(5),
  updatedAt: ago(4),
} as Round;
const task = {
  id: "t1",
  revision: 2,
  status: "proposed",
  intake: { pain: "p", successSignal: "s", hoursAvailable: 2 },
  proposal: { title: "Put export on the first screen" },
  proposalSource: "model",
  progress: [],
  createdAt: ago(3),
  updatedAt: ago(2),
} as unknown as WeeklyTask;

let container: HTMLDivElement;
let root: Root;
const handlers = () => ({
  onOpenMove: vi.fn(),
  onSkipMove: vi.fn(),
  onCancelPlanned: vi.fn(),
  onClearResearch: vi.fn(),
  onReviewAgent: vi.fn(),
  onSetGoal: vi.fn(),
  onOpenHome: vi.fn(),
  onPrefill: vi.fn(),
  onAskCopilot: vi.fn(),
});
const controllers = (refusal: string | null = null) => ({
  round: { drafting: false, send: vi.fn((_command: unknown) => refusal) },
  weeklyTask: {
    planning: false,
    send: vi.fn((_command: unknown) => refusal),
    cancelPlanning: vi.fn(),
  },
  outreach: { drafting: false },
  growthAgent: {
    runs: [],
    checking: false,
    error: "",
    busy: false,
    resume: vi.fn(),
    cancel: vi.fn(),
  },
});
function render(
  workspace: Partial<WorkspaceState> = {},
  over: Partial<AgentCenterProps> = {},
  refusal: string | null = null
) {
  const full: WorkspaceState = {
    experiments: [],
    taskLog: [],
    successContract: contract,
    ...workspace,
  };
  const called = handlers();
  const tools = controllers(refusal);
  const props = {
    decision: decideNextMove({ strategy, result, workspace: full }, now),
    strategy,
    result,
    workspace: full,
    profile: null,
    facts: [],
    memory: emptyMemory,
    loading: false,
    demo: false,
    now,
    copilotAvailable: true,
    plan: createElement("p", { "data-plan": "" }, "The nine steps"),
    ...called,
    ...tools,
    ...over,
  } as unknown as AgentCenterProps;
  act(() => root.render(createElement(AgentCenter, props)));
  return { ...called, ...tools };
}
const buttons = () => [...container.querySelectorAll("button")];
const button = (label: string) => buttons().find((item) => item.textContent === label);
const click = (label: string) => {
  const target = button(label);
  if (!target) throw new Error(`No button "${label}"`);
  act(() => target.click());
};
const filled = () => buttons().filter((item) => item.className.includes("bg-accent-600"));
const type = (text: string) => {
  const input = container.querySelector("input")!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      input,
      text
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  act(() =>
    container
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
  );
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("AgentCenter", () => {
  it("is ordered: the box, the objective, what needs approval, what is in progress, what was done, then how it works", () => {
    render();
    expect([...container.querySelectorAll("h2")].map((item) => item.textContent)).toEqual([
      "What should we work on?",
      "Current objective",
      "Needs your approval (1)",
      "In progress",
      "Recent activity",
    ]);
    const how = button("How the agent works⌄")!;
    expect(how.getAttribute("aria-expanded")).toBe("false");
    const panel = document.getElementById(how.getAttribute("aria-controls")!)!;
    expect(panel.hidden).toBe(true);
    expect(panel.querySelector("[data-plan]")).not.toBeNull();
    expect(panel.textContent).toContain("Never does");
    expect(panel.textContent).toContain("Post anywhere without your approval");
    expect(panel.textContent).toContain("Scheduled posting (Buffer): Not checked here");
    // The list is not a to-do of steps.
    expect(container.textContent).not.toContain("Open this step");
  });

  it("has one filled button: the main verb of the first thing that waits", () => {
    const called = render({ rounds: [round], weeklyTask: task });
    expect(filled().map((item) => item.textContent)).toEqual(["Review and edit wording"]);
    click("Review and edit wording");
    expect(called.onOpenMove).toHaveBeenCalledTimes(1);
    expect(called.onOpenMove.mock.calls[0][0].target).toEqual({
      surface: "today",
      tool: "round",
    });
  });

  it("says plainly that nothing is running, and never that the agent is working", () => {
    render();
    expect(container.textContent).toContain(NOTHING_RUNNING);
    expect(container.textContent).not.toMatch(/agent is working|working…|in progress \(/i);
    expect(container.querySelector('[role="progressbar"], progress')).toBeNull();
  });

  it("shows a request only while its flag is set, with the page's own message", () => {
    render({}, { loading: true, loadingMessage: "Writing drafts for X / Twitter…" });
    expect(container.textContent).not.toContain(NOTHING_RUNNING);
    expect(container.textContent).toContain("Running now");
    expect(container.textContent).toContain("Writing drafts for X / Twitter…");
  });

  it("with no goal, offers Set goal as the one action of the objective", () => {
    const called = render({ successContract: undefined }, { result: null });
    expect(container.textContent).toContain("No goal set yet");
    click("Set goal");
    expect(called.onSetGoal).toHaveBeenCalledTimes(1);
  });

  it("asks before a verb that discards something, then runs the existing command", () => {
    const called = render({ rounds: [round] });
    click("Dismiss");
    expect(called.round.send).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Discard this invitation?");
    click("Keep it");
    expect(button("Dismiss")).toBeDefined();
    click("Dismiss");
    click("Yes, dismiss");
    expect(called.round.send).toHaveBeenCalledTimes(1);
    expect(called.round.send.mock.calls[0][0]).toMatchObject({
      type: "archive",
      roundId: "r1",
      revision: 4,
    });
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      "Invitation dismissed."
    );
  });

  it("a proposed plan is opened to be read, never approved from the list", () => {
    const called = render({ weeklyTask: task });
    expect(button("Approve plan")).toBeUndefined();
    click("Review plan");
    expect(called.weeklyTask.send).not.toHaveBeenCalled();
    expect(called.onOpenMove.mock.calls[0][0]).toMatchObject({
      target: { surface: "today", tool: "weekly-task" },
    });
  });

  it("shows a refusal from the tool as it is", () => {
    const called = render({ rounds: [round] }, {}, "This invitation changed. Reload it.");
    click("Dismiss");
    click("Yes, dismiss");
    expect(called.round.send).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      "This invitation changed. Reload it."
    );
  });

  it("a read-only project: a command that writes is refused and never reads as done", () => {
    const onRefused = vi.fn();
    const called = render({ rounds: [round], weeklyTask: task }, { onRefused });
    click("Dismiss");
    click("Yes, dismiss");
    expect(called.round.send).not.toHaveBeenCalled();
    expect(called.weeklyTask.send).not.toHaveBeenCalled();
    expect(onRefused).toHaveBeenCalledTimes(1);
    const said = container.querySelector('[role="status"]')?.textContent;
    expect(said).toBe(READ_ONLY_REFUSAL);
    expect(container.textContent).not.toContain("Invitation dismissed.");
    expect(container.textContent).not.toContain("Task abandoned.");
    // Looking is still allowed.
    click("Review plan");
    expect(called.onOpenMove).toHaveBeenCalledTimes(1);
  });

  it("shows where a chip leads before anything happens, and goes only on the second press", () => {
    const called = render();
    click("I just shipped something");
    expect(container.textContent).toContain(
      "This will open Announce an update, where you say what changed. Nothing is posted: you post and send it yourself. Nothing is sent to a model."
    );
    expect(called.onPrefill).not.toHaveBeenCalled();
    expect(called.onOpenMove).not.toHaveBeenCalled();
    click("Open Announce an update");
    expect(called.onPrefill).toHaveBeenCalledWith({ tool: "round", text: "" });
    expect(called.onOpenMove.mock.calls[0][0].target).toEqual({
      surface: "today",
      tool: "round",
    });
    // The route's button is never the filled one.
    expect(filled().map((item) => item.textContent)).toEqual(["Review draft"]);
  });

  it("carries typed text into the form it opens, and sends unmatched text to Copilot unsent", () => {
    const called = render();
    type("I just shipped CSV export");
    click("Open Announce an update");
    expect(called.onPrefill).toHaveBeenCalledWith({
      tool: "round",
      text: "I just shipped CSV export",
    });

    type("Explain my positioning");
    expect(container.textContent).toContain("It is not sent");
    expect(called.onAskCopilot).not.toHaveBeenCalled();
    click("Open Copilot with this text");
    expect(called.onAskCopilot).toHaveBeenCalledWith("Explain my positioning");
  });

  it("can drop a route without acting on it", () => {
    const called = render();
    click("Promote my product this week");
    click("Not this");
    expect(called.onOpenMove).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain("This will open your next move");
  });

  it("labels the example as fictional and offers no Copilot there", () => {
    render({ rounds: [round] }, { demo: true, copilotAvailable: false });
    expect(container.textContent).toContain("Everything on this page is example data");
    const labels = container.querySelectorAll("li span");
    expect(
      [...labels].filter((item) => item.textContent === "Fictional example").length
    ).toBeGreaterThan(0);
    type("Explain my positioning");
    expect(container.textContent).toContain("Copilot is off in the example project");
    expect(button("Open Copilot with this text")).toBeUndefined();
  });

  it("keeps every control at least 44 px tall by class", () => {
    render({ rounds: [round], weeklyTask: task });
    click("I just shipped something");
    for (const control of [...buttons(), container.querySelector("input")!])
      expect(control.className, control.textContent ?? "input").toContain("min-h-11");
  });
});
