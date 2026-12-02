import { describe, expect, it } from "vitest";
import {
  auditDraftSafety,
  charBudget,
  platformCharLimit,
  unsafeDraftCount,
} from "@/lib/contentSafety";
import { DEMO_PROJECT } from "@/lib/demo";
import { platformSupportsThreadReplies } from "@/lib/platforms";
import type { Fact, PlatformPost, ProductProfile } from "@/lib/types";

const profile: ProductProfile = {
  name: "MindMarket",
  tagline: "Plain-English portfolio risk analysis",
  valueProp: "Understand portfolio concentration and downside exposure",
  audience: "Individual investors",
  differentiators: ["Transparent risk calculations"],
  features: ["Portfolio Health Score", "Scenario analysis"],
  tone: "direct",
  category: "financial analytics",
  publisherVoice: "brand",
};

const post = (body: string, hook = "Understand portfolio risk"): PlatformPost => ({
  hook,
  body,
  imageSuggestion: "",
  bestTime: "",
  caveats: "",
});

const fact = (claim: string): Fact => ({
  id: claim,
  claim,
  evidence: claim,
  sourceType: "page",
  status: "observed",
  confidence: 1,
  lastVerifiedAt: "2026-07-15T00:00:00Z",
});

describe("auditDraftSafety", () => {
  it("blocks the failure classes found in the MindMarket production test", () => {
    const report = auditDraftSafety(
      post(
        "I once heard an investor say this prevents losses. I'm a financial analyst, and one user told us it works for 1,000 users. Try it at [insert demo link here]. MindMarket can't model bonds yet."
      ),
      [],
      profile
    );

    expect(report.ready).toBe(false);
    expect(report.issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining([
        "placeholder",
        "brand-impersonation",
        "invented-anecdote",
        "invented-identity",
        "invented-testimonial",
        "unsupported-limitation",
        "unsupported-metric",
        "regulated-outcome",
      ])
    );
  });

  it("lets founder voice describe building, but still blocks invented biography", () => {
    const founderProfile = { ...profile, publisherVoice: "founder" as const };
    expect(
      auditDraftSafety(
        post("I built MindMarket to make portfolio concentration easier to understand."),
        [],
        founderProfile
      ).ready
    ).toBe(true);
    expect(
      auditDraftSafety(
        post("I'm a financial analyst, and I learned the hard way after losing money."),
        [],
        founderProfile
      ).issues.map((issue) => issue.code)
    ).toEqual(expect.arrayContaining(["invented-identity", "invented-anecdote"]));
  });

  it("accepts a limitation or metric only when verified evidence supports it", () => {
    const limitation = "MindMarket currently supports only US-listed stocks";
    const traction = "MindMarket serves 1,000 users";
    const report = auditDraftSafety(
      post(`${limitation}. ${traction}.`),
      [fact(limitation), fact(traction)],
      profile
    );
    expect(report.ready).toBe(true);
  });

  it("passes clean product-grounded copy and counts only unsafe drafts", () => {
    const clean = post(
      "See portfolio concentration and scenario exposure in plain English with MindMarket. If the ping doesn't show up, the monitor sends an alert."
    );
    const unsafe = post("Add your link here: [insert demo link here].");
    expect(auditDraftSafety(clean, [], profile)).toEqual({ ready: true, issues: [] });
    expect(unsafeDraftCount([clean, unsafe], [], profile)).toBe(1);
  });

  it("keeps the hand-verified example plan publishable", () => {
    expect(
      unsafeDraftCount(
        DEMO_PROJECT.result.content.flatMap((content) => content.posts),
        DEMO_PROJECT.facts,
        DEMO_PROJECT.profile
      )
    ).toBe(0);
  });
});

describe("platform reply mechanics", () => {
  it("keeps conversation starters off non-thread publishing channels", () => {
    expect(platformSupportsThreadReplies("hackernews")).toBe(true);
    expect(platformSupportsThreadReplies("reddit")).toBe(true);
    expect(platformSupportsThreadReplies("newsletters")).toBe(false);
    expect(platformSupportsThreadReplies("github")).toBe(false);
    expect(platformSupportsThreadReplies("medium")).toBe(false);
  });
});

describe("unsupported metrics — abbreviation formats models actually use (M21)", () => {
  const shapes = [
    "Already trusted by 10k users",
    "1M downloads in the first year",
    "$50k in revenue so far",
    "2k+ signups this month",
    "40% of teams switched to us",
    "3.2k customers rely on it",
  ];

  it.each(shapes)("flags %j without ledger support", (claim) => {
    const report = auditDraftSafety(post(claim), [], profile);
    expect(report.issues.map((issue) => issue.code)).toContain("unsupported-metric");
  });

  it("a ledger-confirmed abbreviated number still passes", () => {
    const report = auditDraftSafety(
      post("Already trusted by 10k users"),
      [fact("Already trusted by 10k users")],
      profile
    );
    expect(report.issues.map((issue) => issue.code)).not.toContain("unsupported-metric");
  });

  it("ordinary numbers that are not traction claims stay clean", () => {
    const report = auditDraftSafety(
      post("Paste one line at step 2 of the guide and record a 6-second setup GIF."),
      [],
      profile
    );
    expect(report.issues.map((issue) => issue.code)).not.toContain("unsupported-metric");
  });
});

describe("platform character contract (M21 over-limit gate)", () => {
  const longSingle = post("x".repeat(300), "A hook");
  const thread = post(
    `${"a".repeat(200)}\n\n${"b".repeat(200)}\n\n${"c".repeat(200)}`,
    "A thread opener"
  );

  it("charBudget mirrors exactly what Copy places on the clipboard", () => {
    const budget = charBudget(post("body", "hook"), 280);
    expect(budget.total).toBe("hook\n\nbody".length);
    expect(budget.fitsSingle).toBe(true);
    expect(budget.fitsThread).toBe(true);
  });

  it("blocks an X draft whose longest segment can never be posted", () => {
    const report = auditDraftSafety(longSingle, [], profile, "twitter");
    const overLimit = report.issues.find((issue) => issue.code === "over-limit");
    expect(overLimit).toBeDefined();
    expect(overLimit!.excerpt).toContain("of 280 characters");
    expect(report.ready).toBe(false);
  });

  it("a thread whose every segment fits is executable and passes", () => {
    const report = auditDraftSafety(thread, [], profile, "twitter");
    expect(report.issues.map((issue) => issue.code)).not.toContain("over-limit");
    const budget = charBudget(thread, 280);
    expect(budget.fitsSingle).toBe(false); // counter shows the thread hint instead
    expect(budget.fitsThread).toBe(true);
  });

  it("platforms without a hard limit never emit over-limit", () => {
    const report = auditDraftSafety(post("y".repeat(5000)), [], profile, "reddit");
    expect(report.issues.map((issue) => issue.code)).not.toContain("over-limit");
    expect(platformCharLimit("reddit")).toBeUndefined();
    expect(platformCharLimit("twitter")).toBe(280);
  });

  it("unsafeDraftCount applies the platform limit per channel", () => {
    expect(unsafeDraftCount([longSingle], [], profile, "twitter")).toBe(1);
    expect(unsafeDraftCount([longSingle], [], profile, "reddit")).toBe(0);
  });
});

describe("the demo passes its own bar (showcase must be executable)", () => {
  it("every demo X/Twitter draft passes the truth gate incl. the 280 contract", () => {
    const twitter = DEMO_PROJECT.result!.content.find(
      (channel) => channel.platformId === "twitter"
    )!;
    for (const demoPost of twitter.posts) {
      const report = auditDraftSafety(
        demoPost,
        DEMO_PROJECT.facts ?? [],
        DEMO_PROJECT.profile!,
        "twitter"
      );
      expect(report.issues).toEqual([]);
    }
  });
});

describe("auditDraftSafety — results that never happened", () => {
  const founder: ProductProfile = { ...profile, publisherVoice: "founder" };
  const codes = (body: string, hook?: string, facts: Fact[] = []) =>
    auditDraftSafety(post(body, hook), facts, founder).issues.map((item) => item.code);

  it("blocks the draft the real agent run produced on 2026-11-27", () => {
    const report = auditDraftSafety(
      post(
        "In one experiment, activity picked up in just 72 hours. Here is how the fact ledger works.",
        "Experiments with Verified Facts: Our 72-Hour Result"
      ),
      [],
      founder
    );
    expect(report.ready).toBe(false);
    expect(report.issues.map((item) => item.code)).toContain("invented-result");
  });

  it.each<[string, string, string?]>([
    ["possessive result in the title", "Here is what changed.", "Our 72-Hour Result"],
    ["a test that was never run", "In an early test, founders replied faster."],
    ["a reported lift", "We ran this for a week and saw a clear uptick."],
    ["activity that never moved", "Replies doubled once the title changed."],
    ["an experiment verdict", "The experiment showed founders want fewer channels."],
  ])("blocks %s", (_name, body, hook) => {
    expect(codes(body, hook)).toContain("invented-result");
  });

  it.each([
    [
      "an invitation to test",
      "Run one small experiment this week and tell us your result.",
    ],
    [
      "a plan, not a report",
      "We are testing whether one channel is enough. Reply if you want in.",
    ],
    ["how the product works", "PostBeacon records your results after 24 and 72 hours."],
    ["ordinary product copy", "We tried to keep setup down to two clicks."],
  ])("allows %s", (_name, body) => {
    expect(codes(body)).not.toContain("invented-result");
  });

  it("allows a result the founder has confirmed in the fact ledger", () => {
    const confirmed = fact("In one experiment, replies doubled within 72 hours");
    expect(
      codes("In one experiment, replies doubled within 72 hours.", undefined, [confirmed])
    ).not.toContain("invented-result");
  });
});

describe("auditDraftSafety — wider invented-result phrasings (M27.1 follow-up)", () => {
  const founder: ProductProfile = { ...profile, publisherVoice: "founder" };
  const codes = (body: string, facts: Fact[] = []) =>
    auditDraftSafety(post(body), facts, founder).issues.map((item) => item.code);

  it.each([
    ["elapsed time then a report", "After 48 hours we saw founders reply in the thread."],
    ["time later", "72 hours later, we had a full inbox."],
    ["a counted response", "We got 14 replies from the first post."],
    ["a possessive test in present tense", "Our tests show founders skip long posts."],
    ["our numbers", "Our numbers show one channel is enough."],
    ["early results", "Early results show the short hook wins."],
    ["promising signals", "Early signs are promising for the short hook."],
    ["results announced", "The results are in."],
    ["results so far", "Results so far: the plain title wins."],
    ["since launching", "Since launching, signups have doubled."],
    ["a perfect-tense lift", "Signups have already tripled."],
    ["a metric that is up", "Traffic is up this week."],
    ["users already reporting", "Users are already reporting fewer missed posts."],
    ["users telling us", "Early users told us the ledger is the best part."],
    ["a reception", "The response has been overwhelming."],
    ["a lessons title", "What we learned from our first experiment."],
    ["a report after a clause break", "If you're wondering, our test showed more replies."],
  ])("blocks %s", (_name, body) => {
    expect(codes(body)).toContain("invented-result");
  });

  it.each([
    ["a future measurement", "We'll measure replies over 72 hours."],
    ["an invitation to report back", "Tell me what you see after a day."],
    ["a promise to share later", "We'll share our results next week."],
    ["a condition", "If our test shows a lift, we will write it up."],
    ["an honest empty state", "No results so far, because nothing is posted yet."],
    ["the reader's own users", "Your users are already used to copy and paste."],
    ["a product mechanism", "After 24 hours PostBeacon asks what you saw."],
    ["results appearing in the app", "Early results show up in the Timeline tab."],
    ["a technical response", "The response was a 500 until the timeout was fixed."],
    ["a product walkthrough", "Our beta shows a plan in two requests."],
    ["where reports go", "Users reported issues go to GitHub."],
    ["an open question to readers", "How long before replies pick up for you?"],
    ["a waiting-list invitation", "Sign up and tell us which channel to test first."],
  ])("allows %s", (_name, body) => {
    expect(codes(body)).not.toContain("invented-result");
  });

  it.each([
    "After 48 hours we saw 14 replies from founders",
    "Since launching, signups have doubled",
    "Early users told us the fact ledger is the best part",
    "Early results show the short hook wins",
  ])("allows a verified fact stating the same result: %s", (claim) => {
    expect(codes(`${claim}.`, [fact(claim)])).not.toContain("invented-result");
  });

  it("does not accept an inferred fact as support", () => {
    const inferred: Fact = {
      ...fact("Since launching, signups have doubled"),
      status: "inferred",
    };
    expect(codes("Since launching, signups have doubled.", [inferred])).toContain(
      "invented-result"
    );
  });

  it("still catches an unsupported report when an earlier one is verified", () => {
    const confirmed = fact("Early users told us the fact ledger is the best part");
    expect(
      codes(
        "Early users told us the fact ledger is the best part. Since launching, signups have doubled.",
        [confirmed]
      )
    ).toContain("invented-result");
  });
});

describe("auditDraftSafety — absolute promises", () => {
  const cron: ProductProfile = {
    ...profile,
    name: "Cronwise",
    tagline: "Know when a cron job dies",
    valueProp: "Get told when a scheduled job stops checking in",
    audience: "Solo developers",
    differentiators: ["One-line setup"],
    features: ["Slack alerts", "100% open source agent"],
    category: "developer tools",
  };
  const codes = (body: string, facts: Fact[] = [], product = cron) =>
    auditDraftSafety(post(body, "Cron monitoring"), facts, product).issues.map(
      (item) => item.code
    );

  it.each([
    "Guaranteed to catch every dead job.",
    "Cronwise never fails.",
    "A risk-free way to run backups.",
    "It works every time.",
    "100% of dead jobs are caught.",
  ])("blocks %s", (body) => {
    expect(codes(body)).toContain("unsupported-guarantee");
  });

  it.each([
    ["a negated guarantee", "Cronwise can't guarantee a job ran correctly."],
    ["no guarantees", "No guarantees: it only knows the ping did not arrive."],
    ["a claim the profile states", "The agent is 100% open source."],
    ["the documented soft claim", "It eliminates the guesswork of cron monitoring."],
    ["ordinary product copy", "You get told on Slack when a job stops checking in."],
  ])("allows %s", (_name, body) => {
    expect(codes(body)).not.toContain("unsupported-guarantee");
  });

  it("allows a guarantee the ledger verifies", () => {
    const claim = "30-day money-back guarantee on every paid plan";
    expect(
      codes("Every paid plan has a 30-day money-back guarantee.", [fact(claim)])
    ).not.toContain("unsupported-guarantee");
  });

  it("leaves regulated products to the existing high-risk check, without a duplicate", () => {
    const found = codes("Guaranteed to protect your portfolio.", [], profile);
    expect(found).toContain("regulated-outcome");
    expect(found).not.toContain("unsupported-guarantee");
  });
});
