// An observed zero with unknown reach and a number that was never measured
// are both "not enough to judge", and must never be given the same words.
import { describe, expect, it } from "vitest";
import { experimentLifecycle } from "@/lib/execution";
import { memorySentence, verdictLabel, zeroWithUnknownReach } from "@/lib/resultLabels";
import { timelineEvents, verdictFor } from "@/lib/today";
import type { Experiment, Outcome, SuccessContract } from "@/lib/types";

const at = (hours: number) =>
  new Date(Date.parse("2027-01-04T09:00:00.000Z") + hours * 3_600_000);
const contract: SuccessContract = {
  primaryGoal: "Five people try the demo",
  primarySignal: "custom",
  customSignalLabel: "People who tried the demo",
  minimumResult: 5,
  evaluationWindow: "72h",
};
function posted(values: Partial<Outcome>): Experiment {
  const outcome: Outcome = {
    id: "o72",
    checkpoint: "72h",
    recordedAt: at(73).toISOString(),
    ...values,
  };
  return {
    id: "e1",
    platformId: "twitter",
    platformName: "X / Twitter",
    community: "",
    angle: "Run one scenario",
    variant: "hook",
    hypothesis: "h",
    publishedAt: at(0).toISOString(),
    status: "analyzed",
    postIdx: 0,
    successContract: contract,
    outcomes: [
      {
        ...outcome,
        verdict: verdictFor(outcome, {
          platformName: "X / Twitter",
          angle: "Run one scenario",
          successContract: contract,
        }),
      },
    ],
  };
}
const said = (experiment: Experiment) => {
  const verdict = experiment.outcomes[0].verdict!;
  return {
    verdict,
    label: verdictLabel(verdict),
    headline: experimentLifecycle(experiment, at(74)).headline,
    memory: memorySentence({ verdict, deciding: true, window: "72h", comparable: true }),
    history: timelineEvents({ experiments: [experiment], taskLog: [] })
      .map((event) => event.text)
      .find((text) => text.startsWith("Recorded 72h results"))!,
  };
};

describe("an observed zero on the main number, reach unknown", () => {
  const zero = said(posted({ custom: 0, replies: 0 }));

  it("is said the same way in the heading, the history line and the body", () => {
    expect(zero.verdict.assessment).toBe("insufficient");
    expect(zeroWithUnknownReach(zero.verdict)).toBe(true);
    expect(zero.verdict.reason).toMatch(/^Zero people who tried the demo at 72h/);
    expect(zero.label).toBe("zero recorded, reach unknown");
    expect(zero.headline).toBe("72h recorded: zero, and reach is unknown");
    expect(zero.history).toBe(
      "Recorded 72h results for X / Twitter: zero recorded, reach unknown"
    );
    expect(zero.memory).toBe(
      "Not counted for or against this angle: zero was recorded, and nothing shows that anyone saw the post."
    );
  });

  it("is never called not measured", () => {
    for (const text of [zero.label, zero.headline, zero.history, zero.memory])
      expect(text).not.toContain("not measured");
  });
});

describe("a main number that was left empty", () => {
  it.each([
    ["only another number was entered", { replies: 0 }],
    ["only a note was saved", { qualitativeFeedback: "Looked busy." }],
  ])("keeps the not-measured words when %s", (_name, values) => {
    const empty = said(posted(values));
    expect(empty.verdict.assessment).toBe("insufficient");
    expect(zeroWithUnknownReach(empty.verdict)).toBe(false);
    expect(empty.label).toBe("the main number was not measured");
    expect(empty.headline).toBe("72h recorded, but the main number was not measured");
    expect(empty.memory).toContain("the main number was not measured");
  });

  it("a goal whose own label starts with the word Zero is not mistaken for a zero", () => {
    const experiment = posted({ replies: 0 });
    const odd = { ...contract, customSignalLabel: "Zero churn accounts" };
    const verdict = verdictFor(experiment.outcomes[0], {
      platformName: "X / Twitter",
      angle: "a",
      successContract: odd,
    });
    expect(verdict.reason).toMatch(/^Zero churn accounts was not measured/);
    expect(zeroWithUnknownReach(verdict)).toBe(false);
  });
});
