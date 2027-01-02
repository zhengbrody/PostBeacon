// @vitest-environment jsdom
// M30.4 — the update form: suggestions the founder confirms, the stranger
// question, "Announce this" on a verified task, the five situations,
// screenshot ideas, and the reading of a check-in nobody answered.
import { act, createElement, useReducer, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OutcomePanel } from "@/components/app/results/OutcomePanel";
import { RoundCard } from "@/components/app/results/RoundCard";
import { WeeklyTaskCard } from "@/components/app/results/WeeklyTaskCard";
import { flowReducer, initialFlowState, type FlowState } from "@/hooks/launchFlowReducer";
import { useRound } from "@/hooks/useRound";
import { useWeeklyTask } from "@/hooks/useWeeklyTask";
import { DEMO_PROJECT } from "@/lib/demo";
import { activeRound } from "@/lib/round";
import { verdictFor } from "@/lib/today";
import type { Experiment, Round, WeeklyTask, WorkspaceState } from "@/lib/types";

vi.mock("@/lib/api", () => ({ api: { round: vi.fn(), weeklyTask: vi.fn() } }));

let container: HTMLDivElement;
let root: Root;
let latest: FlowState;
const AT = "2026-12-20T10:00:00.000Z";

/** Both cards over one state, wired as the workspace wires them. */
function Harness({ base }: { base: FlowState }) {
  const [state, dispatch] = useReducer(flowReducer, base);
  latest = state;
  const [announce, setAnnounce] = useState<{ taskId: string; count: number }>();
  const weeklyTask = useWeeklyTask(state, dispatch, null, false);
  const round = useRound(state, dispatch, null, true);
  return createElement(
    "div",
    null,
    createElement(WeeklyTaskCard, {
      key: weeklyTask.task?.id ?? "none",
      controller: weeklyTask,
      workspace: state.workspace,
      facts: state.facts,
      productName: state.profile?.name ?? "",
      productUrl: state.url,
      demo: false,
      onAnnounce: activeRound(state.workspace.rounds)
        ? undefined
        : (taskId: string) => setAnnounce({ taskId, count: (announce?.count ?? 0) + 1 }),
    }),
    createElement(RoundCard, { controller: round, announce })
  );
}
const project = (workspace?: Partial<WorkspaceState>) =>
  flowReducer(initialFlowState, {
    type: "PROJECT_LOADED",
    project: {
      ...DEMO_PROJECT,
      id: "project-a",
      ...(workspace ? { workspace: { experiments: [], taskLog: [], ...workspace } } : {}),
    },
    demo: false,
  });
async function mount(base: FlowState) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(Harness, { base })));
}
const text = () => container.textContent ?? "";
const button = (label: string) => {
  const all = Array.from(container.querySelectorAll("button"));
  const found =
    all.find((b) => b.textContent?.trim() === label) ??
    all.find((b) => b.textContent?.includes(label));
  if (!found) throw new Error(`No button "${label}" in: ${text().slice(0, 600)}`);
  return found;
};
const click = (label: string) => act(async () => button(label).click());
const labelled = (label: string) => {
  const el = Array.from(container.querySelectorAll("label")).find((l) =>
    l.textContent?.includes(label)
  );
  if (!el) throw new Error(`No field "${label}"`);
  return el;
};
const field = (label: string) =>
  document.getElementById(labelled(label).htmlFor) as
    HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
async function type(label: string, value: string) {
  const el = field(label);
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(
      new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true })
    );
  });
}
const tick = (label: string) =>
  act(async () => labelled(label).querySelector("input")!.click());
const round = () => activeRound(latest.workspace.rounds);
const checkedAnswer = () =>
  Array.from(
    container.querySelectorAll<HTMLInputElement>('input[name="round-new-availability"]')
  ).filter((input) => input.checked);

const verifiedTask: WeeklyTask = {
  id: "task-1",
  revision: 5,
  status: "verified",
  intake: {
    pain: "Failed runs are hard to find in the list",
    successSignal: "A tester finds the failed run without help",
    hoursAvailable: 3,
  },
  proposal: {
    kind: "product-improvement",
    title: "Show the failed run first",
    rationale: "Testers looked for the failed run and scrolled past it.",
    factIds: [],
    minimalScope: ["Sort failed runs to the top"],
    assumptions: [],
    nonGoals: [],
    acceptance: ["Open the dashboard and see last night's failed run first"],
    tests: [],
    unknowns: [],
  },
  proposalSource: "founder",
  progress: [],
  evidence: {
    changeSummary:
      "Jobs that broke overnight now sort above the healthy ones, newest at the top.",
    proof:
      "I stopped a nightly backup on purpose; next morning it sat in row one with a red badge.",
    results: ["passed"],
    submittedAt: AT,
  },
  confirmedAt: AT,
  verifiedAt: AT,
  createdAt: AT,
  updatedAt: AT,
};
const archivedRound: Round = {
  id: "r-old",
  revision: 3,
  status: "archived",
  change: "The dashboard shows which cron job failed last night.",
  availability: "public",
  audience: "People who run nightly cron jobs",
  tryAction: "Open the dashboard and check last night's runs",
  question: "Was the failed run easy to find?",
  invitation: { directMessage: "Would you take a look?", source: "founder", factIds: [] },
  createdAt: AT,
  updatedAt: AT,
  confirmedAt: AT,
  archivedAt: AT,
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
});
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  container?.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("the update form starts from what is known", () => {
  it("marks a suggested answer and starts nothing until the founder confirms it", async () => {
    await mount(project());
    // The audience comes from the profile and is marked as a suggestion.
    expect((field("Who should try it") as HTMLInputElement).value).toBe(
      DEMO_PROJECT.profile.audience.slice(0, 160)
    );
    expect(text()).toContain(
      "Suggested — edit or confirm. From your page (a guess, so check it)."
    );
    await type("What changed", "The dashboard now shows which cron job failed last night.");
    await type("The one thing to try", "Open the dashboard and check last night's runs");
    await type("The one question", "Was the failed run easy to find?");
    await click("Start invitation");
    expect(text()).toContain("Some answers are still suggestions.");
    expect(round()).toBeUndefined();
    await click("Use this");
    expect(text()).not.toContain("Suggested — edit or confirm");
    await click("Start invitation");
    expect(round()).toMatchObject({ status: "draft", availability: "self-checked" });
  });

  it("editing a suggestion makes it the founder's own answer", async () => {
    await mount(project());
    await type("Who should try it", "People who run cron jobs at night");
    expect(text()).not.toContain("Suggested — edit or confirm");
  });

  it("offers questions to pick; the picked one is an ordinary answer to edit", async () => {
    await mount(project());
    expect((field("The one question") as HTMLInputElement).value).toBe("");
    await click("Where did you get stuck?");
    expect((field("The one question") as HTMLInputElement).value).toBe(
      "Where did you get stuck?"
    );
    // The goal is offered for "the one thing to try", never filled in.
    expect((field("The one thing to try") as HTMLInputElement).value).toBe("");
    await click(DEMO_PROJECT.profile.conversionGoal!);
    expect((field("The one thing to try") as HTMLInputElement).value).toBe(
      DEMO_PROJECT.profile.conversionGoal
    );
  });

  it("asks whether a stranger can open it, in four answers on the existing values", async () => {
    await mount(project());
    expect(text()).toContain("Can a stranger open this today?");
    for (const answer of [
      "No, only the code is done (Code complete)",
      "No, only I have checked it (I checked it myself)",
      "Yes, anyone can open it (Public)",
      "Yes, and a customer has used it (Used by a customer)",
    ])
      expect(text()).toContain(answer);
    expect(text()).toContain("Not reachable yet: the invitation is one-to-one only.");
    await tick("Yes, anyone can open it");
    expect(text()).toContain(
      "You are saying this is reachable now at cronwise.dev. The public post and the link are offered only because of this answer."
    );
  });
});

describe("Announce this", () => {
  it("is offered only on a task the founder verified", async () => {
    await mount(
      project({
        weeklyTask: {
          ...verifiedTask,
          status: "verifying",
          evidence: undefined,
          verifiedAt: undefined,
        },
      })
    );
    expect(text()).not.toContain("Announce this");
  });

  it("opens the form with the founder's summary as a suggestion and nothing decided", async () => {
    await mount(project({ weeklyTask: verifiedTask }));
    expect(text()).toContain("Verified by you is not public");
    await click("Announce this");
    expect(
      (field("Does this announce a task you verified?") as HTMLSelectElement).value
    ).toBe("task-1");
    expect((field("What changed") as HTMLTextAreaElement).value).toBe(
      verifiedTask.evidence!.changeSummary
    );
    expect(text()).toContain("From what you wrote when you verified the task.");
    // The task's first check is offered, not filled in.
    expect((field("The one thing to try") as HTMLInputElement).value).toBe("");
    expect(text()).toContain("Open the dashboard and see last night's failed run first");
    // Built is not public: no answer is chosen for the founder.
    expect(checkedAnswer()).toHaveLength(0);
    expect(text()).toContain("Verified by you is not the same as public.");
    expect(round()).toBeUndefined();

    await click("Open the dashboard and see last night's failed run first");
    await click("Where did you get stuck?");
    await click("Start invitation");
    expect(text()).toContain("Answer “Can a stranger open this today?” first.");
    expect(round()).toBeUndefined();
    await tick("Yes, anyone can open it");
    await click("Start invitation");
    expect(text()).toContain("Some answers are still suggestions.");
    // Two suggestions wait: the summary and the audience.
    await click("Use this");
    await click("Use this");
    await click("Start invitation");
    expect(round()).toMatchObject({
      status: "draft",
      availability: "public",
      change: verifiedTask.evidence!.changeSummary,
      origin: {
        kind: "weekly-task",
        taskId: "task-1",
        taskTitle: "Show the failed run first",
      },
    });
    expect(round()!.invitation).toBeUndefined();
    // With an invitation open there is nothing more to announce from the task.
    expect(text()).not.toContain("Announce this");
  });

  it("keeps words the founder already typed", async () => {
    await mount(project({ weeklyTask: verifiedTask }));
    await type("What changed", "My own sentence about what shipped.");
    await click("Announce this");
    expect((field("What changed") as HTMLTextAreaElement).value).toBe(
      "My own sentence about what shipped."
    );
    expect(text()).not.toContain("From what you wrote when you verified the task.");
  });

  it("takes the suggestion back when the task is unlinked again", async () => {
    await mount(project({ weeklyTask: verifiedTask }));
    await click("Announce this");
    await type("Does this announce a task you verified?", "");
    expect((field("What changed") as HTMLTextAreaElement).value).toBe("");
  });
});

describe("the five situations", () => {
  it("says what the form cannot do for a beta, and keeps the founder's answer", async () => {
    await mount(project());
    await type("What kind of update is this?", "beta");
    expect(text()).toContain("“Open by invitation” cannot be recorded.");
    await tick("Yes, anyone can open it");
    expect(text()).toContain(
      "For “A feature in beta, open by invitation” the answers that fit are: No, only I have checked it. Your answer is kept as you gave it."
    );
    expect(checkedAnswer()).toHaveLength(1);
  });

  it("refuses a public progress post in words, not by a wrong label", async () => {
    await mount(project());
    await type("What kind of update is this?", "not-public");
    expect(text()).toContain("A public “building this, not live yet” post is refused");
  });

  it("re-promoting starts from the last invitation's answers", async () => {
    await mount(project({ rounds: [archivedRound] }));
    await type("What kind of update is this?", "re-promote");
    await click("Use the answers of my last invitation");
    expect((field("What changed") as HTMLTextAreaElement).value).toBe(archivedRound.change);
    expect((field("The one question") as HTMLInputElement).value).toBe(
      archivedRound.question
    );
    await tick("Yes, anyone can open it");
    await click("Start invitation");
    expect(round()).toMatchObject({ change: archivedRound.change, availability: "public" });
    expect(round()!.id).not.toBe(archivedRound.id);
  });

  it("says so when there is no earlier invitation", async () => {
    await mount(project());
    await type("What kind of update is this?", "re-promote");
    expect(text()).toContain("You have no earlier invitation to start from yet.");
  });
});

describe("after the answers", () => {
  it("suggests three screenshots from the one thing to try", async () => {
    await mount(project());
    await type("What changed", "The dashboard now shows which cron job failed last night.");
    await type("Who should try it", "People who run nightly cron jobs");
    await type("The one thing to try", "Open the dashboard and check last night's runs");
    await type("The one question", "Was the failed run easy to find?");
    await click("Start invitation");
    expect(text()).toContain("Three screenshots you could take (optional)");
    expect(text()).toContain(
      "The moment of doing it: “Open the dashboard and check last night's runs”."
    );
    expect(text()).toContain("PostBeacon sees no screen and takes no screenshot.");
  });

  it("reads a check-in nobody answered without judging the product", async () => {
    const sent = "2026-12-20T10:00:00.000Z";
    await mount(
      project({
        rounds: [
          {
            ...archivedRound,
            id: "r-live",
            status: "confirmed",
            archivedAt: undefined,
            handoff: { sentAt: sent },
            checkIns: [
              {
                checkpoint: "24h",
                recordedAt: "2026-12-21T11:00:00.000Z",
                replies: 0,
                tried: 0,
              },
              {
                checkpoint: "72h",
                recordedAt: "2026-12-23T11:00:00.000Z",
                replies: 0,
                tried: 0,
              },
            ],
          },
        ],
      })
    );
    expect(text()).toContain("No response recorded. That is not a verdict on the product.");
    expect(text()).toContain("Nobody is marked as invited with this update.");
    expect(text()).toContain("Smallest thing to do first: Open your own link signed out");
    expect(container.querySelectorAll('[role="note"]')).toHaveLength(1);
  });
});

describe("the result of a post nobody answered", () => {
  const contract = {
    primaryGoal: "Five signups",
    primarySignal: "signups" as const,
    minimumResult: 5,
    evaluationWindow: "72h" as const,
  };
  const experiment = (values: Partial<Experiment["outcomes"][number]>): Experiment => {
    const outcome = {
      id: "o72",
      checkpoint: "72h" as const,
      recordedAt: "2026-12-23T11:00:00.000Z",
      ...values,
    };
    return {
      id: "e1",
      platformId: "twitter",
      platformName: "X / Twitter",
      community: "",
      angle: "Find the failed job",
      variant: "hook",
      hypothesis: "h",
      publishedAt: "2026-12-20T10:00:00.000Z",
      status: "analyzed",
      postIdx: 0,
      successContract: contract,
      outcomes: [
        {
          ...outcome,
          verdict: verdictFor(outcome, {
            platformName: "X / Twitter",
            angle: "Find the failed job",
            successContract: contract,
          }),
        },
      ],
    };
  };
  const panel = (item: Experiment) =>
    renderToStaticMarkup(
      createElement(OutcomePanel, {
        experiment: item,
        checkpoint: "72h",
        strategy: null,
        loading: false,
        onSave: () => undefined,
        onGenerateVariant: () => undefined,
        onStop: () => undefined,
        onClose: () => undefined,
        mode: "inline",
      })
    );

  it("says reach is unknown, lists what cannot be ruled out and one thing to do", () => {
    const html = panel(experiment({ signups: 0 }));
    expect(html).toContain("No response recorded. That is not a verdict on the product.");
    expect(html).toContain("Reach is unknown: no views were recorded");
    expect(html).toContain("What this cannot rule out yet:");
    expect(html).toContain("Smallest thing to do first: </span>Look up the views");
    expect(html.match(/role="note"/g)).toHaveLength(1);
  });

  it("shows nothing of the kind when somebody responded", () => {
    expect(panel(experiment({ signups: 0, replies: 3 }))).not.toContain(
      "That is not a verdict on the product"
    );
  });
});
