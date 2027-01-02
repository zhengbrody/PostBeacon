import { describe, expect, it } from "vitest";
import {
  diagnoseToolForStep,
  diagnosisRowStatus,
  exampleStrategyNotice,
  evidenceRowStatus,
  factCounts,
  moreSettingsSummary,
  strategyBlocker,
} from "@/lib/setupSummary";
import type { Fact, SuccessContract } from "@/lib/types";

const fact = (id: string, status: Fact["status"]): Fact => ({
  id,
  claim: status === "unknown" ? "" : "a claim",
  sourceType: "page",
  status,
  confidence: 0.5,
  lastVerifiedAt: "2026-12-30T00:00:00.000Z",
});
const contract: SuccessContract = {
  primaryGoal: "Free signups / installs",
  primarySignal: "signups",
  minimumResult: 5,
  evaluationWindow: "72h",
};

describe("fact counts", () => {
  it("counts page-verified and founder-confirmed facts as verified, and nothing else", () => {
    expect(
      factCounts([
        fact("a", "observed"),
        fact("b", "user-confirmed"),
        fact("c", "inferred"),
        fact("d", "unknown"),
        fact("e", "unknown"),
      ])
    ).toEqual({ verified: 2, inferred: 1, unknown: 2 });
    expect(factCounts([])).toEqual({ verified: 0, inferred: 0, unknown: 0 });
  });
});

describe("the closed More settings row", () => {
  it("names every unset value instead of leaving it out", () => {
    expect(moreSettingsSummary({ successContract: contract, launchDate: "" })).toBe(
      "No baseline · Relative days · No weekly budget · Brand voice"
    );
  });

  it("states each chosen value", () => {
    expect(
      moreSettingsSummary({
        successContract: { ...contract, baseline: 2 },
        launchDate: "2027-02-01",
        weeklyMinutes: 300,
        publisherVoice: "founder",
      })
    ).toBe("Baseline 2 · Starts Feb 1, 2027 · 5 h/week · Founder voice");
  });

  it("keeps an observed zero baseline and marks money as money", () => {
    expect(
      moreSettingsSummary({ successContract: { ...contract, baseline: 0 }, launchDate: "" })
    ).toContain("Baseline 0");
    expect(
      moreSettingsSummary({
        successContract: { ...contract, primarySignal: "revenue", baseline: 40 },
        launchDate: "",
      })
    ).toContain("Baseline $40");
  });

  it("says nothing about a baseline before a goal exists, and reads an unlisted budget", () => {
    expect(moreSettingsSummary({ launchDate: " ", weeklyMinutes: 90 })).toBe(
      "Relative days · 1.5 h/week · Brand voice"
    );
    expect(moreSettingsSummary({ launchDate: "", weeklyMinutes: 0 })).toContain(
      "No weekly budget"
    );
  });
});

describe("summary wording", () => {
  it("never prints a budget as 0 h and keeps an unreadable date as typed", () => {
    expect(moreSettingsSummary({ launchDate: "", weeklyMinutes: 20 })).toContain(
      "20 min/week"
    );
    expect(moreSettingsSummary({ launchDate: "", weeklyMinutes: 59 })).not.toContain(
      "h/week"
    );
    expect(moreSettingsSummary({ launchDate: "", weeklyMinutes: 60 })).toContain(
      "1 h/week"
    );
    expect(moreSettingsSummary({ launchDate: "soon" })).toContain("Starts soon");
    expect(moreSettingsSummary({ launchDate: "2026-12-31" })).toContain(
      "Starts Dec 31, 2026"
    );
  });
});

describe("plan links that land on Diagnose", () => {
  it("lead to the row of the step's own card, and only for those steps", () => {
    expect(diagnoseToolForStep("improve")).toBe("weekly-task");
    expect(diagnoseToolForStep("reach")).toBe("outreach");
    for (const id of [
      "read",
      "confirm",
      "channel",
      "drafts",
      "publish",
      "measure",
    ] as const)
      expect(diagnoseToolForStep(id)).toBeUndefined();
    expect(diagnoseToolForStep("research")).toBeUndefined();
  });
});

describe("the example's prepared strategy", () => {
  const preparedGoal = "Free signups that connect a first job";
  it("is flagged only in the example and only when the goal was changed", () => {
    expect(
      exampleStrategyNotice({ demo: true, goal: preparedGoal, preparedGoal })
    ).toBeNull();
    expect(
      exampleStrategyNotice({ demo: true, goal: ` ${preparedGoal} `, preparedGoal })
    ).toBeNull();
    expect(
      exampleStrategyNotice({ demo: false, goal: "Paying customers", preparedGoal })
    ).toBeNull();
    expect(exampleStrategyNotice({ demo: true, preparedGoal })).toBeNull();
    const notice = exampleStrategyNotice({
      demo: true,
      goal: "Paying customers",
      preparedGoal,
    });
    expect(notice).toContain("original goal");
    expect(notice).toContain("Paying customers");
    expect(notice).toContain(preparedGoal);
  });
});

describe("what blocks the one button", () => {
  it("is the missing primary goal, and only that", () => {
    expect(strategyBlocker({})).toMatch(/primary goal/);
    expect(strategyBlocker({ conversionGoal: "   " })).toMatch(/primary goal/);
    expect(strategyBlocker({ conversionGoal: "Paying customers" })).toBeNull();
  });
});

describe("closed review rows", () => {
  it("says how sure the reading of the page is, and flags a low one", () => {
    expect(diagnosisRowStatus({})).toEqual({
      text: "Name, audience, value",
      attention: false,
    });
    expect(diagnosisRowStatus({ confidence: "high" })).toEqual({
      text: "Our reading of the page · high confidence",
      attention: false,
    });
    expect(diagnosisRowStatus({ confidence: "low" }).attention).toBe(true);
  });

  it("never hides unverified facts behind the closed evidence row", () => {
    expect(
      evidenceRowStatus([
        fact("a", "observed"),
        fact("b", "inferred"),
        fact("c", "unknown"),
      ])
    ).toEqual({ text: "1 verified · 2 not verified", attention: true });
    expect(evidenceRowStatus([fact("a", "observed")])).toEqual({
      text: "1 verified · 0 not verified",
      attention: false,
    });
  });
});
