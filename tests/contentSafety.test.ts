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

describe("auditDraftSafety — honest copy the blocking checks must let through", () => {
  const cron: ProductProfile = {
    name: "Cronwise",
    tagline: "Cron monitoring",
    valueProp: "Alerts when cron jobs fail",
    audience: "developers",
    differentiators: [],
    features: ["Slack alerts"],
    tone: "direct",
    category: "devtools",
    publisherVoice: "founder",
  };
  const codes = (body: string, facts: Fact[] = [], product = cron) =>
    auditDraftSafety({ hook: "", body }, facts, product).issues.map((item) => item.code);

  it.each([
    "Works 100% offline.",
    "No signup, 100% client-side.",
    "Cronwise is 100% open source.",
    "It is 100% free during beta.",
    "Your data stays 100% on your device.",
    "100% of the code is on GitHub.",
    "When your CPU hits 100% the job stalls.",
    "我们的产品 100% 开源。",
  ])("reads a bare 100%% as a description: %s", (body) => {
    expect(codes(body)).toEqual([]);
  });

  it("reads a bare 100% as a description for a regulated product too", () => {
    expect(
      codes("100% open source portfolio tracker.", [], {
        ...cron,
        category: "investing tools",
        tagline: "portfolio tracker",
      })
    ).toEqual([]);
  });

  it.each([
    "Cronwise has 100% uptime.",
    "It works 100% of the time.",
    "Delivery is 100% guaranteed.",
    "100% of dead jobs are caught.",
    "Guaranteed to catch every dead job.",
    "We guarantee results.",
    "You get guaranteed replies.",
    "Try it risk-free.",
    "Cronwise never fails.",
    "A job that can't fail.",
    "Don't worry, it's guaranteed.",
  ])("still blocks an absolute outcome: %s", (body) => {
    expect(codes(body)).toContain("unsupported-guarantee");
  });

  it.each([
    "I can’t guarantee anything.",
    "I can't guarantee anything.",
    "We don’t guarantee uptime.",
    "Nothing is guaranteed.",
    "Guaranteed delivery is not something cron gives you.",
    "What does cron guarantee? Nothing.",
    "Is a reply guaranteed? No.",
    "I am not going to tell you this is guaranteed.",
    "It's foolproof? No. It misses jobs that hang.",
    "The retry never fails silently: you get a Slack message.",
    "A job that can't fail silently.",
    "The queue guarantees at-least-once delivery.",
    "The type system guarantees memory safety.",
    "We do not offer a 100% uptime SLA.",
  ])(
    "does not read a denial, a question or a technical property as a promise: %s",
    (body) => {
      expect(codes(body)).toEqual([]);
    }
  );

  it("lets a product named like a promise say its own name", () => {
    expect(
      codes("Guaranteed helps teams track warranties.", [], {
        ...cron,
        name: "Guaranteed",
        tagline: "Warranty tracker",
      })
    ).toEqual([]);
    expect(
      codes("Risk-Free is a compliance checklist.", [], { ...cron, name: "Risk-Free" })
    ).toEqual([]);
    expect(
      codes("Guaranteed is risk-free.", [], { ...cron, name: "Guaranteed" })
    ).toContain("unsupported-guarantee");
  });

  it("judges fact support on the clause that makes the claim", () => {
    expect(
      codes(
        "Everything runs 100% locally on your machine, so your cron expressions never leave the laptop.",
        [fact("Runs 100% locally")]
      )
    ).toEqual([]);
    const moneyBack = [fact("30-day money-back guarantee")];
    const body =
      "Every annual and monthly plan is backed by a 30-day money-back guarantee, so trying it costs nothing.";
    expect(codes(body, moneyBack)).toEqual([]);
    expect(codes(body)).toContain("unsupported-guarantee");
    // A verified guarantee does not cover a different promise in the next clause.
    expect(
      codes("It has a 30-day money-back guarantee, and it never fails.", moneyBack)
    ).toContain("unsupported-guarantee");
    // A fact that guarantees nothing is not support for one.
    expect(
      codes("Slack alerts are guaranteed to arrive on time.", [
        fact("Slack alerts arrive when a job stops"),
      ])
    ).toContain("unsupported-guarantee");
  });

  it.each([
    "I can't promise it will fix that.",
    "I can’t promise it will fix that.",
    "I cannot say it will work for you.",
    "We can't know how your scheduler behaves.",
  ])("does not read the writer's disclaimer as a product limitation: %s", (body) => {
    expect(codes(body)).toEqual([]);
  });

  it.each([
    "It can't monitor Windows scheduled tasks.",
    "It can’t monitor Windows scheduled tasks.",
    "Cronwise doesn’t support Kubernetes CronJobs yet.",
    "We can't monitor jobs behind a VPN.",
  ])("still blocks an unverified product limitation: %s", (body) => {
    expect(codes(body)).toEqual(["unsupported-limitation"]);
  });

  it.each([
    "Know the moment traffic is up.",
    "Alerts when error rate or usage is up.",
    "See when usage increased across jobs.",
    "See which signups increased after a deploy.",
    "Know when sales is up or down.",
    "Has your traffic doubled and broken your cron?",
    "When users signed up they get a webhook URL.",
    "Users have reported bugs by email until now.",
    "Most users are already paying for a monitor.",
    "Email clients have already rendered this differently.",
    "Customers have signed up for worse.",
    "In two weeks I had a working prototype.",
    "After a few days, I had a script that pinged Slack.",
    "Within a few days we had to rewrite the scheduler.",
    "My tests show green but prod is down. Sound familiar?",
    "Early feedback is in the README.",
    "Run it in a test environment first.",
  ])("does not read capability or builder copy as a result: %s", (body) => {
    expect(codes(body)).toEqual([]);
  });

  it.each([
    "After 48 hours we saw founders reply in the thread.",
    "72 hours later, we had a full inbox.",
    "After a week we had 14 new replies.",
    "We got 14 replies from the first post.",
    "Our tests show founders skip long posts.",
    "Early results show the short hook wins.",
    "Early results are in.",
    "Since launching, signups have doubled.",
    "Signups have already tripled.",
    "Traffic is up this week.",
    "Users are already reporting fewer missed posts.",
    "Early users told us the ledger is the best part.",
    "Our customers have already switched.",
    "The response has been overwhelming.",
    // A future marker or a trigger word in another clause does not cover the report.
    "You will like this - signups doubled last week.",
    "It is going to sound odd but signups doubled last week.",
    "When I checked, signups had doubled.",
  ])("still blocks a reported result: %s", (body) => {
    expect(codes(body)).toContain("invented-result");
  });

  it("checks a long run of future markers in bounded time", () => {
    const started = performance.now();
    expect(codes(`${"will ".repeat(10_000)}, our results`)).toContain("invented-result");
    expect(performance.now() - started).toBeLessThan(150);
  });
});

describe("guarantee negation reaches the promise (M27.3 follow-up)", () => {
  const product = (name: string): ProductProfile => ({ ...DEMO_PROJECT.profile, name });
  const codes = (body: string, name = "Cronwise") =>
    auditDraftSafety(post(body, "Cron monitoring"), [], product(name)).issues.map(
      (item) => item.code
    );

  it.each([
    "No setup and guaranteed results.",
    "Without any config it works every time.",
    "Nothing to install and it never fails.",
    "Not a toy, so results are guaranteed.",
  ])("blocks %s", (body) => {
    expect(codes(body)).toContain("unsupported-guarantee");
  });

  it.each([
    "No guarantees.",
    "Without any guarantee.",
    "I can't guarantee anything.",
    "Nothing is guaranteed.",
    "I am not going to tell you this is guaranteed.",
    "We don't offer a money-back guarantee.",
  ])("passes %s", (body) => {
    expect(codes(body)).not.toContain("unsupported-guarantee");
  });

  it("matches the product name case-sensitively", () => {
    expect(codes("Guaranteed checks your cron jobs.", "Guaranteed")).not.toContain(
      "unsupported-guarantee"
    );
    expect(codes("With Guaranteed, delivery is guaranteed.", "Guaranteed")).toContain(
      "unsupported-guarantee"
    );
  });

  it("stays fast when a one-letter product name repeats", () => {
    const started = performance.now();
    codes("no guarantee ".repeat(4000), "a");
    expect(performance.now() - started).toBeLessThan(500);
  });
});
