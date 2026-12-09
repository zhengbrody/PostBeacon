import { beforeEach, describe, expect, it, vi } from "vitest";
import { isNavigationOnlyGoal, stripGoalOrnaments } from "@/lib/conversionGoal";
import { pickClarifyingQuestions, verifyFacts, type PageCorpus } from "@/lib/facts";

const generateJsonMeta = vi.hoisted(() => vi.fn());
vi.mock("@/lib/llm", () => ({ generateJsonMeta }));

import { analyzeScrapedPage } from "@/lib/analysis";

const NAVIGATION_LABELS = [
  "Launch app",
  "Launch app →",
  "Launch the app",
  "Open app",
  "Open the web app ›",
  "Go to app",
  "Go to dashboard »",
  "Enter app",
  "Try it now",
  "Try the app",
  "Visit site",
  "Launch PostBeacon",
  "Open PostBeacon →",
  "Get started",
  "Get Started →",
  "Get started now",
  "GET STARTED TODAY!",
  "Start now",
  "Learn more",
  "Learn more →",
  "Read more",
  "See how it works",
  "Sign in",
  "Sign in to your account",
  "Log in",
  "Login",
  "Dashboard",
  "My account",
  "View pricing",
  "Read the docs",
  "→",
  "",
  // Reviewer probes: bare verbs, a trailing parenthetical, more app targets,
  // sign-in variants and the product name with "app" or a domain ending.
  "Launch",
  "Launch now",
  "Open",
  "Enter",
  "Try now",
  "Launch App (Beta)",
  "Launch dApp",
  "Access app",
  "Access the dashboard",
  "Open Studio",
  "Open Editor",
  "Open Playground",
  "Sign in with Google",
  "Continue with Google",
  "Log in / Sign up",
  "Open PostBeacon app",
  "Launch the PostBeacon app",
  "Go to PostBeacon.app",
  "Launch app \u276F",
];

const REAL_CONVERSIONS = [
  "Join the waitlist",
  "Join waitlist",
  "Start free trial",
  "Start your free trial",
  "Book a demo",
  "Install the extension",
  "Buy now",
  "Subscribe",
  "Sign up",
  "Sign up free",
  "Create account",
  "Get started free",
  "Get early access",
  "Download for Mac",
  "Add to Chrome",
  "Star on GitHub",
  "Request an invite",
  "Try PostBeacon free",
  "Launch your first campaign",
  "Open a pull request",
  "Try it free",
  "Get started \u2014 it's free",
  "Open an account",
  "Open your account",
  "Start building",
  "Launch your store",
  "Visit our store",
  "View demo",
  "Start for free",
  "Create your account",
  "Download",
  "Get the app",
  "Sign up with Google",
];

describe("stripGoalOrnaments", () => {
  it.each([
    ["Launch app →", "Launch app"],
    ["Join the waitlist ›", "Join the waitlist"],
    ["Start free trial »", "Start free trial"],
    ["→ Book a demo", "Book a demo"],
    ["Buy now ->", "Buy now"],
    ["Subscribe >>", "Subscribe"],
    ["Install the extension ➡️", "Install the extension"],
    ["Join  the\n waitlist!", "Join the waitlist"],
    ["Get early access…", "Get early access"],
    ["Download for Mac.", "Download for Mac"],
    ["Launch app \u276F", "Launch app"],
    ["\u276E Back to app \u2771", "Back to app"],
    ["\u{1F680} Start free trial", "Start free trial"],
    ["Join the waitlist \u{1F44B}\u{1F3FD}", "Join the waitlist"],
    ["\u2728 Get early access \u2728", "Get early access"],
  ])("%j becomes %j", (raw, clean) => {
    expect(stripGoalOrnaments(raw)).toBe(clean);
  });

  it("leaves an undecorated goal and inner punctuation untouched", () => {
    expect(stripGoalOrnaments("Join the waitlist")).toBe("Join the waitlist");
    expect(stripGoalOrnaments("Sign up - it's free")).toBe("Sign up - it's free");
  });

  it.each([" ", ".", "-", "=", "\u2192", "- ", ". -"])(
    "stays fast on 100,000 repeats of %j",
    (filler) => {
      const started = performance.now();
      stripGoalOrnaments(`Join${filler.repeat(100_000)}now`);
      stripGoalOrnaments(filler.repeat(100_000));
      isNavigationOnlyGoal(`${filler.repeat(100_000)}x`, filler.repeat(100_000));
      expect(performance.now() - started).toBeLessThan(250);
    }
  );

  it("reads no further than a fact claim is long", () => {
    expect(stripGoalOrnaments(`Join ${"a".repeat(600)}`)).toHaveLength(500);
  });
});

describe("isNavigationOnlyGoal", () => {
  it.each(NAVIGATION_LABELS)("refuses the navigation label %j", (label) => {
    expect(isNavigationOnlyGoal(label, "PostBeacon")).toBe(true);
  });

  it.each(REAL_CONVERSIONS)("keeps the real conversion %j", (label) => {
    expect(isNavigationOnlyGoal(label, "PostBeacon")).toBe(false);
    expect(isNavigationOnlyGoal(`${label} →`, "PostBeacon")).toBe(false);
  });

  it("only treats the product's own name as an app target", () => {
    expect(isNavigationOnlyGoal("Open PostBeacon")).toBe(false);
    expect(isNavigationOnlyGoal("Open C++ (beta)", "C++ (beta)")).toBe(true);
  });

  it.each([
    "PostBeacon \u2014 AI CMO for vibecoders",
    "PostBeacon - AI CMO",
    "PostBeacon | your AI CMO",
    "PostBeacon: AI CMO",
    "PostBeacon.app",
    "postbeacon.io",
    "Post Beacon",
  ])("recognizes the product behind the name fact %j", (name) => {
    for (const label of [
      "Open PostBeacon",
      "Launch Post Beacon \u2192",
      "Go to PostBeacon app",
    ])
      expect(isNavigationOnlyGoal(label, name), label).toBe(true);
    expect(isNavigationOnlyGoal("Try PostBeacon free", name)).toBe(false);
    expect(isNavigationOnlyGoal("Open an account", name)).toBe(false);
  });

  it("never treats a name made of offer words as an app target", () => {
    expect(isNavigationOnlyGoal("Try Pro", "Pro")).toBe(false);
    expect(isNavigationOnlyGoal("Try Free Trial", "Free Trial")).toBe(false);
    expect(isNavigationOnlyGoal("Try Pro", "Pro Tools")).toBe(false);
    expect(isNavigationOnlyGoal("View demo", "Demo Day")).toBe(false);
    expect(isNavigationOnlyGoal("Open Pro Tools", "Pro Tools")).toBe(true);
  });
});

const page: PageCorpus = {
  url: "https://postbeacon.app",
  title: "PostBeacon - your AI CMO",
  description: "Turn a product URL into one measured growth experiment.",
  headings: ["Find the channel that fits your product"],
  text: "PostBeacon ranks channels for your product. Launch app → Join the waitlist → Sign in",
};

const goalFact = (claim: string) => ({
  field: "conversionGoal",
  claim,
  status: "observed",
  evidence: claim,
  confidence: 0.9,
});
const nameFact = {
  field: "name",
  claim: "PostBeacon",
  status: "observed",
  evidence: "PostBeacon ranks channels for your product",
  confidence: 0.9,
};

describe("conversion goal enforcement in the fact ledger", () => {
  it("turns a page-verified navigation button into an honest unknown", () => {
    const facts = verifyFacts([nameFact, goalFact("Launch app →")], page);
    const goal = facts.find((fact) => fact.field === "conversionGoal")!;
    expect(goal).toMatchObject({
      status: "unknown",
      claim: "",
      confidence: 0,
      sourceType: "model",
    });
    expect(goal.evidence).toBeUndefined();
    expect(goal.sourceUrl).toBeUndefined();
    expect(pickClarifyingQuestions(facts).map((q) => q.id)).toContain("conversionGoal");
  });

  it("refuses a button that only opens the product by name", () => {
    const named = { ...page, text: `${page.text} Launch PostBeacon →` };
    const facts = verifyFacts([nameFact, goalFact("Launch PostBeacon →")], named);
    expect(facts.find((fact) => fact.field === "conversionGoal")?.status).toBe("unknown");
  });

  it("keeps a real page-verified conversion and drops only its arrow", () => {
    const facts = verifyFacts([nameFact, goalFact("Join the waitlist →")], page);
    const goal = facts.find((fact) => fact.field === "conversionGoal")!;
    expect(goal).toMatchObject({
      status: "observed",
      claim: "Join the waitlist",
      evidence: "Join the waitlist →",
      sourceUrl: page.url,
    });
    expect(pickClarifyingQuestions(facts).map((q) => q.id)).not.toContain("conversionGoal");
  });

  it.each(["Launch the app and start using it", "Users click Launch app", "Launch"])(
    "refuses the free wording %j around a quoted navigation button",
    (claim) => {
      const facts = verifyFacts(
        [nameFact, { ...goalFact(claim), evidence: "Launch app \u2192" }],
        page
      );
      const goal = facts.find((fact) => fact.field === "conversionGoal")!;
      expect(goal).toMatchObject({ status: "unknown", claim: "" });
      expect(goal.evidence).toBeUndefined();
      expect(pickClarifyingQuestions(facts).map((q) => q.id)).toContain("conversionGoal");
    }
  );

  it("keeps a goal whose own words are on the page, and quotes those words", () => {
    const facts = verifyFacts(
      [
        nameFact,
        { ...goalFact("Join the waitlist \u2192"), evidence: "Launch app \u2192" },
      ],
      page
    );
    expect(facts.find((fact) => fact.field === "conversionGoal")).toMatchObject({
      status: "observed",
      claim: "Join the waitlist",
      evidence: "Join the waitlist \u2192",
      sourceUrl: page.url,
    });
  });

  it("lets a real goal replace a refused navigation label listed before it", () => {
    const facts = verifyFacts(
      [nameFact, goalFact("Launch app \u2192"), goalFact("Join the waitlist \u2192")],
      page
    );
    const goals = facts.filter((fact) => fact.field === "conversionGoal");
    expect(goals).toHaveLength(1);
    expect(goals[0]).toMatchObject({
      id: "conversionGoal",
      status: "observed",
      claim: "Join the waitlist",
    });
    expect(facts.map((fact) => fact.id)).toEqual([
      "name",
      "conversionGoal",
      "stage",
      "assets",
    ]);
    expect(pickClarifyingQuestions(facts).map((q) => q.id)).not.toContain("conversionGoal");
  });

  it("keeps the first real goal when a navigation label follows it", () => {
    const facts = verifyFacts(
      [nameFact, goalFact("Join the waitlist \u2192"), goalFact("Launch app \u2192")],
      page
    );
    expect(facts.find((fact) => fact.field === "conversionGoal")).toMatchObject({
      id: "conversionGoal",
      status: "observed",
      claim: "Join the waitlist",
    });
    expect(pickClarifyingQuestions(facts).map((q) => q.id)).not.toContain("conversionGoal");
  });

  it("does not touch decoration or wording in any other field", () => {
    const facts = verifyFacts([{ ...goalFact("Launch app →"), field: "tagline" }], page);
    expect(facts[0]).toMatchObject({ status: "observed", claim: "Launch app →" });
  });
});

describe("analyzeScrapedPage", () => {
  const analyze = (...goals: string[]) => {
    generateJsonMeta.mockResolvedValue({
      data: { name: "PostBeacon", facts: [nameFact, ...goals.map(goalFact)] },
      meta: { provider: "openai", model: "test-model" },
    });
    return analyzeScrapedPage(page, "openai");
  };

  beforeEach(() => generateJsonMeta.mockReset());

  it("leaves the profile goal unset and asks the founder for a navigation label", async () => {
    const outcome = await analyze("Launch app →");
    expect("conversionGoal" in outcome.profile).toBe(false);
    expect(outcome.questions.map((q) => q.id)).toContain("conversionGoal");
    expect(outcome.meta.promptVersion).toBe("a6");
  });

  it("takes the real goal listed after a navigation label and does not ask", async () => {
    const outcome = await analyze("Launch app \u2192", "Join the waitlist \u2192");
    expect(outcome.profile.conversionGoal).toBe("Join the waitlist");
    expect(outcome.questions.map((q) => q.id)).not.toContain("conversionGoal");
  });

  it("carries a real conversion into the profile without its arrow", async () => {
    const outcome = await analyze("Join the waitlist →");
    expect(outcome.profile.conversionGoal).toBe("Join the waitlist");
    expect(outcome.questions.map((q) => q.id)).not.toContain("conversionGoal");
  });
});
