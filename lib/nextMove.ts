import type { AgentRun } from "./agentRuns";
import {
  SCHEDULED_CHECKPOINTS,
  checkpointDueMs,
  type ScheduledCheckpoint,
} from "./checkpoints";
import { clipString } from "./coerce";
import { auditDraftSafety } from "./contentSafety";
import { formatCountdown } from "./execution";
import { effectiveExperimentVerdict } from "./experimentHistory";
import { researchContextKey } from "./opportunityResearch";
import { outreachSummary } from "./outreach";
import { activeRound, roundCheckInStates, roundHandedOverAt, roundIssues } from "./round";
import { isFinalContractCheckpoint } from "./successContract";
import { deriveToday, weeklyReview, type TodayAction } from "./today";
import type { ToolId } from "./toolStatus";
import { trialDraftIssues } from "./trialDraftSafety";
import type {
  Experiment,
  ExperimentVerdict,
  Fact,
  GenerateResult,
  MarketingStrategy,
  Outcome,
  ProductMemory,
  ProductProfile,
  WorkspaceState,
} from "./types";

/**
 * M30.0 THE next move, derived. Every surface that tells the founder what to
 * do next (Today, the nav count, Review, the follow-up chooser, the agent
 * plan's heading and the Copilot briefing) reads this one decision, so two of
 * them cannot recommend different things at the same moment.
 *
 * Nothing here is stored and nothing is invented: each move names the state
 * that produced it, and "wait" is a legitimate answer when a check is not
 * open yet.
 *
 * Precedence, first tier with a candidate supplies the primary:
 *   1  something the founder confirmed can no longer be sent or posted as it
 *      is (truth check), or an agent task stopped
 *   2  a result is due and not recorded: any experiment, then the invitation
 *   3  a follow-up the founder confirmed
 *   4  open work: the invitation, contacts, the product-task proposal, research
 *   5  after a post: choose the follow-up once the deciding result is in;
 *      until then, wait
 *   6  the next scheduled post, then an untested channel
 *   7  the optional product task
 */
export type NextMoveKind =
  | "fix-blocker"
  | "record-result"
  | "continue-planned"
  | "continue-round"
  | "follow-up-contact"
  | "review-agent-work"
  | "decide-after-result"
  | "wait"
  | "add-note"
  | "publish-scheduled"
  | "test-channel"
  | "product-task"
  | "start"
  | "review-progress";

export type NextMoveTarget =
  /** An existing Today action: its own buttons and, for a post, the draft. */
  | { surface: "today"; action: TodayAction }
  | { surface: "today"; tool: Extract<ToolId, "round" | "outreach" | "weekly-task"> }
  | { surface: "agent"; tool: ToolId }
  /** The experiment's result and follow-up, on Review. */
  | { surface: "review"; experimentId: string }
  /** A channel with no draft yet: writing one is a model request. */
  | { surface: "plan"; platformId: string };

export interface NextMove {
  /** Stable. A Today action keeps its own id, which the task log refers to. */
  id: string;
  kind: NextMoveKind;
  /** The precedence tier, 1 to 7. */
  rank: number;
  title: string;
  /** One or two plain sentences naming the state that produced this move. */
  why: string;
  label: "primary" | "alternative" | "later";
  target: NextMoveTarget;
  /** What the move's button says when it is not a Today action. */
  actionLabel: string;
  /** Model requests the button itself spends; shown on the button when not 0. */
  modelRequests: number;
  /** Counts toward the Today badge: it waits for the founder. */
  waitsForYou: boolean;
  /** The founder may put it aside; it is then left out until the state changes. */
  skippable: boolean;
  experimentId?: string;
  platformId?: string;
  dueAt?: string;
}

/** What the founder could choose after a result, when one option is advised. */
export type FollowUpChoice = "hook" | "venue";

/**
 * Where one experiment stands after its latest result: still waiting for the
 * check that decides, or ready for the founder's choice of follow-up.
 */
export interface AfterResult {
  stage: "wait" | "decide";
  title: string;
  why: string;
  /** Set while waiting: the check that opens next. */
  checkpoint?: ScheduledCheckpoint;
  dueAt?: string;
  /** Set only at "decide", and only when the result points one way. */
  recommended?: FollowUpChoice;
}

export interface NextMoveInput {
  launchDate?: string;
  strategy: MarketingStrategy | null;
  result: GenerateResult | null;
  workspace: WorkspaceState;
  /** Without a profile no draft or invitation can be truth-checked here. */
  profile?: ProductProfile | null;
  facts?: Fact[];
  memory?: Pick<ProductMemory, "bannedClaims">;
  productUrl?: string;
  /** Server-side agent tasks. Absent or unchecked means unknown, never "none". */
  remote?: { runs: AgentRun[]; checked: boolean };
}

export interface NextMoveDecision {
  /** Exactly one. */
  primary: NextMove;
  /** Other valid moves now; never the primary again. */
  alternatives: NextMove[];
  /** Opportunities that should wait for the primary. */
  later: NextMove[];
  /** The check the founder is waiting for, stated once. */
  waitingOn?: { what: string; dueAt: string };
  /** Moves that wait for the founder, the primary included: the Today badge. */
  attentionCount: number;
}

const MAX_ALTERNATIVES = 3;
const MAX_LATER = 3;

type Candidate = Omit<NextMove, "label"> & { later?: boolean };

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

const byNewest = (a: Experiment, b: Experiment) => (a.publishedAt < b.publishedAt ? 1 : -1);

function finalWindow(experiment: Experiment): ScheduledCheckpoint {
  return experiment.successContract?.evaluationWindow ?? "72h";
}

/** The result that decides: the one at the goal's own window. */
function decidingOutcome(experiment: Experiment): Outcome | undefined {
  const window = finalWindow(experiment);
  return experiment.outcomes.findLast((outcome) =>
    isFinalContractCheckpoint(outcome.checkpoint, window)
  );
}

/**
 * The check still to come: the first one not recorded whose time has not
 * passed. A check that is past (due, or skipped) is not something to wait for.
 */
function nextOpenCheckpoint(
  experiment: Experiment,
  now: Date
): ScheduledCheckpoint | undefined {
  return SCHEDULED_CHECKPOINTS.find(
    (checkpoint) =>
      !experiment.outcomes.some((outcome) => outcome.checkpoint === checkpoint) &&
      checkpointDueMs(experiment.publishedAt, checkpoint) > now.getTime()
  );
}

/** Which follow-up a deciding read points to; nothing when it points nowhere. */
function recommendedFollowUp(verdict: ExperimentVerdict | undefined) {
  if (!verdict) return undefined;
  if (verdict.assessment)
    return verdict.assessment === "target-reached" || verdict.assessment === "improved"
      ? ("hook" as const)
      : undefined;
  return verdict.call === "supported" ? ("hook" as const) : undefined;
}

/**
 * The step after a result, for one experiment. Undefined for a stopped
 * experiment, and once a follow-up was chosen from it.
 */
export function afterResult(
  experiment: Experiment,
  workspace: Pick<WorkspaceState, "plannedExperiments">,
  now: Date
): AfterResult | undefined {
  if (experiment.status === "stopped") return undefined;
  const deciding = decidingOutcome(experiment);
  const window = finalWindow(experiment);
  if (!deciding) {
    const checkpoint = nextOpenCheckpoint(experiment, now) ?? window;
    const dueMs = checkpointDueMs(experiment.publishedAt, checkpoint);
    const opens =
      dueMs > now.getTime()
        ? `opens in ${formatCountdown(dueMs - now.getTime())}`
        : "is open now";
    const first = experiment.outcomes.findLast((outcome) => outcome.checkpoint === "24h");
    const firstRead = first?.verdict?.assessment === "target-reached";
    return {
      stage: "wait",
      title: `Wait for the ${checkpoint} check on ${experiment.platformName}`,
      why: first
        ? `${
            firstRead ? "Your target is already met at 24h." : "The 24h result is recorded."
          } Leave the post as it is: the ${checkpoint} check ${opens}.`
        : checkpoint === "24h"
          ? `You recorded this post and no check is open yet: the 24h check ${opens}.`
          : `No 24h result was recorded for this post. Leave it as it is: the ${checkpoint} check ${opens}.`,
      checkpoint,
      dueAt: new Date(dueMs).toISOString(),
    };
  }
  const chosen = (workspace.plannedExperiments ?? []).some(
    (plan) => plan.sourceExperimentId === experiment.id && plan.status !== "cancelled"
  );
  if (chosen) return undefined;
  const verdict = deciding.verdict ?? effectiveExperimentVerdict(experiment);
  return {
    stage: "decide",
    title: `Choose one follow-up for ${experiment.platformName}`,
    why: verdict
      ? `${verdict.reason} ${verdict.advice}`
      : `The ${window} result is recorded. Choose what to test next, or pause.`,
    recommended: recommendedFollowUp(verdict),
  };
}

/** The move for a follow-up the founder confirmed; also used to open one. */
export function plannedActionId(planId: string): string {
  return `planned:${planId}`;
}

function fromAction(action: TodayAction, extra: Partial<Candidate> = {}): Candidate {
  const kind: NextMoveKind =
    action.kind === "record"
      ? "record-result"
      : action.plannedExperimentId
        ? "continue-planned"
        : action.kind === "research"
          ? "start"
          : action.kind === "review"
            ? "review-progress"
            : "publish-scheduled";
  const rank =
    kind === "record-result"
      ? 2
      : kind === "continue-planned"
        ? 3
        : kind === "publish-scheduled"
          ? 6
          : 7;
  return {
    id: action.id,
    kind,
    rank,
    title: action.title,
    why: action.whyNow,
    target: { surface: "today", action },
    // A draft that is not the card's own is opened on Today before anything
    // can be recorded for it.
    actionLabel:
      action.kind === "post"
        ? `Open the ${action.title.replace(/^Post to /, "").replace(/^.* — /, "")} draft`
        : "",
    modelRequests: action.kind === "prepare" ? 1 : 0,
    waitsForYou: rank <= 4,
    skippable: kind !== "start" && kind !== "review-progress",
    experimentId: action.experimentId,
    platformId: action.platformId,
    ...extra,
  };
}

/** Sets a second record of the same channel apart: the hook, or the venue. */
function recordTitle(action: TodayAction, experiments: Experiment[]): string {
  const experiment = experiments.find((item) => item.id === action.experimentId);
  const twins = experiments.filter(
    (item) => item.platformId === experiment?.platformId && item.status !== "stopped"
  );
  if (!experiment || twins.length < 2) return action.title;
  return `${action.title} · ${experiment.community || `“${clipString(experiment.variant, 40)}”`}`;
}

const BLOCKED_DRAFT = {
  kind: "fix-blocker",
  title: "Fix this draft before you post it",
  why: "The truth check found something in this draft that your verified facts do not support. Nothing can be copied or recorded as posted until it passes.",
  waitsForYou: true,
  skippable: false,
} as const;

/** Whether the draft a post action would publish fails a check that blocks posting. */
function draftCheck(input: NextMoveInput): (action: TodayAction) => boolean {
  const { workspace, result } = input;
  const facts = input.facts ?? [];
  const profile = input.profile ?? null;
  const banned = input.memory?.bannedClaims ?? [];
  const contextKey =
    profile && workspace.successContract && input.productUrl
      ? researchContextKey(
          profile,
          facts,
          workspace.successContract,
          input.productUrl,
          banned
        )
      : undefined;
  return (action) => {
    if (!profile || !action.platformId || action.postIdx === undefined) return false;
    const post = result?.content.find((item) => item.platformId === action.platformId)
      ?.posts[action.postIdx];
    if (!post) return false;
    return (
      !auditDraftSafety(post, facts, profile, action.platformId).ready ||
      trialDraftIssues(
        action.platformId,
        action.postIdx,
        post,
        workspace.plannedExperiments,
        contextKey,
        banned
      ).length > 0
    );
  };
}

function candidates(input: NextMoveInput, now: Date): Candidate[] {
  const { workspace, strategy, result } = input;
  const facts = input.facts ?? [];
  const profile = input.profile ?? null;
  const acted = new Set(workspace.taskLog.map((task) => task.id));
  const today = deriveToday(input, now);
  const list: Candidate[] = [];
  const add = (candidate: Candidate) => {
    if (!acted.has(candidate.id) || !candidate.skippable) list.push(candidate);
  };

  const draftBlocked = draftCheck(input);
  const blockedDraft = (action: TodayAction, rank: number): Candidate =>
    fromAction(action, { ...BLOCKED_DRAFT, rank });

  // ---- 1. What the founder confirmed can no longer go out as it is.
  const round = activeRound(workspace.rounds);
  if (
    round?.status === "confirmed" &&
    profile &&
    !roundHandedOverAt(round) &&
    roundIssues(round, facts, profile).length > 0
  )
    add({
      id: `round:${round.id}:blocked`,
      kind: "fix-blocker",
      rank: 1,
      title: "Fix the invitation before you send it",
      why: "You confirmed this invitation, and it no longer passes the truth check against your current facts.",
      target: { surface: "today", tool: "round" },
      actionLabel: "Open the invitation",
      modelRequests: 0,
      waitsForYou: true,
      skippable: false,
    });
  const ready = today.actions.filter(
    (action) => action.plannedExperimentId && action.kind === "post"
  );
  const blockedReady = new Set(ready.filter(draftBlocked).map((action) => action.id));
  for (const action of ready) if (blockedReady.has(action.id)) add(blockedDraft(action, 1));
  if (input.remote?.checked) {
    const stopped = [...input.remote.runs]
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
      .find((run) => run.status === "failed" || run.interrupted);
    const newest = [...input.remote.runs].sort((a, b) =>
      a.updatedAt < b.updatedAt ? 1 : -1
    )[0];
    // Only the newest task: an old failure followed by newer work is history.
    if (stopped && stopped.id === newest?.id)
      add({
        id: `run:${stopped.id}`,
        kind: "fix-blocker",
        rank: 1,
        title: "Check the agent task that stopped",
        why: stopped.interrupted
          ? "A research task was interrupted before it finished. Nothing is running now; its receipt says what was and was not done."
          : "A research task stopped with an error. Nothing is running now; its receipt says why.",
        target: { surface: "agent", tool: "trial-kit" },
        actionLabel: "Open the task",
        modelRequests: 0,
        waitsForYou: true,
        skippable: true,
      });
  }

  // ---- 2. Results that are due: every experiment, then the invitation.
  for (const action of today.actions)
    if (action.kind === "record")
      add(fromAction(action, { title: recordTitle(action, workspace.experiments) }));
  const roundDue =
    round && roundCheckInStates(round, now).find((entry) => entry.state === "due");
  if (round && roundDue)
    add({
      id: `round:${round.id}:${roundDue.checkpoint}`,
      kind: "record-result",
      rank: 2,
      title: `Record the ${roundDue.checkpoint} check-in for your invitation`,
      why: `You handed this invitation over more than ${roundDue.checkpoint === "24h" ? "24" : "72"} hours ago. Enter what you saw; "nothing yet" and "I didn't check" are both honest answers.`,
      target: { surface: "today", tool: "round" },
      actionLabel: "Open the check-in",
      modelRequests: 0,
      waitsForYou: true,
      skippable: true,
      dueAt: roundDue.dueAt,
    });

  // ---- 3. Follow-ups the founder confirmed: a prepared draft first.
  const planned = today.actions.filter((action) => action.plannedExperimentId);
  for (const action of [
    ...planned.filter((item) => item.kind === "post"),
    ...planned.filter((item) => item.kind !== "post"),
  ])
    if (!blockedReady.has(action.id)) add(fromAction(action));

  // ---- 4. Open work the founder started or the agent prepared.
  if (round && !list.some((item) => item.id.startsWith(`round:${round.id}:`))) {
    const open: Pick<Candidate, "title" | "why" | "actionLabel"> | undefined =
      round.status === "draft"
        ? round.invitation
          ? {
              title: "Review the invitation wording",
              why: "The wording for your update is written and waits for your yes. Nothing is sent until you send it.",
              actionLabel: "Review the wording",
            }
          : {
              title: "Finish the invitation you started",
              why: "You said what shipped; the wording is not written yet.",
              actionLabel: "Open the invitation",
            }
        : round.invitation?.publicPost && !round.handoff?.postedAt
          ? {
              title: "Post the invitation you confirmed",
              why: "You confirmed the wording and have not recorded the public post as posted.",
              actionLabel: "Open the invitation",
            }
          : undefined;
    if (open)
      add({
        id: `round:${round.id}:${round.status}`,
        kind: "continue-round",
        rank: 4,
        ...open,
        target: { surface: "today", tool: "round" },
        modelRequests: 0,
        waitsForYou: true,
        skippable: true,
      });
  }
  const people = outreachSummary(workspace.outreach);
  if (people.toReview > 0)
    add({
      id: `outreach:review:${people.toReview}`,
      kind: "follow-up-contact",
      rank: 4,
      title: `Send or set aside ${plural(people.toReview, "contact message")}`,
      why: `${plural(people.toReview, "person")} on your list ${people.toReview === 1 ? "has" : "have"} not been contacted yet. You send every message yourself.`,
      target: { surface: "today", tool: "outreach" },
      actionLabel: "Open people to contact",
      modelRequests: 0,
      waitsForYou: true,
      skippable: true,
    });
  const task = workspace.weeklyTask;
  if (task?.status === "proposed" || task?.status === "verifying")
    add({
      id: `weekly-task:${task.id}:${task.status}`,
      kind: "review-agent-work",
      rank: 4,
      title:
        task.status === "proposed"
          ? "Review the product task the agent proposed"
          : "Record what you checked for this week's task",
      why:
        task.status === "proposed"
          ? "One proposal waits for your review. It becomes the week's task only if you confirm it."
          : "You built the task; it is verified only when you record what you observed.",
      target: { surface: "today", tool: "weekly-task" },
      actionLabel: task.status === "proposed" ? "Review the proposal" : "Open the task",
      modelRequests: 0,
      waitsForYou: true,
      skippable: true,
    });
  const research = workspace.opportunityResearch?.example
    ? undefined
    : workspace.opportunityResearch;
  const researchUsed =
    research &&
    [...(workspace.plannedExperiments ?? []), ...workspace.experiments].some(
      (item) => item.opportunity?.researchId === research.id
    );
  const readyRun = input.remote?.checked
    ? input.remote.runs.find((run) => run.status === "ready")
    : undefined;
  if ((research && !researchUsed) || readyRun)
    add({
      id: `research:${research && !researchUsed ? research.id : readyRun!.id}`,
      kind: "review-agent-work",
      rank: 4,
      title: "Review the research the agent prepared",
      why: "A trial kit is ready for your review. A proposed invitation is a hypothesis, not proof of demand, and nothing is queued until you confirm it.",
      target: { surface: "agent", tool: "trial-kit" },
      actionLabel: "Open the trial kit",
      modelRequests: 0,
      waitsForYou: true,
      skippable: true,
    });
  if (people.toReview === 0 && people.awaiting > 0)
    add({
      id: `outreach:awaiting:${people.awaiting}`,
      kind: "follow-up-contact",
      rank: 4,
      title: `Record replies from ${plural(people.awaiting, "person")} you contacted`,
      why: "You recorded these messages as sent and no reply is recorded. If nobody answered, that is worth recording too.",
      target: { surface: "today", tool: "outreach" },
      actionLabel: "Open people to contact",
      modelRequests: 0,
      waitsForYou: false,
      skippable: true,
    });

  // ---- 5. After a post: choose the follow-up, or wait for the check.
  const live = workspace.experiments.filter((item) => item.status !== "stopped");
  const newest = [...workspace.experiments].sort(byNewest)[0];
  const decide = newest ? afterResult(newest, workspace, now) : undefined;
  if (newest && decide?.stage === "decide")
    add({
      id: `decide:${newest.id}`,
      kind: "decide-after-result",
      rank: 5,
      title: decide.title,
      why: decide.why,
      target: { surface: "review", experimentId: newest.id },
      actionLabel: "Choose the follow-up",
      modelRequests: 0,
      waitsForYou: false,
      skippable: true,
      experimentId: newest.id,
      platformId: newest.platformId,
    });
  const waiting = live
    .flatMap((experiment) => {
      const step = afterResult(experiment, workspace, now);
      return step?.stage === "wait" && step.dueAt ? [{ experiment, step }] : [];
    })
    // The founder skipped the deciding check itself: nothing more is coming
    // from this post, so it no longer holds its channel.
    .filter(
      ({ experiment, step }) =>
        Date.parse(step.dueAt!) > now.getTime() ||
        !acted.has(`record:${experiment.id}:${step.checkpoint}`)
    )
    .sort((a, b) => (a.step.dueAt! < b.step.dueAt! ? -1 : 1));
  const unjudged = new Set(waiting.map(({ experiment }) => experiment.platformId));
  // A check that is open and not recorded is tier 2's record move: while one
  // waits for an experiment, "wait" is not offered for that same experiment.
  const recordDue = new Set(
    list.filter((item) => item.kind === "record-result").map((item) => item.experimentId)
  );
  const ahead = waiting.filter(({ step }) => Date.parse(step.dueAt!) > now.getTime());
  const next = ahead.find(({ experiment }) => !recordDue.has(experiment.id));
  if (next) {
    add({
      id: `wait:${next.experiment.id}:${next.step.checkpoint}`,
      kind: "wait",
      rank: 5,
      title: next.step.title,
      why: next.step.why,
      target: { surface: "review", experimentId: next.experiment.id },
      actionLabel: "",
      modelRequests: 0,
      waitsForYou: false,
      skippable: false,
      experimentId: next.experiment.id,
      platformId: next.experiment.platformId,
      dueAt: next.step.dueAt,
    });
    add({
      id: `note:${next.experiment.id}:${next.step.checkpoint}`,
      kind: "add-note",
      rank: 5,
      title: `Add a note before the ${next.step.checkpoint} check`,
      why: `Optional. If you already see a real reply or signup, write it down now. It does not replace the ${next.step.checkpoint} check.`,
      target: { surface: "review", experimentId: next.experiment.id },
      actionLabel: "Add a note",
      modelRequests: 0,
      waitsForYou: false,
      skippable: false,
      experimentId: next.experiment.id,
      platformId: next.experiment.platformId,
    });
  }

  // ---- 6. The next scheduled post, then a channel not tested yet.
  const holdNew = ahead.length > 0 || decide?.recommended === "hook";
  for (const action of today.actions) {
    if (action.kind !== "post" && action.kind !== "custom") continue;
    if (action.plannedExperimentId) continue;
    // One experiment at a time on a channel: its next draft waits for the read.
    const held = Boolean(action.platformId && unjudged.has(action.platformId));
    add(
      fromAction(action, {
        later: held || !action.due,
        waitsForYou: false,
        ...(held
          ? {
              why: `A post on ${action.title.replace(/^Post to /, "")} is still waiting for its deciding check. Post the next draft there after you have read that result.`,
            }
          : {}),
      })
    );
  }
  const unproven = weeklyReview({ strategy, workspace }, now).unprovenChannel;
  if (unproven && !unjudged.has(unproven.platformId)) {
    const content = result?.content.find((item) => item.platformId === unproven.platformId);
    const used = new Set(
      workspace.experiments
        .filter((item) => item.platformId === unproven.platformId)
        .map((item) => item.postIdx)
    );
    const postIdx = content?.posts.findIndex((_, index) => !used.has(index)) ?? -1;
    const id = `test-channel:${unproven.platformId}`;
    // A draft of this channel that another move already leads to (a scheduled
    // post, a confirmed follow-up, a draft to fix) is that move's: the same
    // draft is never offered a second time as "test this channel".
    const already = list.some(
      (item) =>
        item.platformId === unproven.platformId &&
        item.target.surface === "today" &&
        "action" in item.target &&
        item.target.action.postIdx !== undefined
    );
    if (!already)
      add({
        id,
        kind: "test-channel",
        rank: 6,
        title: `Test ${unproven.platformName}`,
        why: `${unproven.platformName} is the highest-ranked channel in your strategy that you have not tested yet.`,
        target:
          content && postIdx >= 0
            ? {
                surface: "today",
                action: {
                  id,
                  kind: "post",
                  title: `Test ${unproven.platformName}`,
                  whyNow: `${unproven.platformName} is the highest-ranked channel in your strategy that you have not tested yet.`,
                  estMinutes: 20,
                  due: false,
                  platformId: unproven.platformId,
                  postIdx,
                },
              }
            : { surface: "plan", platformId: unproven.platformId },
        actionLabel:
          content && postIdx >= 0
            ? `Open the ${unproven.platformName} draft`
            : `Write a ${unproven.platformName} draft`,
        modelRequests: content && postIdx >= 0 ? 0 : 1,
        waitsForYou: false,
        skippable: true,
        platformId: unproven.platformId,
        later: holdNew,
      });
  }

  // ---- 7. The optional product task, then the plain fallbacks.
  if (workspace.successContract && (!task || task.status === "planning"))
    add({
      id: "weekly-task:pick",
      kind: "product-task",
      rank: 7,
      title: "Pick one product task for this week",
      why: "Optional. The agent proposes one small task from your verified facts and you decide.",
      target: { surface: "today", tool: "weekly-task" },
      actionLabel: "Open this week's task",
      modelRequests: 0,
      waitsForYou: false,
      skippable: true,
      later: true,
    });
  for (const action of today.actions)
    if (action.kind === "research" || action.kind === "review")
      add(fromAction(action, { waitsForYou: false, later: list.length > 0 }));
  return list;
}

/** What is left when every move was done or skipped: never nothing, never a throw. */
const NOTHING_DUE: Candidate = {
  id: "review:nothing-due",
  kind: "review-progress",
  rank: 7,
  title: "Review your experiment progress",
  why: "Nothing is due and nothing is waiting for you right now.",
  target: {
    surface: "today",
    action: {
      id: "review:nothing-due",
      kind: "review",
      title: "Review your experiment progress",
      whyNow: "Nothing is due and nothing is waiting for you right now.",
      estMinutes: 5,
      due: false,
    },
  },
  actionLabel: "",
  modelRequests: 0,
  waitsForYou: false,
  skippable: false,
};

/** Keeps every move that waits for the founder, then fills up to `max`. */
function capped(moves: Candidate[], max: number): Candidate[] {
  let room = Math.max(0, max - moves.filter((move) => move.waitsForYou).length);
  return moves.filter((move) => move.waitsForYou || room-- > 0);
}

export function decideNextMove(input: NextMoveInput, now: Date): NextMoveDecision {
  const found = candidates(input, now);
  const ordered = (found.length ? found : [NOTHING_DUE])
    .map((candidate, index) => ({ candidate, index }))
    .sort((a, b) => a.candidate.rank - b.candidate.rank || a.index - b.index)
    .map(({ candidate }) => candidate);
  // A move marked "later" is primary only when nothing else is left.
  const chosen = ordered.find((candidate) => !candidate.later) ?? ordered[0];
  // The primary never asks the founder to post a draft the truth check
  // blocks: whatever led to that draft, the move is to fix it first. The
  // check runs for this one draft only, not for every draft in the plan.
  const post =
    chosen.target.surface === "today" &&
    "action" in chosen.target &&
    chosen.target.action.kind === "post"
      ? chosen.target.action
      : undefined;
  const first: Candidate =
    post && chosen.kind !== "fix-blocker" && draftCheck(input)(post)
      ? { ...chosen, ...BLOCKED_DRAFT }
      : chosen;
  const rest = ordered.filter((candidate) => candidate !== chosen);
  const strip = ({ later: _later, ...move }: Candidate, label: NextMove["label"]) => ({
    ...move,
    label,
  });
  const isLater = (candidate: Candidate) =>
    candidate.later === true || candidate.rank > first.rank + 1;
  const waiting = ordered.find((candidate) => candidate.kind === "wait");
  // The caps never drop a move that waits for the founder, so the Today
  // count is exactly the waiting moves Today lists.
  const alternatives = capped(
    rest.filter((candidate) => !isLater(candidate)),
    MAX_ALTERNATIVES
  );
  const later = capped(rest.filter(isLater), MAX_LATER);
  return {
    primary: strip(first, "primary"),
    alternatives: alternatives.map((candidate) => strip(candidate, "alternative")),
    later: later.map((candidate) => strip(candidate, "later")),
    ...(waiting?.dueAt
      ? {
          waitingOn: {
            what: waiting.title.replace(/^Wait for the /, "The "),
            dueAt: waiting.dueAt,
          },
        }
      : {}),
    attentionCount: [first, ...alternatives, ...later].filter(
      (candidate) => candidate.waitsForYou
    ).length,
  };
}

/** Every move of a decision, the primary first. */
export function allMoves(decision: NextMoveDecision): NextMove[] {
  return [decision.primary, ...decision.alternatives, ...decision.later];
}

// ---------------------------------------------------------------------------
// Proactive briefing (M16) — deterministic, zero model calls, can't hallucinate.

export interface Briefing {
  lines: string[];
  chips: { label: string; prompt: string }[]; // hand a specific ask to the model
}

/**
 * What the Copilot opens with: the one next move and its reason, what else is
 * waiting, and the week. It prints the decision; it never ranks on its own.
 */
export function buildBriefing(
  decision: NextMoveDecision,
  plan: Pick<NextMoveInput, "strategy" | "workspace">,
  now: Date
): Briefing {
  const { primary } = decision;
  const lines = [`Next move: ${primary.title}. ${primary.why}`];
  const chips: Briefing["chips"] = [];

  const others = decision.attentionCount - (primary.waitsForYou ? 1 : 0);
  if (others > 0) lines.push(`${plural(others, "more thing")} waiting for you on Today.`);
  if (decision.alternatives.length)
    lines.push(
      `Other moves you could make now: ${decision.alternatives.map((move) => move.title).join(" · ")}`
    );
  if (decision.later.length)
    lines.push(`For later: ${decision.later.map((move) => move.title).join(" · ")}`);

  if (allMoves(decision).some((move) => move.kind === "record-result"))
    chips.push({
      label: "What should I watch for in the results?",
      prompt: "What should I watch for when I record the due check-in results?",
    });

  if (plan.workspace.experiments.length) {
    const review = weeklyReview(plan, now);
    lines.push(
      `Completed experiments this week: ${review.loopsThisWeek}${
        review.bestAngle
          ? ` · target-reaching angle (${review.bestAngleEvidence}): “${clipString(review.bestAngle, 60)}”`
          : ""
      }`
    );
    chips.push({
      label: "Run my weekly review",
      prompt:
        "Walk me through my weekly review: what did the loops teach, which channel/angle deserves next week, what should I stop?",
    });
  }

  // Offered only when designing the next experiment IS the next move.
  if (primary.kind === "decide-after-result" || primary.kind === "test-channel")
    chips.push({
      label: "Design the next experiment",
      prompt:
        "Design my next experiment (use create_experiment): pick the channel and angle from the plan, justify with evidence, and write the hypothesis.",
    });

  return { lines, chips };
}
