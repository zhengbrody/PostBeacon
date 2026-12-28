import { describe, expect, it } from "vitest";
import { auditDraftSafety } from "@/lib/contentSafety";
import type { DraftSafetyCode } from "@/lib/contentSafety";
import { DEMO_PROJECT } from "@/lib/demo";
import type { Fact, ProductProfile } from "@/lib/types";

// Second pass over the truth gate: holes an independent review reproduced on
// main, and honest lines the gate blocked. Every rule here is pinned from both
// sides: what it must block without a verified fact, what a fact clears, and
// the similar honest sentences that must keep passing.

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

const audit = (body: string, facts: string[] = []) =>
  auditDraftSafety({ hook: "Cron monitoring", body }, facts.map(fact), profile);
const codes = (body: string, facts: string[] = []) =>
  audit(body, facts).issues.map((issue) => issue.code);
const issueOf = (body: string, code: DraftSafetyCode, facts: string[] = []) =>
  audit(body, facts).issues.find((issue) => issue.code === code);

const FREE_TIER = "The free tier covers 20 jobs for 3 users.";
const USERS_AND_COUNTRIES = "Cronwise has 10,000 users in 40 countries.";
const UPTIME = "Cronwise guarantees 99.9% uptime.";

describe("characters that hide a claim from the patterns", () => {
  it.each<[string, string, DraftSafetyCode]>([
    ["fullwidth digits", "Trusted by \uff11\uff10k users.", "unsupported-metric"],
    [
      "fullwidth digits and percent",
      "\uff11\uff10\uff10\uff05 uptime.",
      "unsupported-guarantee",
    ],
    ["a zero-width space", "Trusted by 10k us\u200bers.", "unsupported-metric"],
    ["a word joiner", "Trusted by 10k\u2060 users.", "unsupported-metric"],
    ["a soft hyphen", "Guar\u00adanteed results.", "unsupported-guarantee"],
    ["a no-break space in the figure", "10\u00a0000 users trust it.", "unsupported-metric"],
    [
      "Cyrillic letters in a word",
      "Gu\u0430r\u0430nteed results.",
      "unsupported-guarantee",
    ],
    ["a Cyrillic s", "Trusted by 10k u\u0455ers.", "unsupported-metric"],
    [
      "a word spelled only in look-alikes",
      "Trusted by 10k \u0440\u0435\u043e\u0440\u04cf\u0435.",
      "unsupported-metric",
    ],
    ["a combining mark", "Trusted by 10k use\u0301rs.", "unsupported-metric"],
  ])("blocks through %s", (_name, body, code) => {
    expect(codes(body)).toContain(code);
  });

  it("shows the founder their own characters in the excerpt", () => {
    const body = "Trusted by \uff11\uff10k us\u200bers. It monitors cron.";
    expect(issueOf(body, "unsupported-metric")?.excerpt).toBe(
      "Trusted by \uff11\uff10k us\u200bers."
    );
    const curly = "It can\u2019t monitor Windows scheduled tasks.";
    expect(issueOf(curly, "unsupported-limitation")?.excerpt).toBe(curly);
  });

  it("keeps a long excerpt clipped", () => {
    const body = `Trusted by \uff11\uff10k users ${"and friends ".repeat(20)}today.`;
    const excerpt = issueOf(body, "unsupported-metric")?.excerpt ?? "";
    expect(excerpt.startsWith("Trusted by \uff11\uff10k users")).toBe(true);
    expect(excerpt.endsWith("\u2026")).toBe(true);
    expect(excerpt.length).toBe(178);
  });

  it("reads a fact written with the same characters", () => {
    expect(
      codes("Trusted by 10k users.", ["Trusted by \uff11\uff10,\uff10\uff10\uff10 users."])
    ).toEqual([]);
  });

  it.each([
    "\u041f\u0440\u0438\u0432\u0435\u0442, \u043c\u0438\u0440. Cronwise watches your cron jobs.",
    "Caf\u00e9 owners run cron too \ud83d\udc4d\ufe0f.",
    "\u65e5\u672c\u8a9e\u306e\u30c6\u30b9\u30c8\u3002 It pings you when a job is late.",
    "Na\u00efve retries hide failures\u2026 this one doesn\u2019t retry for you.",
  ])("leaves other scripts and marks alone: %s", (body) => {
    const report = audit(body);
    expect(
      report.issues
        .map((issue) => issue.code)
        .filter((code) => code !== "unsupported-limitation")
    ).toEqual([]);
  });
});

describe("quantity claims in words and beside audience nouns", () => {
  it.each([
    "Trusted by ten thousand users.",
    "Thousands of users rely on Cronwise.",
    "Hundreds of teams use Cronwise",
    "10,000 developers",
    "10k people use Cronwise.",
    "Trusted by 10k active users.",
    "Trusted by 10k. Users love it.",
    "We have ten thousand users.",
    "Join 10,000 developers.",
    "Tens of thousands of teams trust Cronwise.",
    "2 million downloads.",
    "40 percent of teams use it daily.",
    "Used by over 500 startups.",
    "Great tool.10k users love it.",
    "It has 0 users so far, but 10k signups.",
    "\ud835\udfcf\ud835\udfcek users trust it.",
    "Trusted by half a million developers.",
  ])("blocks %s", (body) => {
    expect(codes(body)).toContain("unsupported-metric");
  });

  it.each<[string, string]>([
    ["Trusted by ten thousand users.", "Cronwise has 10,000 users."],
    ["Trusted by 10,000 users.", "Cronwise has 10,000 users."],
    ["Cronwise has ten thousand users.", "Cronwise has 10,000 users."],
    ["Thousands of users rely on Cronwise.", "Cronwise has 10,000 users."],
    ["Trusted by thousands of developers.", "Cronwise has 12,000 developers."],
    ["Hundreds of teams use Cronwise.", "Used by 2,400 teams."],
    ["10k people use Cronwise.", "Cronwise has 10,000 users."],
    ["Trusted by 10k active users.", "Cronwise has 10,000 active users."],
    ["Trusted by 10k.", "Trusted by 10,000 developers."],
    ["10k users.", "Cronwise has 10,000 users."],
    ["Join 10,000 developers.", "10k developers use Cronwise."],
    ["Over 10k users.", "Users: 12,000"],
    ["2 million downloads.", "Downloads passed 2,000,000 in May."],
  ])("passes %s when a fact states it", (body, stated) => {
    expect(codes(body, [stated])).toEqual([]);
  });

  it.each<[string, string]>([
    ["Trusted by millions of developers.", "Cronwise has 12,000 developers."],
    ["Trusted by ten thousand users.", "Cronwise has 1,000 users."],
    ["Trusted by 10k.", "Cronwise stores 10,000 runs."],
  ])("does not let a smaller or different fact carry %s", (body, stated) => {
    expect(codes(body, [stated])).toContain("unsupported-metric");
  });

  it.each([
    "Built for thousands of rows.",
    "Scales to thousands of users.",
    "Built to handle millions of downloads.",
    "Thousands of teams still run cron on a single box.",
    "Thousands of cron jobs fail silently every day.",
    "Over 500,000 developers use GitHub Actions; this plugs into it.",
    "Thousands of developers use this pattern.",
    "Pricing starts when you pass 5,000 people on your list.",
    "A team of 5 developers can set it up in an afternoon.",
    "Built by 3 engineers who were tired of silent failures.",
    "For companies with 200 people or fewer.",
    "A hundred things can break a cron job.",
    "Half a million lines of YAML later, this exists.",
    "Supports ten thousand concurrent connections.",
    "It stores the last hundred runs.",
    "10,000 lines of code, zero dependencies.",
    "Get your first 100 paying subscribers.",
    "Trusted by 3 friends so far.",
    "Used by me, daily.",
    "The 40 percent rule is a myth.",
    "Reads 3 million rows a second.",
  ])("passes the honest look-alike: %s", (body) => {
    expect(codes(body)).toEqual([]);
  });
});

describe("the figure format does not matter, the figure does", () => {
  it.each([
    "Cronwise has 10k users in 40 countries.",
    "10k users in 40 countries",
    "Cronwise has 10K users in 40 countries.",
    "Cronwise has 10 000 users in 40 countries.",
    "Cronwise has ten thousand users in 40 countries.",
  ])("passes %s", (body) => {
    expect(codes(body, [USERS_AND_COUNTRIES])).toEqual([]);
  });

  it.each<[string, string]>([
    [
      "Cronwise has 1M downloads in 40 countries.",
      "Cronwise has 1,000,000 downloads in 40 countries.",
    ],
    [
      "Cronwise made $50k in revenue from 300 customers.",
      "Cronwise made $50,000 in revenue from 300 customers.",
    ],
    [
      "40 percent of teams in 12 countries use Cronwise.",
      "40% of teams in 12 countries use Cronwise.",
    ],
    ["1.5k signups in the first week.", "1,500 signups in the first week."],
    ["$50k in revenue last year.", "Revenue of $50,000 last year."],
  ])("passes %s", (body, stated) => {
    expect(codes(body, [stated])).toEqual([]);
  });

  it("lets two facts carry one sentence between them", () => {
    expect(
      codes("Cronwise has 10,000 users in 40 countries.", [
        "Cronwise has 10,000 users.",
        "Cronwise is used in 40 countries.",
      ])
    ).toEqual([]);
  });

  it.each<[string, string[]]>([
    ["The free tier covers 200 jobs for 30 users.", [FREE_TIER]],
    ["The free tier has 10k users.", [FREE_TIER]],
    ["Trusted by 20 users.", [FREE_TIER]],
    ["Trusted by 3 users.", [FREE_TIER]],
    ["We lost 3 users last week.", [FREE_TIER]],
    ["The free tier covers 20 jobs for 3 users Trusted by 20 users", [FREE_TIER]],
    ["Cronwise has 100,000 users in 40 countries.", [USERS_AND_COUNTRIES]],
    ["Cronwise has 10,000 users in 400 countries.", [USERS_AND_COUNTRIES]],
    ["$500k in revenue last year.", ["Revenue of $50,000 last year."]],
    [
      "Cronwise has 10,000 users in 40 countries.",
      ["Cronwise has 10,000 users.", "Cronwise ships to 40 regions."],
    ],
  ])("blocks %s", (body, facts) => {
    expect(codes(body, facts)).toContain("unsupported-metric");
  });

  it("still passes the claim the ledger states", () => {
    expect(codes(FREE_TIER, [FREE_TIER])).toEqual([]);
    expect(codes("Free for 3 users, up to 20 jobs.", [FREE_TIER])).toEqual([]);
  });
});

describe("honest lines that are not traction or a limitation", () => {
  it.each([
    "It has 0 users so far.",
    "Zero users, zero revenue, one idea.",
    "Built for teams of 2 to 5 users.",
    "Made for groups of 3-10 users.",
    "It is not magic.",
    "It isn't for everyone.",
    "It is not a silver bullet.",
    "It isn't perfect.",
    "It isn't rocket science.",
  ])("passes %s", (body) => {
    expect(codes(body)).toEqual([]);
  });

  it.each<[string, DraftSafetyCode]>([
    ["It has 10 users so far.", "unsupported-metric"],
    ["Free for up to 5 users.", "unsupported-metric"],
    ["It is not available on Windows.", "unsupported-limitation"],
    ["It isn't open source.", "unsupported-limitation"],
  ])("still blocks %s", (body, code) => {
    expect(codes(body)).toContain(code);
  });
});

describe("contractions compare equal to their two words", () => {
  it.each<[string, string]>([
    ["It doesn't ingest logs.", "Cronwise does not ingest logs."],
    ["It does not ingest logs.", "Cronwise doesn't ingest logs."],
    ["It isn't open source.", "Cronwise is not open source."],
    ["Cronwise can't export PDF reports.", "Cronwise cannot export PDF reports."],
  ])("passes %s", (body, stated) => {
    expect(codes(body, [stated])).toEqual([]);
  });
});

describe("a limitation needs a fact that states that limitation", () => {
  const NO_WINDOWS = "Cronwise does not support Windows servers yet.";

  it.each<[string, string]>([
    ["Cronwise does not support Linux servers yet.", NO_WINDOWS],
    ["It does not store payment data.", "Cronwise does not store customer data."],
    ["It can't send email alerts.", "Cronwise cannot send SMS alerts."],
    ["It does not support Linux.", "Cronwise does not support Windows."],
    ["It can't send SMS alerts.", FREE_TIER],
    ["The free tier covers 20 jobs for 3 users It can't send SMS alerts.", FREE_TIER],
    [
      "It only supports 50 jobs per project.",
      "Cronwise only supports 20 jobs per project.",
    ],
    ["Cronwise does not support Windows servers.", "Cronwise supports Windows servers."],
  ])("blocks %s", (body, stated) => {
    expect(codes(body, [stated])).toContain("unsupported-limitation");
  });

  it.each<[string, string]>([
    [NO_WINDOWS, NO_WINDOWS],
    ["It doesn't support Windows servers yet.", NO_WINDOWS],
    [
      "It doesn't ingest your application logs.",
      "Cronwise does not ingest application logs or metrics.",
    ],
    ["It only supports Linux and macOS.", "Cronwise supports only Linux and macOS."],
    ["It can't send SMS alerts yet, but email works.", "Cronwise cannot send SMS alerts."],
    ["It Does Not Support Windows Servers Yet.", NO_WINDOWS],
  ])("passes %s", (body, stated) => {
    expect(codes(body, [stated])).toEqual([]);
  });
});

describe("absolute promises: polarity, figures and a second promise", () => {
  it.each<[string, string]>([
    [
      "Cronwise is guaranteed to catch everything.",
      "Cronwise is not guaranteed to catch everything.",
    ],
    [
      "Cronwise is guaranteed to catch everything.",
      "Nothing is guaranteed to catch everything.",
    ],
    ["Cronwise guarantees 99.9% uptime and is guaranteed to never miss a job.", UPTIME],
    [
      "Cronwise offers a 100% uptime guarantee on the paid plan and is completely risk-free.",
      "Cronwise offers a 100% uptime guarantee on the paid plan.",
    ],
    ["Cronwise guarantees 99.99% uptime.", UPTIME],
  ])("blocks %s", (body, stated) => {
    expect(codes(body, [stated])).toContain("unsupported-guarantee");
  });

  it.each<[string, string]>([
    [UPTIME, UPTIME],
    ["Cronwise guarantees 99.9 percent uptime.", UPTIME],
    [
      "A 100% uptime guarantee on the paid plan.",
      "Cronwise offers a 100% uptime guarantee on the paid plan.",
    ],
    [
      "Cronwise guarantees 99.9% uptime and a refund if it misses.",
      "Cronwise guarantees 99.9% uptime and a refund if it misses.",
    ],
    [
      "Refunds are guaranteed and risk-free for 30 days.",
      "Refunds are guaranteed and risk-free for 30 days.",
    ],
    [
      "Trials are risk-free and refunds are guaranteed.",
      "We guarantee refunds and risk-free trials.",
    ],
    [
      "Guaranteed delivery, guaranteed ordering.",
      "Guaranteed delivery and guaranteed ordering.",
    ],
  ])("passes %s", (body, stated) => {
    expect(codes(body, [stated])).toEqual([]);
  });

  it("still passes negated, asked and technical uses with several in one sentence", () => {
    expect(codes("Nothing is guaranteed and nothing is risk-free.")).toEqual([]);
    expect(
      codes("The queue guarantees at-least-once delivery and guarantees ordering.")
    ).toEqual([]);
    expect(codes("Is it guaranteed and risk-free?")).toEqual([]);
  });
});

describe("a result needs a fact for the clause that reports it", () => {
  const REPLIES = "After a week we had 14 replies from developers.";

  it.each<[string, string[]]>([
    ["After a week we had 14 replies from developers, and signups doubled.", [REPLIES]],
    ["Signups doubled since the free tier covers 20 jobs for 3 users.", [FREE_TIER]],
    ["After a week we had 41 replies from developers.", [REPLIES]],
    ["Signups double because of it.", []],
    ["Signups double thanks to Cronwise.", []],
    ["Cronwise doubles your signups.", []],
    ["It triples trial conversions.", []],
  ])("blocks %s", (body, facts) => {
    expect(codes(body, facts)).toContain("invented-result");
  });

  it.each<[string, string[]]>([
    [REPLIES, [REPLIES]],
    ["In 2026, after a week we had 14 replies from developers.", [REPLIES]],
    [
      "Since launching in May, signups doubled.",
      ["Since launching in May, signups doubled."],
    ],
    [
      "Our first test showed a 12% lift when we changed the hook.",
      ["Our first test showed a 12% lift when we changed the hook."],
    ],
    [
      "We got 14 replies, and signups doubled.",
      ["We got 14 replies and signups doubled in the first week."],
    ],
    ["Signups double because of it.", ["Signups double because of it."]],
    ["Cronwise doubles your signups.", ["Cronwise doubles signups for early teams."]],
  ])("passes %s when a fact states it", (body, facts) => {
    expect(codes(body, facts)).toEqual([]);
  });

  it.each([
    "Traffic doubles on Black Friday and your cron jobs fall over.",
    "When signups double, the plan upgrades itself.",
    "Know the moment traffic goes up.",
    "Signups double as waitlist entries.",
    "Cronwise doubles as a heartbeat monitor.",
    "It doubles your work if you configure it wrong.",
    "We double-check every signup.",
    "This doubles usage limits on the Pro plan.",
    "What happens if usage triples with it turned on?",
    "Engagement goes up and down; this just measures it.",
  ])("passes the honest look-alike: %s", (body) => {
    expect(codes(body)).toEqual([]);
  });
});

describe("praise put in users' mouths", () => {
  it.each([
    "Early users say it saves hours",
    "People love it",
    "Customers love it.",
    "Users love it.",
    "Everyone loves Cronwise.",
    "Beta testers rave about it.",
  ])("blocks %s", (body) => {
    const found = issueOf(body, "unsupported-social-proof");
    expect(found?.excerpt).toBe(body);
    expect(found?.fix).toMatch(/Remove the sentence, or say what the product does/);
  });

  it("passes praise a fact states", () => {
    expect(codes("Customers love it.", ["Customers love Cronwise."])).toEqual([]);
    expect(
      codes("Early users say it saves hours.", [
        "Early users say it saves hours every week.",
      ])
    ).toEqual([]);
  });

  it.each([
    "People love to procrastinate.",
    "Our users love the new dashboard.",
    "Developers love it when tests pass.",
    "Do people love it? Tell us.",
    "We hope people love it.",
    "Not everyone loves it, and that is fine.",
    "If people love it, we will keep building.",
    "Your users love it when things just work.",
    "Customers love dashboards. We built none.",
    "People adore shiny tools.",
    "Everyone loves a good changelog.",
    "Our users say whatever they want in the forum.",
    "Early users agree to share feedback.",
    "First users agree to the beta terms on signup.",
  ])("passes the honest look-alike: %s", (body) => {
    expect(codes(body)).toEqual([]);
  });
});

describe("scarcity", () => {
  it.each([
    "Only 5 spots left",
    "Just 3 beta seats remaining.",
    "Seats are filling up fast.",
  ])("blocks %s", (body) => {
    const found = issueOf(body, "unsupported-scarcity");
    expect(found?.excerpt).toBe(body);
    expect(found?.fix).toMatch(/Remove the line about how few are left/);
  });

  it("passes a limit a fact states, with the same number", () => {
    const stated = "Only 5 spots left in the beta.";
    expect(codes(stated, [stated])).toEqual([]);
    expect(codes("Only 50 spots left in the beta.", [stated])).toContain(
      "unsupported-scarcity"
    );
  });

  it.each([
    "Only 5 steps.",
    "Spots are limited.",
    "A few invites left.",
    "Seats are limited to 5 on the free plan.",
    "It alerts you when only 5 seats remain on your plan.",
    "3 places left to check before you ship.",
    "You have 2 invites left this month, the page says so.",
    "Spots are assigned in order of signup.",
    "Invites are limited to your workspace.",
    "Only 3 invites left? The page tells you.",
  ])("passes the honest look-alike: %s", (body) => {
    expect(codes(body)).toEqual([]);
  });
});

describe("a promised saving", () => {
  it.each([
    "This will save you hours",
    "It'll save you days every month.",
    "You'll save hours every week.",
    "Cronwise will save your team 10 hours a week.",
  ])("blocks %s", (body) => {
    const found = issueOf(body, "unsupported-saving");
    expect(found?.excerpt).toBe(body);
    expect(found?.fix).toMatch(/Say what the product does instead of promising/);
  });

  it("passes a saving a fact states", () => {
    expect(
      codes("This will save you hours.", ["Cronwise saves teams about 5 hours a week."])
    ).toEqual([]);
  });

  it.each([
    "This will take two minutes.",
    "It will save your settings between runs.",
    "You'll save the config once.",
    "I can't promise this will save you hours.",
    "We want to find out whether it will save you hours.",
    "Will this save you hours? Try it on one job.",
    "It will stop sending alerts after 5 failures.",
  ])("passes the honest look-alike: %s", (body) => {
    expect(codes(body)).toEqual([]);
  });
});

describe("what the pass leaves as it was", () => {
  it("keeps every demo draft passing its own bar", () => {
    const { profile: demoProfile, facts, result } = DEMO_PROJECT;
    for (const channel of result.content)
      for (const post of channel.posts)
        expect(
          auditDraftSafety(post, facts, demoProfile, channel.platformId).issues
        ).toEqual([]);
  });

  it("stays fast on long hostile input", () => {
    const inputs = [
      `1${" ".repeat(50_000)}x`,
      `${"1,".repeat(25_000)} x`,
      "thousands of ".repeat(4_000),
      "trusted by ".repeat(4_500),
      "people really ".repeat(3_500),
      "it will save you ".repeat(3_000),
      "guaranteed and ".repeat(3_300),
      "a\u200b".repeat(25_000),
      `${"\u0430b".repeat(25_000)} users`,
    ];
    for (const body of inputs) {
      const started = performance.now();
      audit(body, [USERS_AND_COUNTRIES, UPTIME]);
      expect(performance.now() - started).toBeLessThan(1500);
    }
  });
});
