import type { AnalysisReceipt, Experiment, Fact, WorkspaceState } from "./types";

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

/** A project analysed from one site is about to be analysed from another. */
export interface ProductChange {
  from: string; // hostname the open project was analysed from
  to: string; // hostname about to be analysed
  fromUrl: string; // the project's own URL, to put back when the founder keeps it
}

/** Hostname without scheme or `www.`; empty when the text is not a web address. */
export function productHost(url: string): string {
  const text = url.trim();
  if (!text) return "";
  try {
    const parsed = new URL(
      /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`
    );
    return parsed.hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Whether analysing `nextUrl` would turn the open project into another product.
 * The project's own site is read from what its analysis recorded (the receipt,
 * else a fact's source), never from the URL field, which is what the founder
 * just typed over. Null when the site is the same, or when the project has no
 * analysis on record to compare with.
 */
export function productChange(
  analysed: { receipt: AnalysisReceipt | null; facts: Fact[] },
  nextUrl: string
): ProductChange | null {
  const to = productHost(nextUrl);
  const primary =
    analysed.receipt?.sources.find((source) => source.kind === "primary") ??
    analysed.receipt?.sources[0];
  const urls = primary
    ? [primary.requestedUrl, primary.canonicalUrl ?? ""]
    : analysed.facts
        .flatMap((fact) => (fact.sourceUrl ? [fact.sourceUrl] : []))
        .slice(0, 1);
  const known = urls.map(productHost).filter(Boolean);
  if (!to || !known.length || known.includes(to)) return null;
  return { from: known[0], to, fromUrl: urls.find((url) => productHost(url)) ?? "" };
}

/** The confirmation a founder reads before the active plan is replaced. */
export function historyGuardCopy(
  action: HistoryGuardAction,
  risk: HistoryAtRisk | null,
  change?: ProductChange | null
) {
  if (change) {
    const archived = risk
      ? ` Its ${plural(risk.experiments, "published experiment")} ${risk.experiments === 1 ? "moves" : "move"} to the archive.`
      : "";
    return {
      title: `Analyze ${change.to} inside this project?`,
      body: `This project was analysed from ${change.from}. Analysing ${change.to} here replaces its facts, strategy and drafts with the other product's.${archived} Invitations, contacts and a confirmed weekly task stay, although they were written for ${change.from}.`,
      keep: "Keep this project",
      proceed: `Replace with ${change.to}`,
    };
  }
  if (!risk) throw new Error("historyGuardCopy needs something at risk");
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
