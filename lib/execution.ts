import { checkpointDueMs } from "./checkpoints";
import { zeroWithUnknownReach } from "./resultLabels";
import { signalLabel } from "./successContract";
import type { Experiment, OutcomeCheckpoint, WorkspaceState } from "./types";
import {
  completedScheduledVerdict,
  effectiveExperimentVerdict,
  hasHistoricalFinalVerdict,
} from "./experimentHistory";

export type ExecutionStepId = "prepare" | "publish" | "measure" | "learn";

export interface ExecutionStep {
  id: ExecutionStepId;
  label: string;
  done: boolean;
  active: boolean;
}

export interface ExperimentLifecycle {
  steps: ExecutionStep[];
  headline: string;
  detail: string;
  nextCheckpoint?: Extract<OutcomeCheckpoint, "24h" | "72h">;
  dueAt?: string;
  due: boolean;
  complete: boolean;
  countdown?: string;
}

/**
 * The four steps in the founder's words. The third is done with any recorded
 * check (the 24h one is a first signal); the fourth with the deciding one.
 */
const STEP_LABELS: Record<ExecutionStepId, string> = {
  prepare: "Draft",
  publish: "Post",
  measure: "First signal",
  learn: "Decision",
};

export const stepsFor = (
  active: ExecutionStepId,
  done: { published?: boolean; measure?: boolean; learn?: boolean } = {}
): ExecutionStep[] =>
  (["prepare", "publish", "measure", "learn"] as const).map((id) => ({
    id,
    label: STEP_LABELS[id],
    done:
      id === "prepare" ||
      (id === "publish" && done.published !== false) ||
      (id === "measure" && Boolean(done.measure)) ||
      (id === "learn" && Boolean(done.learn)),
    active: id === active,
  }));

/**
 * The one sentence that sets the two checks apart. Each surface that shows or
 * awaits a result prints it once. A goal judged at 24h says so instead.
 */
export function checkpointExplainer(window: "24h" | "72h" = "72h"): string {
  return window === "24h"
    ? "Your goal is judged at the 24h check; the 72h check shows whether the result held."
    : "The 24h check is a first signal; the 72h check is the one that decides what to do next.";
}

export function formatCountdown(ms: number): string {
  if (ms <= 0) return "due now";
  const totalMinutes = Math.max(1, Math.ceil(ms / 60_000));
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return hours === 0 ? `${days}d` : `${days}d ${hours}h`;
  if (hours > 0) return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

/** Pure projection of one manually published experiment into visible workbench state. */
export function experimentLifecycle(exp: Experiment, now: Date): ExperimentLifecycle {
  const has24 = exp.outcomes.some((outcome) => outcome.checkpoint === "24h");
  const has72 = exp.outcomes.some((outcome) => outcome.checkpoint === "72h");
  const hasEarly = exp.outcomes.some((outcome) => outcome.checkpoint === "manual");
  const measured = has24 || has72;
  const verdict = effectiveExperimentVerdict(exp);
  const verdictDetail = verdict
    ? hasHistoricalFinalVerdict(exp)
      ? `${verdict.reason} This result was saved before PostBeacon recorded which check it came from.`
      : verdict.reason
    : undefined;
  const window = exp.successContract?.evaluationWindow ?? "72h";
  // Learn is the deciding read: the goal's own check, or the 72h one. A 24h
  // first signal measures; it does not finish the loop.
  const learned =
    Boolean(completedScheduledVerdict(exp)) && (has72 || (window === "24h" && has24));

  if (exp.status === "stopped") {
    return {
      steps: stepsFor("learn", { measure: measured, learn: learned }),
      headline:
        verdict?.assessment === "invalidated"
          ? "This post is not counted"
          : "This post was stopped",
      detail: verdictDetail ?? "You stopped this post.",
      due: false,
      complete: true,
    };
  }

  if (has72) {
    return {
      steps: stepsFor("learn", { measure: true, learn: learned }),
      headline: zeroWithUnknownReach(verdict)
        ? "72h recorded: zero, and reach is unknown"
        : verdict?.assessment === "insufficient"
          ? "72h recorded, but the main number was not measured"
          : "The deciding result is in",
      detail: verdictDetail ?? "The final 72h result is recorded.",
      due: false,
      complete: true,
    };
  }

  const checkpoint: "24h" | "72h" = has24 ? "72h" : "24h";
  const dueAtMs = checkpointDueMs(exp.publishedAt, checkpoint);
  const remaining = dueAtMs - now.getTime();
  const due = remaining <= 0;

  return {
    steps: stepsFor(due ? "measure" : learned ? "learn" : "measure", {
      measure: measured,
      learn: learned,
    }),
    headline: due
      ? `${checkpoint} result check is ready`
      : hasEarly && !has24
        ? `Note saved · ${checkpoint} check in ${formatCountdown(remaining)}`
        : has24
          ? `24h result recorded · ${checkpoint} check in ${formatCountdown(remaining)}`
          : `${checkpoint} result check in ${formatCountdown(remaining)}`,
    // What was seen. What to do next is the next move's sentence
    // (lib/nextMove.ts), and what the two checks mean is said once per screen
    // by the surface (`checkpointExplainer`), never repeated here.
    detail: due
      ? "Record what happened. Missing metrics can stay blank."
      : hasEarly && !has24
        ? "Your note is saved; it is not a result."
        : has24
          ? (verdict?.reason ?? "The 24h result is saved.")
          : "The post is live and no check is open yet.",
    nextCheckpoint: checkpoint,
    dueAt: new Date(dueAtMs).toISOString(),
    due,
    complete: false,
    countdown: formatCountdown(remaining),
  };
}

/** Latest experiment that still has a useful next event; otherwise the latest experiment. */
export function latestRelevantExperiment(
  workspace: WorkspaceState
): Experiment | undefined {
  const ordered = [...workspace.experiments].sort((a, b) =>
    a.publishedAt < b.publishedAt ? 1 : -1
  );
  return (
    ordered.find(
      (experiment) =>
        experiment.status !== "stopped" &&
        !experiment.outcomes.some((outcome) => outcome.checkpoint === "72h")
    ) ?? ordered[0]
  );
}

/** Known, operator-controlled destinations only. The app still never posts. */
const PUBLISH_DESTINATIONS: Record<string, string> = {
  reddit: "https://www.reddit.com/submit",
  twitter: "https://x.com/compose/post",
  linkedin: "https://www.linkedin.com/feed/",
  github: "https://github.com/new",
  hackernews: "https://news.ycombinator.com/submit",
  producthunt: "https://www.producthunt.com/posts/new",
  indiehackers: "https://www.indiehackers.com/post",
  devto: "https://dev.to/new",
  medium: "https://medium.com/new-story",
};

export function publishDestination(platformId: string): string | undefined {
  return PUBLISH_DESTINATIONS[platformId];
}

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

/** "today at 14:05", "tomorrow at 14:05", "on Thu 7 Jan at 14:05" — local time. */
export function checkWhen(dueAt: string, now: Date): string {
  const due = new Date(dueAt);
  const time = due.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  if (sameDay(due, now)) return `today at ${time}`;
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  if (sameDay(due, tomorrow)) return `tomorrow at ${time}`;
  const day = due.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  return `on ${day} at ${time}`;
}

const brief = (value: string, max: number) => {
  const text = value.replace(/\s+/g, " ").trim();
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
};

/**
 * What to look for once a post is live: the audience and the goal's signal the
 * founder set when it was published. Fixed wording, no model, no forecast.
 */
export function watchFor(experiment: Experiment): string[] {
  const audience = experiment.snapshot?.audience?.trim();
  const contract = experiment.successContract ?? experiment.snapshot?.successContract;
  return [
    audience
      ? `Replies from ${brief(audience, 80)}`
      : "Replies from the people you wrote it for",
    contract
      ? `${signalLabel(contract)}: the number your goal is read by`
      : "Anything you can count: replies, clicks, signups",
    "Questions about how it works",
  ];
}
