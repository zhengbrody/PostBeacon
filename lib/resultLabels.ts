import type { AngleRecord, ExperimentVerdict, OutcomeCheckpoint } from "./types";

/**
 * Plain words for a recorded result. The stored values (`assessment`, `call`,
 * `evidenceState`) are for code; a founder reads one of these sentences.
 */

/** What each check is, said the same way everywhere. */
export function checkpointLabel(
  checkpoint: OutcomeCheckpoint,
  window: "24h" | "72h" = "72h"
): string {
  return checkpoint === "24h"
    ? window === "24h"
      ? "24h result"
      : "24h first signal"
    : checkpoint === "72h"
      ? "72h result"
      : "Note before the check";
}

const ASSESSMENT_LABEL: Record<NonNullable<ExperimentVerdict["assessment"]>, string> = {
  "target-reached": "target reached",
  improved: "better than your baseline, target not reached",
  early: "not at the target yet",
  insufficient: "the main number was not measured",
  invalidated: "marked as not usable",
  "target-missed": "target not reached",
};

const CALL_LABEL: Record<ExperimentVerdict["call"], string> = {
  supported: "it converted",
  promising: "people engaged, no conversion yet",
  weak: "seen, little response",
  "no-signal": "too little to judge",
};

export function callLabel(call: ExperimentVerdict["call"]): string {
  return CALL_LABEL[call];
}

export function verdictLabel(verdict: ExperimentVerdict): string {
  return verdict.assessment
    ? ASSESSMENT_LABEL[verdict.assessment]
    : CALL_LABEL[verdict.call];
}

/**
 * Whether this result counts toward what PostBeacon remembers about the
 * angle, with the one reason that applies.
 */
export function memorySentence(input: {
  evidenceState?: AngleRecord["evidenceState"];
  verdict?: ExperimentVerdict;
  /** The result came from the check that decides. */
  deciding: boolean;
  window: "24h" | "72h";
  /** The post's text was kept at publish, so it can be compared. */
  comparable: boolean;
}): string {
  if (input.evidenceState === "repeated evidence")
    return "Counted: this angle has now reached its target more than once.";
  if (input.evidenceState === "conflicting evidence")
    return "Counted, with a warning: the results for this angle disagree.";
  if (input.evidenceState)
    return "Counted as one result for this angle. One result is not proof.";
  if (input.verdict?.assessment === "invalidated")
    return "Not counted for or against this angle: you marked the test as not usable.";
  if (input.verdict?.assessment === "insufficient")
    return "Not counted for or against this angle: the main number was not measured.";
  if (!input.deciding)
    return `Not counted for or against this angle yet. That happens at the ${input.window} check.`;
  if (!input.comparable)
    return "Not counted for or against this angle: this post was recorded before PostBeacon kept the text it needs to compare.";
  return "Not counted for or against this angle.";
}
