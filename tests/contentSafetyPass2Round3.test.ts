import { describe, expect, it } from "vitest";
import { auditDraftSafety } from "@/lib/contentSafety";
import type { DraftSafetyCode } from "@/lib/contentSafety";
import type { Fact, ProductProfile } from "@/lib/types";
import { costGrowth } from "./helpers/costGrowth";

// The second independent review of the truth gate's second pass. A frame the
// draft adds to a figure ("Trusted by", "… use it") is carried only by a fact
// that plainly says how many use this product; praise, a short supply and a
// saving only by a fact that affirms it about this product.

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

const codes = (body: string, facts: string[] = []) =>
  auditDraftSafety({ hook: "Cron monitoring", body }, facts.map(fact), profile).issues.map(
    (issue) => issue.code
  );

describe("a frame the draft adds needs a fact that plainly states the figure", () => {
  const NOT_PLAIN = [
    // past or lapsed
    "Cronwise used to have 10,000 users.",
    "Cronwise had 10,000 users last year.",
    "Cronwise once had 10,000 users.",
    "The founder's previous startup had 10,000 users.",
    // a goal, or not reached
    "Cronwise is targeting 10,000 users.",
    "Cronwise expects 10,000 users by June.",
    "Cronwise needs 10,000 users to break even.",
    "Cronwise is yet to reach 10,000 users.",
    "Cronwise failed to reach 10,000 users.",
    "Cronwise is far from 10,000 users.",
    "Cronwise has nowhere near 10,000 users.",
    // an upper bound or a capacity
    "Cronwise has under 10,000 users.",
    "Cronwise has at most 10,000 users.",
    "Cronwise has as many as 10,000 users.",
    "Cronwise has nearly 10,000 users.",
    "Cronwise has almost 10,000 users.",
    "Cronwise scales to 10,000 users.",
    "Limit: 10,000 users.",
    // denied or doubted
    "Cronwise claims to have 10,000 users.",
    "It is false that Cronwise has 10,000 users.",
    "Does Cronwise have 10,000 users?",
    "Cronwise has 10,000 users? Not yet.",
    // about something else
    "Cronwiser has 10,000 users.",
    "Cronwise's parent company has 10,000 users.",
    "cronitor has 10,000 users.",
    "healthchecks.io has 10,000 users.",
    "The market leader has 10,000 users.",
    "Cronitor, which Cronwise competes with, has 10,000 users.",
    "Cronwise competes with a tool that has 10,000 users.",
    "Cronwise integrates with Slack, which has 10,000 users in our city.",
    "Our Discord has 10,000 users.",
    "The founder's newsletter has 10,000 users.",
    "Cronwise has 10,000 users on its waitlist.",
    "Cronwise emailed 10,000 users of other tools.",
    "Cronwise imported 10,000 users from a test fixture.",
    '"We have 10,000 users," says a competitor\'s page.',
  ];

  it.each(NOT_PLAIN)("'Trusted by 10,000 users.' is not carried by: %s", (stated) => {
    expect(codes("Trusted by 10,000 users.", [stated])).toContain("unsupported-metric");
  });

  it.each(NOT_PLAIN)("'Over 10,000 users trust us.' is not carried by: %s", (stated) => {
    expect(codes("Over 10,000 users trust us.", [stated])).toContain("unsupported-metric");
  });

  it.each<[string, string]>([
    ["40 teams use it.", "Cronwise was used by 40 teams in 2019."],
    ["40 teams use it.", "40 teams stopped using Cronwise."],
    ["40 teams use it.", "40 teams tried Cronwise and left."],
    ["500 teams use it.", "500 teams signed up for the waitlist."],
    ["500 teams use it.", "500 teams visited the landing page."],
    ["500 teams use it.", "The waitlist has 500 teams."],
    ["Trusted by 500 teams.", "500 teams have been emailed."],
    ["We serve 500 teams.", "Cronwise is targeting 500 teams."],
    ["We serve 500 teams.", "Target: 500 teams."],
    ["We serve 500 teams.", "Roadmap: 500 teams by 2027."],
    ["We serve 500 teams.", "500 teams is the dream."],
    ["We serve 500 teams.", "Cronwise served 500 teams before the shutdown."],
  ])("%s is not carried by: %s", (body, stated) => {
    expect(codes(body, [stated])).toContain("unsupported-metric");
  });

  it.each<[string, string]>([
    ["Trusted by 10,000 users.", "Cronwise has 10,000 users."],
    ["Trusted by 10,000 users.", "Cronwise has over 10,000 users."],
    ["Trusted by 10,000 users.", "Cronwise has about 10,000 users."],
    ["Trusted by 10,000 users.", "We have 10,000 users."],
    ["Trusted by 10,000 users.", "10,000 users."],
    ["Trusted by 10,000 users.", "In May, Cronwise passed 10,000 users."],
    ["Trusted by 10,000 users.", "Cronwise is used by 10,000 users in 40 countries."],
    ["Trusted by 10,000 users.", "Users: 10,000"],
    ["Over 10,000 users trust us.", "Cronwise has over 10,000 users."],
    ["Over 10,000 users trust us.", "More than 10,000 users rely on Cronwise."],
    ["40 teams use it.", "Cronwise is used by 40 teams."],
    ["40 teams use it.", "40 teams use Cronwise."],
    ["Trusted by 500 teams.", "Cronwise has 500 teams on the free plan."],
    ["Used in 40 countries by 10,000 users.", "Cronwise has 10,000 users in 40 countries."],
  ])("%s is carried by the plain fact: %s", (body, stated) => {
    expect(codes(body, [stated])).toEqual([]);
  });

  it("lets a fact carry its own words", () => {
    expect(codes("A new first line. By 12 teams.", ["By 12 teams."])).toEqual([]);
    expect(
      codes("The free tier covers 20 jobs\nfor 3 users.", [
        "The free tier covers 20 jobs for 3 users.",
      ])
    ).toEqual([]);
    expect(
      codes("Cronwise is targeting 500 teams.", ["Cronwise is targeting 500 teams."])
    ).toEqual([]);
  });

  it("leaves what main accepts for 'We have N users.' alone", () => {
    expect(codes("We have 10,000 users.", ["Cronwise has 10,000 users."])).toEqual([]);
    expect(
      codes("We had 10,000 users last year.", ["Cronwise had 10,000 users last year."])
    ).toEqual([]);
    expect(
      codes("Our Discord has 10,000 users.", ["Our Discord has 10,000 users."])
    ).toEqual([]);
  });
});

describe("a goal does not carry the second figure of a sentence", () => {
  it.each<[string, string[]]>([
    ["300 customers and $4k MRR.", ["Cronwise has 300 customers.", "The goal is $4k MRR."]],
    [
      "We have 300 customers, $4k MRR.",
      ["Cronwise has 300 customers.", "The goal is $4k MRR."],
    ],
    [
      "We have 10,000 users and $50k MRR.",
      ["Cronwise has 10,000 users.", "Our goal is $50k MRR."],
    ],
    [
      "We have 10,000 users and $50k MRR.",
      ["Cronwise has 10,000 users.", "We want $50k MRR."],
    ],
    [
      "We have 10,000 users and $50k MRR.",
      ["Cronwise has 10,000 users.", "Cronwise will reach $50k MRR."],
    ],
    [
      "We have 10,000 users in 40 countries.",
      ["Cronwise has 10,000 users.", "Cronwise wants to reach 40 countries."],
    ],
  ])("blocks %s", (body, facts) => {
    expect(codes(body, facts)).toContain("unsupported-metric");
  });

  it("still passes two affirmed figures, and a goal stated as a goal", () => {
    expect(
      codes("We have 10,000 users and $50k MRR.", [
        "Cronwise has 10,000 users.",
        "Cronwise has $50k MRR.",
      ])
    ).toEqual([]);
    expect(
      codes("Our goal is 300 customers and $4k MRR.", [
        "The goal is 300 customers.",
        "The goal is $4k MRR.",
      ])
    ).toEqual([]);
  });
});

describe("'more than' needs more", () => {
  it("does not pass on the same figure", () => {
    const stated = ["Cronwise is used by 40 teams."];
    expect(codes("More than 40 teams use it.", stated)).toContain("unsupported-metric");
    expect(codes("Over 40 teams use it.", stated)).toContain("unsupported-metric");
    expect(codes("More than 30 teams use it.", stated)).toEqual([]);
    expect(codes("More than 39 teams use it.", stated)).toEqual([]);
    expect(codes("At least 40 teams use it.", stated)).toEqual([]);
  });

  it("passes when the fact says more than, or states a larger figure", () => {
    expect(
      codes("More than 40 teams use it.", ["Cronwise is used by more than 40 teams."])
    ).toEqual([]);
    expect(codes("More than 40 teams use it.", ["Cronwise is used by 41 teams."])).toEqual(
      []
    );
  });
});

describe("praise, a short supply and a saving need an affirming fact about this product", () => {
  it.each<[string, string, DraftSafetyCode]>([
    ["People love it.", "Users do not love Cronwise.", "unsupported-social-proof"],
    ["People love it.", "Nobody loves Cronwise yet.", "unsupported-social-proof"],
    ["People love it.", "Users love Datadog.", "unsupported-social-proof"],
    ["People love it.", "We hope users love Cronwise.", "unsupported-social-proof"],
    ["People love it.", "Do users love Cronwise?", "unsupported-social-proof"],
    ["People love it.", "Users used to love Cronwise.", "unsupported-social-proof"],
    [
      "People love it.",
      "Users would love Cronwise if it had SSO.",
      "unsupported-social-proof",
    ],
    ["People love it.", "Users love Cronwise's competitor.", "unsupported-social-proof"],
    [
      "Our users love it.",
      '"I love Datadog" - a user review on the page.',
      "unsupported-social-proof",
    ],
    [
      "Our users love it.",
      '"I don\'t love Cronwise" - a user review on the page.',
      "unsupported-social-proof",
    ],
    ["Customers love it.", "Customers love Datadog.", "unsupported-social-proof"],
    ["People love it.", "Datadog is loved by its users.", "unsupported-social-proof"],
    [
      "This will save you 10 hours a week.",
      "Cronwise will not save you 10 hours a week.",
      "unsupported-saving",
    ],
    [
      "This will save you 10 hours a week.",
      "Datadog saves teams 10 hours a week.",
      "unsupported-saving",
    ],
    [
      "This will save you 10 hours a week.",
      "Our goal is to save teams 10 hours a week.",
      "unsupported-saving",
    ],
    [
      "This will save you hours.",
      "Cronwise does not save teams hours.",
      "unsupported-saving",
    ],
    ["Only 3 spots left.", "Datadog's beta has only 3 spots left.", "unsupported-scarcity"],
    ["Only 3 spots left.", "There are not only 3 spots left.", "unsupported-scarcity"],
  ])("%s blocks with: %s", (body, stated, code) => {
    expect(codes(body, [stated])).toContain(code);
  });

  it.each<[string, string]>([
    ["People love it.", "Users love Cronwise."],
    ["People love it.", "Cronwise is loved by its users."],
    ["People love it.", "Customers love our alerts."],
    ["This will save you hours.", "Teams report 5 hours saved per week."],
    ["Our users love it.", 'A review on the page says: "I love Cronwise".'],
    ["Early users say it saves hours.", "Early users say it saves hours every week."],
    ["This will save you 10 hours a week.", "Cronwise saves teams 10 hours a week."],
    ["This will save you hours.", "Cronwise saves teams hours every week."],
    ["Only 3 spots left.", "Only 3 spots left in the beta."],
    ["Only 3 spots left.", "The beta has 3 spots left."],
  ])("%s passes with: %s", (body, stated) => {
    expect(codes(body, [stated])).toEqual([]);
  });
});

describe("honest sentences the new rules must leave alone", () => {
  it.each([
    "Thousands of teams use it. I mean cron, not my tool.",
    "Cron is old.\nThousands of teams use it.\nMine did too.",
    '"This will save you 10 hours a week" is the kind of line I refuse to write.',
    "Nobody can promise it will save you hours.",
    "Datadog says it will save you hours, their invoice says otherwise.",
    "I doubt it will save you days.",
    "Only 1 slot left in the default alert rotation if you add four people.",
  ])("passes %j", (body) => {
    expect(codes(body)).toEqual([]);
  });
});

describe("the gate stays fast while a founder types", () => {
  const claims = [
    "Users love Cronwise.",
    ...Array.from({ length: 59 }, (_unused, at) =>
      `Cronwise fact ${at} says that alerts go out when a scheduled job misses. `
        .repeat(7)
        .trim()
    ),
  ];

  it("checks a long run of supported praise against many long facts", () => {
    const post = { hook: "Cron monitoring", body: "Users love it!\n".repeat(400) };
    expect(auditDraftSafety(post, claims.map(fact), profile).issues).toEqual([]);
    // Four times the praise may cost at most eight times the work. The
    // fastest of several runs is compared, so a busy machine cannot fail it.
    const growth = costGrowth((lines) => {
      const body = "Users love it!\n".repeat(lines);
      const facts = claims.map(fact);
      // A new ledger each run, so every run does the work.
      return () => auditDraftSafety({ hook: "Cron monitoring", body }, [...facts], profile);
    }, 400);
    expect(growth).toBeLessThan(8);
  });

  it("judges the same draft against the same ledger once", () => {
    let read = 0;
    const facts = claims.map((claim) => {
      const counted = fact(claim);
      Object.defineProperty(counted, "claim", {
        enumerable: true,
        get: () => {
          read += 1;
          return claim;
        },
      });
      return counted;
    });
    const post = { hook: "Cron monitoring", body: "Only 3 spots left." };
    const first = auditDraftSafety(post, facts, profile, "twitter");
    const afterFirst = read;
    expect(afterFirst).toBeGreaterThan(0);
    const second = auditDraftSafety({ ...post }, facts, profile, "twitter");
    expect(read).toBe(afterFirst);
    expect(second).toEqual(first);
    // A caller may change its copy without changing the next caller's.
    second.issues.length = 0;
    expect(auditDraftSafety(post, facts, profile, "twitter")).toEqual(first);
    // Another draft, platform, ledger or profile is judged afresh.
    auditDraftSafety({ ...post, body: "Only 4 spots left." }, facts, profile, "twitter");
    const afterEdit = read;
    expect(afterEdit).toBeGreaterThan(afterFirst);
    auditDraftSafety(post, [...facts], profile, "twitter");
    const afterLedger = read;
    expect(afterLedger).toBeGreaterThan(afterEdit);
    auditDraftSafety(post, facts, { ...profile }, "twitter");
    expect(read).toBeGreaterThan(afterLedger);
  });
});
