// M30.4 acceptance (brief §17): one update goes round the whole loop, on the
// real reducer and the real pure libs, with no model request and nothing
// posted or sent. MindMarket is a FICTIONAL test scenario: see the fixture.
import { readFileSync } from "node:fs";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  flowReducer,
  initialFlowState,
  roundContext,
  weeklyTaskContext,
  type FlowAction,
  type FlowState,
} from "@/hooks/launchFlowReducer";
import { auditDraftSafety, charBudget } from "@/lib/contentSafety";
import { deriveWeekFigures } from "@/lib/home";
import { allMoves, decideNextMove, type NextMoveDecision } from "@/lib/nextMove";
import { applyOutreachCommand, outreachMessageIssues } from "@/lib/outreach";
import { verdictLabel } from "@/lib/resultLabels";
import {
  activeRound,
  applyRoundCommand,
  roundIssues,
  type RoundCommand,
} from "@/lib/round";
import { roundPrefill, roundScreenshotJobs, STRANGER_ANSWERS } from "@/lib/roundPrefill";
import { silenceReadout } from "@/lib/silenceReadout";
import { DRAFT_SCHEMA_VERSION, migrateDraft } from "@/lib/storage";
import { applyWeeklyTaskCommand, type WeeklyTaskCommand } from "@/lib/weeklyTask";
import type { Experiment, Outcome, RoundAvailability } from "@/lib/types";
import {
  DIRECT_MESSAGE,
  FICTIONAL,
  FOLLOW_UP,
  FOUNDER_ANSWER,
  MINDMARKET_PROJECT,
  PRODUCT_URL,
  SINGLE_POST,
  THREAD_PARTS,
  UPDATE_TEXT,
  X,
  at,
  facts,
  fictionalContact,
  profile,
  roundAnswers,
  roundCheckIns,
  silentThreadResult,
  successContract,
  taskEvidence,
  taskIntake,
  taskProposal,
  threadPost,
  threadResults,
  threadScreenshots,
} from "./fixtures/mindmarket";

const fetchMock = vi.fn(async () => {
  throw new Error("The acceptance walk makes no request.");
});
const storage = {
  getItem: vi.fn(() => null),
  setItem: vi.fn(),
  removeItem: vi.fn(),
};

beforeAll(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("localStorage", storage);
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** What a save would write: the local draft, at the schema the app stamps. */
const draftOf = (s: FlowState) => ({
  schemaVersion: DRAFT_SCHEMA_VERSION,
  url: s.url,
  profile: s.profile,
  facts: s.facts,
  analysisReceipt: s.analysisReceipt,
  strategy: s.strategy,
  result: s.result,
  posted: s.posted,
  selected: s.selected,
  launchDate: s.launchDate,
  workspace: s.workspace,
  memory: s.memory,
});
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const RELATIVE = /^@(-?\d+)h$/;
const HOUR_MS = 3_600_000;
const mapStrings = (value: unknown, change: (text: string) => string): unknown =>
  typeof value === "string"
    ? change(value)
    : Array.isArray(value)
      ? value.map((item) => mapStrings(item, change))
      : value && typeof value === "object"
        ? Object.fromEntries(
            Object.entries(value).map(([key, item]) => [key, mapStrings(item, change)])
          )
        : value;
/**
 * A stage file holds no date: every time is written as whole hours before the
 * stage's own moment ("@-73h"), so a stage is coherent whenever it is loaded.
 * scripts/mindmarket-fixture.mjs turns them into real times; a raw file pasted
 * by hand has no valid date to be subtly wrong about.
 */
const relative = (draft: unknown, nowMs: number) =>
  mapStrings(draft, (text) => {
    if (!ISO.test(text)) return text;
    const hours = (Date.parse(text) - nowMs) / HOUR_MS;
    if (!Number.isInteger(hours) || hours > 0)
      throw new Error(`Not a whole past hour: ${text}`);
    return `@${hours}h`;
  });
const absolute = (draft: unknown, nowMs: number) =>
  mapStrings(draft, (text) => {
    const match = RELATIVE.exec(text);
    return match ? new Date(nowMs + Number(match[1]) * HOUR_MS).toISOString() : text;
  });
const stage = (name: string, s: FlowState) =>
  expect(
    `${JSON.stringify(relative(draftOf(s), Date.now()), null, 2)}\n`
  ).toMatchFileSnapshot(`./fixtures/mindmarket-${name}.json`);

/** One walk of the loop, as the example (nothing saved) or as a local draft. */
function walk(demo: boolean) {
  let s: FlowState = initialFlowState;
  let hours = 0;
  const now = () => new Date(at(hours));
  const clock = (h: number) => {
    hours = h;
    vi.setSystemTime(now());
  };
  const dispatch = (action: FlowAction) => {
    s = flowReducer(s, action);
  };
  const decide = (): NextMoveDecision =>
    decideNextMove(
      {
        launchDate: s.launchDate,
        strategy: s.strategy,
        result: s.result,
        workspace: s.workspace,
        profile: s.profile,
        facts: s.facts,
        memory: s.memory,
        productUrl: s.url,
      },
      now()
    );
  /** Exactly one primary, and no move listed twice. */
  const onePrimary = () => {
    const decision = decide();
    const moves = allMoves(decision);
    expect(moves.filter((move) => move.label === "primary")).toHaveLength(1);
    expect(new Set(moves.map((move) => move.id)).size).toBe(moves.length);
    return decision;
  };
  const round = (command: RoundCommand) => {
    const applied = applyRoundCommand(s.workspace, command, roundContext(s));
    expect(applied).toMatchObject({ ok: true });
    dispatch({ type: "ROUND_COMMAND", projectId: s.projectId, command });
  };
  const task = (command: WeeklyTaskCommand) => {
    const applied = applyWeeklyTaskCommand(s.workspace, command, weeklyTaskContext(s));
    expect(applied).toMatchObject({ ok: true });
    dispatch({ type: "WEEKLY_TASK_COMMAND", projectId: s.projectId, command });
  };
  const contact = (command: Parameters<typeof applyOutreachCommand>[1]) => {
    const applied = applyOutreachCommand(s.workspace, command, {
      facts: s.facts,
      profile: s.profile,
    });
    expect(applied).toMatchObject({ ok: true });
    dispatch({ type: "OUTREACH_COMMAND", projectId: s.projectId, command });
  };
  const open = () => activeRound(s.workspace.rounds)!;
  const bound = () => ({ roundId: open().id, revision: open().revision, at: at(hours) });
  const thread = () => s.result!.content[0].posts[0];
  const experiment = (id: string): Experiment =>
    s.workspace.experiments.find((item) => item.id === id)!;
  const outcome = (id: string, checkpoint: "24h" | "72h", values: Partial<Outcome>) =>
    dispatch({
      type: "OUTCOME_RECORDED",
      experimentId: id,
      outcome: { id: `${id}-${checkpoint}`, checkpoint, recordedAt: at(hours), ...values },
    });
  const publish = (id: string, postIdx: number) =>
    dispatch({
      type: "EXPERIMENT_CREATED",
      experiment: {
        id,
        platformId: X.id,
        platformName: X.name,
        community: "",
        angle: MINDMARKET_PROJECT.strategy.recommendations[0].angle,
        variant: s.result!.content[0].posts[postIdx].hook,
        hypothesis: `${FICTIONAL}: people who think about portfolio risk will run one scenario.`,
        publishedAt: at(hours),
        status: "live",
        postIdx,
        outcomes: [],
      },
    });
  return {
    get s() {
      return s;
    },
    load: () =>
      dispatch({
        type: "PROJECT_LOADED",
        project: { ...MINDMARKET_PROJECT, ...(demo ? { id: "demo" } : {}) },
        demo,
      }),
    clock,
    dispatch,
    decide,
    onePrimary,
    round,
    task,
    contact,
    open,
    bound,
    thread,
    experiment,
    outcome,
    publish,
    week: () => deriveWeekFigures(s.workspace, now()),
  };
}

describe("the fixture itself", () => {
  it("states product facts only as founder-confirmed, never as observed", () => {
    expect(facts.filter((fact) => fact.status === "observed")).toEqual([]);
    expect(
      facts.filter((fact) => fact.claim).every((fact) => fact.sourceType === "user")
    ).toBe(true);
    expect(
      facts.some((fact) => fact.status === "unknown" && fact.field === "pricing")
    ).toBe(true);
    expect(MINDMARKET_PROJECT.analysisReceipt).toBeNull();
    expect(MINDMARKET_PROJECT.schemaVersion).toBe(DRAFT_SCHEMA_VERSION);
  });

  it("labels every invented reply, trial and result as fictional", () => {
    const invented = [
      fictionalContact.need,
      fictionalContact.reply,
      threadResults["24h"].qualitativeFeedback,
      threadResults["72h"].qualitativeFeedback,
      roundCheckIns["72h"].note,
      silentThreadResult.qualitativeFeedback,
      taskIntake.pain,
      taskEvidence.changeSummary,
      taskEvidence.proof,
    ];
    for (const text of invented) expect(text.startsWith(FICTIONAL)).toBe(true);
    expect(fictionalContact.label).toMatch(/^Fictional/);
  });

  it("has a three-part X thread that really passes the truth check", () => {
    for (const part of THREAD_PARTS) expect(part.length).toBeLessThanOrEqual(280);
    const budget = charBudget(threadPost, 280);
    expect(budget).toMatchObject({ fitsSingle: false, fitsThread: true });
    expect([threadPost.hook, ...threadPost.body.split(/\n{2,}/)]).toEqual([
      ...THREAD_PARTS,
    ]);
    for (const voice of ["founder", "brand"] as const) {
      const report = auditDraftSafety(
        threadPost,
        facts,
        { ...profile, publisherVoice: voice },
        X.id
      );
      expect(report.issues).toEqual([]);
      expect(report.ready).toBe(true);
    }
  });

  it("states no figure, no return and no advice in any wording", () => {
    const wording = [
      ...THREAD_PARTS,
      SINGLE_POST,
      DIRECT_MESSAGE,
      FOLLOW_UP,
      FOUNDER_ANSWER,
    ];
    for (const text of wording) {
      expect(text).not.toMatch(/\d+\s?%|\$\s?\d/);
      expect(text).not.toMatch(
        /\b(returns?|profit|gain|outperform|beat the market|buy|sell)\b/i
      );
    }
    expect(THREAD_PARTS[1]).toContain("Not investment advice.");
  });

  it("does not block the honest disclaimers a founder of this product would write", () => {
    for (const line of [
      "It is a simulation on a sample portfolio, not a forecast.",
      "It does not predict the market. Not investment advice.",
      "It will not tell you what to buy or sell.",
      "Past declines do not tell you what happens next.",
      "I have no users yet, which is why I am asking.",
      "This is an early version and parts of it are rough.",
    ])
      expect(
        auditDraftSafety({ ...threadPost, hook: line, body: "" }, facts, profile, X.id)
          .issues
      ).toEqual([]);
  });

  it("every stage file holds no date, and becomes a v14 draft the app loads as it is", () => {
    const now = Date.parse(at(500));
    for (const name of ["start", "posted", "after-72h", "second-loop", "silence"]) {
      const text = readFileSync(
        new URL(`./fixtures/mindmarket-${name}.json`, import.meta.url),
        "utf8"
      );
      expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/);
      expect(text).not.toContain('"observed"');
      const raw = absolute(JSON.parse(text), now) as Parameters<typeof migrateDraft>[0];
      const draft = migrateDraft(raw)!;
      expect(draft.schemaVersion).toBe(DRAFT_SCHEMA_VERSION);
      const loaded = flowReducer(initialFlowState, {
        type: "PROJECT_LOADED",
        project: draft,
        demo: false,
      });
      expect(loaded.step).toBe("results");
      // Nothing is dropped or repaired on the way in.
      expect(loaded.workspace).toEqual((raw as { workspace: unknown }).workspace);
      // Loaded at any moment, what was posted counts in the week it is shown in.
      const week = deriveWeekFigures(loaded.workspace, new Date(now));
      expect(week.published).toBe(
        { start: 0, posted: 2, "after-72h": 2, "second-loop": 2, silence: 1 }[name]
      );
    }
  });

  it("maps the goal onto a signal that exists, with the founder's own number", () => {
    expect(successContract).toMatchObject({
      primarySignal: "custom",
      minimumResult: 5,
      evaluationWindow: "72h",
    });
    expect(threadScreenshots).toHaveLength(3);
  });
});

describe.each([
  { demo: false, name: "as a local draft" },
  { demo: true, name: "as the example" },
])("MindMarket, one update round the loop, $name", ({ demo }) => {
  const w = walk(demo);
  const EXP = "exp-thread";
  const R1 = "round-1";
  const R2 = "round-2";
  const TASK = "task-sector";
  const CONTACT = "contact-b";

  beforeEach(() => {
    fetchMock.mockClear();
  });
  afterEach(() => {
    // No step of the walk asks a model, a search or a network for anything.
    expect(fetchMock).not.toHaveBeenCalled();
    // The example is never saved: it stays the example, and nothing is written.
    expect(w.s.demo).toBe(demo);
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it("0 · opens on the plan with one move: the X thread", async () => {
    w.clock(0);
    w.load();
    expect(w.s.step).toBe("results");
    expect(w.s.projectId).toBe(demo ? "demo" : "");
    expect(w.s.facts.filter((fact) => fact.status === "observed")).toEqual([]);
    const decision = w.onePrimary();
    expect(decision.primary).toMatchObject({ kind: "publish-scheduled", platformId: X.id });
    expect(w.week()).toMatchObject({ published: 0, contactReplies: 0 });
    if (!demo) await stage("start", w.s);
  });

  it("1–3 · the update is entered and the form is prefilled, not confirmed", () => {
    const prefill = roundPrefill({
      workspace: w.s.workspace,
      profile: w.s.profile,
      facts: w.s.facts,
      text: UPDATE_TEXT,
    });
    // 1–2: what changed is the founder's own sentence; nothing is rewritten.
    expect(prefill.inputs.change).toBe(UPDATE_TEXT);
    expect(prefill.sources.change).toBe("your-words");
    // 3: the audience is the one the founder confirmed, marked as from the profile.
    expect(prefill.inputs.audience).toBe(profile.audience);
    expect(prefill.sources.audience).toBe("profile");
    // The action and the question are offered, never filled in.
    expect(prefill.inputs.tryAction).toBe("");
    expect(prefill.inputs.question).toBe("");
    expect(prefill.tryChips.map((chip) => chip.source)).toEqual(["goal"]);
    expect(prefill.questionChips).toHaveLength(3);
    // "How far is it" is not among the suggestions at all.
    expect(prefill.inputs).not.toHaveProperty("availability");
    expect(prefill.originTaskId).toBeUndefined();
  });

  it("4 · the channel is the strategy's own: X, stated as a choice, not a ranking", () => {
    expect(w.s.selected).toEqual([X.id]);
    expect(w.s.strategy!.recommendations[0]).toMatchObject({
      platformId: X.id,
      fallback: true,
      provenance: "inferred",
    });
  });

  it("5–6 · the thread is three posts and three screenshots are suggested", () => {
    expect(charBudget(w.thread(), 280).fitsThread).toBe(true);
    const jobs = roundScreenshotJobs(roundAnswers.tryAction);
    expect(jobs.map((job) => job.title)).toEqual(threadScreenshots.map((job) => job.title));
    expect(jobs[1].shot).toContain(roundAnswers.tryAction);
  });

  it("7 · the founder answers, edits and confirms; nothing is sent", () => {
    // "Can a stranger open this today?" Yes: mapped onto the existing value.
    const availability: RoundAvailability = STRANGER_ANSWERS.find(
      (item) => item.answer === "Yes, anyone can open it"
    )!.value;
    expect(availability).toBe("public");
    w.round({ type: "start", id: R1, at: at(0), ...roundAnswers, availability });
    expect(w.onePrimary().primary).toMatchObject({
      kind: "continue-round",
      title: "Finish the invitation you started",
    });
    // Written by hand: the message and the follow-up. The thread is the public post.
    w.round({
      type: "edit-invitation",
      field: "directMessage",
      text: "Draft.",
      ...w.bound(),
    });
    w.round({
      type: "edit-invitation",
      field: "directMessage",
      text: DIRECT_MESSAGE,
      ...w.bound(),
    });
    w.round({ type: "edit-invitation", field: "followUp", text: FOLLOW_UP, ...w.bound() });
    expect(w.open().invitation).toMatchObject({ source: "founder", factIds: [] });
    expect(roundIssues(w.open(), w.s.facts, w.s.profile)).toEqual([]);
    // Confirming takes the founder's explicit yes.
    expect(
      applyRoundCommand(
        w.s.workspace,
        { type: "confirm", confirmed: false, ...w.bound() },
        roundContext(w.s)
      )
    ).toMatchObject({ ok: false });
    w.round({ type: "confirm", confirmed: true, ...w.bound() });
    expect(w.open()).toMatchObject({ status: "confirmed" });
    expect(w.open().handoff).toBeUndefined();

    // The founder edits one word of the thread before posting it.
    w.dispatch({
      type: "POST_PATCHED",
      platformId: X.id,
      idx: 0,
      patch: {
        hook: threadPost.hook.replace("a sharp market decline", "a steep market decline"),
      },
    });
    expect(w.thread().hook).toContain("a steep market decline");
    expect(auditDraftSafety(w.thread(), w.s.facts, w.s.profile!, X.id).ready).toBe(true);
    w.onePrimary();
  });

  it("8 · simulated publish: the record is the text on screen", async () => {
    const onScreen = { hook: w.thread().hook, body: w.thread().body };
    w.publish(EXP, 0);
    const posted = w.experiment(EXP);
    expect(posted.snapshot?.draft).toEqual(onScreen);
    expect(posted.snapshot?.facts.every((fact) => fact.status !== "observed")).toBe(true);
    expect(posted.successContract).toEqual(successContract);
    // The one-to-one message: the founder's own report that it was sent.
    w.round({ type: "mark-sent", confirmed: true, ...w.bound() });
    expect(w.open().handoff).toMatchObject({ sentAt: at(0) });
    expect(w.open().handoff?.postedAt).toBeUndefined();
    // One person the founder already knows, added and recorded by hand.
    w.contact({
      type: "add",
      id: CONTACT,
      label: fictionalContact.label,
      need: fictionalContact.need,
      origin: "founder",
      ...(demo ? { example: true } : {}),
      at: at(0),
    });
    const person = () => w.s.workspace.outreach!.find((item) => item.id === CONTACT)!;
    const bind = () => ({ contactId: CONTACT, revision: person().revision, at: at(0) });
    w.contact({ type: "edit-message", message: DIRECT_MESSAGE, ...bind() });
    w.contact({ type: "mark-sent", confirmed: true, ...bind() });
    w.contact({ type: "mark-invited", roundId: R1, ...bind() });
    expect(w.week()).toMatchObject({
      published: 2,
      replies: { value: null },
      trials: { value: null },
      contactReplies: 0,
    });
    // Nothing is due. The one move is the reply still owed by the person
    // messaged; the 24h check is what everything else waits for.
    const decision = w.onePrimary();
    expect(decision.primary).toMatchObject({
      kind: "follow-up-contact",
      title: "Record replies from 1 person you contacted",
    });
    expect(decision.waitingOn?.dueAt).toBe(at(24));
    if (!demo) await stage("posted", w.s);
  });

  it("9–10 · a fictional reply is recorded; the answer is the founder's to write", () => {
    w.clock(20);
    const person = () => w.s.workspace.outreach!.find((item) => item.id === CONTACT)!;
    const before = person().message;
    w.contact({
      type: "record-reply",
      reply: fictionalContact.reply,
      contactId: CONTACT,
      revision: person().revision,
      at: at(20),
    });
    expect(person()).toMatchObject({ status: "replied", reply: fictionalContact.reply });
    // No reply suggestion exists without a model: nothing was drafted, the
    // reply text went nowhere, and the contact holds no answer.
    expect(person().message).toBe(before);
    expect(Object.keys(person())).not.toContain("answer");
    // The founder's own answer passes the same check as any message they send.
    expect(outreachMessageIssues(FOUNDER_ANSWER, w.s.facts, w.s.profile)).toEqual([]);
    expect(w.week().contactReplies).toBe(1);
    w.onePrimary();
  });

  it("11–12 · a fictional trial and the 24h first signal", () => {
    w.clock(25);
    // Both 24h checks are due, and only one of them leads.
    const due = w.onePrimary();
    expect(due.primary).toMatchObject({ kind: "record-result", experimentId: EXP });
    expect(allMoves(due).filter((move) => move.kind === "record-result")).toHaveLength(2);

    w.outcome(EXP, "24h", threadResults["24h"]);
    const read = w.experiment(EXP).outcomes[0].verdict!;
    expect(read.assessment).toBe("early");
    expect(verdictLabel(read)).toBe("not at the target yet");
    expect(read.reason).toContain("1 relevant people who tried the demo and gave feedback");
    // Somebody responded: there is no silence to explain.
    expect(silenceReadout(w.experiment(EXP))).toBeUndefined();

    w.round({
      type: "record-check-in",
      checkpoint: "24h",
      ...roundCheckIns["24h"],
      ...w.bound(),
    });
    // An observed zero at 24h: nothing to change yet, and no verdict on anything.
    expect(silenceReadout(w.open(), undefined, { invited: 1 })).toMatchObject({
      observation: "observed-zero",
      adjustment: { kind: "wait-for-check" },
    });
    expect(w.week()).toMatchObject({
      published: 2,
      replies: { value: 1, missing: 0 },
      trials: { value: 0, missing: 0 },
      payingCustomers: { value: null },
      signups: null,
      revenue: null,
    });
    const next = w.onePrimary();
    expect(next.primary).toMatchObject({ kind: "wait", experimentId: EXP });
    expect(next.waitingOn?.dueAt).toBe(at(72));
  });

  it("12–13 · the 72h read decides, and one next move follows", async () => {
    w.clock(73);
    expect(w.onePrimary().primary).toMatchObject({
      kind: "record-result",
      experimentId: EXP,
    });
    w.outcome(EXP, "72h", threadResults["72h"]);
    w.round({
      type: "record-check-in",
      checkpoint: "72h",
      ...roundCheckIns["72h"],
      ...w.bound(),
    });

    const read = w.experiment(EXP).outcomes[1].verdict!;
    // One of five: honestly below the founder's own target. Not a failed product.
    expect(read).toMatchObject({ call: "weak", assessment: "target-missed" });
    expect(read.reason).toContain("against a minimum of 5 at 72h");
    expect(read.advice).toContain("does not identify the cause");
    expect(silenceReadout(w.experiment(EXP))).toBeUndefined();
    expect(silenceReadout(w.open(), undefined, { invited: 1 })).toBeUndefined();

    // What the product remembers today: one result against this angle, marked
    // as early evidence. It is one observation, not a conclusion.
    expect(w.s.memory.angles).toMatchObject([
      { experimentId: EXP, verdict: "losing", evidenceState: "early evidence" },
    ]);

    // Only what was entered is counted: the latest entry of each, no more.
    expect(w.week()).toMatchObject({
      published: 2,
      replies: { value: 2, missing: 0 },
      trials: { value: 1, missing: 0 },
      contactReplies: 1,
      payingCustomers: { value: null },
      signups: null,
      revenue: null,
    });
    const decision = w.onePrimary();
    expect(decision.primary).toMatchObject({
      kind: "decide-after-result",
      experimentId: EXP,
      title: `Choose one follow-up for ${X.name}`,
    });
    expect(decision.waitingOn).toBeUndefined();
    if (!demo) await stage("after-72h", w.s);
  });

  it("13 · the feedback becomes next week's product task, written by hand", () => {
    w.clock(74);
    w.task({ type: "intake-saved", id: TASK, intake: taskIntake, at: at(74) });
    const current = () => w.s.workspace.weeklyTask!;
    w.task({
      type: "proposal-received",
      taskId: TASK,
      revision: current().revision,
      contextKey: weeklyTaskContext(w.s).contextKey,
      proposal: taskProposal,
      source: "founder",
      at: at(74),
    });
    expect(current()).toMatchObject({
      status: "proposed",
      proposalSource: "founder",
      proposal: { kind: "product-improvement", factIds: ["f-stress"] },
    });
    expect(current().meta).toBeUndefined();
    expect(Boolean(current().example)).toBe(demo);
    // A proposal that waits for the founder outranks choosing a follow-up.
    expect(w.onePrimary().primary).toMatchObject({ kind: "review-agent-work" });
    w.task({ type: "confirmed", taskId: TASK, revision: current().revision, at: at(74) });
    expect(current().status).toBe("building");
    // Not verified yet: it cannot be announced.
    expect(
      roundPrefill({
        workspace: w.s.workspace,
        profile: w.s.profile,
        facts: w.s.facts,
        taskId: TASK,
      }).originTaskId
    ).toBeUndefined();
  });

  it("14 · verified by the founder, then Announce this starts the second loop", async () => {
    w.clock(160);
    const current = () => w.s.workspace.weeklyTask!;
    w.task({
      type: "ready-to-verify",
      taskId: TASK,
      revision: current().revision,
      at: at(160),
    });
    w.task({
      type: "evidence-submitted",
      taskId: TASK,
      revision: current().revision,
      evidence: taskEvidence,
      at: at(160),
    });
    expect(current()).toMatchObject({ status: "verified", verifiedAt: at(160) });

    // "Announce this": the form takes the founder's own summary as a suggestion.
    const prefill = roundPrefill({
      workspace: w.s.workspace,
      profile: w.s.profile,
      facts: w.s.facts,
      taskId: TASK,
    });
    expect(prefill.originTaskId).toBe(TASK);
    expect(prefill.inputs.change).toBe(taskEvidence.changeSummary);
    expect(prefill.sources).toMatchObject({
      change: "verified-task",
      audience: "last-invitation",
      tryAction: "last-invitation",
    });
    expect(prefill.tryChips[0]).toEqual({
      text: taskProposal.acceptance[0],
      source: "task-check",
    });
    expect(prefill.questionChips[0]).toEqual({
      text: roundAnswers.question,
      source: "last-invitation",
    });
    // Verified is not public: the form has no answer for that until the founder gives one.
    expect(prefill.inputs).not.toHaveProperty("availability");

    // One invitation at a time: the first is archived, with its record intact.
    const first = w.open();
    expect(
      applyRoundCommand(
        w.s.workspace,
        { type: "start", id: R2, at: at(160), ...prefill.inputs, availability: "public" },
        roundContext(w.s)
      )
    ).toMatchObject({ ok: false });
    w.round({ type: "archive", ...w.bound() });
    expect(w.s.workspace.rounds![0]).toMatchObject({
      id: R1,
      status: "archived",
      checkIns: first.checkIns,
    });
    w.round({
      type: "start",
      id: R2,
      at: at(160),
      ...prefill.inputs,
      tryAction: prefill.tryChips[0].text,
      question: prefill.questionChips[0].text,
      availability: "public",
      originTaskId: TASK,
    });
    expect(w.open()).toMatchObject({
      id: R2,
      status: "draft",
      change: taskEvidence.changeSummary,
      origin: { kind: "weekly-task", taskId: TASK, taskTitle: taskProposal.title },
    });
    expect(w.open().invitation).toBeUndefined();
    const decision = w.onePrimary();
    expect(decision.primary).toMatchObject({
      kind: "continue-round",
      title: "Finish the invitation you started",
    });
    // The first loop's figures are untouched by the second starting.
    expect(w.week()).toMatchObject({ replies: { value: 2 }, trials: { value: 1 } });
    if (!demo) await stage("second-loop", w.s);
  });

  it("the single-post version of the update can be recorded as posted, as written", () => {
    const side = walk(demo);
    side.clock(0);
    side.load();
    side.round({
      type: "start",
      id: "r",
      at: at(0),
      ...roundAnswers,
      availability: "public",
    });
    side.round({
      type: "edit-invitation",
      field: "directMessage",
      text: DIRECT_MESSAGE,
      ...side.bound(),
    });
    side.round({
      type: "edit-invitation",
      field: "publicPost",
      text: SINGLE_POST,
      ...side.bound(),
    });
    expect(SINGLE_POST.length).toBeLessThanOrEqual(280);
    expect(roundIssues(side.open(), side.s.facts, side.s.profile)).toEqual([]);
    side.round({ type: "confirm", confirmed: true, ...side.bound() });
    side.round({ type: "mark-posted", confirmed: true, ...side.bound() });
    expect(side.open().handoff).toMatchObject({ postedAt: at(0), postedText: SINGLE_POST });
    // A thread cannot live in a round: the three parts together are refused.
    const threadText = THREAD_PARTS.join("\n\n");
    const again = walk(demo);
    again.clock(0);
    again.load();
    again.round({
      type: "start",
      id: "r",
      at: at(0),
      ...roundAnswers,
      availability: "public",
    });
    again.round({
      type: "edit-invitation",
      field: "directMessage",
      text: DIRECT_MESSAGE,
      ...again.bound(),
    });
    again.round({
      type: "edit-invitation",
      field: "publicPost",
      text: threadText,
      ...again.bound(),
    });
    expect(
      roundIssues(again.open(), again.s.facts, again.s.profile).map((item) => item.issue)
    ).toEqual([`Shorten the post to 280 characters. It is ${threadText.length} now.`]);
  });
});

describe.each([
  { demo: false, name: "as a local draft" },
  { demo: true, name: "as the example" },
])("MindMarket, the post nobody answered, $name", ({ demo }) => {
  const w = walk(demo);
  const EXP = "exp-silent";

  beforeEach(() => {
    fetchMock.mockClear();
  });
  afterEach(() => {
    expect(fetchMock).not.toHaveBeenCalled();
    expect(w.s.demo).toBe(demo);
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it("an observed zero with unknown reach is not a losing angle", async () => {
    w.clock(0);
    w.load();
    w.publish(EXP, 0);
    w.clock(73);
    w.outcome(EXP, "72h", silentThreadResult);
    const read = w.experiment(EXP).outcomes[0].verdict!;
    expect(read).toMatchObject({ call: "no-signal", assessment: "insufficient" });
    expect(read.reason).toContain("nothing recorded shows that anyone saw the post");
    // Nothing is remembered for or against the angle.
    expect(w.s.memory.angles).toEqual([]);
    expect(w.week()).toMatchObject({ replies: { value: 0, missing: 0 } });
    if (!demo) await stage("silence", w.s);
  });

  it("says what cannot be ruled out, and never that the product failed", () => {
    const readout = silenceReadout(w.experiment(EXP))!;
    expect(readout.observation).toBe("observed-zero");
    expect(readout.reach).toBe("unknown");
    expect(readout.reachNote).toContain("Reach is unknown");
    expect(readout.reachNote).not.toMatch(/\blow\b/i);
    expect(readout.cannotRuleOut).toEqual([
      "reach",
      "audience",
      "value",
      "call-to-action",
      "entry",
      "evidence",
    ]);
    const said = JSON.stringify(readout);
    expect(said).not.toMatch(/\b(fail(ed|ure|s)?|nobody wants|no demand|bad product)\b/i);
    expect(readout.headline).toBe(
      "No response recorded. That is not a verdict on the product."
    );
  });

  it("names one small adjustment, inside the one step that already follows", () => {
    const decision = w.onePrimary();
    expect(decision.primary).toMatchObject({
      kind: "decide-after-result",
      experimentId: EXP,
    });
    const readout = silenceReadout(w.experiment(EXP))!;
    expect(readout.adjustment.kind).toBe("record-reach");
    // The same first thing the step's own advice asks for: look up the reach.
    const advice = w.experiment(EXP).outcomes[0].verdict!.advice;
    expect(advice).toMatch(/^Record what you can see/);
    expect(readout.adjustment.text).toMatch(/^Look up the views/);
    // It is an explanation, not a move: it has no id, rank or target.
    expect(Object.keys(readout.adjustment)).toEqual(["kind", "text"]);
    expect(allMoves(decision).some((move) => move.title === readout.adjustment.text)).toBe(
      false
    );
  });
});
