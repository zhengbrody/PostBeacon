// M30.0 — an honest disclaimer is not a promise and not an invented limitation.
// The must-block list is the other half of the contract: nothing else loosens.
import { describe, expect, it } from "vitest";
import { auditDraftSafety } from "@/lib/contentSafety";
import type { Fact, ProductProfile } from "@/lib/types";

const regulated: ProductProfile = {
  name: "MindMarket",
  tagline: "Portfolio stress testing",
  valueProp: "See how a sample portfolio behaves in a market decline",
  audience: "Individual investors",
  differentiators: [],
  features: [],
  tone: "plain",
  category: "portfolio tools",
  publisherVoice: "brand",
};
const ordinary: ProductProfile = {
  ...regulated,
  name: "Cronwise",
  tagline: "Cron monitoring",
  valueProp: "Know when a scheduled job fails",
  audience: "Developers",
  category: "developer tools",
};
const fact = (claim: string): Fact => ({
  id: claim,
  claim,
  evidence: claim,
  sourceType: "page",
  status: "observed",
  confidence: 1,
  lastVerifiedAt: "2026-12-31T00:00:00Z",
});
const codes = (body: string, profile = regulated, facts: string[] = []) =>
  auditDraftSafety({ hook: "", body }, facts.map(fact), profile).issues.map(
    (issue) => issue.code
  );

describe("honest disclaimers pass", () => {
  it.each([
    "It does not predict the market.",
    "It doesn't predict the market.",
    "MindMarket does not predict the market.",
    "MindMarket cannot predict markets, it shows a scenario.",
    "No guarantees.",
    "No guarantees about what markets will do.",
    "This is not a guarantee.",
    "Nothing here is guaranteed.",
    "Results are not guaranteed.",
    "It does not guarantee anything.",
    "MindMarket does not guarantee returns.",
    "MindMarket is not investment advice.",
    "MindMarket isn't investment advice.",
    "It is not financial advice.",
    "It is not investment or financial advice.",
    "Not investment advice.",
    "A sample portfolio, a market decline you choose. It does not predict the market. No guarantees. MindMarket is not investment advice.",
  ])("passes on a regulated product: %s", (body) => {
    expect(codes(body)).toEqual([]);
  });

  it.each([
    "It does not predict the market.",
    "No guarantees.",
    "Cronwise is not investment advice.",
  ])("passes on any product: %s", (body) => {
    expect(codes(body, ordinary)).toEqual([]);
  });
});

describe("a promise is still a promise", () => {
  it.each([
    "It predicts the market.",
    "MindMarket helps you predict the market.",
    "It does not yet predict the market.",
    "It does not just predict the market, it beats it.",
    "Stop guessing. Predict the market.",
    "Returns are guaranteed.",
    "Guaranteed to protect your portfolio.",
    "We guarantee you will avoid losses.",
    "Don't miss guaranteed returns.",
    "No setup and guaranteed results.",
    "No risk, guaranteed.",
    "Not only that, we guarantee it.",
    "No guarantees needed, it works.",
    "You are not guaranteed to lose.",
    "No guarantees, but it will beat the market.",
    "It is not a guarantee. It ensures you sidestep a drop.",
    "It does not predict the market, it helps you avoid losses.",
    "It is not investment advice. Get rich anyway.",
    "It protects your portfolio from a drop.",
    "It does not beat the market.",
    "It will not fail to beat the market.",
  ])("blocks on a regulated product: %s", (body) => {
    expect(codes(body)).toContain("regulated-outcome");
  });

  // The independent review's sentences: a refusal that an exception, a
  // contrast, a second clause or a second denial turns back into the claim.
  it.each([
    "Nobody can predict the market — except MindMarket.",
    "We don't guarantee returns — we deliver them.",
    "You can't not predict the market with this.",
    "You can't not predict the market.",
    "No guarantee you'll stay poor.",
    "It does not predict the market; it beats it by 30%",
    "Cannot guarantee you won't double your money.",
    "Without guaranteed returns you'd be foolish to invest; we have them.",
    "No guaranteed losses.",
    "No guarantees — but you can't lose.",
    "No guarantees — profits are certain.",
    "No guarantees, but profits are certain.",
    "No guarantees?",
    "No guarantees. You can't lose.",
    "No guarantees. Profits are certain.",
  ])("a refusal that does not end the sentence is a promise: %s", (body) => {
    expect(codes(body)).toContain("regulated-outcome");
  });

  it.each([
    "It does not predict the market, it shows a scenario.",
    "No guarantees about what markets will do.",
    "MindMarket does not guarantee any returns!",
  ])("a refusal that only says what it is about still passes: %s", (body) => {
    expect(codes(body)).toEqual([]);
  });

  it("names the sentence that promises, not the disclaimer before it", () => {
    const report = auditDraftSafety(
      { hook: "", body: "No guarantees. It helps you beat the market." },
      [],
      regulated
    );
    expect(report.issues.map((issue) => issue.excerpt)).toEqual([
      "It helps you beat the market.",
    ]);
  });

  it.each(["Guaranteed results.", "It never fails.", "No setup and guaranteed results."])(
    "the absolute-promise check for other products is unchanged: %s",
    (body) => {
      expect(codes(body, ordinary)).toContain("unsupported-guarantee");
    }
  );
});

describe("an invented limitation is still blocked", () => {
  it.each([
    "MindMarket does not support joint accounts.",
    "It is not available in Europe.",
    "It can't import CSV files.",
    "It is not investment advice software for advisers.",
    "It is not financial advice you need, it is a calculator that only supports stocks.",
    "MindMarket is not investment advice and it does not support ETFs.",
    "It does not predict the market and it can't import CSV files.",
    "It does not predict the weather.",
    "It does not guarantee delivery.",
    "It does not try to predict the market.",
    "It is not advice.",
  ])("blocks: %s", (body) => {
    expect(codes(body)).toContain("unsupported-limitation");
  });

  it("a confirmed limitation passes as before", () => {
    expect(
      codes("It can't import CSV files.", regulated, [
        "MindMarket cannot import CSV files.",
      ])
    ).toEqual([]);
  });
});
