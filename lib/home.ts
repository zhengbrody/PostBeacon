import type { AgentRun } from "./agentRuns";
import { HOUR } from "./checkpoints";
import { formatCountdown } from "./execution";
import type { NextMove } from "./nextMove";
import { roundHandedOverAt } from "./round";
import { signalLabel } from "./successContract";
import type { ToolId, ToolStatus } from "./toolStatus";
import type {
  Experiment,
  GenerateResult,
  MarketingStrategy,
  Outcome,
  Round,
  RoundCheckIn,
  SuccessContract,
  WorkspaceState,
} from "./types";

/**
 * M30.1 what Home says, derived. Three projections over records that already
 * exist: the one task's headline, the week in the founder's own numbers, and
 * what the agent really did. Nothing here is stored, and nothing is counted
 * that the founder did not enter.
 */

// ---------------------------------------------------------------------------
// The one task, in plain words

export interface HomeHeadline {
  headline: string;
  /** One line: the channel, then where the task stands. */
  status: string;
}

const joined = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(" · ");

/**
 * The headline of Home's one task. The task itself is `decideNextMove`'s
 * primary (or a move the founder opened); this only words it.
 */
export function homeHeadline(
  move: NextMove,
  context: {
    /** The channel's name, when the move is about one. */
    channel?: string;
    now: Date;
  }
): HomeHeadline {
  const { channel, now } = context;
  const action =
    move.target.surface === "today" && "action" in move.target
      ? move.target.action
      : undefined;
  const onRound = move.target.surface === "today" && "tool" in move.target;

  switch (move.kind) {
    case "fix-blocker":
      return {
        headline: move.title,
        status: joined(channel, action ? "Not ready to post" : "Needs you"),
      };
    case "record-result": {
      if (action?.checkpoint)
        return {
          headline: `Add your ${action.checkpoint} results`,
          status: joined(channel, `${action.checkpoint} check is open`),
        };
      const checkpoint = /\b(24h|72h)\b/.exec(move.title)?.[1] ?? "next";
      return {
        headline: `Add your ${checkpoint} check-in`,
        status: joined(onRound ? "Your update" : channel, `${checkpoint} check-in is open`),
      };
    }
    case "wait": {
      const left = move.dueAt ? Date.parse(move.dueAt) - now.getTime() : NaN;
      const check = /\b(24h|72h)\b/.exec(move.title)?.[1];
      return {
        headline: channel ? `Waiting for results on ${channel}` : "Waiting for results",
        status: joined(
          "Posted by you",
          check && Number.isFinite(left) && left > 0
            ? `${check} check opens in ${formatCountdown(left)}`
            : undefined
        ),
      };
    }
    case "decide-after-result":
      return {
        headline: "Choose what's next",
        status: joined(channel, "The deciding result is in"),
      };
    case "continue-planned":
      return action?.kind === "prepare"
        ? {
            headline: "Prepare your next post",
            status: joined(channel, "You chose this follow-up"),
          }
        : {
            headline: "Your next post is ready",
            status: joined(channel, "Ready to review"),
          };
    case "publish-scheduled":
      return action?.kind === "post"
        ? {
            headline: "Your next post is ready",
            status: joined(channel, "Ready to review"),
          }
        : { headline: move.title, status: joined(channel, "Ready when you are") };
    case "test-channel":
      return action
        ? {
            headline: "Your next post is ready",
            status: joined(channel, "A channel you have not tried"),
          }
        : {
            headline: channel ? `Try ${channel}` : move.title,
            status: "No draft yet",
          };
    case "continue-round":
      return { headline: move.title, status: joined("Your update", "Waiting for you") };
    case "follow-up-contact":
      return { headline: move.title, status: "People to contact" };
    case "review-agent-work":
      return { headline: move.title, status: "Waiting for your review" };
    case "product-task":
      return { headline: move.title, status: "Optional" };
    case "review-progress":
      return { headline: "Nothing is waiting for you", status: "You are up to date" };
    default:
      return { headline: move.title, status: joined(channel) };
  }
}

/** The goal as one sentence: "Signups / installs: at least 5 within 72 hours". */
export function goalLine(contract: SuccessContract | undefined, fallback?: string): string {
  if (!contract) return fallback?.trim() || "Not set";
  const unit = contract.primarySignal === "revenue" ? "$" : "";
  return `${signalLabel(contract)}: at least ${unit}${contract.minimumResult} within ${
    contract.evaluationWindow === "24h" ? 24 : 72
  } hours`;
}

// ---------------------------------------------------------------------------
// This week, from what the founder entered

/**
 * One number of the week. `value` is null when nothing was entered: that is
 * "Not recorded", never 0. A 0 here is a zero the founder observed.
 */
export interface WeekFigure {
  value: number | null;
  /** Posts or updates of the week with no entry for this number. */
  missing: number;
}

export interface WeekFigures {
  /** What the founder recorded as posted or sent. A real count, so 0 is 0. */
  published: number;
  replies: WeekFigure;
  /** People who tried it: entered on an update's check-in only. */
  trials: WeekFigure;
  /** No record holds this, so it is always "Not recorded". */
  payingCustomers: WeekFigure;
  /** Signups entered on a post's result. Shown beside trials, never added to them. */
  signups: number | null;
  /** Revenue entered on a post's result: self-reported, never a customer count. */
  revenue: number | null;
}

const WEEK = 7 * 24 * HOUR;

/**
 * The newest entry that carries `field`. The numbers of one post are running
 * totals (the 72h read includes the 24h one), so only one read per post is
 * used and the two checks are never added up.
 */
function latestOutcomeValue(
  experiment: Experiment,
  field: "replies" | "signups" | "revenue"
): number | null {
  const order = (outcome: Outcome) =>
    outcome.checkpoint === "72h" ? 2 : outcome.checkpoint === "24h" ? 1 : 0;
  const read = [...experiment.outcomes]
    .sort(
      (a, b) => order(b) - order(a) || (a.recordedAt < b.recordedAt ? 1 : -1) // newest first
    )
    .find((outcome) => typeof outcome[field] === "number");
  return read ? (read[field] as number) : null;
}

function latestCheckInValue(round: Round, field: "replies" | "tried"): number | null {
  const order = (entry: RoundCheckIn) =>
    entry.checkpoint === "72h" ? 2 : entry.checkpoint === "24h" ? 1 : 0;
  const read = [...(round.checkIns ?? [])]
    .sort((a, b) => order(b) - order(a) || (a.recordedAt < b.recordedAt ? 1 : -1))
    .find((entry) => typeof entry[field] === "number");
  return read ? (read[field] as number) : null;
}

function figure(values: (number | null)[]): WeekFigure {
  const entered = values.filter((value): value is number => value !== null);
  return {
    value: entered.length ? entered.reduce((sum, value) => sum + value, 0) : null,
    missing: entered.length ? values.length - entered.length : 0,
  };
}

/**
 * The last seven days in the founder's own records. In scope: a post or an
 * update handed over in the window, or one with a result entered in it.
 * Copied and opened never count as published.
 */
export function deriveWeekFigures(
  workspace: Pick<WorkspaceState, "experiments" | "rounds" | "outreach">,
  now: Date
): WeekFigures {
  const since = now.getTime() - WEEK;
  const inWindow = (iso: string | undefined) => {
    const at = iso ? Date.parse(iso) : NaN;
    return Number.isFinite(at) && at >= since && at <= now.getTime();
  };

  const posted = workspace.experiments.filter((item) => inWindow(item.publishedAt));
  const posts = workspace.experiments.filter(
    (item) =>
      inWindow(item.publishedAt) ||
      item.outcomes.some((outcome) => inWindow(outcome.recordedAt))
  );
  const handedOver = (workspace.rounds ?? []).filter((round) =>
    inWindow(roundHandedOverAt(round))
  );
  const updates = (workspace.rounds ?? []).filter(
    (round) =>
      roundHandedOverAt(round) &&
      (inWindow(roundHandedOverAt(round)) ||
        (round.checkIns ?? []).some((entry) => inWindow(entry.recordedAt)))
  );
  // A contact marked "replied" is one reply the founder recorded.
  const contactReplies = (workspace.outreach ?? []).filter(
    (contact) => contact.status === "replied" && inWindow(contact.updatedAt)
  ).length;

  const replies = figure([
    ...posts.map((item) => latestOutcomeValue(item, "replies")),
    ...updates.map((round) => latestCheckInValue(round, "replies")),
  ]);
  const signups = figure(posts.map((item) => latestOutcomeValue(item, "signups"))).value;
  const revenue = figure(posts.map((item) => latestOutcomeValue(item, "revenue"))).value;

  return {
    published: posted.length + handedOver.length,
    replies:
      contactReplies > 0
        ? { value: (replies.value ?? 0) + contactReplies, missing: replies.missing }
        : replies,
    trials: figure(updates.map((round) => latestCheckInValue(round, "tried"))),
    payingCustomers: { value: null, missing: 0 },
    signups,
    revenue,
  };
}

/** A figure as the founder reads it: the number, or "Not recorded". */
export function figureText(figure: WeekFigure): string {
  return figure.value === null ? "Not recorded" : String(figure.value);
}

// ---------------------------------------------------------------------------
// Agent activity, from real records only

export interface AgentActivityEvent {
  at: string;
  text: string;
}

export interface AgentActivity {
  /** Newest first, at most three. Each is a record that exists. */
  events: AgentActivityEvent[];
  /** Work that waits for the founder's yes or a look, with where it opens. */
  waiting: { id?: ToolId; title: string; status: string }[];
  /** True only while a request of the agent's is really in flight. */
  working: boolean;
}

export interface AgentActivityInput {
  strategy: MarketingStrategy | null;
  result: GenerateResult | null;
  workspace: Pick<
    WorkspaceState,
    "weeklyTask" | "rounds" | "outreach" | "opportunityResearch"
  >;
  runs: AgentRun[];
  /** A model request of this page is in flight. */
  loading: boolean;
  /** The agent's server-side task is being started or is running. */
  agentBusy: boolean;
  /**
   * Each tool's one-line state, with its row title. An entry without an id is
   * the agent tools as a whole (not set up, or the project is not saved).
   */
  tools: { id?: ToolId; title: string; status: ToolStatus }[];
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/**
 * THE seam for Home's "Agent activity". One function, so another source of
 * agent records can replace it without touching the page.
 */
export function deriveAgentActivity(input: AgentActivityInput): AgentActivity {
  const { strategy, result, workspace, runs } = input;
  const events: AgentActivityEvent[] = [];
  const add = (at: string | undefined, text: string) => {
    if (at && Number.isFinite(Date.parse(at))) events.push({ at, text });
  };

  add(
    strategy?.meta?.generatedAt,
    `Ranked ${plural(strategy?.recommendations.length ?? 0, "channel")} for your product`
  );
  const written = (result?.content ?? []).filter((item) => item.meta?.generatedAt);
  add(
    written
      .map((item) => item.meta!.generatedAt)
      .sort()
      .at(-1),
    `Wrote drafts for ${plural(written.length, "channel")}`
  );
  const task = workspace.weeklyTask;
  if (task?.proposalSource === "model" && task.proposal)
    add(
      task.status === "proposed" ? task.updatedAt : (task.confirmedAt ?? task.createdAt),
      "Proposed one product task for your review"
    );
  for (const round of workspace.rounds ?? [])
    if (round.invitation?.source === "agent")
      add(round.updatedAt, "Drafted the wording for your update");
  const drafted = (workspace.outreach ?? []).filter(
    (contact) => contact.messageSource === "agent" && contact.message
  );
  if (drafted.length)
    add(
      drafted
        .map((contact) => contact.updatedAt)
        .sort()
        .at(-1),
      `Drafted ${plural(drafted.length, "contact message")} for you to send`
    );
  const research = workspace.opportunityResearch;
  if (research && !research.example)
    add(
      research.completedAt,
      `Read ${plural(research.sources.length, "source")} and prepared a trial invitation`
    );
  for (const run of runs) {
    if (run.status === "ready")
      add(run.updatedAt, "Finished a research task; it waits for your review");
    else if (run.status === "failed" || run.interrupted)
      add(run.updatedAt, "A research task stopped before it finished");
  }

  const working =
    input.loading ||
    input.agentBusy ||
    runs.some(
      (run) => (run.status === "queued" || run.status === "running") && !run.interrupted
    );

  return {
    events: events.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 3),
    // A tool that is itself working is said once, by `working`.
    waiting: input.tools
      .filter((tool) => tool.status.attention && tool.status.text !== "Working")
      .map((tool) => ({
        ...(tool.id ? { id: tool.id } : {}),
        title: tool.title,
        status: tool.status.text,
      })),
    working,
  };
}
