import { normalizeOutreach } from "./outreach";
import { normalizeRounds } from "./round";
import { normalizeWeeklyTask, normalizeWeeklyTaskHistory } from "./weeklyTask";
import type {
  Experiment,
  ExperimentVerdict,
  Outcome,
  OutcomeCheckpoint,
  WorkspaceState,
} from "./types";
import {
  isFinalContractCheckpoint,
  normalizeSuccessContract,
  OUTCOME_METRICS,
} from "./successContract";
import { asRecord, asRecordList, asString } from "./coerce";
import {
  normalizeOpportunityResearch,
  normalizeTrialSnapshot,
} from "./opportunityResearch";

const VERDICT_CALLS = ["supported", "promising", "weak", "no-signal"];

/** Missing/null/non-numeric observations remain unknown after hydration. */
export function normalizeOutcome(value: unknown): Outcome | undefined {
  const item = asRecord(value);
  const checkpoint = asString(item.checkpoint);
  if (!asString(item.id) || !["24h", "72h", "manual"].includes(checkpoint))
    return undefined;
  const invalidatedReason = [
    "post-removed",
    "tracking-broken",
    "wrong-audience",
    "external-event",
    "other",
  ].includes(asString(item.invalidatedReason))
    ? (item.invalidatedReason as Outcome["invalidatedReason"])
    : undefined;
  const unavailableMetrics = Array.isArray(item.unavailableMetrics)
    ? OUTCOME_METRICS.filter(
        (metric) =>
          item.unavailableMetrics instanceof Array &&
          item.unavailableMetrics.includes(metric)
      )
    : [];
  const observations = Object.fromEntries(
    OUTCOME_METRICS.flatMap((metric) =>
      typeof item[metric] === "number" &&
      Number.isFinite(item[metric]) &&
      item[metric] >= 0 &&
      !unavailableMetrics.includes(metric)
        ? [[metric, Math.min(item[metric], 1_000_000_000)]]
        : []
    )
  );
  const correction = asRecord(item.correction);
  const verdict = asRecord(item.verdict);
  const hasVerdict = VERDICT_CALLS.includes(asString(verdict.call));
  return {
    id: asString(item.id).slice(0, 80),
    checkpoint: checkpoint as OutcomeCheckpoint,
    recordedAt: asString(item.recordedAt).slice(0, 40),
    ...observations,
    ...(unavailableMetrics.length ? { unavailableMetrics } : {}),
    ...(invalidatedReason ? { invalidatedReason } : {}),
    qualitativeFeedback: asString(item.qualitativeFeedback).slice(0, 6000) || undefined,
    ...(asString(correction.previousRecordedAt)
      ? {
          correction: {
            replacedAt: asString(correction.replacedAt).slice(0, 40),
            previousRecordedAt: asString(correction.previousRecordedAt).slice(0, 40),
            ...(VERDICT_CALLS.includes(asString(correction.previousCall))
              ? { previousCall: correction.previousCall as ExperimentVerdict["call"] }
              : {}),
            count:
              typeof correction.count === "number" && correction.count >= 1
                ? Math.min(Math.floor(correction.count), 99)
                : 1,
          },
        }
      : {}),
    ...(hasVerdict
      ? {
          verdict: {
            call: verdict.call as ExperimentVerdict["call"],
            reason: asString(verdict.reason).slice(0, 2000),
            advice: asString(verdict.advice).slice(0, 2000),
            decidedAt: asString(verdict.decidedAt).slice(0, 40),
            ...([
              "target-reached",
              "improved",
              "early",
              "target-missed",
              "insufficient",
              "invalidated",
            ].includes(asString(verdict.assessment))
              ? { assessment: verdict.assessment as ExperimentVerdict["assessment"] }
              : {}),
          },
        }
      : {}),
  };
}
import { normalizePlannedExperiments, normalizePublishSnapshot } from "./experimentQueue";

/** A verdict belongs to the checkpoint that produced it. Experiment.verdict
 * remains a materialized latest/final summary for backwards compatibility. */
export function outcomeVerdict(
  experiment: Experiment,
  checkpoint?: OutcomeCheckpoint
): { outcome: Outcome; verdict: ExperimentVerdict } | undefined {
  const outcome = [...experiment.outcomes]
    .reverse()
    .find(
      (outcome): outcome is Outcome & { verdict: ExperimentVerdict } =>
        Boolean(outcome.verdict) &&
        (checkpoint === undefined || outcome.checkpoint === checkpoint)
    );
  return outcome ? { outcome, verdict: outcome.verdict } : undefined;
}

/** The current read used by the workbench. New data is sourced from Outcome;
 * the experiment-level fallback keeps historical projects usable. */
export function effectiveExperimentVerdict(
  experiment: Experiment
): ExperimentVerdict | undefined {
  return outcomeVerdict(experiment)?.verdict ?? experiment.verdict;
}

/** True when only the old experiment-level final read survived. */
export function hasHistoricalFinalVerdict(experiment: Experiment): boolean {
  return (
    Boolean(experiment.verdict) && !experiment.outcomes.some((outcome) => outcome.verdict)
  );
}

/** A completed loop needs a scheduled checkpoint. Old projects may only have
 * one final experiment-level verdict; it still counts, but is never attached
 * to a specific historical checkpoint in the Timeline. */
export function completedScheduledVerdict(
  experiment: Experiment
): ExperimentVerdict | undefined {
  if (
    experiment.outcomes.some(
      (item) => item.invalidatedReason || item.verdict?.assessment === "invalidated"
    )
  )
    return undefined;
  const scheduled = [...experiment.outcomes]
    .reverse()
    .find(
      (outcome): outcome is Outcome & { verdict: ExperimentVerdict } =>
        outcome.checkpoint !== "manual" &&
        Boolean(outcome.verdict) &&
        outcome.verdict?.assessment !== "insufficient" &&
        outcome.verdict?.assessment !== "invalidated" &&
        !outcome.invalidatedReason
    );
  if (scheduled) return scheduled.verdict;
  const hasScheduled = experiment.outcomes.some(
    (outcome) => outcome.checkpoint === "24h" || outcome.checkpoint === "72h"
  );
  return hasScheduled && !experiment.outcomes.some((item) => item.verdict)
    ? experiment.verdict
    : undefined;
}

/**
 * A COMPLETED experiment (the weekly count, "experiments completed"): the read
 * at the check that decides, which is the goal's own window (72h unless the
 * goal is judged at 24h). A 24h first signal is a result, not a completed
 * loop. Old projects with one experiment-level verdict count as before.
 */
export function completedLoopVerdict(
  experiment: Experiment
): ExperimentVerdict | undefined {
  const verdict = completedScheduledVerdict(experiment);
  if (!verdict) return undefined;
  if (!experiment.outcomes.some((item) => item.verdict)) return verdict;
  const window = experiment.successContract?.evaluationWindow ?? "72h";
  return experiment.outcomes.findLast(
    (outcome) =>
      isFinalContractCheckpoint(outcome.checkpoint, window) &&
      outcome.verdict !== undefined &&
      outcome.verdict.assessment !== "insufficient"
  )?.verdict;
}

/** Explicit v7 compatibility migration. It never fabricates checkpoint
 * history: an old experiment-level verdict stays at experiment level and is
 * rendered as a historical final verdict. If checkpoint verdicts already
 * exist, the latest one repairs the materialized summary deterministically. */
export function migrateWorkspaceHistory(workspace: WorkspaceState): WorkspaceState {
  const successContract = normalizeSuccessContract(workspace.successContract);
  return {
    ...workspace,
    opportunityResearch: normalizeOpportunityResearch(workspace.opportunityResearch),
    // Only touch these keys when present, so older saves keep their exact shape.
    ...(workspace.weeklyTask !== undefined
      ? { weeklyTask: normalizeWeeklyTask(workspace.weeklyTask) }
      : {}),
    ...(workspace.weeklyTaskHistory !== undefined
      ? { weeklyTaskHistory: normalizeWeeklyTaskHistory(workspace.weeklyTaskHistory) }
      : {}),
    ...(workspace.outreach !== undefined
      ? { outreach: normalizeOutreach(workspace.outreach) }
      : {}),
    ...(workspace.rounds !== undefined
      ? { rounds: normalizeRounds(workspace.rounds) }
      : {}),
    ...(workspace.plannedExperiments
      ? { plannedExperiments: normalizePlannedExperiments(workspace.plannedExperiments) }
      : {}),
    ...(successContract ? { successContract } : { successContract: undefined }),
    experiments: workspace.experiments.map((experiment) => {
      const experimentContract = normalizeSuccessContract(experiment.successContract);
      const normalized = {
        ...experiment,
        opportunity: normalizeTrialSnapshot(experiment.opportunity),
        outcomes: asRecordList(experiment.outcomes).flatMap((item) => {
          const outcome = normalizeOutcome(item);
          return outcome ? [outcome] : [];
        }),
        ...(experiment.snapshot
          ? { snapshot: normalizePublishSnapshot(experiment.snapshot) }
          : {}),
        ...(experimentContract
          ? { successContract: experimentContract }
          : { successContract: undefined }),
      };
      const latest = outcomeVerdict(normalized)?.verdict;
      return latest && experiment.verdict !== latest
        ? { ...normalized, verdict: latest }
        : normalized;
    }),
  };
}
