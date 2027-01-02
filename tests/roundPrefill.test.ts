// M30.4 — what the update form fills in from existing state, and what it asks.
import { describe, expect, it } from "vitest";
import { deriveWeekFigures } from "@/lib/home";
import { ROUND_AVAILABILITY_LABEL, ROUND_LIMITS, applyRoundCommand } from "@/lib/round";
import {
  ROUND_SITUATIONS,
  STANDARD_ROUND_QUESTIONS,
  STRANGER_ANSWERS,
  reusableAnswers,
  roundPrefill,
  roundScreenshotJobs,
  strangerAnswerEffect,
} from "@/lib/roundPrefill";
import type {
  Fact,
  ProductProfile,
  Round,
  RoundAvailability,
  WeeklyTask,
  WorkspaceState,
} from "@/lib/types";

const AT = "2027-01-04T09:00:00.000Z";
const profile: ProductProfile = {
  name: "Cronwise",
  tagline: "Cron monitoring",
  valueProp: "Know when a scheduled job fails",
  audience: "People who run nightly cron jobs",
  differentiators: [],
  features: [],
  tone: "plain",
  category: "developer tools",
  conversionGoal: "Connect a first job",
};
const audienceFact = (status: Fact["status"]): Fact => ({
  id: "audience",
  field: "audience",
  claim: profile.audience,
  sourceType: status === "user-confirmed" ? "user" : "model",
  status,
  confidence: 1,
  lastVerifiedAt: AT,
});
const verified = (overrides: Partial<WeeklyTask> = {}): WeeklyTask => ({
  id: "task-1",
  revision: 5,
  status: "verified",
  intake: {
    pain: "Failed runs are hard to find",
    successSignal: "Found fast",
    hoursAvailable: 3,
  },
  proposal: {
    kind: "product-improvement",
    title: "Show the failed run first",
    rationale: "Testers looked for it",
    factIds: [],
    minimalScope: ["Sort failed runs to the top"],
    assumptions: [],
    nonGoals: [],
    acceptance: ["Open the dashboard and see last night's failed run first"],
    tests: [],
    unknowns: [],
  },
  progress: [],
  evidence: {
    changeSummary: "The dashboard now lists last night's failed run at the top.",
    proof: "I broke a job on purpose and it was the first row.",
    results: ["passed"],
    submittedAt: AT,
  },
  verifiedAt: AT,
  createdAt: AT,
  updatedAt: AT,
  ...overrides,
});
const round = (overrides: Partial<Round> = {}): Round => ({
  id: "r1",
  revision: 3,
  status: "archived",
  change: "The dashboard shows failed jobs.",
  availability: "public",
  audience: "Solo developers with cron jobs",
  tryAction: "Open the dashboard",
  question: "Was the failed run easy to find?",
  invitation: { directMessage: "Hello", source: "founder", factIds: [] },
  createdAt: AT,
  updatedAt: AT,
  confirmedAt: AT,
  archivedAt: AT,
  ...overrides,
});
const ws = (overrides: Partial<WorkspaceState> = {}) => ({
  experiments: [],
  taskLog: [],
  ...overrides,
});
const prefill = (
  workspace: Partial<WorkspaceState> = {},
  extra: {
    text?: string;
    taskId?: string;
    facts?: Fact[];
    profile?: ProductProfile | null;
  } = {}
) =>
  roundPrefill({
    workspace: ws(workspace),
    profile: extra.profile === undefined ? profile : extra.profile,
    facts: extra.facts ?? [],
    ...(extra.text ? { text: extra.text } : {}),
    ...(extra.taskId ? { taskId: extra.taskId } : {}),
  });

describe("roundPrefill: what changed", () => {
  it("uses the founder's own sentence and says so", () => {
    const result = prefill({}, { text: "  I added   CSV export.  " });
    expect(result.inputs.change).toBe("I added CSV export.");
    expect(result.sources.change).toBe("your-words");
  });

  it("uses what the founder wrote when verifying the current task", () => {
    const result = prefill({ weeklyTask: verified() }, { taskId: "task-1" });
    expect(result.inputs.change).toBe(
      "The dashboard now lists last night's failed run at the top."
    );
    expect(result.sources.change).toBe("verified-task");
    expect(result.originTaskId).toBe("task-1");
  });

  it("has only the title of a task already in history, and says so", () => {
    const result = prefill(
      {
        weeklyTaskHistory: [
          {
            id: "old",
            title: "Show the failed run first",
            kind: "product-improvement",
            outcome: "verified",
            endedAt: AT,
          },
        ],
      },
      { taskId: "old" }
    );
    expect(result.inputs.change).toBe("Show the failed run first");
    expect(result.sources.change).toBe("task-title");
    expect(result.originTaskId).toBe("old");
  });

  it.each([
    [
      "building",
      verified({ status: "building", evidence: undefined, verifiedAt: undefined }),
    ],
    [
      "verifying",
      verified({ status: "verifying", evidence: undefined, verifiedAt: undefined }),
    ],
  ])("takes nothing from a task that is only %s", (_status, task) => {
    const result = prefill({ weeklyTask: task }, { taskId: "task-1" });
    expect(result.inputs.change).toBe("");
    expect(result.sources.change).toBeUndefined();
    expect(result.originTaskId).toBeUndefined();
    expect(result.tryChips.map((chip) => chip.source)).toEqual(["goal"]);
  });

  it("takes nothing from an abandoned task or an unknown id", () => {
    const history = [
      {
        id: "gone",
        title: "Dropped",
        kind: "validate-demand" as const,
        outcome: "abandoned" as const,
        endedAt: AT,
      },
    ];
    for (const taskId of ["gone", "nope"]) {
      const result = prefill({ weeklyTaskHistory: history }, { taskId });
      expect(result.inputs.change).toBe("");
      expect(result.originTaskId).toBeUndefined();
    }
  });

  it("prefers typed words over the task's summary, and still links the task", () => {
    const result = prefill(
      { weeklyTask: verified() },
      { taskId: "task-1", text: "My words win." }
    );
    expect(result.inputs.change).toBe("My words win.");
    expect(result.originTaskId).toBe("task-1");
  });

  it("clips a long summary to what a round may hold", () => {
    const long = `${"word ".repeat(200)}end`;
    const task = verified();
    const result = prefill(
      { weeklyTask: { ...task, evidence: { ...task.evidence!, changeSummary: long } } },
      { taskId: "task-1" }
    );
    expect(result.inputs.change.length).toBeLessThanOrEqual(ROUND_LIMITS.change);
  });
});

describe("roundPrefill: who, what to try, which question", () => {
  it("marks an audience the page only suggested as a guess", () => {
    expect(prefill().sources.audience).toBe("profile-inferred");
    expect(prefill({}, { facts: [audienceFact("inferred")] }).sources.audience).toBe(
      "profile-inferred"
    );
  });

  it.each(["observed", "user-confirmed"] as const)(
    "marks an audience backed by a %s fact as from the profile",
    (status) => {
      const result = prefill({}, { facts: [audienceFact(status)] });
      expect(result.inputs.audience).toBe(profile.audience);
      expect(result.sources.audience).toBe("profile");
    }
  );

  it("takes audience and action from the last invitation that was really used", () => {
    const result = prefill({ rounds: [round()] });
    expect(result.inputs).toMatchObject({
      audience: "Solo developers with cron jobs",
      tryAction: "Open the dashboard",
      question: "",
    });
    expect(result.sources).toEqual({
      audience: "last-invitation",
      tryAction: "last-invitation",
    });
    expect(result.questionChips[0]).toEqual({
      text: "Was the failed run easy to find?",
      source: "last-invitation",
    });
  });

  it("ignores a draft that was never confirmed", () => {
    const draft = round({ status: "draft", confirmedAt: undefined, archivedAt: undefined });
    const result = prefill({ rounds: [draft] });
    expect(result.sources.audience).toBe("profile-inferred");
    expect(result.inputs.tryAction).toBe("");
  });

  it("offers the task's first check and the goal as things to pick, never as the answer", () => {
    const result = prefill({ weeklyTask: verified() }, { taskId: "task-1" });
    expect(result.inputs.tryAction).toBe("");
    expect(result.tryChips).toEqual([
      {
        text: "Open the dashboard and see last night's failed run first",
        source: "task-check",
      },
      { text: "Connect a first job", source: "goal" },
    ]);
  });

  it("prefers the goal the founder set over the page's", () => {
    const result = prefill({
      successContract: {
        primaryGoal: "Five trials",
        primarySignal: "signups",
        minimumResult: 5,
        evaluationWindow: "72h",
      },
    });
    expect(result.tryChips).toEqual([{ text: "Five trials", source: "goal" }]);
  });

  it("never fills in the question: three standard ones are offered", () => {
    const result = prefill();
    expect(result.inputs.question).toBe("");
    expect(result.questionChips.map((chip) => chip.text)).toEqual([
      ...STANDARD_ROUND_QUESTIONS,
    ]);
    expect(result.sources.question).toBeUndefined();
  });

  it("offers nothing twice", () => {
    const result = prefill({
      rounds: [
        round({ question: STANDARD_ROUND_QUESTIONS[0], tryAction: "Connect a first job" }),
      ],
    });
    expect(result.questionChips).toHaveLength(3);
    expect(result.tryChips).toEqual([]);
  });

  it("has nothing to suggest without a profile, and says nothing", () => {
    const result = prefill({}, { profile: null });
    expect(result.inputs).toEqual({
      change: "",
      audience: "",
      tryAction: "",
      question: "",
    });
    expect(result.sources).toEqual({});
    expect(result.tryChips).toEqual([]);
  });

  it("is a pure projection: the same input gives the same output and changes nothing", () => {
    const workspace = ws({ rounds: [round()], weeklyTask: verified() });
    const before = JSON.stringify(workspace);
    const a = roundPrefill({ workspace, profile, facts: [], taskId: "task-1" });
    const b = roundPrefill({ workspace, profile, facts: [], taskId: "task-1" });
    expect(a).toEqual(b);
    expect(JSON.stringify(workspace)).toBe(before);
  });
});

describe("built is not public", () => {
  it("never suggests how far the change is", () => {
    for (const result of [
      prefill(),
      prefill({ weeklyTask: verified() }, { taskId: "task-1" }),
      prefill({ rounds: [round({ availability: "customer-used" })] }),
    ])
      expect(Object.keys(result.inputs)).toEqual([
        "change",
        "audience",
        "tryAction",
        "question",
      ]);
  });

  it("has one answer per stored value and adds none", () => {
    expect(STRANGER_ANSWERS.map((item) => item.value).sort()).toEqual(
      (Object.keys(ROUND_AVAILABILITY_LABEL) as RoundAvailability[]).sort()
    );
    expect(
      STRANGER_ANSWERS.filter((item) => item.answer.startsWith("Yes")).map((i) => i.value)
    ).toEqual(["public", "customer-used"]);
    expect(
      STRANGER_ANSWERS.filter((item) => item.answer.startsWith("No")).map((i) => i.value)
    ).toEqual(["code-complete", "self-checked"]);
  });

  it("says what each answer does before the founder starts", () => {
    expect(strangerAnswerEffect(undefined)).toContain(
      "Verified by you is not the same as public"
    );
    expect(strangerAnswerEffect("public", "https://cronwise.dev")).toBe(
      "You are saying this is reachable now at https://cronwise.dev. The public post and the link are offered only because of this answer."
    );
    expect(strangerAnswerEffect("customer-used")).toContain("reachable now.");
    for (const value of ["code-complete", "self-checked"] as const)
      expect(strangerAnswerEffect(value, "https://cronwise.dev")).toBe(
        "Not reachable yet: the invitation is one-to-one only. No public post is offered and no link is added."
      );
  });

  it("the machine still refuses a post for an answer of No", () => {
    const start = applyRoundCommand(
      { rounds: [] },
      {
        type: "start",
        id: "r",
        at: AT,
        change: "The dashboard shows failed jobs.",
        availability: "self-checked",
        audience: "Developers",
        tryAction: "Open it",
        question: "Was it clear?",
      },
      { facts: [], profile, contextKey: "k" }
    );
    if (!start.ok) throw new Error(start.refusal);
    expect(
      applyRoundCommand(
        start.next,
        {
          type: "edit-invitation",
          field: "publicPost",
          text: "Now live",
          roundId: "r",
          revision: 0,
          at: AT,
        },
        { facts: [], profile, contextKey: "k" }
      )
    ).toEqual({
      ok: false,
      refusal: "This change is not public yet, so it cannot be posted about.",
    });
  });
});

describe("what the machine itself refuses and counts (M30.4 review)", () => {
  const start = (workspace: Partial<WorkspaceState>, originTaskId: string) =>
    applyRoundCommand(
      ws(workspace),
      {
        type: "start",
        id: "r",
        at: AT,
        change: "The dashboard shows failed jobs.",
        availability: "public",
        audience: "Developers",
        tryAction: "Open it",
        question: "Was it clear?",
        originTaskId,
      },
      { facts: [], profile, contextKey: "k" }
    );

  it.each(["proposed", "building", "verifying"] as const)(
    "a round cannot announce the current task while it is only %s",
    (status) => {
      const task = verified({ status, evidence: undefined, verifiedAt: undefined });
      expect(start({ weeklyTask: task }, "task-1")).toEqual({
        ok: false,
        refusal: "Only a task you marked verified can be announced from here.",
      });
    }
  );

  it("the same task, once verified, is accepted as the origin", () => {
    const result = start({ weeklyTask: verified() }, "task-1");
    if (!result.ok) throw new Error(result.refusal);
    expect(result.next.rounds?.[0].origin).toMatchObject({
      kind: "weekly-task",
      taskId: "task-1",
    });
  });

  it("a confirmed invitation nobody has posted or sent is not counted as published", () => {
    const now = new Date(Date.parse(AT) + 3_600_000);
    const confirmed = round({ status: "confirmed", archivedAt: undefined });
    expect(deriveWeekFigures(ws({ rounds: [confirmed] }), now).published).toBe(0);
    expect(
      deriveWeekFigures(ws({ rounds: [{ ...confirmed, handoff: { sentAt: AT } }] }), now)
        .published
    ).toBe(1);
    expect(
      deriveWeekFigures(ws({ rounds: [{ ...confirmed, handoff: { postedAt: AT } }] }), now)
        .published
    ).toBe(1);
  });
});

describe("the five situations", () => {
  it("covers the five of the brief, each on existing values only", () => {
    expect(ROUND_SITUATIONS.map((item) => item.id).sort()).toEqual([
      "beta",
      "live-product",
      "new-feature",
      "not-public",
      "re-promote",
    ]);
    const known = Object.keys(ROUND_AVAILABILITY_LABEL);
    for (const item of ROUND_SITUATIONS) {
      expect(item.answers.length).toBeGreaterThan(0);
      expect(item.answers.every((value) => known.includes(value))).toBe(true);
    }
  });

  it("maps the reachable ones to Yes and the unreachable ones to No", () => {
    const answers = (id: string) =>
      ROUND_SITUATIONS.find((item) => item.id === id)!.answers;
    for (const id of ["live-product", "new-feature", "re-promote"])
      expect(answers(id)).toEqual(["public", "customer-used"]);
    expect(answers("beta")).toEqual(["self-checked"]);
    expect(answers("not-public")).toEqual(["code-complete", "self-checked"]);
  });

  it("says what it cannot do for the ones that do not fit, instead of mislabelling them", () => {
    const cannot = (id: string) => ROUND_SITUATIONS.find((item) => item.id === id)!.cannot;
    expect(cannot("beta")).toContain("“Open by invitation” cannot be recorded");
    expect(cannot("not-public")).toContain("is refused");
    expect(cannot("live-product")).toContain("no separate kind");
    expect(cannot("re-promote")).toContain("a new invitation");
    expect(cannot("new-feature")).toBeUndefined();
  });

  it("re-promoting copies the last invitation's four answers and asks how far it is again", () => {
    expect(reusableAnswers([round()])).toEqual({
      change: "The dashboard shows failed jobs.",
      audience: "Solo developers with cron jobs",
      tryAction: "Open the dashboard",
      question: "Was the failed run easy to find?",
    });
    expect(reusableAnswers([round({ status: "draft" })])).toBeUndefined();
    expect(reusableAnswers(undefined)).toBeUndefined();
  });
});

describe("three screenshots for an update", () => {
  it("are written by code from the one thing to try: before, the action, after", () => {
    const jobs = roundScreenshotJobs("Open the dashboard and check last night's runs.");
    expect(jobs.map((job) => job.title)).toEqual([
      "1 · Before",
      "2 · The action",
      "3 · After",
    ]);
    expect(jobs[0].shot).toBe(
      "The screen a person sees just before this: “Open the dashboard and check last night's runs”."
    );
    expect(jobs[1].shot).toContain("Open the dashboard and check last night's runs");
    expect(jobs[2].focus).toContain("No caption that promises an outcome");
  });

  it("suggests nothing when there is no action to show", () => {
    expect(roundScreenshotJobs("")).toEqual([]);
    expect(roundScreenshotJobs(" . ")).toEqual([]);
  });
});
