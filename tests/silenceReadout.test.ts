// M30.4 — a result with no response: what it cannot rule out, one small
// adjustment, and never a verdict on the product.
import { describe, expect, it } from "vitest";
import { afterResult } from "@/lib/nextMove";
import {
  LOW_REACH_VIEWS,
  SILENCE_CAUSE_LABEL,
  silenceReadout,
  type SilenceReadout,
} from "@/lib/silenceReadout";
import { outcomeSignal } from "@/lib/successContract";
import { verdictFor } from "@/lib/today";
import type {
  Experiment,
  Outcome,
  Round,
  RoundCheckIn,
  SuccessContract,
} from "@/lib/types";

const T0 = Date.parse("2027-01-04T09:00:00.000Z");
const at = (hours: number) => new Date(T0 + hours * 3_600_000).toISOString();
const contract: SuccessContract = {
  primaryGoal: "Five people try it",
  primarySignal: "signups",
  minimumResult: 5,
  evaluationWindow: "72h",
};
const outcome = (checkpoint: Outcome["checkpoint"], values: Partial<Outcome>): Outcome => ({
  id: `o-${checkpoint}`,
  checkpoint,
  recordedAt: at(checkpoint === "24h" ? 25 : 73),
  ...values,
});
const post = (outcomes: Outcome[], withContract = true): Experiment => ({
  id: "e1",
  platformId: "twitter",
  platformName: "X / Twitter",
  community: "",
  angle: "Run one scenario",
  variant: "hook",
  hypothesis: "h",
  publishedAt: at(0),
  status: "analyzed",
  postIdx: 0,
  outcomes: outcomes.map((item) => ({
    ...item,
    verdict: verdictFor(item, {
      platformName: "X / Twitter",
      angle: "Run one scenario",
      ...(withContract ? { successContract: contract } : {}),
    }),
  })),
  ...(withContract ? { successContract: contract } : {}),
});
const round = (checkIns: RoundCheckIn[], overrides: Partial<Round> = {}): Round => ({
  id: "r1",
  revision: 4,
  status: "confirmed",
  change: "A new stress test.",
  availability: "public",
  audience: "Investors",
  tryAction: "Run one scenario",
  question: "What was missing?",
  invitation: { directMessage: "Would you try it?", source: "founder", factIds: [] },
  handoff: { sentAt: at(0) },
  checkIns,
  createdAt: at(0),
  updatedAt: at(0),
  confirmedAt: at(0),
  ...overrides,
});
const checkIn = (
  checkpoint: RoundCheckIn["checkpoint"],
  values: Partial<RoundCheckIn>
) => ({
  checkpoint,
  recordedAt: at(checkpoint === "72h" ? 73 : 25),
  ...values,
});
const read = (readout: SilenceReadout | undefined) => {
  if (!readout) throw new Error("expected a readout");
  return readout;
};
const everySentence = (readout: SilenceReadout) => JSON.stringify(readout);

describe("silenceReadout: a post", () => {
  it("zero with no views recorded: reach is unknown, never low, and nothing is ruled out", () => {
    const readout = read(silenceReadout(post([outcome("72h", { signups: 0 })])));
    expect(readout.observation).toBe("observed-zero");
    expect(readout.reach).toBe("unknown");
    expect(readout.recorded).toBe("You recorded zero signups / installs.");
    expect(readout.reachNote).toBe(
      "Reach is unknown: no views were recorded, so nothing shows that anyone saw the post."
    );
    expect(readout.cannotRuleOut).toEqual(Object.keys(SILENCE_CAUSE_LABEL));
    expect(readout.adjustment.kind).toBe("record-reach");
    expect(everySentence(readout)).not.toMatch(/low reach|reach was low|too few views/i);
  });

  it("zero with few views: low reach, and audience cannot be told from wording", () => {
    const readout = read(
      silenceReadout(post([outcome("72h", { signups: 0, impressions: 40 })]))
    );
    expect(readout.reach).toBe("low");
    expect(readout.reachNote).toBe(
      `40 views were recorded, fewer than ${LOW_REACH_VIEWS}.`
    );
    expect(readout.cannotRuleOut).toContain("reach");
    expect(readout.causes.find((item) => item.cause === "audience")?.why).toBe(
      "At this reach the audience cannot be told apart from the wording."
    );
    expect(readout.adjustment.kind).toBe("reach-directly");
  });

  it("zero with real reach and zero clicks: the wording and the audience, not reach", () => {
    const readout = read(
      silenceReadout(post([outcome("72h", { signups: 0, impressions: 900, clicks: 0 })]))
    );
    expect(readout.reach).toBe("observed");
    expect(readout.cannotRuleOut).toEqual(["audience", "value", "call-to-action"]);
    expect(readout.causes.find((item) => item.cause === "reach")).toMatchObject({
      state: "less-likely",
      why: "900 views: it was seen.",
    });
    expect(readout.causes.find((item) => item.cause === "entry")?.why).toBe(
      "Zero arrivals were recorded, so nobody reached the entry."
    );
    expect(readout.adjustment.kind).toBe("change-opening");
  });

  it("real reach with clicks not recorded: a blocked entry stays possible", () => {
    const readout = read(
      silenceReadout(post([outcome("72h", { signups: 0, impressions: 900 })]))
    );
    expect(readout.cannotRuleOut).toEqual(["audience", "value", "call-to-action", "entry"]);
    expect(readout.causes.find((item) => item.cause === "entry")?.why).toBe(
      "Clicks were not recorded, so a blocked entry cannot be told apart."
    );
  });

  it("clicks recorded and no trials: the entry and the ask, checked by the founder alone", () => {
    const readout = read(
      silenceReadout(post([outcome("72h", { signups: 0, impressions: 900, clicks: 12 })]))
    );
    expect(readout.cannotRuleOut).toEqual(["call-to-action", "entry", "evidence"]);
    expect(readout.recorded).toBe(
      "You recorded zero signups / installs. 12 clicks or visits were recorded."
    );
    expect(readout.causes.find((item) => item.cause === "reach")?.state).toBe(
      "less-likely"
    );
    expect(readout.adjustment).toEqual({
      kind: "check-entry",
      text: "Open your own link signed out, on a phone, and do the one thing the post asks for. It is the only cause you can confirm alone.",
    });
  });

  it("nothing entered for the judged number is unknown, not zero", () => {
    const readout = read(silenceReadout(post([outcome("72h", { impressions: 300 })])));
    expect(readout.observation).toBe("not-measured");
    expect(readout.recorded).toBe(
      "No number was entered for signups / installs. That is unknown, not zero."
    );
    expect(readout.headline).toBe(
      "No response was recorded, and none was ruled out either."
    );
    expect(readout.adjustment.kind).toBe("record-numbers");
  });

  it("a number marked unavailable is not a zero either", () => {
    const readout = read(
      silenceReadout(
        post([
          outcome("72h", {
            signups: 0,
            unavailableMetrics: ["signups"],
            qualitativeFeedback: "x",
          }),
        ])
      )
    );
    expect(readout.observation).toBe("not-measured");
  });

  it("observed zero, not measured and a real response read differently", () => {
    const zero = read(silenceReadout(post([outcome("72h", { signups: 0 })])));
    const unknown = read(
      silenceReadout(post([outcome("72h", { qualitativeFeedback: "a note" })]))
    );
    expect(zero.recorded).not.toBe(unknown.recorded);
    expect(zero.headline).not.toBe(unknown.headline);
    expect(zero.adjustment.text).not.toBe(unknown.adjustment.text);
    expect(
      silenceReadout(post([outcome("72h", { signups: 0, replies: 2 })]))
    ).toBeUndefined();
    expect(silenceReadout(post([outcome("72h", { signups: 1 })]))).toBeUndefined();
  });

  it("names a judged number that was left empty beside a zero that was entered", () => {
    const readout = read(
      silenceReadout(post([outcome("72h", { replies: 0, comments: 0 })]))
    );
    expect(readout.observation).toBe("observed-zero");
    expect(readout.recorded).toBe(
      "You recorded zero qualified replies / conversations and comments. Signups / installs was not entered."
    );
  });

  it("is silent about a result the founder marked unusable, and about no result", () => {
    expect(silenceReadout(post([]))).toBeUndefined();
    expect(
      silenceReadout(
        post([outcome("72h", { signups: 0, invalidatedReason: "post-removed" })])
      )
    ).toBeUndefined();
  });

  it("before the deciding check the one adjustment is to wait, as the next step says", () => {
    const experiment = post([outcome("24h", { signups: 0 })]);
    const step = afterResult(experiment, {}, new Date(at(26)));
    expect(step?.stage).toBe("wait");
    const readout = read(silenceReadout(experiment));
    expect(readout.adjustment).toEqual({
      kind: "wait-for-check",
      text: "Change nothing yet. The 72h check is the one that decides; record it when it opens.",
    });
    // The causes are still named; nothing is concluded from a first signal.
    expect(readout.cannotRuleOut).toHaveLength(6);
  });

  it("at the deciding check it sits inside the decide step, and asks for what its advice asks", () => {
    const experiment = post([outcome("72h", { signups: 0 })]);
    const step = afterResult(experiment, {}, new Date(at(74)));
    expect(step).toMatchObject({ stage: "decide", recommended: undefined });
    expect(experiment.outcomes[0].verdict).toMatchObject({ assessment: "insufficient" });
    expect(step?.why).toContain("Record what you can see on X / Twitter");
    expect(read(silenceReadout(experiment)).adjustment.kind).toBe("record-reach");
  });

  it("reads the outcomes it is given: the 24h view of a post that later got replies", () => {
    const experiment = post([
      outcome("24h", { signups: 0 }),
      outcome("72h", { signups: 0, replies: 3 }),
    ]);
    expect(silenceReadout(experiment)).toBeUndefined();
    expect(
      read(silenceReadout(experiment, experiment.outcomes.slice(0, 1))).adjustment.kind
    ).toBe("wait-for-check");
  });

  it("is silent for an experiment from before there was a goal: its old advice stands alone", () => {
    const legacy = post([outcome("72h", { replies: 0 })], false);
    expect(legacy.outcomes[0].verdict?.advice).toContain("Consider stopping this channel");
    expect(silenceReadout(legacy)).toBeUndefined();
    expect(
      silenceReadout(post([outcome("24h", { replies: 0, impressions: 900 })], false))
    ).toBeUndefined();
  });

  describe("the number the founder is judged by is a response, whatever its kind", () => {
    const goal = (primarySignal: SuccessContract["primarySignal"]): SuccessContract => ({
      primaryGoal: "goal",
      primarySignal,
      minimumResult: 5,
      evaluationWindow: "72h",
    });
    const judgedBy = (
      primarySignal: SuccessContract["primarySignal"],
      values: Partial<Outcome>
    ) => {
      const successContract = goal(primarySignal);
      const item = outcome("72h", values);
      const verdict = verdictFor(item, {
        platformName: "X / Twitter",
        angle: "a",
        successContract,
      });
      return { ...post([]), successContract, outcomes: [{ ...item, verdict }] };
    };

    it.each([
      ["clicks", { clicks: 12, signups: 0 }],
      ["impressions", { impressions: 900, replies: 0 }],
      ["visits", { visits: 6 }],
    ] as const)("a reached %s target has no silence note", (signal, values) => {
      const experiment = judgedBy(signal, values);
      expect(experiment.outcomes[0].verdict).toMatchObject({
        assessment: "target-reached",
      });
      expect(silenceReadout(experiment)).toBeUndefined();
    });

    it("a positive number below the target is still a response", () => {
      expect(silenceReadout(judgedBy("clicks", { clicks: 2, signups: 0 }))).toBeUndefined();
    });

    it("a zero entered for a views or clicks goal is an observed zero, not an absent number", () => {
      const views = read(silenceReadout(judgedBy("impressions", { impressions: 0 })));
      expect(views.observation).toBe("observed-zero");
      expect(views.recorded).toContain("You recorded zero qualified impressions.");
      expect(everySentence(views)).not.toContain("not entered");
      const clicks = read(silenceReadout(judgedBy("clicks", { clicks: 0 })));
      expect(clicks.recorded).toContain("You recorded zero qualified visits / clicks.");
    });

    it("no state pairs a positive read with a note, or calls an entered number absent", () => {
      const signals = [
        "impressions",
        "replies",
        "clicks",
        "signups",
        "visits",
        "repoVisits",
        "custom",
      ] as const;
      const pick = <T>(items: readonly T[]) => items;
      let states = 0;
      let notes = 0;
      for (const signal of signals)
        for (const checkpoint of ["24h", "72h"] as const)
          for (const impressions of pick([undefined, 0, 50, 5000]))
            for (const clicks of pick([undefined, 0, 7]))
              for (const replies of pick([undefined, 0, 4]))
                for (const signups of pick([undefined, 0, 2]))
                  for (const own of pick([undefined, 0, 6])) {
                    states += 1;
                    const values: Partial<Outcome> = {
                      ...(impressions === undefined ? {} : { impressions }),
                      ...(clicks === undefined ? {} : { clicks }),
                      ...(replies === undefined ? {} : { replies }),
                      ...(signups === undefined ? {} : { signups }),
                      ...(own === undefined
                        ? {}
                        : signal === "visits" ||
                            signal === "repoVisits" ||
                            signal === "custom"
                          ? { [signal]: own }
                          : {}),
                    };
                    const successContract = goal(signal);
                    const item = outcome(checkpoint, values);
                    const verdict = verdictFor(item, {
                      platformName: "X",
                      angle: "a",
                      successContract,
                    });
                    const experiment = {
                      ...post([]),
                      successContract,
                      outcomes: [{ ...item, verdict }],
                    };
                    const readout = silenceReadout(experiment);
                    if (!readout) continue;
                    notes += 1;
                    expect(["supported", "promising"]).not.toContain(verdict.call);
                    expect(["target-reached", "improved"]).not.toContain(
                      verdict.assessment
                    );
                    const primary = outcomeSignal(item, signal);
                    expect(primary === undefined || primary === 0).toBe(true);
                    if (primary !== undefined)
                      expect(everySentence(readout)).not.toContain("not entered");
                    if (readout.observation === "not-measured")
                      expect(primary).toBeUndefined();
                  }
      expect(states).toBe(4536);
      expect(notes).toBeGreaterThan(500);
    });
  });

  it("never calls the product, the post or the founder a failure", () => {
    const cases = [
      post([outcome("72h", { signups: 0 })]),
      post([outcome("72h", { signups: 0, impressions: 40 })]),
      post([outcome("72h", { signups: 0, impressions: 900, clicks: 0 })]),
      post([outcome("72h", { signups: 0, impressions: 900, clicks: 12 })]),
      post([outcome("72h", { impressions: 300 })]),
      post([outcome("24h", { signups: 0 })]),
    ];
    for (const experiment of cases) {
      const readout = read(silenceReadout(experiment));
      expect(everySentence(readout)).not.toMatch(
        /\bfail(?:ed|ure|s|ing)?\b|no demand|nobody wants|does not work|bad (?:product|idea)|give up/i
      );
      // All six explanations are always accounted for, and exactly one adjustment.
      expect(readout.causes.map((item) => item.cause)).toEqual(
        Object.keys(SILENCE_CAUSE_LABEL)
      );
      expect(Object.keys(readout.adjustment)).toEqual(["kind", "text"]);
    }
  });
});

describe("silenceReadout: an invitation", () => {
  it("observed zero at 72h with nobody marked invited: reach unknown, check the entry", () => {
    const readout = read(silenceReadout(round([checkIn("72h", { replies: 0, tried: 0 })])));
    expect(readout.observation).toBe("observed-zero");
    expect(readout.recorded).toBe(
      "You recorded zero replies and zero people who tried it."
    );
    expect(readout.reach).toBe("unknown");
    expect(readout.reachNote).toBe(
      "Nobody is marked as invited with this update. A check-in has no place for views, so the reach of the post is unknown."
    );
    expect(readout.cannotRuleOut).toHaveLength(6);
    expect(readout.adjustment.kind).toBe("check-entry");
  });

  it("a change that is not public has no entry to check: reach people directly", () => {
    const readout = read(
      silenceReadout(
        round([checkIn("72h", { replies: 0, tried: 0 })], { availability: "self-checked" })
      )
    );
    expect(readout.adjustment.kind).toBe("reach-directly");
    expect(readout.causes.find((item) => item.cause === "entry")?.why).toBe(
      "The change is not public, so there was no entry to test."
    );
  });

  it("counts the people the founder marked as invited, and says when that is few", () => {
    const few = read(
      silenceReadout(round([checkIn("72h", { replies: 0, tried: 0 })]), undefined, {
        invited: 2,
      })
    );
    expect(few.reach).toBe("low");
    expect(few.reachNote).toContain("You marked 2 people as invited with this update.");
    expect(few.cannotRuleOut).toContain("reach");
    const more = read(
      silenceReadout(round([checkIn("72h", { replies: 0, tried: 0 })]), undefined, {
        invited: 8,
      })
    );
    expect(more.reach).toBe("observed");
    expect(more.cannotRuleOut).not.toContain("reach");
  });

  it("with people invited and a follow-up already confirmed, the adjustment is that follow-up", () => {
    const readout = read(
      silenceReadout(
        round([checkIn("72h", { replies: 0, tried: 0 })], {
          invitation: {
            directMessage: "Hi",
            followUp: "No rush.",
            source: "founder",
            factIds: [],
          },
        }),
        undefined,
        { invited: 3 }
      )
    );
    expect(readout.adjustment.kind).toBe("send-follow-up");
  });

  it("not checked is not zero", () => {
    const readout = read(silenceReadout(round([checkIn("72h", { notChecked: true })])));
    expect(readout.observation).toBe("not-checked");
    expect(readout.headline).toBe("Nothing was observed. That is not a zero.");
    expect(readout.recorded).toBe("You closed the 72h check-in without looking.");
    const zero = read(silenceReadout(round([checkIn("72h", { replies: 0, tried: 0 })])));
    expect(readout.recorded).not.toBe(zero.recorded);
    expect(readout.adjustment.text).not.toBe(zero.adjustment.text);
  });

  it("a note with no numbers is unknown, and a missing number is named", () => {
    const note = read(silenceReadout(round([checkIn("72h", { note: "Busy week." })])));
    expect(note.observation).toBe("not-measured");
    expect(note.recorded).toBe(
      "Only a note was saved. Replies and tries were not entered."
    );
    const partial = read(silenceReadout(round([checkIn("72h", { replies: 0 })])));
    expect(partial.recorded).toBe(
      "You recorded zero replies. People who tried it were not entered."
    );
  });

  it("replies and no tries: ask one of them; nothing about reach or audience", () => {
    const readout = read(silenceReadout(round([checkIn("72h", { replies: 2, tried: 0 })])));
    expect(readout.headline).toBe("People replied and nobody is recorded as trying it.");
    expect(readout.cannotRuleOut).toEqual(["call-to-action", "entry", "evidence"]);
    expect(readout.adjustment.kind).toBe("ask-a-replier");
    // Tries not entered is unknown, so nothing is read into it.
    expect(silenceReadout(round([checkIn("72h", { replies: 2 })]))).toBeUndefined();
  });

  it("is silent once somebody tried it, and before any check-in", () => {
    expect(
      silenceReadout(round([checkIn("72h", { replies: 0, tried: 1 })]))
    ).toBeUndefined();
    expect(silenceReadout(round([]))).toBeUndefined();
  });

  it("at 24h the one adjustment is to wait for the main read", () => {
    const readout = read(silenceReadout(round([checkIn("24h", { replies: 0, tried: 0 })])));
    expect(readout.adjustment.kind).toBe("wait-for-check");
    const skipped = read(silenceReadout(round([checkIn("24h", { notChecked: true })])));
    expect(skipped.adjustment.kind).toBe("wait-for-check");
  });

  it("reads the latest scheduled check-in, not an early note beside it", () => {
    const readout = read(
      silenceReadout(
        round([
          { checkpoint: "early", recordedAt: at(2), note: "Sent to three people." },
          checkIn("24h", { replies: 0, tried: 0 }),
          checkIn("72h", { replies: 0, tried: 0 }),
        ])
      )
    );
    expect(readout.adjustment.kind).toBe("check-entry");
  });
});
