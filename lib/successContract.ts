import { asRecord, asString } from "./coerce";
import type { Outcome, OutcomeMetric, SuccessContract, SuccessWindow } from "./types";

export const OUTCOME_METRICS: OutcomeMetric[] = [
  "impressions",
  "replies",
  "clicks",
  "signups",
  "revenue",
  "stars",
  "issues",
  "repoVisits",
  "upvotes",
  "comments",
  "qualifiedReplies",
  "visits",
  "custom",
];

export const SIGNAL_LABELS: Record<OutcomeMetric, string> = {
  impressions: "Qualified impressions",
  replies: "Qualified replies / conversations",
  clicks: "Qualified visits / clicks",
  signups: "Signups / installs",
  revenue: "Revenue ($)",
  stars: "GitHub stars",
  issues: "GitHub issues",
  repoVisits: "Repository visits",
  upvotes: "Upvotes",
  comments: "Comments",
  qualifiedReplies: "Qualified replies",
  visits: "Product visits",
  custom: "Custom signal",
};

const WINDOWS = new Set<SuccessWindow>(["24h", "72h"]);
const METRICS = new Set<OutcomeMetric>(OUTCOME_METRICS);

function boundedNumber(value: unknown): number | undefined {
  if (
    (typeof value !== "number" && typeof value !== "string") ||
    (typeof value === "string" && !value.trim())
  )
    return undefined;
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number) || number < 0) return undefined;
  return Math.min(number, 1_000_000_000);
}

const payingGoal = (goal: string): boolean => /paying|revenue/i.test(goal);

/**
 * Why a paying-customers goal is read by something other than revenue. Shown
 * beside the goal while the contract counts an earlier signal; a contract
 * that counts revenue (every one stored before M30.0) gets no note.
 */
export function payingGoalNote(contract: SuccessContract): string | null {
  if (!payingGoal(contract.primaryGoal) || contract.primarySignal === "revenue")
    return null;
  return "Paying customers usually come after the first conversations, not within 72 hours of one post. This first read counts an earlier signal; switch the primary signal to Revenue when people can pay inside the window.";
}

/** Stage-aware defaults only seed the form. They are visible and editable;
 * they never become a verdict until the founder confirms the contract. */
export function defaultSuccessContract(primaryGoal: string): SuccessContract {
  const goal = primaryGoal.trim() || "User feedback / conversations";
  const normalized = goal.toLowerCase();
  // A first post rarely produces a payment inside 72 hours, so "revenue ≥ $1"
  // would read almost every honest first experiment as a miss. The goal stays
  // paying customers; the first read counts the conversation that comes
  // before a payment. The founder can switch the signal to revenue.
  if (payingGoal(goal)) {
    return {
      primaryGoal: goal,
      primarySignal: "replies",
      minimumResult: 1,
      evaluationWindow: "72h",
    };
  }
  if (
    normalized.includes("waitlist") ||
    normalized.includes("signup") ||
    normalized.includes("install")
  ) {
    return {
      primaryGoal: goal,
      primarySignal: "signups",
      minimumResult: 1,
      evaluationWindow: "72h",
    };
  }
  if (
    normalized.includes("traffic") ||
    normalized.includes("awareness") ||
    normalized.includes("visit")
  ) {
    return {
      primaryGoal: goal,
      primarySignal: "clicks",
      minimumResult: 10,
      evaluationWindow: "72h",
    };
  }
  return {
    primaryGoal: goal,
    primarySignal: "replies",
    minimumResult: 2,
    evaluationWindow: "72h",
  };
}

/** Persisted projects and API bodies are untrusted JSON. Reject malformed
 * contracts instead of allowing NaN/negative targets to drive decisions. */
export function normalizeSuccessContract(value: unknown): SuccessContract | null {
  const root = asRecord(value);
  const primaryGoal = asString(root.primaryGoal).trim().slice(0, 500);
  const primarySignal = asString(root.primarySignal) as OutcomeMetric;
  const evaluationWindow = asString(root.evaluationWindow) as SuccessWindow;
  const minimumResult = boundedNumber(root.minimumResult);
  const baseline = boundedNumber(root.baseline);
  const customSignalLabel = asString(root.customSignalLabel).trim().slice(0, 80);
  if (
    !primaryGoal ||
    !METRICS.has(primarySignal) ||
    !WINDOWS.has(evaluationWindow) ||
    minimumResult === undefined ||
    minimumResult <= 0 ||
    (primarySignal === "custom" && !customSignalLabel)
  ) {
    return null;
  }
  return {
    primaryGoal,
    primarySignal,
    minimumResult,
    evaluationWindow,
    ...(baseline === undefined ? {} : { baseline }),
    ...(primarySignal === "custom" ? { customSignalLabel } : {}),
  };
}

export function successContractSummary(contract: SuccessContract): string {
  const unit = contract.primarySignal === "revenue" ? "$" : "";
  return `${signalLabel(contract)} ≥ ${unit}${contract.minimumResult} by ${contract.evaluationWindow}`;
}

export function signalLabel(contract: SuccessContract): string {
  return contract.primarySignal === "custom"
    ? contract.customSignalLabel || "Custom signal"
    : SIGNAL_LABELS[contract.primarySignal];
}

export function channelMetrics(
  platformId: string,
  primary?: OutcomeMetric
): OutcomeMetric[] {
  const metrics: OutcomeMetric[] =
    platformId === "github"
      ? ["stars", "issues", "repoVisits"]
      : platformId === "reddit"
        ? ["upvotes", "comments", "qualifiedReplies"]
        : platformId === "producthunt"
          ? ["visits", "upvotes", "signups"]
          : ["impressions", "replies", "clicks"];
  return Array.from(
    new Set([
      ...(primary ? [primary] : []),
      ...metrics,
      "signups",
      "revenue",
    ] as OutcomeMetric[])
  );
}

export function outcomeSignal(outcome: Outcome, signal: OutcomeMetric): number | undefined {
  if (outcome.unavailableMetrics?.includes(signal)) return undefined;
  const value = outcome[signal];
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : undefined;
}

/**
 * Whether anything recorded shows that people saw or acted on the post, apart
 * from the judged signal. A zero with no such sign is not evidence about the
 * angle: nobody is known to have seen it. Revenue says nothing about reach.
 */
export function hasObservedReach(outcome: Outcome, judged: OutcomeMetric): boolean {
  return OUTCOME_METRICS.some(
    (metric) =>
      metric !== judged && metric !== "revenue" && (outcomeSignal(outcome, metric) ?? 0) > 0
  );
}

/**
 * A verdict's reason as a model may read it. A reason that states money (a
 * revenue target or a recorded amount) is replaced whole: self-reported money
 * is the founder's business record and stays out of every prompt.
 */
export function reasonForModel(reason: string): string {
  return /\$\s?\d|\brevenue\b/i.test(reason)
    ? "The judged signal is money; the amounts are withheld."
    : reason;
}

export function isFinalContractCheckpoint(
  checkpoint: Outcome["checkpoint"],
  window: SuccessWindow
): boolean {
  if (checkpoint === "manual") return false;
  return window === "24h" || checkpoint === "72h";
}
