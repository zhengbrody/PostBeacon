import { describe, expect, it } from "vitest";
import { deriveAgentPlan } from "@/lib/agentPlan";
import { deriveAppNav } from "@/lib/appNav";
import { DEMO_PROJECT } from "@/lib/demo";
import { experimentLifecycle } from "@/lib/execution";
import { flowReducer, initialFlowState, type FlowState } from "@/hooks/launchFlowReducer";
import {
  afterResult,
  allMoves,
  buildBriefing,
  decideNextMove,
  type NextMoveInput,
} from "@/lib/nextMove";
import { memorySentence, verdictLabel } from "@/lib/resultLabels";
import { timelineEvents, verdictFor } from "@/lib/today";
import { trialKitStatus } from "@/lib/toolStatus";
import type {
  Experiment,
  GenerateResult,
  MarketingStrategy,
  Outcome,
  PlannedExperiment,
  PlatformPost,
  ProductProfile,
  Round,
  SuccessContract,
  WeeklyTask,
  WorkspaceState,
} from "@/lib/types";

/**
 * M30.0: one decision source. The states are the ones proven to disagree in
 * the runtime audit (A, B1, B2, B3, R); each must now give exactly one primary
 * move, with everything else labelled an alternative or for later.
 */
const H = 3_600_000;
const now = new Date("2027-01-01T12:00:00Z");
const ago = (hours: number) => new Date(now.getTime() - hours * H).toISOString();
const X = "X / Twitter";
const contract: SuccessContract = {
  primaryGoal: "Free signups / installs",
  primarySignal: "signups",
  minimumResult: 3,
  evaluationWindow: "72h",
};
const rec = (platformId: string, platformName: string) => ({
  platformId,
  platformName,
  priority: "high",
  score: 90,
  angle: "one-line setup",
  bestMove: "Post",
  venue: "",
});
const strategy = {
  recommendations: [rec("twitter", X), rec("hackernews", "Hacker News")],
} as unknown as MarketingStrategy;
const post = (hook: string): PlatformPost =>
  ({
    hook,
    body: `Body of ${hook}`,
    imageSuggestion: "",
    bestTime: "",
    caveats: "",
  }) as PlatformPost;
const result = {
  content: [{ platformId: "twitter", platformName: X, posts: [post("A"), post("B")] }],
  schedule: [{ day: 1, platformId: "twitter", platformName: X, action: "Post" }],
} as unknown as GenerateResult;
const out = (id: string, checkpoint: Outcome["checkpoint"], metrics: Partial<Outcome>) => {
  const outcome = { id, checkpoint, recordedAt: ago(1), ...metrics } as Outcome;
  outcome.verdict = verdictFor(outcome, {
    platformName: X,
    angle: "one-line setup",
    successContract: contract,
  });
  return outcome;
};
const exp = (
  id: string,
  hours: number,
  outcomes: Outcome[] = [],
  over: Partial<Experiment> = {}
): Experiment => ({
  id,
  platformId: "twitter",
  platformName: X,
  community: "",
  angle: "one-line setup",
  variant: `hook of ${id}`,
  hypothesis: "",
  publishedAt: ago(hours),
  status: outcomes.length ? "analyzed" : "live",
  postIdx: id === "e2" ? 1 : 0,
  outcomes,
  successContract: contract,
  ...over,
});
const ws = (over: Partial<WorkspaceState> = {}): WorkspaceState => ({
  experiments: [],
  taskLog: [],
  successContract: contract,
  ...over,
});
const input = (workspace: WorkspaceState, over: Partial<NextMoveInput> = {}) => ({
  strategy,
  result,
  workspace,
  ...over,
});
const decide = (workspace: WorkspaceState, over: Partial<NextMoveInput> = {}) =>
  decideNextMove(input(workspace, over), now);
const agentPlan = (workspace: WorkspaceState, over = {}) =>
  deriveAgentPlan({
    url: "https://x.test",
    hasProfile: true,
    facts: [],
    successContract: contract,
    strategy,
    selectedCount: 1,
    hasResult: true,
    workspace,
    loading: false,
    demo: false,
    now,
    nextMove: decide(workspace),
    ...over,
  });
const planned = (status: PlannedExperiment["status"]): PlannedExperiment => ({
  id: "p1",
  templateId: "follow-up:hook",
  sourceExperimentId: "e1",
  platformId: "twitter",
  platformName: X,
  venue: "",
  angle: "a",
  variable: "hook",
  heldConstant: "Keep the body the same.",
  status,
  createdAt: ago(1),
});

const stateA = ws({
  experiments: [exp("e1", 30, [out("o1", "24h", { signups: 5, impressions: 400 })])],
});

describe("state A: X posted 30h ago, 24h target reached, Hacker News untested, second X draft", () => {
  const decision = decide(stateA);

  it("has one primary: wait for the 72h check", () => {
    expect(decision.primary.kind).toBe("wait");
    expect(decision.primary.title).toBe("Wait for the 72h check on X / Twitter");
    expect(decision.primary.why).toContain("Your target is already met at 24h");
    expect(decision.primary.why).toContain("opens in 1d 18h");
    expect(decision.primary.why).toContain("the 72h check is the one that decides");
    expect(decision.waitingOn).toEqual({
      what: "The 72h check on X / Twitter",
      dueAt: ago(-42),
    });
  });

  it("offers a note as the only alternative, and nothing to post now", () => {
    expect(decision.alternatives.map((move) => [move.kind, move.label])).toEqual([
      ["add-note", "alternative"],
    ]);
    expect(decision.alternatives[0].title).toBe("Add a note before the 72h check");
  });

  it("lists Hacker News and the second X draft only as later", () => {
    const later = decision.later.map((move) => [move.title, move.label]);
    expect(later).toContainEqual(["Post to X / Twitter", "later"]);
    expect(later).toContainEqual(["Test Hacker News", "later"]);
    const again = decision.later.find((move) => move.title === "Post to X / Twitter")!;
    expect(again.why).toContain("still waiting for its deciding check");
    const kinds = allMoves(decision).filter((move) => move.label === "primary");
    expect(kinds).toHaveLength(1);
  });

  it("gives the verdict no second recommendation before the deciding check", () => {
    const verdict = stateA.experiments[0].outcomes[0].verdict!;
    expect(verdict.assessment).toBe("target-reached");
    expect(verdict.advice).not.toContain("Keep this angle");
    expect(verdict.advice).toContain("record the 72h check before choosing a follow-up");
    const lifecycle = experimentLifecycle(stateA.experiments[0], now);
    expect(lifecycle.headline).toBe("24h result recorded · 72h check in 1d 18h");
    expect(lifecycle.detail).not.toContain("Test one controlled variation");
  });

  it("is what the agent plan, the briefing and the nav count say too", () => {
    const plan = agentPlan(stateA);
    expect(plan.headline).toBe("Next: Wait for the 72h check on X / Twitter");
    expect(plan.current?.id).toBe("measure");
    expect(plan.steps.find((step) => step.id === "measure")!.status).toBe("waiting");
    const briefing = buildBriefing(input(stateA), now);
    expect(briefing.lines[0]).toContain("Next move: Wait for the 72h check on X / Twitter");
    expect(briefing.lines.join("\n")).toContain("For later:");
    expect(briefing.lines.join("\n")).not.toContain("schedule it");
    expect(briefing.chips.map((chip) => chip.label)).not.toContain(
      "Design the next experiment"
    );
    expect(decision.attentionCount).toBe(0);
  });
});

describe("after the deciding check", () => {
  it("asks for one follow-up and advises the controlled variation when the target was met", () => {
    const workspace = ws({
      experiments: [
        exp("e1", 80, [
          out("o1", "24h", { signups: 1, impressions: 50 }),
          out("o2", "72h", { signups: 4, impressions: 300 }),
        ]),
      ],
    });
    const decision = decide(workspace);
    expect(decision.primary.kind).toBe("decide-after-result");
    expect(decision.primary.title).toBe("Choose one follow-up for X / Twitter");
    expect(decision.primary.why).toContain("Keep this angle on X / Twitter");
    expect(afterResult(workspace.experiments[0], workspace, now)?.recommended).toBe("hook");
    // The untested channel waits: the result says stay.
    expect(decision.later.map((move) => move.title)).toContain("Test Hacker News");
    expect(decision.alternatives.map((move) => move.title)).not.toContain(
      "Test Hacker News"
    );
  });

  it("makes the untested channel an alternative when the target was missed", () => {
    const workspace = ws({
      experiments: [exp("e1", 80, [out("o2", "72h", { signups: 0, impressions: 500 })])],
    });
    const decision = decide(workspace);
    expect(decision.primary.kind).toBe("decide-after-result");
    expect(
      afterResult(workspace.experiments[0], workspace, now)?.recommended
    ).toBeUndefined();
    // Nothing says stay: the untested channel is an alternative now, not "later".
    expect(
      decision.alternatives.find((move) => move.title === "Test Hacker News")?.label
    ).toBe("alternative");
  });

  it("stops asking once a follow-up was chosen or the founder paused", () => {
    const done = exp("e1", 80, [out("o2", "72h", { signups: 4, impressions: 300 })]);
    const queued = ws({ experiments: [done], plannedExperiments: [planned("planned")] });
    expect(decide(queued).primary.kind).toBe("continue-planned");
    expect(allMoves(decide(queued)).some((m) => m.kind === "decide-after-result")).toBe(
      false
    );
    const paused = ws({ experiments: [{ ...done, status: "stopped" }] });
    expect(allMoves(decide(paused)).some((m) => m.kind === "decide-after-result")).toBe(
      false
    );
  });
});

describe("right after a publish", () => {
  it("does not tell the founder to post the same channel again", () => {
    const decision = decide(ws({ experiments: [exp("e1", 1)] }));
    expect(decision.primary.kind).toBe("wait");
    expect(decision.primary.title).toBe("Wait for the 24h check on X / Twitter");
    expect(decision.alternatives.map((move) => move.kind)).toEqual(["add-note"]);
    expect(decision.later.find((move) => move.title === "Post to X / Twitter")?.label).toBe(
      "later"
    );
  });

  it("before any publish, the scheduled post is the move", () => {
    const decision = decide(ws());
    expect(decision.primary.kind).toBe("publish-scheduled");
    expect(decision.primary.title).toBe("Post to X / Twitter");
    // The scheduled channel is itself the untested one: it is not offered twice.
    expect(allMoves(decision).filter((move) => move.kind === "test-channel")).toEqual([]);
  });

  it("a 24h check nobody recorded is not asked for after the 72h result", () => {
    const decision = decide(
      ws({ experiments: [exp("e1", 80, [out("o2", "72h", { signups: 4 })])] })
    );
    expect(allMoves(decision).some((move) => move.kind === "record-result")).toBe(false);
  });
});

describe("states B: the current experiment, not an earlier one", () => {
  const complete = exp("e1", 200, [
    out("o1", "24h", { signups: 1, impressions: 50 }),
    out("o2", "72h", { signups: 4, impressions: 300 }),
  ]);
  const fresh = exp("e2", 1);

  it("B1: an earlier complete experiment does not mark the new one measured", () => {
    const plan = agentPlan(ws({ experiments: [complete, fresh] }));
    const measure = plan.steps.find((step) => step.id === "measure")!;
    expect(measure.status).toBe("waiting");
    expect(measure.detail).toContain("No result recorded yet");
    expect(measure.detail).toContain("24h check for X / Twitter opens in 23h");
    expect(plan.headline).toBe("Next: Wait for the 24h check on X / Twitter");
    const drafts = plan.steps.find((step) => step.id === "drafts")!;
    expect(drafts.detail).not.toContain("Nothing has been posted");
    expect(drafts.detail).toContain("You have recorded 2 posts as posted");
  });

  it("B2: a due check on an earlier experiment is the primary everywhere", () => {
    const earlier = exp("e1", 80, [out("o1", "24h", { signups: 1, impressions: 50 })]);
    const workspace = ws({ experiments: [earlier, fresh] });
    const decision = decide(workspace);
    expect(decision.primary.kind).toBe("record-result");
    expect(decision.primary.experimentId).toBe("e1");
    // Two live posts on one channel: the record names which one.
    expect(decision.primary.title).toBe("Record 72h results — X / Twitter · “hook of e1”");
    const plan = agentPlan(workspace);
    const measure = plan.steps.find((step) => step.id === "measure")!;
    expect(measure.status).toBe("needs-you");
    expect(measure.detail).toContain("the 72h check for X / Twitter");
    expect(plan.headline).toBe(`Next: ${decision.primary.title}`);
    expect(decision.attentionCount).toBe(1);
  });

  it("B3: a follow-up the founder confirmed is the move, and publish is not Done", () => {
    const workspace = ws({
      experiments: [complete, fresh],
      plannedExperiments: [{ ...planned("planned"), sourceExperimentId: "e1" }],
    });
    const decision = decide(workspace);
    expect(decision.primary.kind).toBe("continue-planned");
    expect(decision.primary.title).toBe("Prepare next experiment — X / Twitter");
    expect(decision.primary.modelRequests).toBe(1);
    const plan = agentPlan(workspace);
    expect(plan.steps.find((step) => step.id === "publish")!.status).toBe("needs-you");
    expect(plan.headline).toBe("Next: Prepare next experiment — X / Twitter");
    expect(plan.current?.id).toBe("publish");
  });
});

describe("state R: the invitation's check-in and a product-task proposal", () => {
  const round = {
    id: "r",
    revision: 2,
    status: "confirmed",
    handoff: { postedAt: ago(30) },
    invitation: { directMessage: "x", publicPost: "y" },
  } as unknown as Round;
  const workspace = ws({
    rounds: [round],
    weeklyTask: { id: "t", status: "proposed" } as unknown as WeeklyTask,
  });
  const decision = decide(workspace);

  it("puts the due check-in first and the proposal next, ahead of the post", () => {
    expect(decision.primary.title).toBe("Record the 24h check-in for your invitation");
    expect(decision.primary.target).toEqual({ surface: "today", tool: "round" });
    expect(decision.later.map((move) => move.title)).toContain(
      "Review the product task the agent proposed"
    );
    expect(allMoves(decision).filter((m) => m.label === "primary")).toHaveLength(1);
  });

  it("counts both on the Today badge", () => {
    expect(decision.attentionCount).toBe(2);
    const nav = deriveAppNav({
      step: "results",
      surface: "today",
      hasResult: true,
      reachable: ["input", "profile", "strategy", "results"],
      dueRecordCount: decision.attentionCount,
    });
    expect(nav.items.find((item) => item.id === "today")?.count).toBe(2);
  });

  it("names it in the agent plan instead of the first post", () => {
    expect(agentPlan(workspace).headline).toBe(
      "Next: Record the 24h check-in for your invitation"
    );
  });
});

describe("precedence details", () => {
  it("a skipped move is left out; waiting cannot be skipped", () => {
    const skipped = ws({
      experiments: [exp("e1", 30)],
      taskLog: [
        {
          id: "record:e1:24h",
          kind: "record",
          title: "x",
          status: "skipped",
          estMinutes: 5,
          at: ago(1),
        },
      ],
    });
    const decision = decide(skipped);
    expect(allMoves(decision).some((move) => move.kind === "record-result")).toBe(false);
    expect(decide(stateA).primary.skippable).toBe(false);
  });

  it("a stopped agent task is named once, and not after newer work", () => {
    const run = (id: string, status: string, updatedAt: string, interrupted = false) =>
      ({ id, status, updatedAt, interrupted }) as never;
    const failed = decide(ws(), {
      remote: { runs: [run("a", "failed", ago(2))], checked: true },
    });
    expect(failed.primary.title).toBe("Check the agent task that stopped");
    const unknown = decide(ws(), {
      remote: { runs: [run("a", "failed", ago(2))], checked: false },
    });
    expect(unknown.primary.kind).toBe("publish-scheduled");
    const superseded = decide(ws(), {
      remote: {
        runs: [run("a", "failed", ago(2)), run("b", "cancelled", ago(1))],
        checked: true,
      },
    });
    expect(superseded.primary.kind).toBe("publish-scheduled");
  });

  it("a draft that fails the truth check becomes 'fix it' instead of 'post it'", () => {
    const profile: ProductProfile = { ...DEMO_PROJECT.profile, publisherVoice: "brand" };
    const risky = {
      ...result,
      content: [
        {
          platformId: "twitter",
          platformName: X,
          posts: [
            { ...post("A"), body: "Already trusted by 10k users. Guaranteed results." },
          ],
        },
      ],
    } as unknown as GenerateResult;
    const blocked = decide(ws(), { profile, facts: [], result: risky });
    expect(blocked.primary.kind).toBe("fix-blocker");
    expect(blocked.primary.title).toBe("Fix this draft before you post it");
    expect(blocked.primary.skippable).toBe(false);
    // The check is not run for a draft that is not the move.
    const held = decide(ws({ experiments: [exp("e1", 1, [], { postIdx: 5 })] }), {
      profile,
      facts: [],
      result: risky,
    });
    expect(held.primary.kind).toBe("wait");
    expect(allMoves(held).some((move) => move.kind === "fix-blocker")).toBe(false);
  });

  it("a goal judged at 24h is decided at 24h, and says so", () => {
    const day: SuccessContract = { ...contract, evaluationWindow: "24h" };
    const outcome = {
      id: "o",
      checkpoint: "24h",
      recordedAt: ago(1),
      signups: 5,
    } as Outcome;
    outcome.verdict = verdictFor(outcome, {
      platformName: X,
      angle: "a",
      successContract: day,
    });
    const workspace = ws({
      experiments: [exp("e1", 30, [outcome], { successContract: day })],
    });
    expect(outcome.verdict.advice).toContain("Keep this angle on X / Twitter");
    expect(decide(workspace).primary.kind).toBe("decide-after-result");
  });
});

describe("a draft the truth check blocks is never the thing to post", () => {
  const profile: ProductProfile = { ...DEMO_PROJECT.profile, publisherVoice: "brand" };
  const bad = { ...post("Bad"), body: "Already trusted by 10k users. Guaranteed results." };
  const content = (platformId: string, platformName: string, posts: PlatformPost[]) => ({
    platformId,
    platformName,
    posts,
  });
  const done = exp("e1", 80, [out("o2", "72h", { signups: 0, impressions: 500 })]);
  const states: [string, WorkspaceState, GenerateResult][] = [
    [
      "the scheduled post",
      ws(),
      { ...result, content: [content("twitter", X, [bad])] } as GenerateResult,
    ],
    [
      "a post scheduled for later, when nothing else is left",
      ws(),
      {
        content: [content("twitter", X, [bad])],
        schedule: [{ day: 9, platformId: "twitter", platformName: X, action: "Post" }],
      } as unknown as GenerateResult,
    ],
    [
      "the untested channel's draft",
      ws({
        experiments: [{ ...done, status: "stopped" }],
        taskLog: [
          {
            id: "post:twitter:1",
            kind: "post",
            title: "x",
            status: "skipped",
            estMinutes: 0,
            at: ago(1),
          },
        ],
      }),
      {
        content: [
          content("twitter", X, [post("A")]),
          content("hackernews", "Hacker News", [bad]),
        ],
        schedule: [],
      } as unknown as GenerateResult,
    ],
    [
      "the second draft after a finished experiment",
      ws({ experiments: [{ ...done, status: "stopped" }] }),
      { ...result, content: [content("twitter", X, [post("A"), bad])] } as GenerateResult,
    ],
    [
      "a ready follow-up the founder confirmed",
      ws({
        experiments: [{ ...done, status: "stopped" }],
        plannedExperiments: [{ ...planned("ready"), postIdx: 1 }],
      }),
      { ...result, content: [content("twitter", X, [post("A"), bad])] } as GenerateResult,
    ],
  ];

  it.each(states)("%s", (_name, workspace, plan) => {
    const decision = decide(workspace, { profile, facts: [], result: plan });
    const target = decision.primary.target;
    const action =
      target.surface === "today" && "action" in target ? target.action : undefined;
    // The fixture must really lead to the blocked draft, or the test proves nothing.
    expect(action?.kind).toBe("post");
    expect(
      plan.content.find((item) => item.platformId === action?.platformId)?.posts[
        action?.postIdx ?? -1
      ]?.hook
    ).toBe("Bad");
    expect(decision.primary.kind).toBe("fix-blocker");
    expect(decision.primary.title).toBe("Fix this draft before you post it");
    expect(decision.primary.skippable).toBe(false);
    expect(decision.primary.waitsForYou).toBe(true);
    expect(decision.attentionCount).toBeGreaterThan(0);
  });

  it("the same states with an honest draft are ordinary moves", () => {
    for (const [, workspace, plan] of states) {
      const honest = {
        ...plan,
        content: plan.content.map((item) => ({
          ...item,
          posts: item.posts.map((draft) => (draft.hook === "Bad" ? post("Good") : draft)),
        })),
      } as GenerateResult;
      expect(decide(workspace, { profile, facts: [], result: honest }).primary.kind).not.toBe(
        "fix-blocker"
      );
    }
  });
});

describe("false progress", () => {
  it("C1: an unrelated request in flight does not make a plan step 'Working'", () => {
    const busy = agentPlan(ws(), {
      strategy: null,
      hasResult: false,
      selectedCount: 0,
      loading: true,
      nextMove: undefined,
    });
    expect(busy.steps.filter((step) => step.status === "running")).toEqual([]);
    const ranking = agentPlan(ws(), {
      strategy: null,
      hasResult: false,
      selectedCount: 0,
      loading: true,
      inFlight: "strategy",
      nextMove: undefined,
    });
    expect(
      ranking.steps.filter((step) => step.status === "running").map((s) => s.id)
    ).toEqual(["channel"]);
  });

  it("C2: a trial-kit row with no live task is not 'Working'", () => {
    // ResultsView no longer counts an interrupted task as active (see the UI test).
    expect(
      trialKitStatus({
        research: undefined,
        agent: {
          checking: false,
          busy: false,
          error: "",
          activeRuns: 0,
          readyRuns: 0,
          failedRuns: 1,
        },
        readyPlans: 0,
      })
    ).toEqual({ text: "Last task stopped", attention: true });
  });
});

describe("plain words for a result", () => {
  it("never prints a stored enum", () => {
    const reached = stateA.experiments[0].outcomes[0].verdict!;
    expect(verdictLabel(reached)).toBe("target reached");
    const sentence = memorySentence({
      verdict: reached,
      deciding: false,
      window: "72h",
      comparable: true,
    });
    expect(sentence).toBe(
      "Not counted for or against this angle yet. That happens at the 72h check."
    );
    for (const word of ["legacy", "early", "unavailable", "invalid", "exploratory"])
      expect(sentence.toLowerCase()).not.toContain(word);
  });
});

describe("a posted draft's frozen text", () => {
  it("is what history keeps when the draft is edited afterwards", () => {
    let state: FlowState = {
      ...initialFlowState,
      url: "https://x.test",
      profile: DEMO_PROJECT.profile,
      facts: DEMO_PROJECT.facts,
      strategy,
      selected: ["twitter"],
      result,
      step: "results" as const,
      projectId: "proj",
      workspace: ws(),
    };
    state = flowReducer(state, {
      type: "POST_PATCHED",
      platformId: "twitter",
      idx: 1,
      patch: { hook: "B as the founder edited it" },
    } as never);
    state = flowReducer(state, {
      type: "EXPERIMENT_CREATED",
      experiment: {
        ...exp("x1", 0),
        postIdx: 1,
        publishedAt: now.toISOString(),
      },
      taskId: "post:twitter:1",
    } as never);
    const frozen = state.workspace.experiments[0].snapshot?.draft.hook;
    expect(frozen).toBe("B as the founder edited it");
    state = flowReducer(state, {
      type: "POST_PATCHED",
      platformId: "twitter",
      idx: 1,
      patch: { hook: "edited after posting", body: "new body" },
    } as never);
    expect(state.workspace.experiments[0].snapshot?.draft.hook).toBe(frozen);
    expect(state.workspace.experiments[0].snapshot?.draft.body).toBe("Body of B");
    expect(state.result?.content[0].posts[1].hook).toBe("edited after posting");
  });
});

describe("a corrected result in the timeline", () => {
  it("is marked, keeps when it was first entered, and points at its read", () => {
    const first = out("o1", "24h", { signups: 5 });
    const corrected: Outcome = {
      ...out("o1b", "24h", { signups: 2 }),
      correction: {
        replacedAt: ago(1),
        previousRecordedAt: ago(5),
        previousCall: first.verdict!.call,
        count: 1,
      },
    };
    const note = { id: "n", checkpoint: "manual", recordedAt: ago(20) } as Outcome;
    const events = timelineEvents(ws({ experiments: [exp("e1", 30, [note, corrected])] }));
    const result = events.find((event) => event.text.startsWith("Recorded 24h"))!;
    expect(result.result).toEqual({ experimentId: "e1", checkpoint: "24h" });
    expect(result.correctedFrom).toBe(ago(5));
    const early = events.find((event) => event.text.startsWith("Recorded manual"))!;
    expect(early.result).toBeUndefined();
    expect(early.correctedFrom).toBeUndefined();
  });
});
