import { describe, expect, it } from "vitest";
import {
  defaultSuccessContract,
  normalizeSuccessContract,
  payingGoalNote,
  successContractSummary,
} from "@/lib/successContract";
import { flowReducer, initialFlowState } from "@/hooks/launchFlowReducer";
import { DEMO_PROJECT } from "@/lib/demo";
import { verdictFor } from "@/lib/today";
import type { Outcome, SuccessContract } from "@/lib/types";

const contract: SuccessContract = {
  primaryGoal: "Free signups / installs",
  primarySignal: "signups",
  baseline: 2,
  minimumResult: 5,
  evaluationWindow: "72h",
};

const outcome = (over: Partial<Outcome>): Outcome => ({
  id: "outcome-1",
  checkpoint: "24h",
  recordedAt: "2026-08-04T00:00:00.000Z",
  ...over,
});

const context = {
  platformName: "Reddit",
  angle: "specific pain",
  successContract: contract,
};

describe("a paying-customers goal (M30.0)", () => {
  const stored = {
    primaryGoal: "Paying customers",
    primarySignal: "revenue",
    minimumResult: 1,
    evaluationWindow: "72h",
  } as const;

  it("leaves a stored revenue contract exactly as it was saved", () => {
    expect(normalizeSuccessContract(stored)).toEqual(stored);
    expect(successContractSummary(stored)).toBe("Revenue ($) ≥ $1 by 72h");
    expect(payingGoalNote(stored)).toBeNull();
    const loaded = flowReducer(initialFlowState, {
      type: "PROJECT_LOADED",
      project: {
        id: "p",
        url: "https://mine.app",
        profile: { ...DEMO_PROJECT.profile!, conversionGoal: "Paying customers" },
        workspace: { experiments: [], taskLog: [], successContract: stored },
      },
      demo: false,
    });
    expect(loaded.workspace.successContract).toEqual(stored);
  });

  it("says why a new one counts an earlier signal, until revenue is chosen", () => {
    const fresh = defaultSuccessContract("Paying customers");
    expect(payingGoalNote(fresh)).toContain("Paying customers usually come after");
    expect(payingGoalNote({ ...fresh, primarySignal: "revenue" })).toBeNull();
    expect(payingGoalNote(defaultSuccessContract("Waitlist signups"))).toBeNull();
  });
});

describe("Success Contract", () => {
  it("maps visible growth goals to editable, measurable defaults", () => {
    expect(defaultSuccessContract("Waitlist signups")).toMatchObject({
      primarySignal: "signups",
      minimumResult: 1,
      evaluationWindow: "72h",
    });
    // M30.0: a first post is not judged by a payment inside 72 hours.
    expect(defaultSuccessContract("Paying customers")).toEqual({
      primaryGoal: "Paying customers",
      primarySignal: "replies",
      minimumResult: 1,
      evaluationWindow: "72h",
    });
    expect(defaultSuccessContract("Revenue").primarySignal).toBe("replies");
    expect(defaultSuccessContract("Qualified traffic / awareness")).toMatchObject({
      primarySignal: "clicks",
      minimumResult: 10,
    });
    expect(defaultSuccessContract("User feedback / conversations")).toMatchObject({
      primarySignal: "replies",
      minimumResult: 2,
    });
  });

  it("normalizes persisted input and rejects impossible targets", () => {
    expect(normalizeSuccessContract(contract)).toEqual(contract);
    expect(normalizeSuccessContract({ ...contract, minimumResult: 0 })).toBeNull();
    expect(
      normalizeSuccessContract({ ...contract, primarySignal: "followers" })
    ).toBeNull();
    expect(normalizeSuccessContract({ ...contract, baseline: -1 })).toEqual({
      ...contract,
      baseline: undefined,
    });
  });

  it("renders the exact rule without fake confidence precision", () => {
    expect(successContractSummary(contract)).toBe("Signups / installs ≥ 5 by 72h");
  });

  it("reaches the target using only the configured primary signal", () => {
    const verdict = verdictFor(outcome({ signups: 5, impressions: 50_000 }), context);
    expect(verdict.call).toBe("supported");
    expect(verdict.reason).toMatch(/target reached/i);
  });

  it("recognizes baseline improvement without calling the target reached", () => {
    const verdict = verdictFor(outcome({ signups: 3 }), context);
    expect(verdict.call).toBe("promising");
    expect(verdict.reason).toMatch(/directional improvement/i);
    expect(verdict.reason).toMatch(/baseline/i);
  });

  it("waits at 24h, then marks an observed miss at the agreed 72h window", () => {
    const early = verdictFor(outcome({ signups: 0 }), context);
    expect(early.call).toBe("no-signal");
    expect(early.advice).toMatch(/72h/i);

    const final = verdictFor(
      outcome({ checkpoint: "72h", signups: 0, clicks: 40 }),
      context
    );
    expect(final.call).toBe("weak");
    expect(final.reason).toMatch(/target missed/i);

    // Zero with no recorded sign of reach is unknown, not a miss.
    const unseen = verdictFor(outcome({ checkpoint: "72h", signups: 0 }), context);
    expect(unseen.assessment).toBe("insufficient");
    expect(unseen.reason).not.toMatch(/target missed/i);
    expect(unseen.advice).toMatch(/people you can reach directly/);
  });

  it("treats an unmeasured primary signal as insufficient evidence", () => {
    const verdict = verdictFor(outcome({ clicks: 100 }), context);
    expect(verdict.call).toBe("no-signal");
    expect(verdict.reason).toMatch(/not measured/i);
    expect(verdict.reason).not.toMatch(/target missed/i);
  });
});
