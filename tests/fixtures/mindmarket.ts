// M30.4 acceptance fixture. FICTIONAL TEST DATA.
//
// MindMarket is used as a test scenario. The product facts below are the ones
// the M30 brief says the founder confirmed; they are status "user-confirmed"
// and sourceType "user", never "observed": nothing here was read from the
// website and nothing fetches it. Every reply, count, trial and result is
// invented for the test and says so in its own text. Nothing here is
// investment advice, and no sentence states or implies a return.
//
// Pure data with type-only imports. tests/mindmarketAcceptance.test.ts drives
// the real reducer from it; scripts/mindmarket-fixture.mjs prints the stages
// that test writes next to this file.
import type {
  Fact,
  GenerateResult,
  MarketingStrategy,
  PlatformPost,
  ProductMemory,
  ProductProfile,
  SuccessContract,
  WeeklyTaskProposal,
  WorkspaceState,
} from "@/lib/types";

export const FICTIONAL = "Fictional test data";

/** The fixture's clock starts here. Every later time is an offset from it. */
export const T0 = "2027-01-04T09:00:00.000Z";
export const HOUR = 3_600_000;
export const at = (hours: number) => new Date(Date.parse(T0) + hours * HOUR).toISOString();

export const PRODUCT_URL = "https://mindmarket.app";
export const X = { id: "twitter", name: "X / Twitter" } as const;

export const GOAL =
  "Get five relevant users to try the interactive demo and provide meaningful feedback";

/**
 * The brief's goal, mapped onto the signal types that exist. There is no
 * "trial with feedback" signal, so it is the custom signal with the founder's
 * own label. The 5 is the founder's number from the brief.
 */
export const successContract: SuccessContract = {
  primaryGoal: GOAL,
  primarySignal: "custom",
  customSignalLabel: "Relevant people who tried the demo and gave feedback",
  minimumResult: 5,
  evaluationWindow: "72h",
};

export const profile: ProductProfile = {
  name: "MindMarket",
  tagline: "Interactive portfolio stress testing",
  valueProp:
    "Interactive portfolio stress testing with selectable sample portfolios and adjustable market decline scenarios.",
  audience: "Individual investors who want to understand portfolio risk",
  differentiators: [],
  features: [
    "Interactive portfolio stress test",
    "Selectable sample portfolios",
    "Adjustable market decline scenarios",
  ],
  tone: "plain",
  category: "portfolio risk tool",
  conversionGoal: GOAL,
  confidence: "medium",
  confidenceNote:
    "Test scenario. These are statements the founder confirmed, not observations of the website.",
  publisherVoice: "founder",
};

const confirmed = (id: string, claim: string, field?: string): Fact => ({
  id,
  ...(field ? { field } : {}),
  claim,
  sourceType: "user",
  status: "user-confirmed",
  confidence: 1,
  lastVerifiedAt: T0,
});
const unknown = (id: string, field: string): Fact => ({
  id,
  field,
  claim: "",
  sourceType: "model",
  status: "unknown",
  confidence: 0,
  lastVerifiedAt: T0,
});

/** What the founder confirmed, and what stays unknown. Nothing is "observed". */
export const facts: Fact[] = [
  confirmed("name", "MindMarket", "name"),
  confirmed("audience", profile.audience, "audience"),
  confirmed(
    "f-stress",
    "MindMarket has an interactive portfolio stress test with selectable sample portfolios and adjustable market decline scenarios."
  ),
  confirmed("conversionGoal", GOAL, "conversionGoal"),
  unknown("f-pricing", "pricing"),
  unknown("f-account", "signup"),
];

/** Each part is one paragraph, so the draft is exactly three posts. */
export const THREAD_PARTS = [
  "What would a sharp market decline do to a portfolio?\nMindMarket now has an interactive portfolio stress test: choose a sample portfolio, adjust the market decline scenario, and run it.",
  "How to try it: open the demo, choose one of the sample portfolios, then change the market decline scenario and run it again.\nA stress test is a what-if, not a forecast. Not investment advice.",
  `If you think about portfolio risk and have a few minutes, try one scenario: ${PRODUCT_URL}\nOne question: which scenario did you want to set that the demo did not offer?`,
] as const;

export const threadPost: PlatformPost = {
  hook: THREAD_PARTS[0],
  body: `${THREAD_PARTS[1]}\n\n${THREAD_PARTS[2]}`,
  imageSuggestion:
    "Three screenshots with sample portfolios only: before, the scenario being adjusted, the result.",
  bestTime: "Not known. No posting time was measured for this product.",
  caveats:
    "No figure, no forecast, no recommendation to buy or sell. Sample portfolios only.",
};

/** Three screenshots for the thread (audit §6.5). Sample data only. */
export const threadScreenshots = [
  {
    title: "1 · Before",
    shot: "The demo with a sample portfolio selected and the scenario control visible, before anything is changed.",
    focus: "The portfolio picker.",
  },
  {
    title: "2 · The action",
    shot: "The market decline scenario being adjusted.",
    focus: "The control itself, mid-change.",
  },
  {
    title: "3 · After",
    shot: "The result the stress test shows for that sample portfolio.",
    focus: "The result area. No caption that reads as a forecast.",
  },
] as const;

export const strategy: MarketingStrategy = {
  positioning:
    "An interactive stress test people can run on a sample portfolio. A what-if, not a forecast.",
  overallStrategy:
    "One X thread plus direct messages to people the founder already knows who fit the audience. The goal is five tries with feedback, and a direct message is the only handoff whose reach is known.",
  recommendations: [
    {
      platformId: X.id,
      platformName: X.name,
      // The type needs a number. No score was computed, so it is 0 and the
      // rationale says so: an invented figure would read as a ranking.
      score: 0,
      priority: "low",
      rationale:
        "Chosen by the test scenario, not by a ranking. No score was computed (it shows as 0), and no audience size or reach is claimed.",
      angle: "Run one scenario on a sample portfolio and say what was missing.",
      bestMove: "Post the three-part thread, then message people you already know.",
      provenance: "inferred",
      fallback: true,
    },
  ],
};

export const result: GenerateResult = {
  content: [{ platformId: X.id, platformName: X.name, posts: [threadPost] }],
  schedule: [
    {
      day: 1,
      platformId: X.id,
      platformName: X.name,
      action: "Post the three-part thread about the stress test.",
    },
  ],
};

const memory: ProductMemory = {
  bannedClaims: [],
  angles: [],
  rewriteFeedback: [],
  userEditedFields: [],
};

const workspace: WorkspaceState = {
  reminderPreferences: { email: false, updatedAt: "" },
  experiments: [],
  taskLog: [],
  auditLog: [],
  successContract,
};

/** The project as a v14 local draft, before anything was posted or sent. */
export const MINDMARKET_PROJECT = {
  schemaVersion: 14,
  url: PRODUCT_URL,
  profile,
  facts,
  analysisReceipt: null,
  strategy,
  result,
  posted: {} as Record<string, boolean>,
  selected: [X.id],
  launchDate: "",
  workspace,
  memory,
};

/* ------------------------- the update and its round ------------------------- */

/** What the founder types into the update box (brief §9). */
export const UPDATE_TEXT = "I just added a new portfolio stress testing feature.";

export const roundAnswers = {
  change:
    "Interactive portfolio stress testing with selectable sample portfolios and adjustable market decline scenarios.",
  audience: profile.audience,
  tryAction: "Choose a sample portfolio, adjust the market decline scenario and run it",
  question: "Which scenario did you want to set that the demo did not offer?",
} as const;

/** The round allows one post, not a thread: the single-post version. */
export const SINGLE_POST = `MindMarket now has an interactive portfolio stress test: choose a sample portfolio, adjust the market decline scenario, run it. Not investment advice. ${PRODUCT_URL}\n\nWhich scenario did you want to set that the demo did not offer?`;

export const DIRECT_MESSAGE = `I added an interactive portfolio stress test to MindMarket (${PRODUCT_URL}). You choose a sample portfolio and adjust the market decline scenario. If you have a few minutes, would you run one scenario? Which scenario did you want to set that the demo did not offer?`;

export const FOLLOW_UP =
  "No rush on this. The stress test demo is still there if you want a look, and it is fine to skip it.";

/* --------------------- fictional replies, trials and results --------------------- */

export const fictionalContact = {
  label: "Fictional tester B",
  need: `${FICTIONAL}: said they want to see how a portfolio behaves when markets fall.`,
  reply: `${FICTIONAL}: "Ran it on one of the samples. I could move the whole market down, but I wanted to see what happens if only one sector falls. Is that possible? And is there a paid version?"`,
} as const;

/**
 * The answer the founder writes by hand. PostBeacon has no reply suggestion
 * without a model, and no place to keep an answer: this text is only checked.
 * It asserts neither a sector-only decline nor a price, both unknown.
 */
export const FOUNDER_ANSWER =
  "Thanks for running it. A decline limited to one sector is a fair thing to want. Which sector would you set first, and how far? On a paid version: I will answer that separately.";

/** The thread on X, as the founder entered it. Views were never recorded. */
export const threadResults = {
  "24h": {
    replies: 1,
    custom: 1,
    qualitativeFeedback: `${FICTIONAL}: one person replied to the thread and ran a scenario.`,
  },
  "72h": {
    replies: 1,
    custom: 1,
    qualitativeFeedback: `${FICTIONAL}: no further reply on the thread. Views of the thread: not recorded.`,
  },
} as const;

/** The one-to-one messages, as the founder entered them at each check-in. */
export const roundCheckIns = {
  "24h": { replies: 0, tried: 0 },
  "72h": {
    replies: 1,
    tried: 1,
    note: `${FICTIONAL}: one person ran a scenario and asked for a sector-only decline.`,
  },
} as const;

/* --------------------------- next week's product task --------------------------- */

export const taskIntake = {
  pain: `${FICTIONAL}: one tester wanted to see what happens when only one sector falls and could not set it.`,
  successSignal: "A tester can set a decline for one sector and says the result is clear.",
  hoursAvailable: 4,
} as const;

/**
 * Written by the founder by hand, with no model request. One request is one
 * person, and the proposal says so: building it is the founder's own call.
 */
export const taskProposal: WeeklyTaskProposal = {
  kind: "product-improvement",
  title: "Add a sector-only decline to the stress test",
  rationale:
    "One tester asked for it. One request is one person, not demand; the founder chose to build the smallest version and ask the next testers.",
  factIds: ["f-stress"],
  minimalScope: [
    "One control to choose a single sector",
    "The existing decline setting applies to that sector only",
    "Sample portfolios only",
  ],
  assumptions: ["The existing control cannot already do this"],
  nonGoals: ["Real holdings import", "Any forecast", "Any recommendation to buy or sell"],
  acceptance: [
    "Choose one sector, set its decline and run the stress test",
    "The result names the sector that was chosen",
    "Only sample portfolios can be selected",
  ],
  tests: ["A run with one sector selected changes only that sector's positions"],
  unknowns: ["Whether anyone else wants this"],
};

export const taskEvidence = {
  changeSummary: `${FICTIONAL}: I shipped a picker so one sector can fall alone in the stress test.`,
  proof: `${FICTIONAL}: on two sample portfolios I picked a single sector, ran it, and the page named that sector each time.`,
  results: ["passed", "passed", "passed"],
} as const;

/* ------------------------------ the failure path ------------------------------ */

/** Nobody responded and views were never recorded: an observed zero, reach unknown. */
export const silentThreadResult = {
  replies: 0,
  custom: 0,
  qualitativeFeedback: `${FICTIONAL}: I observed zero replies. Views of the thread: not recorded.`,
} as const;
