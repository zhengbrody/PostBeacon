// The persisted-plan version and the rule for data newer than this build.

/**
 * Serialization version for persisted plans (the localStorage draft AND the
 * Supabase `projects.meta` jsonb both carry it).
 *   v1 — pre-M11: url/profile/strategy/result/posted only
 *   v2 — M11: + selected, launchDate
 *   v3 — M13: + facts
 *   v4 — M15: + workspace (experiments, task log, weekly budget)
 *   v5 — M16: + memory (product memory: tone, banned claims, angle verdicts)
 *   v6 — M18: + explicit event-email reminder preference
 *   v7 — M24.1: + checkpoint-owned Outcome verdicts; legacy final verdicts
 *                remain experiment-level and are labelled honestly
 *   v8 — M25.0: + server-authored analysis receipt and submitted-source list
 *   v9 — M25.1: + workspace/experiment Success Contract snapshots
 *   v10 — calibrated observations, immutable publish snapshots, planned queue
 *   v11 — bounded source-research output and confirmed product-trial provenance
 *   v12 — explicit product-led trial mode, fact references and reviewed-context snapshots
 *   v13 — M27.1 weekly task (one reviewed task + small history) in workspace
 *   v14 — M28.1 rounds (one update, one invitation) in workspace
 * Bump this and extend migrateDraft() when the persisted shape changes.
 *
 * A stored version HIGHER than this one is never downgraded: the draft or row
 * is passed through untouched, opened read-only and not saved by this build
 * (M30.0), so a tab left open across a deploy cannot rewrite newer data.
 */
export const DRAFT_SCHEMA_VERSION = 14;

/** True for a version this build cannot have written. */
export function isNewerSchema(version: unknown): version is number {
  return typeof version === "number" && version > DRAFT_SCHEMA_VERSION;
}

export const NEWER_SCHEMA_MESSAGE =
  "This project was saved by a newer version of PostBeacon. It is shown here read-only: reload the page to get the current version before you edit. Nothing changed in this tab is saved.";
