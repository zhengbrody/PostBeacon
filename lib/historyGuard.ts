import type { Experiment, WorkspaceState } from "./types";

/** Archived experiments kept per project; the oldest drop first. */
export const ARCHIVED_EXPERIMENT_LIMIT = 50;

export interface HistoryAtRisk {
  experiments: number;
  results: number; // recorded check-ins across those experiments
}

/**
 * What a re-analysis or a rebuilt strategy would take off the active plan.
 * Null when nothing was published, so the action needs no confirmation.
 */
export function historyAtRisk(workspace: WorkspaceState): HistoryAtRisk | null {
  const experiments = workspace.experiments.length;
  if (!experiments) return null;
  return {
    experiments,
    results: workspace.experiments.reduce((sum, e) => sum + e.outcomes.length, 0),
  };
}

/** Published experiments leave the active plan but never the project. */
export function archiveExperiments(workspace: WorkspaceState): Experiment[] | undefined {
  const archived = [
    ...(workspace.archivedExperiments ?? []),
    ...workspace.experiments,
  ].slice(-ARCHIVED_EXPERIMENT_LIMIT);
  return archived.length ? archived : undefined;
}

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

export type HistoryGuardAction = "strategy" | "analysis";

/** The confirmation a founder reads before the active plan is replaced. */
export function historyGuardCopy(action: HistoryGuardAction, risk: HistoryAtRisk) {
  const what =
    risk.results > 0
      ? `${plural(risk.experiments, "published experiment")} and ${plural(risk.results, "recorded result")}`
      : plural(risk.experiments, "published experiment");
  return {
    title:
      action === "strategy"
        ? "Rebuild the strategy and start a new plan?"
        : "Analyze again and start a new plan?",
    body: `This plan has ${what}. A new plan starts empty: drafts, the planned queue and what the last tests taught are cleared. The published experiments move to an archive in this project that you can read and export, but they no longer guide the next step.`,
    keep: "Keep my history",
    proceed: action === "strategy" ? "Archive and rebuild" : "Archive and analyze again",
  };
}
