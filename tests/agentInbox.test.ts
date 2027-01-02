import { describe, expect, it } from "vitest";
import {
  MAX_ACTIVITY,
  agentActivity,
  agentInProgress,
  agentInbox,
  agentObjective,
  type AgentCenterInput,
  type AgentSource,
  type AgentVerb,
} from "@/lib/agentInbox";
import type { AgentRun } from "@/lib/agentRuns";
import { DEMO_PROJECT } from "@/lib/demo";
import { allMoves, decideNextMove } from "@/lib/nextMove";
import { verdictFor } from "@/lib/today";
import type {
  AnalysisReceipt,
  Experiment,
  GenerateResult,
  MarketingStrategy,
  OpportunityResearch,
  Outcome,
  OutreachContact,
  PlannedExperiment,
  PlatformPost,
  Round,
  SuccessContract,
  WeeklyTask,
  WorkspaceState,
} from "@/lib/types";

/**
 * M30.3: the Agent surface is four projections of stored state. Over a grid of
 * states, nothing may be listed without the record that backs it, the inbox
 * keeps the order of the one next move, and "in progress" is only what is
 * really running or really waiting.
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
  content: [
    {
      platformId: "twitter",
      platformName: X,
      posts: [post("A"), post("B")],
      meta: {
        provider: "openai",
        model: "gpt-4o",
        promptVersion: "g6",
        generatedAt: ago(200),
      },
    },
  ],
  schedule: [{ day: 1, platformId: "twitter", platformName: X, action: "Post" }],
} as unknown as GenerateResult;
const out = (id: string, checkpoint: Outcome["checkpoint"], hours: number): Outcome => {
  const outcome = {
    id,
    checkpoint,
    recordedAt: ago(hours),
    signups: 5,
    impressions: 400,
  } as Outcome;
  outcome.verdict = verdictFor(outcome, {
    platformName: X,
    angle: "one-line setup",
    successContract: contract,
  });
  return outcome;
};
const exp = (id: string, hours: number, outcomes: Outcome[] = []): Experiment => ({
  id,
  platformId: "twitter",
  platformName: X,
  community: "",
  angle: "one-line setup",
  variant: `hook of ${id}`,
  hypothesis: "",
  publishedAt: ago(hours),
  status: outcomes.length ? "analyzed" : "live",
  postIdx: 0,
  outcomes,
  successContract: contract,
});
const round = (over: Partial<Round>): Round => ({
  id: "r1",
  revision: 3,
  status: "draft",
  change: "Added CSV export to the dashboard",
  availability: "public",
  audience: "people who asked for exports",
  tryAction: "Export one report",
  question: "Was the file what you expected?",
  createdAt: ago(40),
  updatedAt: ago(39),
  ...over,
});
const wording = {
  publicPost: "CSV export is live.",
  directMessage: "You asked for exports. It is there now.",
  source: "agent" as const,
  factIds: [],
};
const task = (status: WeeklyTask["status"]): WeeklyTask => ({
  id: "t1",
  revision: 2,
  status,
  intake: {
    pain: "People cannot find the export",
    successSignal: "3 exports",
    hoursAvailable: 4,
  },
  proposal: {
    kind: "product-improvement",
    title: "Put export on the first screen",
    rationale: "",
    factIds: [],
    minimalScope: [],
    assumptions: [],
    nonGoals: [],
    acceptance: ["Export is visible"],
    tests: [],
    unknowns: [],
  },
  proposalSource: "model",
  progress: [],
  createdAt: ago(20),
  updatedAt: ago(19),
  ...(status === "building" || status === "verifying" ? { confirmedAt: ago(18) } : {}),
});
const contact = (id: string, status: OutreachContact["status"]): OutreachContact => ({
  id,
  revision: 1,
  label: `Person ${id}`,
  need: "Needs an export",
  origin: "founder",
  status,
  ...(status === "drafted" ? { message: "Hello", messageSource: "agent" as const } : {}),
  ...(status === "sent" ? { message: "Hello", sentAt: ago(5) } : {}),
  createdAt: ago(30),
  updatedAt: ago(5),
});
const planned = (status: PlannedExperiment["status"]): PlannedExperiment => ({
  id: "p1",
  templateId: "follow-up:hook",
  sourceExperimentId: "e1",
  platformId: "twitter",
  platformName: X,
  venue: "",
  angle: "a sharper hook",
  variable: "hook",
  heldConstant: "Keep the body the same.",
  status,
  ...(status === "ready" ? { postIdx: 1 } : {}),
  createdAt: ago(1),
});
const research: OpportunityResearch = {
  id: "res1",
  contextKey: "k",
  input: {} as OpportunityResearch["input"],
  sources: [
    {
      id: "s1",
      url: "https://example.com/thread",
      quote: "I need exports",
      verification: "quote-found",
      checkedAt: ago(3),
      rules: "unknown",
    },
  ],
  opportunities: [{ id: "o1", whyFit: "", factIds: [], draft: post("Trial") }],
  completedAt: ago(3),
};
const run = (
  id: string,
  status: AgentRun["status"],
  over: Partial<AgentRun> = {}
): AgentRun =>
  ({
    id,
    projectId: "p",
    status,
    phase: status === "ready" ? "ready" : "sources",
    provider: "openai",
    createdAt: ago(2),
    updatedAt: ago(1),
    interrupted: false,
    canResume: false,
    modelAttempted: status === "ready",
    sourceCount: 1,
    checkedSources: 1,
    input: { mode: "product-led" },
    ...over,
  }) as AgentRun;
const ws = (over: Partial<WorkspaceState> = {}): WorkspaceState => ({
  experiments: [],
  taskLog: [],
  successContract: contract,
  ...over,
});
const make = (
  workspace: WorkspaceState,
  over: Partial<AgentCenterInput> = {}
): AgentCenterInput => ({ strategy, result, workspace, demo: false, ...over });

function backed(input: AgentCenterInput, source: AgentSource): boolean {
  const w = input.workspace;
  switch (source.type) {
    case "draft": {
      const [platformId, index] = source.id.split("#");
      return Boolean(
        input.result?.content.find((item) => item.platformId === platformId)?.posts[
          Number(index)
        ]
      );
    }
    case "round":
      return (w.rounds ?? []).some((item) => item.id === source.id);
    case "contacts":
      return source.id
        .split(",")
        .every((id) => (w.outreach ?? []).some((item) => item.id === id));
    case "weekly-task":
      return (
        w.weeklyTask?.id === source.id ||
        (w.weeklyTaskHistory ?? []).some((item) => item.id === source.id)
      );
    case "research":
      return w.opportunityResearch?.id === source.id;
    case "agent-run":
      return Boolean(
        input.remote?.checked && input.remote.runs.some((item) => item.id === source.id)
      );
    case "planned-experiment":
      return (w.plannedExperiments ?? []).some((item) => item.id === source.id);
    case "experiment":
      return w.experiments.some((item) => item.id === source.id);
    case "mission":
      return Boolean(input.mission);
    case "request":
      return Boolean(input.inFlight?.[source.id as "plan"]);
    case "analysis":
      return input.analysisReceipt?.completedAt === source.id;
    case "copilot-audit":
      return (w.auditLog ?? []).some((item) => item.id === source.id);
    case "task-log":
      return w.taskLog.some((item) => item.id === source.id);
  }
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value)) deepFreeze(item);
  }
  return value;
}

const GRID = {
  experiments: [
    [],
    [exp("e1", 30)],
    [exp("e1", 30, [out("o1", "24h", 5)])],
    [exp("e1", 80, [out("o1", "24h", 50), out("o2", "72h", 5)])],
  ],
  rounds: [
    undefined,
    [round({})],
    [round({ invitation: wording })],
    [round({ status: "confirmed", invitation: wording, confirmedAt: ago(35) })],
    [
      round({
        status: "confirmed",
        invitation: wording,
        confirmedAt: ago(35),
        handoff: { postedAt: ago(30) },
      }),
    ],
  ],
  weeklyTask: [undefined, task("proposed"), task("building"), task("verifying")],
  outreach: [undefined, [contact("c1", "drafted"), contact("c2", "sent")]],
  planned: [undefined, [planned("planned")], [planned("ready")]],
  research: [undefined, research],
  runs: [
    [],
    [run("a", "running")],
    [run("a", "running", { interrupted: true, canResume: true })],
    [run("a", "ready", { research: { ...research, id: "res-run" } })],
    [run("a", "failed", { failureMessage: "Search failed." })],
  ],
} as const;

function* grid(): Generator<AgentCenterInput> {
  for (const experiments of GRID.experiments)
    for (const rounds of GRID.rounds)
      for (const weeklyTask of GRID.weeklyTask)
        for (const outreach of GRID.outreach)
          for (const plannedExperiments of GRID.planned)
            for (const opportunityResearch of GRID.research)
              for (const runs of GRID.runs)
                yield make(
                  ws({
                    experiments: [...experiments],
                    ...(rounds ? { rounds: [...rounds] } : {}),
                    ...(weeklyTask ? { weeklyTask } : {}),
                    ...(outreach ? { outreach: [...outreach] } : {}),
                    ...(plannedExperiments
                      ? { plannedExperiments: [...plannedExperiments] }
                      : {}),
                    ...(opportunityResearch ? { opportunityResearch } : {}),
                  }),
                  { remote: { runs: [...runs], checked: true } }
                );
}

const APPROVAL_KINDS = new Set([
  "fix-blocker",
  "record-result",
  "continue-planned",
  "continue-round",
  "review-agent-work",
  "decide-after-result",
]);

describe("over a grid of states", () => {
  it("lists nothing without a backing record, with real verbs, in the next move's order", () => {
    let states = 0;
    let items = 0;
    for (const input of grid()) {
      states += 1;
      const decision = decideNextMove(input, now);
      const withDecision = { ...input, decision };
      const inbox = agentInbox(withDecision, now);
      const progress = agentInProgress(withDecision, now);
      const activity = agentActivity(withDecision, now);
      items += inbox.length + progress.length + activity.length;

      for (const item of [...inbox, ...progress, ...activity])
        if (!backed(input, item.source))
          throw new Error(`No record behind ${item.id} (${item.source.type})`);
      for (const item of inbox) {
        expect(item.verbs.length).toBeGreaterThan(0);
        expect(item.title).not.toBe("");
        expect(item.detail).not.toBe("");
      }
      const verbs: AgentVerb[] = [...inbox, ...progress].flatMap((item) => item.verbs);
      for (const item of verbs) {
        expect(item.label).not.toMatch(/^open( this step)?$/i);
        expect(item.modelRequests).toBe(0);
      }
      // One order: the inbox is a filter of the decision, never a second ranking.
      const order = allMoves(decision).map((move) => move.id);
      const fromMoves = inbox
        .map((item) => order.indexOf(item.id))
        .filter((index) => index >= 0);
      expect(fromMoves).toEqual([...fromMoves].sort((a, b) => a - b));
      if (APPROVAL_KINDS.has(decision.primary.kind))
        expect(inbox[0]?.id, decision.primary.title).toBe(decision.primary.id);
      expect(new Set(inbox.map((item) => item.id)).size).toBe(inbox.length);
      expect(activity.length).toBeLessThanOrEqual(MAX_ACTIVITY);
      expect(activity.map((event) => event.at)).toEqual(
        [...activity.map((event) => event.at)].sort((a, b) => Date.parse(b) - Date.parse(a))
      );
    }
    expect(states).toBe(4 * 5 * 4 * 2 * 3 * 2 * 5);
    expect(items).toBeGreaterThan(states);
  });

  it("never shows a task as running unless a worker still holds it", () => {
    for (const input of grid()) {
      const rows = agentInProgress(input, now);
      const runs = input.remote?.runs ?? [];
      const working = rows.filter((row) => row.kind === "agent-task");
      expect(working.length).toBe(
        runs.filter((item) => item.status === "running" && !item.interrupted).length
      );
      // Nothing is "running now" without a request flag.
      expect(rows.some((row) => row.kind === "request")).toBe(false);
    }
  });
});

describe("agentInbox", () => {
  it("is empty when nothing waits, and does not invent a draft to approve for a held channel", () => {
    const waiting = make(ws({ experiments: [exp("e1", 30, [out("o1", "24h", 5)])] }));
    expect(decideNextMove(waiting, now).primary.kind).toBe("wait");
    expect(agentInbox(waiting, now)).toEqual([]);
  });

  it("offers the first draft with Review draft, and Fix this draft when the truth check blocks it", () => {
    const fresh = make(ws());
    const [item] = agentInbox(fresh, now);
    expect(item.kind).toBe("draft-ready");
    expect(item.source).toEqual({ type: "draft", id: "twitter#0" });
    expect(item.verbs.map((entry) => entry.label)).toEqual(["Review draft", "Dismiss"]);
    expect(item.verbs[1].confirm).toBeTruthy();

    const blocked = make(ws(), {
      result: {
        ...result,
        content: [
          {
            ...result.content[0],
            posts: [{ ...post("A"), body: "Already trusted by 10k users." }],
          },
        ],
      },
      profile: DEMO_PROJECT.profile,
      facts: [],
    });
    const [first] = agentInbox(blocked, now);
    expect(first.kind).toBe("draft-blocked");
    expect(first.verbs.map((entry) => entry.label)).toEqual(["Fix this draft"]);
  });

  it("maps each waiting thing to its own verbs and existing commands", () => {
    const input = make(
      ws({
        experiments: [exp("e1", 30)],
        rounds: [round({ invitation: wording })],
        weeklyTask: task("proposed"),
        outreach: [contact("c1", "drafted")],
        plannedExperiments: [planned("ready")],
        opportunityResearch: research,
      })
    );
    const inbox = agentInbox(input, now);
    const verbs = (kind: string) =>
      inbox.find((item) => item.kind === kind)?.verbs.map((entry) => entry.label);
    const command = (kind: string, label: string) =>
      inbox.find((item) => item.kind === kind)?.verbs.find((entry) => entry.label === label)
        ?.command;

    expect(inbox[0].kind).toBe("result-due");
    expect(verbs("result-due")).toEqual(["Add results", "Skip this check"]);
    expect(verbs("follow-up-confirmed")).toEqual(["Review draft", "Dismiss"]);
    expect(command("follow-up-confirmed", "Dismiss")).toEqual({
      type: "cancel-planned",
      planId: "p1",
    });
    expect(verbs("invitation-wording")).toEqual(["Review and edit wording", "Dismiss"]);
    expect(command("invitation-wording", "Dismiss")).toEqual({
      type: "archive-round",
      roundId: "r1",
      revision: 3,
    });
    expect(verbs("contact-drafts")).toEqual(["Review messages"]);
    // A plan is approved on its own card, where all of it can be read: the
    // inbox offers no one-click approval beside a title.
    expect(verbs("task-proposal")).toEqual(["Review plan", "Dismiss"]);
    expect(command("task-proposal", "Review plan")).toMatchObject({
      type: "open-move",
      move: { target: { surface: "today", tool: "weekly-task" } },
    });
    expect(verbs("research-ready")).toEqual([
      "Review trial invitation",
      "View source",
      "Dismiss",
    ]);
    expect(command("research-ready", "View source")).toEqual({
      type: "open-source",
      href: "https://example.com/thread",
    });
    expect(command("research-ready", "Dismiss")).toEqual({ type: "clear-research" });
  });

  it("never links an unsafe source address", () => {
    const unsafe = make(
      ws({
        opportunityResearch: {
          ...research,
          sources: [{ ...research.sources[0], url: "javascript:alert(1)" }],
        },
      })
    );
    const item = agentInbox(unsafe, now).find((entry) => entry.kind === "research-ready")!;
    expect(item.verbs.map((entry) => entry.label)).toEqual([
      "Review trial invitation",
      "Dismiss",
    ]);
  });

  it("offers Resume only for a stopped task that can resume, and never calls it working", () => {
    const stopped = (canResume: boolean) =>
      make(ws(), {
        remote: {
          runs: [run("a", "running", { interrupted: true, canResume })],
          checked: true,
        },
      });
    const labels = (input: AgentCenterInput) =>
      agentInbox(input, now)
        .find((item) => item.kind === "agent-task-stopped")
        ?.verbs.map((entry) => entry.label);
    expect(labels(stopped(true))).toEqual(["View receipt", "Resume", "Dismiss"]);
    expect(labels(stopped(false))).toEqual(["View receipt", "Dismiss"]);
    expect(
      agentInProgress(stopped(true), now).some((row) => row.kind === "agent-task")
    ).toBe(false);
  });

  it("says nothing about agent tasks until the server has been read", () => {
    const unread = make(ws(), {
      remote: { runs: [run("a", "ready", { research })], checked: false },
    });
    const all = [
      ...agentInbox(unread, now),
      ...agentInProgress(unread, now),
      ...agentActivity(unread, now),
    ];
    expect(all.some((item) => item.source.type === "agent-run")).toBe(false);
  });

  it("asks for a review of a stale authorization, with Pause", () => {
    const input = make(ws(), {
      mission: { enabled: true, needsReview: true, expiresAt: ago(-10), example: false },
    });
    const item = agentInbox(input, now).find((entry) => entry.kind === "mission-review")!;
    expect(item.verbs.map((entry) => entry.label)).toEqual([
      "Review authorization",
      "Pause",
    ]);
    expect(agentInProgress(input, now).some((row) => row.kind === "standing")).toBe(false);
  });
});

describe("agentInProgress", () => {
  it("is empty when nothing runs and nothing is waited for", () => {
    expect(agentInProgress(make(ws()), now)).toEqual([]);
  });

  it("shows a request only while its own flag is set", () => {
    const rows = agentInProgress(
      make(ws(), {
        inFlight: { plan: true, planMessage: "Writing drafts…", weeklyTask: true },
      }),
      now
    );
    expect(rows.map((row) => row.title)).toEqual([
      "Writing drafts…",
      "Proposing one product task",
    ]);
    expect(rows[0].detail).toContain("It stops if you close the page");
    expect(rows[1].verbs.map((entry) => entry.command.type)).toEqual([
      "cancel-weekly-plan",
    ]);
  });

  it("shows a running task with Cancel, the next check with its real countdown, and what waits for the founder", () => {
    const input = make(
      ws({
        experiments: [exp("e1", 30, [out("o1", "24h", 5)])],
        weeklyTask: task("building"),
        outreach: [contact("c2", "sent")],
        rounds: [
          round({
            status: "confirmed",
            invitation: wording,
            handoff: { postedAt: ago(2) },
          }),
        ],
      }),
      {
        remote: { runs: [run("a", "running")], checked: true },
        mission: {
          enabled: true,
          needsReview: false,
          expiresAt: "2027-01-20T00:00:00.000Z",
          example: false,
        },
      }
    );
    const rows = agentInProgress(input, now);
    expect(rows.map((row) => row.kind)).toEqual([
      "agent-task",
      "waiting-for-check",
      "waiting-for-check",
      "waiting-for-you",
      "waiting-for-you",
      "standing",
    ]);
    expect(rows[0].verbs.map((entry) => entry.label)).toEqual(["Cancel"]);
    expect(rows[1].title).toBe("The 72h check on X / Twitter opens in 1d 18h");
    expect(rows[1].verbs.map((entry) => entry.label)).toEqual(["Add a note"]);
    expect(rows[2].title).toBe("The 24h check-in for your invitation opens in 22h");
    expect(rows[5].detail).toContain("until 2027-01-20");
    expect(rows[5].detail).toContain("No check has run yet.");
    expect(rows[5].verbs.map((entry) => entry.command.type)).toEqual(["pause-mission"]);
  });

  it("does not list a check that is already open as something to wait for", () => {
    const rows = agentInProgress(make(ws({ experiments: [exp("e1", 30)] })), now);
    expect(rows.filter((row) => row.title.includes("24h"))).toEqual([]);
  });
});

describe("agentActivity", () => {
  const receipt = {
    completedAt: ago(300),
    sources: [],
    checks: {
      urlsValidated: 1,
      pagesFetched: 1,
      factsExtracted: 8,
      claimsVerified: 5,
      claimsInferred: 2,
      claimsUnknown: 1,
      claimsDemoted: 0,
    },
    foundAreas: [],
    notFoundAreas: [],
    provider: {
      provider: "openai",
      model: "gpt-4o",
      promptVersion: "a6",
      generatedAt: ago(300),
    },
    limitation: "",
  } as AnalysisReceipt;

  it("is empty for a project with no recorded event", () => {
    const bare = make(ws(), {
      result: { ...result, content: [{ ...result.content[0], meta: undefined }] },
    });
    expect(agentActivity(bare, now)).toEqual([]);
  });

  it("says who did what, newest first, with request counts only from records", () => {
    const input = make(
      ws({
        experiments: [exp("e1", 30, [out("o1", "24h", 5)])],
        rounds: [round({ status: "confirmed", invitation: wording, confirmedAt: ago(35) })],
        auditLog: [
          {
            id: "a1",
            at: ago(10),
            tool: "update_positioning",
            summary: "Sharper positioning",
            decision: "blocked",
            destructive: false,
            evidenceVerified: 0,
            evidenceCited: 1,
          },
        ],
      }),
      {
        analysisReceipt: receipt,
        remote: {
          runs: [run("a", "ready", { research: { ...research, id: "res-run" } })],
          checked: true,
        },
      }
    );
    const events = agentActivity(input, now, 50);
    expect(events.map((event) => [event.actor, event.what])).toEqual([
      ["agent", "Finished a research task"],
      ["you", "Started a research task"],
      ["you", "Recorded the 24h result for X / Twitter"],
      ["agent", "Blocked a Copilot proposal that failed its checks: Sharper positioning"],
      ["you", "Recorded your X / Twitter post as posted"],
      ["you", "Confirmed the invitation wording"],
      ["you", "Started an invitation from an update"],
      ["agent", "Wrote 2 drafts for X / Twitter"],
      ["agent", "Read your product"],
    ]);
    const by = (what: string) => events.find((event) => event.what.startsWith(what))!;
    expect(by("Finished a research task").modelRequests).toBe(1);
    expect(by("Finished a research task").needsApproval).toBe(true);
    expect(by("Recorded the 24h result").modelRequests).toBeUndefined();
    expect(by("Recorded the 24h result").changed).toBe(
      "Read from your numbers: target reached."
    );
    expect(by("Recorded the 24h result").next).toBe(
      "Wait for the 72h check on X / Twitter"
    );
    expect(by("Read your product")).toMatchObject({
      modelRequests: 1,
      modelRequestsAtLeast: true,
      changed: "1 page read, 8 facts found, 5 checked against the page.",
    });
    // When the wording was written is not stored, so no event claims a time for it.
    expect(events.some((event) => /wrote the (invitation|wording)/i.test(event.what))).toBe(
      false
    );
    expect(agentActivity(input, now)).toHaveLength(9);
    expect(agentActivity(input, now, 3).map((event) => event.what)).toEqual(
      events.slice(0, 3).map((event) => event.what)
    );
  });

  it("leaves out a record whose time cannot be read", () => {
    const skipped = (at: string) =>
      ({
        id: "x",
        kind: "custom",
        title: "A task",
        status: "skipped",
        estMinutes: 5,
        at,
      }) as const;
    const input = (at: string) => make(ws({ taskLog: [skipped(at)] }), { result: null });
    expect(agentActivity(input("not a date"), now)).toEqual([]);
    expect(agentActivity(input(ago(1)), now).map((event) => event.what)).toEqual([
      "Put aside: A task",
    ]);
  });
});

describe("agentObjective", () => {
  it("is the goal in one sentence, and names the post that is being waited on", () => {
    expect(agentObjective(make(ws()), now)).toMatchObject({
      sentence: "Get 3 signups within 72 hours of your next post",
      source: "goal",
    });
    const live = make(ws({ experiments: [exp("e1", 30, [out("o1", "24h", 5)])] }));
    expect(agentObjective(live, now).sentence).toBe(
      "Get 3 signups from your X / Twitter post by the 72h check"
    );
    const one = make(
      ws({ successContract: { ...contract, minimumResult: 1, primarySignal: "replies" } })
    );
    expect(agentObjective(one, now).sentence).toBe(
      "Get 1 reply within 72 hours of your next post"
    );
  });

  it("uses the open invitation when there is no goal, and says so when there is neither", () => {
    const invitation = make(ws({ successContract: undefined, rounds: [round({})] }));
    expect(agentObjective(invitation, now)).toMatchObject({
      sentence:
        "Get people who asked for exports to try what you shipped: Export one report",
      source: "invitation",
    });
    const none = agentObjective(make(ws({ successContract: undefined })), now);
    expect(none.sentence).toBe("No goal set yet");
    expect(none.action).toMatchObject({ label: "Set goal", command: { type: "set-goal" } });
  });
});

describe("the example project", () => {
  const demo = deepFreeze(
    make(
      ws({
        experiments: [exp("e1", 30)],
        rounds: [round({ invitation: wording })],
        weeklyTask: { ...task("building"), example: true },
        outreach: [{ ...contact("c2", "sent"), example: true }],
        opportunityResearch: { ...research, example: true },
      }),
      {
        demo: true,
        result: DEMO_PROJECT.result,
        strategy: DEMO_PROJECT.strategy,
        analysisReceipt: DEMO_PROJECT.analysisReceipt,
        mission: { enabled: true, needsReview: false, expiresAt: ago(-100), example: true },
      }
    )
  );

  it("labels every item fictional and changes nothing it reads", () => {
    const all = [
      ...agentInbox(demo, now),
      ...agentInProgress(demo, now),
      ...agentActivity(demo, now, 50),
    ];
    expect(all.length).toBeGreaterThan(5);
    expect(all.filter((item) => !item.example)).toEqual([]);
    expect(agentObjective(demo, now).example).toBe(true);
  });

  it("claims no model request for the example's analysis, drafts or research", () => {
    const events = agentActivity(demo, now, 50).filter(
      (event) => event.modelRequests !== undefined
    );
    expect(events.length).toBeGreaterThan(0);
    expect(events.filter((event) => event.modelRequests !== 0)).toEqual([]);
  });
});

describe("a check that is open is never called a result that was left out (M30 review)", () => {
  const EXPLAINER =
    "The 24h check is a first signal; the 72h check is the one that decides what to do next.";

  it("the wait row does not say 'No 24h result was recorded' while that result waits above", () => {
    const input = make(ws({ experiments: [exp("e1", 30)] }));
    const due = agentInbox(input, now).find((item) => item.kind === "result-due");
    expect(due?.title).toContain("24h");
    const waiting = agentInProgress(input, now).find(
      (row) => row.kind === "waiting-for-check"
    )!;
    expect(waiting.title).toContain("The 72h check on X / Twitter opens in");
    expect(waiting.detail).not.toContain("No 24h result was recorded");
    expect(waiting.detail).toContain("still open for you to add");
  });

  it("once the founder skipped it, the row may say so", () => {
    const input = make(
      ws({
        experiments: [exp("e1", 30)],
        taskLog: [
          {
            id: "record:e1:24h",
            kind: "record",
            title: "Record 24h results",
            estMinutes: 3,
            status: "skipped",
            at: ago(1),
          },
        ],
      })
    );
    expect(agentInbox(input, now).some((item) => item.kind === "result-due")).toBe(false);
    expect(
      agentInProgress(input, now).find((row) => row.kind === "waiting-for-check")!.detail
    ).toContain("No 24h result was recorded");
  });

  it("what the two checks mean is said once on the Agent page", () => {
    const input = make(ws({ experiments: [exp("e1", 30)] }));
    const said = [
      ...agentInbox(input, now).map((item) => item.detail),
      ...agentInProgress(input, now).map((row) => row.detail),
    ].join(" ");
    expect(said.split(EXPLAINER)).toHaveLength(2);
    expect(said).not.toContain("the 72h check decides.");
  });
});

describe("what the records cannot say is not claimed (M30 review)", () => {
  it("a request in flight is not called 'sending' a new research request: it may be a cancel or a resume", () => {
    const input = { ...make(ws()), inFlight: { research: true } };
    const row = agentInProgress(input, now).find((item) => item.kind === "request")!;
    expect(row.title).toBe("Sending your research task request");
    expect(row.detail).toContain("Starting, resuming or cancelling");
  });

  it("a daily check does not say who set it off, because the record does not", () => {
    const input = make(ws(), {
      remote: { checked: true, runs: [run("m1", "running", { autonomous: true })] },
    });
    const start = agentActivity(input, now).find((event) => event.id === "run:m1:start")!;
    expect(start.what).toBe("Started a daily search check you authorized");
    expect(start.changed).toContain("by the daily schedule or by your “Check now”");
    const own = make(ws(), {
      remote: { checked: true, runs: [run("r1", "running")] },
    });
    expect(
      agentActivity(own, now).find((event) => event.id === "run:r1:start")
    ).toMatchObject({ actor: "you", what: "Started a research task" });
  });
});
