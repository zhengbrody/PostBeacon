import { HOUR } from "./checkpoints";
import { formatCountdown } from "./execution";
import type { NextMove } from "./nextMove";
import { roundHandedOverAt } from "./round";
import { signalLabel } from "./successContract";
import type {
  Experiment,
  Outcome,
  Round,
  RoundCheckIn,
  SuccessContract,
  WorkspaceState,
} from "./types";

/**
 * M30.1 what Home says, derived. Two projections over records that already
 * exist: the one task's headline and the week in the founder's own numbers
 * (what the agent did is `homeAgentSummary` in `lib/agentInbox.ts`). Nothing
 * here is stored, and nothing is counted that the founder did not enter.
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
  /** Replies entered on a post's result or an update's check-in. */
  replies: WeekFigure;
  /**
   * Contacts the founder marked as replied. Shown beside Replies and never
   * added to it: the same reply may also be in an update's check-in.
   */
  contactReplies: number;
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

type InWindow = (iso: string | undefined) => boolean;
const checkpointOrder = (checkpoint: string) =>
  checkpoint === "72h" ? 2 : checkpoint === "24h" ? 1 : 0;
const newestFirst = <T extends { checkpoint: string; recordedAt: string }>(entries: T[]) =>
  [...entries].sort(
    (a, b) =>
      checkpointOrder(b.checkpoint) - checkpointOrder(a.checkpoint) ||
      (a.recordedAt < b.recordedAt ? 1 : -1)
  );

/**
 * The newest entry of this week that carries `field`. The numbers of one post
 * are running totals (the 72h read includes the 24h one), so only one read per
 * post is used and the two checks are never added up. An entry made before
 * the window is not this week's number, and one the founder set aside as not
 * counted is not a number at all.
 */
function latestOutcomeValue(
  experiment: Experiment,
  field: "replies" | "signups" | "revenue",
  inWindow: InWindow
): number | null {
  const read = newestFirst(
    experiment.outcomes.filter(
      (outcome: Outcome) => inWindow(outcome.recordedAt) && !outcome.invalidatedReason
    )
  ).find((outcome) => typeof outcome[field] === "number");
  return read ? (read[field] as number) : null;
}

function latestCheckInValue(
  round: Round,
  field: "replies" | "tried",
  inWindow: InWindow
): number | null {
  const read = newestFirst(
    (round.checkIns ?? []).filter((entry: RoundCheckIn) => inWindow(entry.recordedAt))
  ).find((entry) => typeof entry[field] === "number");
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
 * update handed over in the window, or one with a result entered in it; a
 * number counts only when its entry was made in the window. Copied and opened
 * never count as published.
 */
export function deriveWeekFigures(
  workspace: Pick<WorkspaceState, "experiments" | "rounds" | "outreach">,
  now: Date
): WeekFigures {
  const since = now.getTime() - WEEK;
  const inWindow: InWindow = (iso) => {
    const at = iso ? Date.parse(iso) : NaN;
    return Number.isFinite(at) && at >= since && at <= now.getTime();
  };

  const posted = workspace.experiments.filter((item) => inWindow(item.publishedAt));
  const posts = workspace.experiments.filter(
    (item) =>
      inWindow(item.publishedAt) ||
      item.outcomes.some((outcome) => inWindow(outcome.recordedAt))
  );
  // An update posted long ago and sent this week was still sent this week.
  const handedOver = (workspace.rounds ?? []).filter(
    (round) => inWindow(round.handoff?.postedAt) || inWindow(round.handoff?.sentAt)
  );
  const updates = (workspace.rounds ?? []).filter(
    (round) =>
      roundHandedOverAt(round) &&
      (handedOver.includes(round) ||
        (round.checkIns ?? []).some((entry) => inWindow(entry.recordedAt)))
  );

  return {
    published: posted.length + handedOver.length,
    replies: figure([
      ...posts.map((item) => latestOutcomeValue(item, "replies", inWindow)),
      ...updates.map((round) => latestCheckInValue(round, "replies", inWindow)),
    ]),
    // Dated by when the founder recorded the reply, not by a later edit.
    contactReplies: (workspace.outreach ?? []).filter(
      (contact) => contact.status === "replied" && inWindow(contact.closedAt)
    ).length,
    trials: figure(updates.map((round) => latestCheckInValue(round, "tried", inWindow))),
    payingCustomers: { value: null, missing: 0 },
    signups: figure(posts.map((item) => latestOutcomeValue(item, "signups", inWindow)))
      .value,
    revenue: figure(posts.map((item) => latestOutcomeValue(item, "revenue", inWindow)))
      .value,
  };
}

/** A figure as the founder reads it: the number, or "Not recorded". */
export function figureText(figure: WeekFigure): string {
  return figure.value === null ? "Not recorded" : String(figure.value);
}
