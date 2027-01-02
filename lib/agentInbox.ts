import { agentRunLabel, agentRunMessage, type AgentRun } from "./agentRuns";
import { clipString } from "./coerce";
import { checkpointExplainer, formatCountdown } from "./execution";
import {
  afterResult,
  allMoves,
  decideNextMove,
  type NextMove,
  type NextMoveDecision,
  type NextMoveInput,
} from "./nextMove";
import { outreachHold } from "./outreach";
import { activeRound, roundCheckInStates, roundCheckInSummary } from "./round";
import type { ToolAttention, ToolId } from "./toolStatus";
import type {
  AnalysisReceipt,
  Experiment,
  OutcomeMetric,
  Round,
  SuccessContract,
  WorkspaceState,
} from "./types";
import { isSafeExternalHref } from "./urlPolicy";

/**
 * M30.3 the Agent surface, derived. Four pure projections of state that
 * already exists: the current objective, what waits for the founder's
 * decision, what is really in flight or really waiting, and what was really
 * done. Nothing here is stored (the draft schema stays v14), nothing calls a
 * model, and every item names the record that backs it — an item without a
 * record cannot be built.
 *
 * The order of the inbox is the order of the one next move
 * (`lib/nextMove.ts`): this file never ranks on its own.
 */

/** The standing daily-research authorization, as its own tool reports it. */
export interface StandingMission {
  enabled: boolean;
  /** The product changed since it was authorized, or it expired. */
  needsReview: boolean;
  expiresAt: string;
  lastRunAt?: string;
  example: boolean;
}

/** The same authorization with its own pause command, for the surface. */
export interface StandingMissionHandle extends StandingMission {
  pause: () => void;
}

export interface AgentCenterInput extends NextMoveInput {
  demo: boolean;
  /** The one next move, when the caller already derived it. */
  decision?: NextMoveDecision;
  analysisReceipt?: AnalysisReceipt | null;
  /**
   * Requests really in flight, each read from the hook that owns the request.
   * A flag that is absent is "not running", so nothing is shown for it.
   */
  inFlight?: {
    plan?: boolean;
    /** What the plan request says it is doing, in its own words. */
    planMessage?: string;
    round?: boolean;
    contacts?: boolean;
    weeklyTask?: boolean;
    research?: boolean;
  };
  /** Absent or null: unknown or none, never assumed. */
  mission?: StandingMission | null;
}

/** The flags and server tasks a page holds, before they become an input. */
export interface AgentCenterSource extends Omit<AgentCenterInput, "remote" | "inFlight"> {
  runs: AgentRun[];
  /** The server tasks were read, without an error. */
  runsChecked: boolean;
  planLoading: boolean;
  planMessage?: string;
  roundDrafting: boolean;
  contactsDrafting: boolean;
  taskPlanning: boolean;
  researchBusy: boolean;
}

/** THE input of every projection here: the Agent surface and Home build it once each. */
export function agentCenterInput(source: AgentCenterSource): AgentCenterInput {
  const {
    runs,
    runsChecked,
    planLoading,
    planMessage,
    roundDrafting,
    contactsDrafting,
    taskPlanning,
    researchBusy,
    ...state
  } = source;
  return {
    ...state,
    remote: { runs, checked: runsChecked },
    inFlight: {
      plan: planLoading,
      planMessage,
      round: roundDrafting,
      contacts: contactsDrafting,
      weeklyTask: taskPlanning,
      research: researchBusy,
    },
  };
}

/**
 * What a button does, as data. Every command is an existing handler or state
 * transition; `components/app/agent/AgentCenter.tsx` runs them and adds none.
 */
export type AgentCommand =
  /** Opens a move where it is done. Spends nothing. */
  | { type: "open-move"; move: NextMove }
  /** Puts a move aside (the existing task-log record), or cancels its plan. */
  | { type: "skip-move"; move: NextMove }
  | { type: "cancel-planned"; planId: string }
  | { type: "archive-round"; roundId: string; revision: number }
  | { type: "abandon-weekly-task"; taskId: string }
  | { type: "cancel-weekly-plan" }
  | { type: "clear-research" }
  | { type: "review-run"; runId: string }
  | { type: "resume-run"; runId: string }
  | { type: "cancel-run"; runId: string }
  | { type: "open-source"; href: string }
  | { type: "pause-mission" }
  | { type: "set-goal" }
  | { type: "open-home" }
  /** Opens the invitation form with the founder's own sentence in it. */
  | { type: "prefill-round"; text: string }
  /** Opens the product task with the founder's own sentence as the pain. */
  | { type: "prefill-weekly-task"; pain: string }
  /** Opens Copilot with the text in its box. It is not sent. */
  | { type: "ask-copilot"; prompt: string };

export interface AgentVerb {
  label: string;
  command: AgentCommand;
  /** Model requests the button itself spends. Every verb here spends none. */
  modelRequests: 0;
  /** Asked before the command runs, for a verb that discards something. */
  confirm?: string;
}

/** The stored record an item is built from. */
export interface AgentSource {
  type:
    | "draft"
    | "round"
    | "contacts"
    | "weekly-task"
    | "research"
    | "agent-run"
    | "planned-experiment"
    | "experiment"
    | "mission"
    | "request"
    | "analysis"
    | "copilot-audit"
    | "task-log";
  id: string;
}

export type AgentInboxKind =
  | "draft-ready"
  | "draft-blocked"
  | "invitation-blocked"
  | "invitation-wording"
  | "invitation-unfinished"
  | "invitation-handoff"
  | "contact-drafts"
  | "task-proposal"
  | "task-verification"
  | "research-ready"
  | "agent-task-stopped"
  | "follow-up-confirmed"
  | "follow-up-choice"
  | "result-due"
  | "mission-review";

export interface AgentInboxItem {
  id: string;
  kind: AgentInboxKind;
  title: string;
  detail: string;
  source: AgentSource;
  /** Who prepared what is waiting. */
  preparedBy: "agent" | "you";
  /** Fictional example data: labelled as such and never saved. */
  example: boolean;
  /** The first verb is the item's main one. Never a generic "open". */
  verbs: AgentVerb[];
}

export interface AgentProgressRow {
  id: string;
  kind: "request" | "agent-task" | "waiting-for-check" | "waiting-for-you" | "standing";
  title: string;
  detail: string;
  source: AgentSource;
  example: boolean;
  verbs: AgentVerb[];
  dueAt?: string;
}

export interface AgentActivityEvent {
  id: string;
  at: string;
  /** Who did it. */
  actor: "agent" | "you";
  what: string;
  /** What it changed, when a record says so. */
  changed?: string;
  needsApproval: boolean;
  /** What happens next, when it follows from state. */
  next?: string;
  /** Model requests, only where a record bounds them. */
  modelRequests?: number;
  /** The record shows at least this many: a retry or fail-over is not recorded. */
  modelRequestsAtLeast?: boolean;
  example: boolean;
  source: AgentSource;
}

export interface AgentObjective {
  sentence: string;
  detail?: string;
  source: "goal" | "invitation" | "none";
  /** Offered only when there is no objective. */
  action?: AgentVerb;
  example: boolean;
}

/** The workspace's first surface, as the navigation names it. */
export const HOME_NAME = "Home";
export const MAX_ACTIVITY = 10;
export const NOTHING_RUNNING =
  "Nothing is running. The agent works only when you start something.";

const verb = (label: string, command: AgentCommand, confirm?: string): AgentVerb => ({
  label,
  command,
  modelRequests: 0,
  ...(confirm ? { confirm } : {}),
});

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** A move that only opens one tool row; used where the decision has no move for it. */
export function toolMove(tool: ToolId, title: string): NextMove {
  const onToday = tool === "round" || tool === "outreach" || tool === "weekly-task";
  return {
    id: `open:${tool}`,
    kind: "review-agent-work",
    rank: 4,
    title,
    why: "",
    label: "alternative",
    target: onToday ? { surface: "today", tool } : { surface: "agent", tool },
    actionLabel: title,
    modelRequests: 0,
    waitsForYou: false,
    skippable: false,
  };
}

function decisionOf(input: AgentCenterInput, now: Date): NextMoveDecision {
  return input.decision ?? decideNextMove(input, now);
}

/* ------------------------------- objective ------------------------------- */

const SIGNAL_NOUN: Record<OutcomeMetric, [one: string, many: string]> = {
  impressions: ["qualified impression", "qualified impressions"],
  replies: ["reply", "replies"],
  clicks: ["click", "clicks"],
  signups: ["signup", "signups"],
  revenue: ["in revenue", "in revenue"],
  stars: ["GitHub star", "GitHub stars"],
  issues: ["GitHub issue", "GitHub issues"],
  repoVisits: ["repository visit", "repository visits"],
  upvotes: ["upvote", "upvotes"],
  comments: ["comment", "comments"],
  qualifiedReplies: ["qualified reply", "qualified replies"],
  visits: ["product visit", "product visits"],
  custom: ["", ""],
};

function target(contract: SuccessContract): string {
  const count = contract.minimumResult;
  if (contract.primarySignal === "revenue") return `$${count} in revenue`;
  if (contract.primarySignal === "custom")
    return `${count} × ${contract.customSignalLabel || "your custom signal"}`;
  const [one, many] = SIGNAL_NOUN[contract.primarySignal];
  return `${count} ${count === 1 ? one : many}`;
}

/** The post whose deciding check is still to come, newest first. */
function openExperiment(workspace: WorkspaceState, now: Date): Experiment | undefined {
  return [...workspace.experiments]
    .sort((a, b) => (a.publishedAt < b.publishedAt ? 1 : -1))
    .find((experiment) => afterResult(experiment, workspace, now)?.stage === "wait");
}

/**
 * The current objective in one plain sentence, from the founder's own goal
 * (the Success Contract) or their open invitation. Nothing is inferred: with
 * neither, it says so and offers the one place a goal is set.
 */
export function agentObjective(input: AgentCenterInput, now: Date): AgentObjective {
  const { workspace, demo } = input;
  const contract = workspace.successContract;
  const round = activeRound(workspace.rounds);
  const invitation = round
    ? `Open invitation for ${clipString(round.audience, 60)}: ${clipString(round.tryAction, 90)}`
    : undefined;
  if (contract) {
    const open = openExperiment(workspace, now);
    const frozen = open?.successContract ?? contract;
    return {
      sentence: open
        ? `Get ${target(frozen)} from your ${open.platformName} post by the ${frozen.evaluationWindow} check`
        : `Get ${target(contract)} within ${contract.evaluationWindow === "24h" ? "24 hours" : "72 hours"} of your next post`,
      detail: [`Your goal: ${clipString(contract.primaryGoal, 120)}.`, invitation]
        .filter(Boolean)
        .join(" "),
      source: "goal",
      example: demo,
    };
  }
  if (round)
    return {
      sentence: `Get ${clipString(round.audience, 60)} to try what you shipped: ${clipString(round.tryAction, 90)}`,
      detail: `You asked: ${clipString(round.question, 120)}`,
      source: "invitation",
      example: demo,
    };
  return {
    sentence: "No goal set yet",
    detail:
      "Say what result would count, and every draft, check and next step is judged against it.",
    source: "none",
    action: verb("Set goal", { type: "set-goal" }),
    example: demo,
  };
}

/* --------------------------------- inbox --------------------------------- */

const open = (label: string, move: NextMove) => verb(label, { type: "open-move", move });
const dismiss = (move: NextMove, confirm: string) =>
  verb("Dismiss", { type: "skip-move", move }, confirm);

function draftOf(input: AgentCenterInput, move: NextMove) {
  if (move.target.surface !== "today" || !("action" in move.target)) return undefined;
  const { platformId, postIdx, plannedExperimentId, experimentId, checkpoint } =
    move.target.action;
  const content = input.result?.content.find((item) => item.platformId === platformId);
  const post = postIdx === undefined ? undefined : content?.posts[postIdx];
  return {
    platformId,
    postIdx,
    plannedExperimentId,
    experimentId,
    checkpoint,
    content,
    post,
  };
}

function sourceLink(sources: { url: string }[] | undefined): AgentVerb[] {
  const href = sources?.map((source) => source.url).find((url) => isSafeExternalHref(url));
  return href ? [verb("View source", { type: "open-source", href })] : [];
}

function fromMove(
  input: AgentCenterInput,
  move: NextMove,
  round: Round | undefined
): AgentInboxItem | undefined {
  const { workspace, demo } = input;
  const base = { id: move.id, title: move.title, example: demo };
  const draft = draftOf(input, move);
  const task = workspace.weeklyTask;

  switch (move.kind) {
    case "fix-blocker": {
      if (move.id.startsWith("run:")) {
        const run = input.remote?.runs.find((item) => `run:${item.id}` === move.id);
        if (!run) return undefined;
        return {
          ...base,
          kind: "agent-task-stopped",
          title: "A research task stopped",
          detail: agentRunMessage(run),
          source: { type: "agent-run", id: run.id },
          preparedBy: "agent",
          verbs: [
            open("View receipt", move),
            ...(run.canResume
              ? [verb("Resume", { type: "resume-run", runId: run.id })]
              : []),
            dismiss(
              move,
              "Put this stopped task aside? Its receipt stays in the trial invitation."
            ),
          ],
        };
      }
      if (round && move.id.startsWith(`round:${round.id}:`))
        return {
          ...base,
          kind: "invitation-blocked",
          detail: move.why,
          source: { type: "round", id: round.id },
          preparedBy: round.invitation?.source === "agent" ? "agent" : "you",
          verbs: [open("Fix this invitation", move)],
        };
      if (!draft?.post || !draft.platformId) return undefined;
      return {
        ...base,
        kind: "draft-blocked",
        detail: `“${clipString(draft.post.hook, 100)}” ${move.why}`,
        source: { type: "draft", id: `${draft.platformId}#${draft.postIdx}` },
        preparedBy: "agent",
        verbs: [open("Fix this draft", move)],
      };
    }
    case "record-result": {
      if (round && move.id.startsWith(`round:${round.id}:`))
        return {
          ...base,
          kind: "result-due",
          detail: move.why,
          source: { type: "round", id: round.id },
          preparedBy: "you",
          verbs: [open("Add results", move)],
        };
      if (!draft?.experimentId) return undefined;
      return {
        ...base,
        kind: "result-due",
        // The Agent page's one place for what the two checks mean.
        detail: `${move.why} ${checkpointExplainer(
          workspace.experiments.find((item) => item.id === draft.experimentId)
            ?.successContract?.evaluationWindow
        )}`,
        source: { type: "experiment", id: draft.experimentId },
        preparedBy: "you",
        verbs: [
          open("Add results", move),
          verb(
            "Skip this check",
            { type: "skip-move", move },
            "Skip this check? It is recorded as skipped, not as a zero."
          ),
        ],
      };
    }
    case "continue-planned": {
      const plan = workspace.plannedExperiments?.find(
        (item) => item.id === draft?.plannedExperimentId
      );
      if (!plan) return undefined;
      return {
        ...base,
        kind: "follow-up-confirmed",
        detail:
          plan.status === "ready" && draft?.post
            ? `“${clipString(draft.post.hook, 100)}” The draft for the follow-up you confirmed is written. You post it yourself.`
            : `${plan.platformName} · ${clipString(plan.angle, 90)}. You confirmed this follow-up; its draft is not written yet. Writing it uses 1 model request, started from ${HOME_NAME}.`,
        source: { type: "planned-experiment", id: plan.id },
        preparedBy: plan.status === "ready" ? "agent" : "you",
        verbs: [
          open(plan.status === "ready" ? "Review draft" : "Review plan", move),
          verb(
            "Dismiss",
            { type: "cancel-planned", planId: plan.id },
            "Cancel this follow-up? Posts and results you recorded are not changed."
          ),
        ],
      };
    }
    case "continue-round": {
      if (!round) return undefined;
      const source: AgentSource = { type: "round", id: round.id };
      const archive = verb(
        "Dismiss",
        { type: "archive-round", roundId: round.id, revision: round.revision },
        round.status === "draft"
          ? "Discard this invitation? An unconfirmed draft is not kept."
          : "Archive this invitation? It moves to earlier invitations."
      );
      if (round.status !== "draft")
        return {
          ...base,
          kind: "invitation-handoff",
          detail: `“${clipString(round.invitation?.publicPost ?? "", 100)}” ${move.why}`,
          source,
          preparedBy: "you",
          verbs: [open("Copy and post it", move), archive],
        };
      return round.invitation
        ? {
            ...base,
            kind: "invitation-wording",
            detail: `“${clipString(round.invitation.directMessage, 100)}” ${move.why}`,
            source,
            preparedBy: round.invitation.source === "agent" ? "agent" : "you",
            verbs: [open("Review and edit wording", move), archive],
          }
        : {
            ...base,
            kind: "invitation-unfinished",
            detail: `“${clipString(round.change, 100)}” ${move.why}`,
            source,
            preparedBy: "you",
            verbs: [open("Write the wording", move), archive],
          };
    }
    case "follow-up-contact": {
      // Sent messages waiting for a reply are not the founder's to approve.
      if (!move.waitsForYou) return undefined;
      const waiting = (workspace.outreach ?? []).filter(
        (contact) =>
          (contact.status === "new" || contact.status === "drafted") &&
          !outreachHold(contact)
      );
      if (!waiting.length) return undefined;
      const drafted = waiting.filter((contact) => contact.message).length;
      return {
        ...base,
        kind: "contact-drafts",
        detail: `${drafted} of ${plural(waiting.length, "message")} written. You read, edit and send every one yourself; nothing is sent from here.`,
        source: { type: "contacts", id: waiting.map((contact) => contact.id).join(",") },
        preparedBy: waiting.some((contact) => contact.messageSource === "agent")
          ? "agent"
          : "you",
        verbs: [open(drafted ? "Review messages" : "Write messages", move)],
      };
    }
    case "review-agent-work": {
      if (task && move.id.startsWith("weekly-task:")) {
        const source: AgentSource = { type: "weekly-task", id: task.id };
        if (task.status === "proposed" && task.proposal)
          return {
            ...base,
            kind: "task-proposal",
            detail: `“${clipString(task.proposal.title, 100)}” ${move.why}`,
            source,
            preparedBy: task.proposalSource === "founder" ? "you" : "agent",
            // Approval happens on the task's own card, where the whole
            // proposal is in view: scope, acceptance, assumptions, unknowns.
            verbs: [
              open("Review plan", move),
              verb(
                "Dismiss",
                { type: "abandon-weekly-task", taskId: task.id },
                "Abandon this task? The proposal is dropped and one line stays in the history."
              ),
            ],
          };
        if (task.status === "verifying")
          return {
            ...base,
            kind: "task-verification",
            detail: move.why,
            source,
            preparedBy: "you",
            verbs: [open("Record what you checked", move)],
          };
        return undefined;
      }
      const research = workspace.opportunityResearch?.example
        ? undefined
        : workspace.opportunityResearch;
      const run = input.remote?.checked
        ? input.remote.runs.find((item) => item.status === "ready")
        : undefined;
      if (research && move.id === `research:${research.id}`)
        return {
          ...base,
          kind: "research-ready",
          detail: `${plural(research.opportunities.length, "proposed invitation")} from ${plural(research.sources.length, "source")}. ${move.why}`,
          source: { type: "research", id: research.id },
          preparedBy: "agent",
          verbs: [
            open("Review trial invitation", move),
            ...sourceLink(research.sources),
            verb(
              "Dismiss",
              { type: "clear-research" },
              "Clear this research? Follow-ups you already confirmed from it are kept."
            ),
          ],
        };
      if (run && move.id === `research:${run.id}`)
        return {
          ...base,
          kind: "research-ready",
          title: "A research task finished",
          detail: agentRunMessage(run),
          source: { type: "agent-run", id: run.id },
          preparedBy: "agent",
          verbs: [
            ...(run.research?.opportunities.length
              ? [verb("Review result", { type: "review-run", runId: run.id })]
              : [open("View receipt", move)]),
            ...sourceLink(run.research?.sources),
            dismiss(
              move,
              "Put this finished task aside? Its receipt stays in the trial invitation."
            ),
          ],
        };
      return undefined;
    }
    case "decide-after-result": {
      if (move.label === "later" || !move.experimentId) return undefined;
      return {
        ...base,
        kind: "follow-up-choice",
        detail: move.why,
        source: { type: "experiment", id: move.experimentId },
        preparedBy: "agent",
        verbs: [
          open("Choose follow-up", move),
          dismiss(move, "Put this choice aside? The result you recorded is kept."),
        ],
      };
    }
    case "publish-scheduled":
    case "test-channel": {
      // One draft at a time: the one the next move is about. Other scheduled
      // drafts stay under "Other moves", and a channel with no draft has
      // nothing to review.
      if (move.label !== "primary" || !draft?.post || !draft.platformId) return undefined;
      return {
        ...base,
        kind: "draft-ready",
        title: `Draft ready for ${draft.content?.platformName ?? draft.platformId}`,
        detail: `“${clipString(draft.post.hook, 100)}” Read it, edit it, then post it yourself. Nothing is posted from here.`,
        source: { type: "draft", id: `${draft.platformId}#${draft.postIdx}` },
        preparedBy: "agent",
        verbs: [
          open("Review draft", move),
          ...(move.skippable
            ? [dismiss(move, "Put this draft aside? It stays in your library.")]
            : []),
        ],
      };
    }
    default:
      return undefined;
  }
}

/**
 * What really waits for the founder's decision, in the order of the one next
 * move: when the primary move is something to approve, fix or record, it is
 * the first item. Each verb is an existing command; none spends a request.
 */
export function agentInbox(input: AgentCenterInput, now: Date): AgentInboxItem[] {
  const round = activeRound(input.workspace.rounds);
  const items = allMoves(decisionOf(input, now)).flatMap((move) => {
    const item = fromMove(input, move, round);
    return item ? [item] : [];
  });
  const mission = input.mission;
  if (mission?.enabled && mission.needsReview)
    items.push({
      id: "mission:review",
      kind: "mission-review",
      title: "Daily search authorization needs your review",
      detail:
        "Your product or goal changed since you authorized daily search, or the authorization expired. Nothing new is checked until you review it.",
      source: { type: "mission", id: "daily-research" },
      preparedBy: "you",
      example: mission.example,
      verbs: [
        open("Review authorization", toolMove("daily-research", "Review authorization")),
        verb("Pause", { type: "pause-mission" }),
      ],
    });
  return items;
}

/* ------------------------------ in progress ------------------------------ */

const activeRun = (run: AgentRun) =>
  (run.status === "queued" || run.status === "running") && !run.interrupted;

/**
 * Only what is really running or really waiting: a request in flight, a task
 * a worker still holds, a check that opens with the clock, work that is the
 * founder's, and a standing authorization. A task whose worker stopped is
 * never here. An empty list means nothing is running.
 */
export function agentInProgress(input: AgentCenterInput, now: Date): AgentProgressRow[] {
  const { workspace, demo, inFlight } = input;
  const rows: AgentProgressRow[] = [];
  const request = (id: string, title: string, detail: string, verbs: AgentVerb[] = []) =>
    rows.push({
      id: `request:${id}`,
      kind: "request",
      title,
      detail,
      source: { type: "request", id },
      example: demo,
      verbs,
    });
  const inTab = "One request, in this tab. It stops if you close the page.";
  if (inFlight?.plan)
    request("plan", inFlight.planMessage?.trim() || "Working on your plan", inTab);
  if (inFlight?.round) request("round", "Writing the invitation wording", inTab);
  if (inFlight?.contacts) request("contacts", "Writing contact messages", inTab);
  if (inFlight?.weeklyTask)
    request("weeklyTask", "Proposing one product task", inTab, [
      verb("Cancel", { type: "cancel-weekly-plan" }),
    ]);
  if (inFlight?.research)
    request(
      "research",
      // Starting, resuming and cancelling a task all pass through here.
      "Sending your research task request",
      "Starting, resuming or cancelling a research task. Waiting for the server to answer."
    );

  if (input.remote?.checked)
    for (const run of input.remote.runs.filter(activeRun))
      rows.push({
        id: `run:${run.id}`,
        kind: "agent-task",
        title: `Research task: ${agentRunLabel(run).toLowerCase()}`,
        detail: agentRunMessage(run),
        source: { type: "agent-run", id: run.id },
        example: demo,
        verbs: [verb("Cancel", { type: "cancel-run", runId: run.id })],
      });

  const decision = decisionOf(input, now);
  for (const experiment of workspace.experiments) {
    const step = afterResult(experiment, workspace, now);
    if (step?.stage !== "wait" || !step.dueAt || !step.checkpoint) continue;
    const msLeft = Date.parse(step.dueAt) - now.getTime();
    if (msLeft <= 0) continue;
    const note = allMoves(decision).find(
      (move) => move.kind === "add-note" && move.experimentId === experiment.id
    );
    rows.push({
      id: `check:${experiment.id}:${step.checkpoint}`,
      kind: "waiting-for-check",
      title: `The ${step.checkpoint} check on ${experiment.platformName} opens in ${formatCountdown(msLeft)}`,
      // An earlier check that is still open to add is not a result that was
      // left out: it is the item waiting above.
      detail: allMoves(decision).some(
        (move) => move.kind === "record-result" && move.experimentId === experiment.id
      )
        ? `An earlier check on this post is still open for you to add. Leave the post as it is until the ${step.checkpoint} check.`
        : step.why,
      source: { type: "experiment", id: experiment.id },
      example: demo,
      verbs: note ? [open("Add a note", note)] : [],
      dueAt: step.dueAt,
    });
  }
  const round = activeRound(workspace.rounds);
  const nextCheckIn = round
    ? roundCheckInStates(round, now).find((entry) => entry.state === "not-due")
    : undefined;
  if (round && nextCheckIn)
    rows.push({
      id: `check:${round.id}:${nextCheckIn.checkpoint}`,
      kind: "waiting-for-check",
      title: `The ${nextCheckIn.checkpoint} check-in for your invitation opens in ${formatCountdown(nextCheckIn.msLeft)}`,
      detail: "Counted from the time you recorded handing it over.",
      source: { type: "round", id: round.id },
      example: demo,
      verbs: [],
      dueAt: nextCheckIn.dueAt,
    });

  const task = workspace.weeklyTask;
  if (task?.status === "building")
    rows.push({
      id: `weekly-task:${task.id}:building`,
      kind: "waiting-for-you",
      title: "Product task is being built by you",
      detail: `“${clipString(task.proposal?.title ?? task.intake.pain, 100)}” PostBeacon does not see your code. It waits until you say it is ready to check.`,
      source: { type: "weekly-task", id: task.id },
      example: demo || Boolean(task.example),
      verbs: [open("Log progress", toolMove("weekly-task", "Log progress"))],
    });
  const awaiting = (workspace.outreach ?? []).filter(
    (contact) => contact.status === "sent" && !outreachHold(contact)
  );
  if (awaiting.length)
    rows.push({
      id: `contacts:awaiting:${awaiting.length}`,
      kind: "waiting-for-you",
      title: `Waiting for a reply from ${plural(awaiting.length, "person")} you contacted`,
      detail:
        "You recorded these messages as sent. PostBeacon cannot see replies: record one when it arrives, or that nobody answered.",
      source: { type: "contacts", id: awaiting.map((contact) => contact.id).join(",") },
      example: demo,
      verbs: [open("Record a reply", toolMove("outreach", "Record a reply"))],
    });

  const mission = input.mission;
  if (mission?.enabled && !mission.needsReview)
    rows.push({
      id: "mission:standing",
      kind: "standing",
      title: "Daily search is authorized",
      detail: `At most one check a day of the queries and sites you approved, until ${mission.expiresAt.slice(0, 10)}. ${
        mission.lastRunAt
          ? `Last check: ${mission.lastRunAt.slice(0, 10)}.`
          : "No check has run yet."
      } It never posts and never contacts anyone.`,
      source: { type: "mission", id: "daily-research" },
      example: mission.example,
      verbs: [verb("Pause", { type: "pause-mission" })],
    });
  return rows;
}

/* --------------------------------- activity --------------------------------- */

const ASSESSMENT: Record<string, string> = {
  "target-reached": "target reached",
  improved: "better than your baseline",
  early: "too early to judge",
  "target-missed": "target not reached",
  insufficient: "not enough to judge",
  invalidated: "set aside, not judged",
};

/**
 * What was really done, newest first: each entry is a stored record with its
 * own time. Work that left no timestamp (an edit, a regeneration, when an
 * invitation's wording was written) is not listed, because its time would be a
 * guess.
 */
export function agentActivity(
  input: AgentCenterInput,
  now: Date,
  max = MAX_ACTIVITY
): AgentActivityEvent[] {
  const { workspace, demo } = input;
  const events: AgentActivityEvent[] = [];
  const add = (
    event: Omit<AgentActivityEvent, "example" | "needsApproval"> &
      Partial<Pick<AgentActivityEvent, "example" | "needsApproval">>
  ) => {
    // A record without a readable time cannot be placed, so it is left out.
    if (Number.isFinite(Date.parse(event.at)))
      events.push({ example: demo, needsApproval: false, ...event });
  };
  const fictional = (model: string | undefined) => demo || model === "fictional-example";

  const receipt = input.analysisReceipt;
  if (receipt)
    add({
      id: `analysis:${receipt.completedAt}`,
      at: receipt.completedAt,
      actor: "agent",
      what: "Read your product",
      changed: `${plural(receipt.checks.pagesFetched, "page")} read, ${plural(receipt.checks.factsExtracted, "fact")} found, ${receipt.checks.claimsVerified} checked against the page.`,
      next: workspace.successContract ? undefined : "Confirm the facts and set a goal.",
      ...(fictional(receipt.provider.model)
        ? { modelRequests: 0 }
        : { modelRequests: 1, modelRequestsAtLeast: true }),
      source: { type: "analysis", id: receipt.completedAt },
    });

  const recorded = new Set(
    workspace.experiments.map((item) => `${item.platformId}#${item.postIdx}`)
  );
  for (const content of input.result?.content ?? []) {
    const at = content.meta?.generatedAt;
    if (!at) continue;
    const waiting = content.posts.some(
      (_, index) => !recorded.has(`${content.platformId}#${index}`)
    );
    add({
      id: `drafts:${content.platformId}:${at}`,
      at,
      actor: "agent",
      what: `Wrote ${plural(content.posts.length, "draft")} for ${content.platformName}`,
      needsApproval: waiting,
      next: waiting ? "You review, edit and post it yourself." : undefined,
      ...(fictional(content.meta?.model)
        ? { modelRequests: 0 }
        : { modelRequests: 1, modelRequestsAtLeast: true }),
      source: { type: "draft", id: `${content.platformId}#0` },
    });
  }

  for (const experiment of workspace.experiments) {
    const source: AgentSource = { type: "experiment", id: experiment.id };
    const step = afterResult(experiment, workspace, now);
    add({
      id: `posted:${experiment.id}`,
      at: experiment.publishedAt,
      actor: "you",
      what: `Recorded your ${experiment.platformName} post as posted`,
      changed: `“${clipString(experiment.variant, 80)}”`,
      next: experiment.outcomes.length ? undefined : step?.title,
      source,
    });
    for (const outcome of experiment.outcomes) {
      const assessment = outcome.verdict?.assessment;
      add({
        id: `result:${experiment.id}:${outcome.id}`,
        at: outcome.recordedAt,
        actor: "you",
        what:
          outcome.checkpoint === "manual"
            ? `Added a note to your ${experiment.platformName} post`
            : `Recorded the ${outcome.checkpoint} result for ${experiment.platformName}`,
        changed:
          outcome.checkpoint !== "manual" && assessment
            ? `Read from your numbers: ${ASSESSMENT[assessment] ?? assessment}.`
            : undefined,
        next: outcome === experiment.outcomes.at(-1) ? step?.title : undefined,
        source,
      });
    }
  }
  for (const plan of workspace.plannedExperiments ?? []) {
    const waiting = plan.status === "planned" || plan.status === "ready";
    add({
      id: `planned:${plan.id}`,
      at: plan.createdAt,
      actor: "you",
      what: `Confirmed a follow-up on ${plan.platformName}`,
      changed: clipString(plan.angle, 100),
      needsApproval: waiting,
      next:
        plan.status === "planned"
          ? "Its draft is not written yet."
          : plan.status === "ready"
            ? "Its draft is written; you post it yourself."
            : undefined,
      source: { type: "planned-experiment", id: plan.id },
    });
  }
  for (const record of workspace.taskLog)
    if (record.status === "skipped" || record.kind === "custom")
      add({
        id: `task:${record.id}:${record.at}`,
        at: record.at,
        actor: "you",
        what: `${record.status === "skipped" ? "Put aside" : "Marked done"}: ${clipString(record.title, 80)}`,
        source: { type: "task-log", id: record.id },
      });

  for (const entry of workspace.auditLog ?? [])
    add({
      id: `audit:${entry.id}:${entry.decision}`,
      at: entry.at,
      actor: entry.decision === "blocked" ? "agent" : "you",
      what:
        entry.decision === "applied"
          ? `Applied a Copilot proposal: ${clipString(entry.summary, 90)}`
          : entry.decision === "rejected"
            ? `Rejected a Copilot proposal: ${clipString(entry.summary, 90)}`
            : `Blocked a Copilot proposal that failed its checks: ${clipString(entry.summary, 90)}`,
      changed:
        entry.decision === "applied"
          ? `${entry.evidenceVerified} of ${entry.evidenceCited} cited records were found.`
          : "Nothing in your plan changed.",
      source: { type: "copilot-audit", id: entry.id },
    });

  const research = workspace.opportunityResearch;
  const runs = input.remote?.checked ? input.remote.runs : [];
  if (research && !runs.some((run) => run.research?.id === research.id)) {
    const used = [...(workspace.plannedExperiments ?? []), ...workspace.experiments].some(
      (item) => item.opportunity?.researchId === research.id
    );
    add({
      id: `research:${research.id}`,
      at: research.completedAt,
      actor: "agent",
      what: `Prepared ${plural(research.opportunities.length, "proposed invitation")} for your review`,
      changed: `${
        research.sources.filter(
          (source) =>
            source.verification === "quote-found" || source.verification === "user-provided"
        ).length
      } of ${plural(research.sources.length, "source")} with a quote that was found or given by you.`,
      needsApproval: !used && !research.example,
      next: used
        ? undefined
        : "A proposal is a hypothesis. Nothing is queued until you confirm it.",
      modelRequests: research.example || demo ? 0 : 1,
      example: demo || Boolean(research.example),
      source: { type: "research", id: research.id },
    });
  }
  for (const run of runs) {
    const source: AgentSource = { type: "agent-run", id: run.id };
    const stopped = run.status === "failed" || run.interrupted;
    add({
      id: `run:${run.id}:start`,
      at: run.createdAt,
      actor: run.autonomous ? "agent" : "you",
      what: run.autonomous
        ? "Started a daily search check you authorized"
        : "Started a research task",
      // The record holds the authorization, not who set this check off.
      changed: run.autonomous
        ? "Set off by the daily schedule or by your “Check now”: the record does not say which."
        : undefined,
      source,
    });
    if (run.status === "queued" || (run.status === "running" && !run.interrupted)) continue;
    add({
      id: `run:${run.id}:${run.status}`,
      at: run.updatedAt,
      actor: run.status === "cancelled" ? "you" : "agent",
      what:
        run.status === "cancelled"
          ? "Cancelled a research task"
          : stopped
            ? "A research task stopped before it finished"
            : "Finished a research task",
      changed: agentRunMessage(run),
      needsApproval: run.status === "ready" && Boolean(run.research?.opportunities.length),
      next: stopped ? "Nothing is retried on its own." : undefined,
      modelRequests: run.modelAttempted ? 1 : 0,
      source,
    });
  }

  for (const round of workspace.rounds ?? []) {
    const source: AgentSource = { type: "round", id: round.id };
    const about = `“${clipString(round.change, 80)}”`;
    add({
      id: `round:${round.id}:start`,
      at: round.createdAt,
      actor: "you",
      what: "Started an invitation from an update",
      changed: about,
      needsApproval: round.status === "draft" && Boolean(round.invitation),
      source,
    });
    if (round.confirmedAt)
      add({
        id: `round:${round.id}:confirmed`,
        at: round.confirmedAt,
        actor: "you",
        what: "Confirmed the invitation wording",
        changed: about,
        next:
          round.handoff?.postedAt || round.handoff?.sentAt
            ? undefined
            : "You post or send it yourself.",
        source,
      });
    if (round.handoff?.postedAt)
      add({
        id: `round:${round.id}:posted`,
        at: round.handoff.postedAt,
        actor: "you",
        what: "Recorded the invitation as posted by you",
        source,
      });
    if (round.handoff?.sentAt)
      add({
        id: `round:${round.id}:sent`,
        at: round.handoff.sentAt,
        actor: "you",
        what: "Recorded the one-to-one message as sent by you",
        source,
      });
    for (const entry of round.checkIns ?? [])
      add({
        id: `round:${round.id}:check:${entry.checkpoint}:${entry.recordedAt}`,
        at: entry.recordedAt,
        actor: "you",
        what:
          entry.checkpoint === "early"
            ? "Added a note to your invitation"
            : `Recorded the ${entry.checkpoint} check-in for your invitation`,
        changed: clipString(roundCheckInSummary(entry), 120),
        source,
      });
    if (round.archivedAt)
      add({
        id: `round:${round.id}:archived`,
        at: round.archivedAt,
        actor: "you",
        what: "Archived an invitation",
        changed: about,
        source,
      });
  }

  for (const contact of workspace.outreach ?? []) {
    const source: AgentSource = { type: "contacts", id: contact.id };
    const example = demo || Boolean(contact.example);
    if (contact.sentAt)
      add({
        id: `contact:${contact.id}:sent`,
        at: contact.sentAt,
        actor: "you",
        what: `Recorded your message to ${clipString(contact.label, 40)} as sent`,
        next: contact.status === "sent" ? "Record the reply when it arrives." : undefined,
        example,
        source,
      });
    if (contact.closedAt && (contact.status === "replied" || contact.status === "no-reply"))
      add({
        id: `contact:${contact.id}:closed`,
        at: contact.closedAt,
        actor: "you",
        what:
          contact.status === "replied"
            ? `Recorded a reply from ${clipString(contact.label, 40)}`
            : `Recorded no reply from ${clipString(contact.label, 40)}`,
        example,
        source,
      });
  }

  const task = workspace.weeklyTask;
  if (task) {
    const source: AgentSource = { type: "weekly-task", id: task.id };
    const example = demo || Boolean(task.example);
    const title = `“${clipString(task.proposal?.title ?? task.intake.pain, 80)}”`;
    if (task.confirmedAt)
      add({
        id: `weekly-task:${task.id}:confirmed`,
        at: task.confirmedAt,
        actor: "you",
        what: "Confirmed this week's product task",
        changed: title,
        next:
          task.status === "building"
            ? "You build it; PostBeacon does not see your code."
            : undefined,
        example,
        source,
      });
    if (task.verifiedAt)
      add({
        id: `weekly-task:${task.id}:verified`,
        at: task.verifiedAt,
        actor: "you",
        what: "Verified this week's product task yourself",
        changed: title,
        example,
        source,
      });
  }
  for (const record of workspace.weeklyTaskHistory ?? [])
    add({
      id: `weekly-task:${record.id}:${record.outcome}`,
      at: record.endedAt,
      actor: "you",
      what:
        record.outcome === "verified"
          ? "Closed a product task you verified"
          : "Abandoned a product task",
      changed: `“${clipString(record.title, 80)}”`,
      source: { type: "weekly-task", id: record.id },
    });

  return events
    .map((event, index) => ({ event, index }))
    .sort((a, b) => Date.parse(b.event.at) - Date.parse(a.event.at) || a.index - b.index)
    .slice(0, Math.max(0, max))
    .map(({ event }) => event);
}

/* ---------------------------------- Home --------------------------------- */

/** Home's short read of the Agent surface: the same records, fewer of them. */
export interface HomeWaiting {
  id: string;
  title: string;
  /** Said beside the title: "Waiting for you", or the tool's own status. */
  note: string;
  /** Opens the row or card itself, not only the surface. */
  move: NextMove;
}

export interface HomeAgentSummary {
  /** What is running now, in its own words. Absent: nothing is in flight. */
  working?: string;
  /**
   * What on the Agent side waits for the founder: work the agent prepared, an
   * authorization to review, and an agent tool that needs attention. Each
   * carries the move that opens its exact place.
   */
  waiting: HomeWaiting[];
  /** The agent's own newest records, at most three. */
  events: AgentActivityEvent[];
}

const HOME_ACTIVITY = 3;
const WAITING_FOR_YOU = "Waiting for you";

/**
 * Adds the agent tools that need the founder (a load error, a project not
 * saved yet, an authorization or a scheduling connection to look at) to what
 * Home lists as waiting. A tool whose place is already opened by a listed item
 * is not named twice.
 */
export function withToolAttention(
  summary: HomeAgentSummary,
  tools: ToolAttention[]
): HomeAgentSummary {
  const covered = new Set(
    summary.waiting.flatMap(({ move }) =>
      move.target.surface === "agent" ? [move.target.tool] : []
    )
  );
  const added = tools
    .filter((tool) => !covered.has(tool.id))
    .map((tool) => ({
      id: `tool:${tool.id}`,
      title: tool.title,
      note: tool.status,
      move: toolMove(tool.id, `Open ${tool.title}`),
    }));
  return added.length ? { ...summary, waiting: [...summary.waiting, ...added] } : summary;
}

/**
 * `taskId` is the move Home already shows as its one task: it is not listed a
 * second time as waiting.
 */
export function homeAgentSummary(
  input: AgentCenterInput,
  now: Date,
  taskId?: string
): HomeAgentSummary {
  const running = agentInProgress(input, now).find(
    (row) => row.kind === "request" || row.kind === "agent-task"
  );
  return {
    ...(running ? { working: running.title } : {}),
    waiting: agentInbox(input, now)
      .filter(
        (item) =>
          (item.preparedBy === "agent" || item.kind === "mission-review") &&
          item.id !== taskId
      )
      .flatMap(({ id, title, verbs }) => {
        const command = verbs.find((verb) => verb.command.type === "open-move")?.command;
        return command?.type === "open-move"
          ? [{ id, title, note: WAITING_FOR_YOU, move: command.move }]
          : [];
      }),
    events: agentActivity(input, now, Number.MAX_SAFE_INTEGER)
      .filter((event) => event.actor === "agent")
      .slice(0, HOME_ACTIVITY),
  };
}
