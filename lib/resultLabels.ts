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

/**
 * The words that mark one kind of "not enough to judge": a zero the founder
 * saw, with no reach recorded beside it. The verdict's reason is built with
 * them (lib/today.ts), so a stored verdict can be told apart from a number
 * that was never measured without a new stored value.
 */
export const ZERO_UNSEEN_MARK = "nothing recorded shows that anyone saw the post";

/** An observed zero with unknown reach: not the same as "not measured". */
export function zeroWithUnknownReach(verdict: ExperimentVerdict | undefined): boolean {
  return (
    verdict?.assessment === "insufficient" && verdict.reason.includes(ZERO_UNSEEN_MARK)
  );
}

export function verdictLabel(verdict: ExperimentVerdict): string {
  if (zeroWithUnknownReach(verdict)) return "zero recorded, reach unknown";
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
  if (zeroWithUnknownReach(input.verdict))
    return "Not counted for or against this angle: zero was recorded, and nothing shows that anyone saw the post.";
  if (input.verdict?.assessment === "insufficient")
    return "Not counted for or against this angle: the main number was not measured.";
  if (!input.deciding)
    return `Not counted for or against this angle yet. That happens at the ${input.window} check.`;
  if (!input.comparable)
    return "Not counted for or against this angle: this post was recorded before PostBeacon kept the text it needs to compare.";
  return "Not counted for or against this angle.";
}
