import { describe, expect, it } from "vitest";
import { auditDraftSafety } from "@/lib/contentSafety";
import type { DraftSafetyCode } from "@/lib/contentSafety";
import type { Fact, ProductProfile } from "@/lib/types";

// The gate used to check fact support only for the FIRST sentence that matched
// a metric or limitation pattern, so one verified sentence hid every later one.

const profile: ProductProfile = {
  name: "Cronwise",
  tagline: "Cron monitoring",
  valueProp: "Know when a scheduled job fails",
  audience: "Developers",
  differentiators: [],
  features: [],
  tone: "direct",
  category: "developer tools",
  publisherVoice: "founder",
};

const fact = (claim: string): Fact => ({
  id: claim,
  claim,
  evidence: claim,
  sourceType: "page",
  status: "observed",
  confidence: 1,
  lastVerifiedAt: "2026-12-27T00:00:00Z",
});

const audit = (body: string, facts: string[]) =>
  auditDraftSafety({ hook: "Cron monitoring", body }, facts.map(fact), profile);

const excerptOf = (body: string, facts: string[], code: DraftSafetyCode) =>
  audit(body, facts).issues.find((issue) => issue.code === code)?.excerpt;

const FREE_TIER = "The free tier covers 20 jobs for 3 users.";
const PRO_PLAN = "The Pro plan covers 50 users.";
const NO_WINDOWS = "Cronwise does not support Windows yet.";
const NO_PDF = "Cronwise cannot export PDF reports.";

describe("unsupported-metric checks every sentence", () => {
  it.each([
    [
      "a later sentence",
      `${FREE_TIER} Already trusted by 10k users.`,
      "Already trusted by 10k users.",
    ],
    [
      "a later line",
      `${FREE_TIER}\nAlready trusted by 10k users.`,
      "Already trusted by 10k users.",
    ],
    [
      "a later revenue figure",
      `${FREE_TIER} $50k in revenue last month.`,
      "$50k in revenue last month.",
    ],
    [
      "the third metric sentence",
      `${FREE_TIER} ${PRO_PLAN} Used in 40 countries.`,
      "Used in 40 countries.",
    ],
  ])("blocks an invented number in %s", (_label, body, excerpt) => {
    expect(excerptOf(body, [FREE_TIER, PRO_PLAN], "unsupported-metric")).toBe(excerpt);
  });

  it("still blocks when the invented number comes first", () => {
    expect(
      excerptOf(
        `Already trusted by 10k users. ${FREE_TIER}`,
        [FREE_TIER],
        "unsupported-metric"
      )
    ).toBe("Already trusted by 10k users.");
  });

  it("blocks an invented number sharing a sentence with a verified one", () => {
    const body = "The free tier covers 20 jobs for 3 users, already trusted by 10k users.";
    expect(excerptOf(body, [FREE_TIER], "unsupported-metric")).toBe(body);
  });

  it("does not let a second fact with other numbers carry the invented one", () => {
    const body = "The free tier covers 20 jobs for 3 users and 10k users trust it.";
    expect(audit(body, [FREE_TIER, PRO_PLAN]).ready).toBe(false);
  });

  it.each([
    ["one sentence per fact", `${FREE_TIER} ${PRO_PLAN}`],
    ["one line per fact", `${FREE_TIER}\n${PRO_PLAN}`],
    ["the same fact said twice", `${FREE_TIER} Yes: the free tier covers 3 users.`],
    [
      "two facts in one sentence",
      "The free tier covers 3 users and the Pro plan covers 50 users.",
    ],
    [
      "two figures from one fact in one sentence",
      "The free tier covers 3 users, and those 3 users share 20 jobs.",
    ],
  ])("passes an honest multi-metric draft: %s", (_label, body) => {
    expect(audit(body, [FREE_TIER, PRO_PLAN])).toEqual({ ready: true, issues: [] });
  });

  it("reads a figure the same way with or without separators", () => {
    const seats = "The Team plan covers 1,000 users.";
    expect(
      audit("The free tier covers 3 users and the Team plan covers 1000 users.", [
        FREE_TIER,
        seats,
      ]).ready
    ).toBe(true);
  });

  it("keeps the one-metric rule as it was: a verified sentence still passes", () => {
    expect(audit("The free tier covers 20 jobs for 3 users.", [FREE_TIER]).ready).toBe(
      true
    );
    expect(audit("Trusted by 10k users.", [FREE_TIER]).ready).toBe(false);
  });
});

describe("unsupported-limitation checks every sentence", () => {
  it("blocks an unverified limitation after a verified one", () => {
    expect(
      excerptOf(
        `${NO_WINDOWS} It can't send SMS alerts.`,
        [NO_WINDOWS],
        "unsupported-limitation"
      )
    ).toBe("It can't send SMS alerts.");
  });

  it("blocks it on a later line too", () => {
    expect(
      excerptOf(
        `${NO_WINDOWS}\nIt can't send SMS alerts.`,
        [NO_WINDOWS],
        "unsupported-limitation"
      )
    ).toBe("It can't send SMS alerts.");
  });

  it("blocks an unverified limitation sharing a sentence with a verified one", () => {
    // Short enough that the whole sentence still overlaps the verified fact.
    const body = "Cronwise does not support Windows yet and it isn't free.";
    expect(excerptOf(body, [NO_WINDOWS], "unsupported-limitation")).toBe(body);
  });

  it.each([
    ["one sentence per fact", `${NO_WINDOWS} ${NO_PDF}`],
    ["one line per fact", `${NO_WINDOWS}\n${NO_PDF}`],
    [
      "two facts in one sentence",
      "Cronwise does not support Windows yet, and Cronwise cannot export PDF reports.",
    ],
  ])("passes honest limitations: %s", (_label, body) => {
    expect(audit(body, [NO_WINDOWS, NO_PDF])).toEqual({ ready: true, issues: [] });
  });
});

describe("checks that already looked at every sentence still do", () => {
  it("invented-result names the later sentence", () => {
    const replies = "After a week we had 14 replies from developers.";
    expect(excerptOf(`${replies} Signups doubled.`, [replies], "invented-result")).toBe(
      "Signups doubled."
    );
  });

  it("unsupported-guarantee names the later sentence", () => {
    const uptime = "Cronwise offers a 100% uptime guarantee on the paid plan.";
    expect(excerptOf(`${uptime} It never fails.`, [uptime], "unsupported-guarantee")).toBe(
      "It never fails."
    );
  });
});
