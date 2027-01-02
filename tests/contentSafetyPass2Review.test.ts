import { describe, expect, it } from "vitest";
import { auditDraftSafety } from "@/lib/contentSafety";
import type { DraftSafetyCode } from "@/lib/contentSafety";
import type { Fact, ProductProfile } from "@/lib/types";
import { costGrowth } from "./helpers/costGrowth";

// Every sentence an independent review executed against the second truth-gate
// pass. Precision wins: an honest founder is never blocked by a new rule, a
// hole may stay open. Each line is pinned the way the review stated it.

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

describe("a fact supports a traction claim only if it affirms it, about this product", () => {
  it.each([
    "Cronwise does not have 10,000 users.",
    "Cronwise never had 10,000 users.",
    "Cronwise has fewer than 10,000 users.",
    "Our goal is 10,000 users.",
    "Cronwise wants 10,000 users by 2028.",
    "Datadog has 10,000 users.",
    "Cronwise can support 10,000 users per workspace.",
    "Plans start at 10,000 users.",
    "Users: 10,000 pings per month.",
    "A competitor is trusted by 10,000 users.",
  ])("'Trusted by 10,000 users.' is not carried by: %s", (stated) => {
    expect(codes("Trusted by 10,000 users.", [stated])).toContain("unsupported-metric");
    expect(codes("Trusted by ten thousand users.", [stated])).toContain(
      "unsupported-metric"
    );
  });

  it.each(["Cronwise is not used by 40 teams.", "Cronwise lost 40 teams."])(
    "'40 teams use it.' is not carried by: %s",
    (stated) => {
      expect(codes("40 teams use it.", [stated])).toContain("unsupported-metric");
    }
  );

  it("does not let another product's fact carry half of a sentence", () => {
    const facts = ["Cronwise has 10,000 users.", "Datadog operates in 40 countries."];
    expect(codes("We have 10,000 users in 40 countries.", facts)).toContain(
      "unsupported-metric"
    );
    expect(codes("Cronwise has 10,000 users in 40 countries.", facts)).toContain(
      "unsupported-metric"
    );
  });

  it("lets a fact about another product carry a sentence about that product", () => {
    const stated = "Datadog has 10,000 customers.";
    expect(codes("Datadog has 10,000 customers. I have four.", [stated])).toEqual([]);
    expect(codes("We have 10,000 customers.", [stated])).toContain("unsupported-metric");
  });

  it("knows the product under a spaced or longer name", () => {
    const spaced = { ...profile, name: "Cron Wise" };
    const audit = (body: string, stated: string) =>
      auditDraftSafety({ hook: "Cron monitoring", body }, [fact(stated)], spaced).issues;
    expect(audit("We have 10,000 users.", "CronWise has 10,000 users.")).toEqual([]);
    expect(audit("We have 10,000 users.", "Cronwise.dev has 10,000 users.")).toEqual([]);
  });

  it("still lets two of the product's own facts carry one sentence", () => {
    const facts = ["Cronwise has 10,000 users.", "Cronwise is used in 40 countries."];
    expect(codes("Cronwise has 10,000 users in 40 countries.", facts)).toEqual([]);
    // Neither fact alone states both figures.
    expect(codes("Cronwise has 10,000 users in 40 countries.", [facts[0]])).toContain(
      "unsupported-metric"
    );
    expect(codes("Cronwise has 10,000 users in 40 countries.", [facts[1]])).toContain(
      "unsupported-metric"
    );
  });

  it.each<[string, string]>([
    ["Trusted by ten thousand users.", "Cronwise has 10,000 users."],
    ["Trusted by 10,000 users.", "Trusted by 10,000 users worldwide."],
    ["Cronwise does not have 10,000 users yet.", "Cronwise does not have 10,000 users."],
    ["40 teams use it.", "Cronwise is used by 40 teams."],
    ["In May, we passed 10,000 users.", "In May, Cronwise passed 10,000 users."],
    ["We have 10,000 users.", "Cronwise never lost a job and has 10,000 users."],
    [
      "We have 10,000 users.",
      "When it launched on Product Hunt, Cronwise had 10,000 users.",
    ],
    ["We have 10,000 users.", "Anyone can sign up; Cronwise has 10,000 users."],
    ["2,000 downloads in week one.", "The CLI passed 2,000 downloads in its first week."],
    ["We have 10,000 users.", "Datadog is expensive, so Cronwise has 10,000 users."],
  ])("passes %s", (body, stated) => {
    expect(codes(body, [stated])).toEqual([]);
  });
});

describe("quantities about other products or the world", () => {
  it.each([
    "Thousands of teams already run cron on a single VPS.",
    "Millions of developers already know cron is fragile.",
    "Cron is everywhere. Millions of developers use it.",
    "Bash is ugly, but thousands of teams rely on it.",
    "Linux is used by millions of developers.",
    "Python is used by 8 million developers.",
    "GitHub Actions is used by over 500,000 developers.",
    "Slack is trusted by 200,000 companies, so I send alerts there.",
    "Postgres is used by thousands of companies and it still has no built-in cron monitor.",
    "Datadog serves thousands of customers, I serve about five.",
    "I joined thousands of developers in complaining about cron.",
    "It can serve thousands of users from one $5 VPS.",
    "It has thousands of users in the load-test fixture, none real.",
    // Found by probing after the review.
    "I've got dozens of users' worth of feedback to read, all from friends.",
    "We have hundreds of people to thank, mostly on Stack Overflow.",
    "Join thousands of developers who are tired of YAML.",
    "I have thousands of cron jobs and no idea which ones run.",
    "We built this for the thousands of developers who still run cron by hand.",
  ])("passes %s", (body) => {
    expect(codes(body)).toEqual([]);
  });

  // Main blocks these two under another code (a limitation, a result); the
  // quantity rule adds nothing to them.
  it.each([
    "Hundreds of companies already pay Datadog for this, I can't afford it.",
    "It serves hundreds of teams' worth of pings on one box in my load test.",
  ])("reads no traction figure in %s", (body) => {
    expect(codes(body)).not.toContain("unsupported-metric");
  });

  it.each([
    "We have ten thousand users.",
    "I have thousands of users.",
    "Cronwise has thousands of users.",
    "Cronwise is trusted by thousands of developers.",
    "Thousands of developers trust Cronwise.",
    "Thousands of teams rely on us.",
    "Thousands of users.",
    "Trusted by thousands of teams.",
    "Thousands of users rely on Cronwise.",
    "Join thousands of developers.",
    "Join thousands of developers who already use Cronwise.",
  ])("still blocks what is plainly about this product: %s", (body) => {
    expect(codes(body)).toContain("unsupported-metric");
  });

  it("reads the audience-noun threshold at 1,000", () => {
    expect(codes("999 developers use Cronwise.")).toEqual([]);
    expect(codes("1,000 developers use Cronwise.")).toContain("unsupported-metric");
  });
});

describe("product behaviour and plain statements the new rules must not touch", () => {
  it.each([
    // a saving
    "It will save 30 days of run history.",
    "Cronwise will save 90 days of logs on the paid plan.",
    "It will save you months of history on the paid plan.",
    "Cronwise will save hours of logs, compressed.",
    "You will save thousands of rows per export.",
    "It'll save hundreds of records per batch.",
    "It will auto save every few hours.",
    "You will save your team hours of onboarding docs to disk.",
    "I think it will save me hours, I don't know about you.",
    "It will not save you hours.",
    // a result
    "It doubles the retention period on the paid plan.",
    "Cronwise doubles log retention to 60 days on Pro.",
    "It doubles your retention window to 60 days.",
    "Cronwise doubles clicks needed if you skip the CLI, sorry.",
    "Usage goes up with it because you add more checks.",
    "Signups go up with us, or they don't, I can't tell yet.",
    // scarcity
    "Seats are limited on the free plan.",
    "Seats are limited by plan: 3 on Free, 10 on Pro.",
    "Licenses are limited per machine.",
    "Invites are limited because I onboard everyone by hand.",
    "I have 20 beta spots left.",
    "I have 4 onboarding slots left this week, reply if you want one.",
    "There are 3 spots left in Thursday's onboarding call.",
    "There are 10 invites left for the private beta, you can have one.",
    "Two seats left in the workshop on Friday.",
    "Two places left on Thursday's call.",
    "A few slots left on my calendar this week if you want a walkthrough.",
    "Slots are running out of memory in the old scheduler.",
    "Copies are going fast to the backup server.",
    "Only 2 invites left in my account, the page says.",
    // praise
    "People love this kind of minimal tool, or so I'm told.",
    "People love this idea in theory but nobody pays for monitoring.",
    "Developers love it or hate it, there's no middle with cron.",
    "Developers love the tool they already know.",
    "Everyone loves the product demo, nobody reads the docs.",
    "Everyone loves this until they see the YAML.",
    "Teams love the tool that pages them less, in theory.",
    "People love us or ignore us, mostly ignore.",
    "Founders love us indie tools for about a week.",
    "Customers love this about Stripe: the docs.",
    "Early users love to break things, please do.",
    "Our users say they want webhooks next.",
    "Our beta testers say it is confusing to set up.",
    'Our customers say this a lot: "why not systemd?"',
    "First users say it crashed on Windows.",
  ])("passes %s", (body) => {
    expect(codes(body)).toEqual([]);
  });

  it.each<[string, DraftSafetyCode]>([
    ["This will save you hours.", "unsupported-saving"],
    ["Cronwise will save your team 10 hours a week.", "unsupported-saving"],
    ["Signups double because of it.", "invented-result"],
    ["Cronwise doubles your signups.", "invented-result"],
    ["Only 5 spots left!", "unsupported-scarcity"],
    ["Seats are filling up fast.", "unsupported-scarcity"],
    ["People love it.", "unsupported-social-proof"],
    ["Early users say it saves hours.", "unsupported-social-proof"],
  ])("still blocks %s", (body, code) => {
    expect(codes(body)).toContain(code);
  });
});

describe("honest sentences with a matching fact", () => {
  it.each<[string, string]>([
    ["We made $4,000 in revenue last month.", "Revenue last month: $4,000"],
    ["$4,000 in revenue.", "Revenue last month was $4,000."],
    ["It isn't free past 5 jobs.", "Free for 5 jobs, $9/mo past that."],
    ["It only supports cron-style schedules.", "Cronwise supports cron-style schedules."],
    ["It currently supports only Slack and email.", "Alerts are sent to Slack and email."],
    ["People love it.", "Users love Cronwise."],
    ["Our users love it.", 'A review on the page says: "I love Cronwise".'],
    ["More than a thousand users.", "Cronwise has 1,200 users."],
  ])("passes %s", (body, stated) => {
    expect(codes(body, [stated])).toEqual([]);
  });

  it("does not take a denial for praise, or a smaller figure for a larger one", () => {
    expect(codes("People love it.", ["Users do not love Cronwise."])).toContain(
      "unsupported-social-proof"
    );
    expect(codes("More than a thousand users.", ["Cronwise has 900 users."])).toContain(
      "unsupported-metric"
    );
  });
});

describe("figures that only end in zeros, and characters drawn as a gap", () => {
  it.each([
    "We have 1'000 users.",
    "We have 1\u066c000 users.",
    "Trusted by l0,000 users.",
    "We have 10k\u3164users.",
    "We have 10k\u3164 users.",
    "10k\u3164paying\u3164customers.",
  ])("blocks %j", (body) => {
    expect(codes(body)).toContain("unsupported-metric");
  });

  it("still passes a real zero", () => {
    expect(codes("It has 0 users so far.")).toEqual([]);
    expect(codes("I have 0 users right now.")).toEqual([]);
  });

  it("maps look-alike letters only in a word that is otherwise Latin", () => {
    // Cyrillic "теам" followed by two letters that have no Latin twin: a
    // Russian-looking word, not "team".
    expect(codes("10k \u0442\u0435\u0430\u043c\u0436\u044b.")).toEqual([]);
    expect(codes("10k \u0442\u0435\u0430\u043c\u0455.")).toContain("unsupported-metric");
  });
});

describe("a claim with a question tagged on, a condition, and the clause of an excuse", () => {
  it.each<[string, DraftSafetyCode]>([
    ["Only 3 spots left, want one?", "unsupported-scarcity"],
    ["This will save you hours, want to try?", "unsupported-saving"],
    ["People love it, want to try?", "unsupported-social-proof"],
  ])("blocks %s", (body, code) => {
    expect(codes(body)).toContain(code);
  });

  it.each([
    "Will this save you hours?",
    "Do people love it, or is it just me?",
    "Are only 3 spots left, or did I miscount?",
  ])("passes the real question: %s", (body) => {
    expect(codes(body)).toEqual([]);
  });

  it.each([
    "If people love it we will keep building.",
    "If only 5 spots left shows on the page the counter works.",
    "Unless this will save you hours there is no reason to switch.",
  ])("passes the condition: %s", (body) => {
    expect(codes(body)).toEqual([]);
  });

  it.each<[string, DraftSafetyCode]>([
    ["If you run cron, people love it.", "unsupported-social-proof"],
    ["If you run cron, this will save you hours.", "unsupported-saving"],
    ["If you are quick, only 5 spots left.", "unsupported-scarcity"],
  ])("blocks a claim after the condition's clause: %s", (body, code) => {
    expect(codes(body)).toContain(code);
  });

  it.each<[string, DraftSafetyCode]>([
    ["I'm not selling anything, people love it.", "unsupported-social-proof"],
    ["I won't oversell, this will save you hours.", "unsupported-saving"],
    ["The page shows a counter, only 5 spots left.", "unsupported-scarcity"],
  ])("reads the excuse from the claim's own clause: %s", (body, code) => {
    expect(codes(body)).toContain(code);
  });
});

describe("the gate stays fast on a long repeated claim", () => {
  // The work must grow with the text, not with its square: four times the
  // text may cost at most eight times the work (a quadratic step costs 16).
  // The fastest of several runs is compared, so a busy machine cannot fail it.
  it.each<[string, (times: number) => string, number]>([
    ["figures in one sentence", (times) => "10k users, ".repeat(times), 4500],
    [
      "a tagged question",
      (times) => `${"only 3 spots left, ".repeat(times)}want one?`,
      2600,
    ],
    [
      "another product, sentence after sentence",
      (times) => "Datadog has 10k users. ".repeat(times),
      2100,
    ],
  ])("%s", (_name, draft, times) => {
    const growth = costGrowth((size) => {
      const body = draft(size);
      const facts = [
        "Cronwise has 10,000 users in 40 countries.",
        body.slice(0, 20000),
      ].map(fact);
      // A new ledger each run, so every run does the work.
      return () => auditDraftSafety({ hook: "Cron monitoring", body }, [...facts], profile);
    }, times);
    expect(growth).toBeLessThan(8);
  });
});
