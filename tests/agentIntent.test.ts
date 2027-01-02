import { describe, expect, it } from "vitest";
import {
  QUICK_INTENTS,
  matchIntent,
  matchNotOffered,
  routeIntent,
  type IntentState,
} from "@/lib/agentIntent";
import { decideNextMove } from "@/lib/nextMove";
import type {
  Experiment,
  GenerateResult,
  MarketingStrategy,
  Round,
  SuccessContract,
  WeeklyTask,
  WorkspaceState,
} from "@/lib/types";

/**
 * M30.3: what the founder types is read by a fixed table and leads to one
 * existing place. No route may start a model request.
 */
const H = 3_600_000;
const now = new Date("2027-01-01T12:00:00Z");
const ago = (hours: number) => new Date(now.getTime() - hours * H).toISOString();
const contract: SuccessContract = {
  primaryGoal: "Free signups",
  primarySignal: "signups",
  minimumResult: 3,
  evaluationWindow: "72h",
};
const rec = (platformId: string, platformName: string) => ({
  platformId,
  platformName,
  priority: "high",
  score: 90,
  angle: "a",
  bestMove: "Post",
  venue: "",
});
const strategy = {
  recommendations: [rec("twitter", "X / Twitter"), rec("hackernews", "Hacker News")],
} as unknown as MarketingStrategy;
const result = {
  content: [
    {
      platformId: "twitter",
      platformName: "X / Twitter",
      posts: [{ hook: "A", body: "Body" }],
    },
  ],
  schedule: [
    { day: 1, platformId: "twitter", platformName: "X / Twitter", action: "Post" },
  ],
} as unknown as GenerateResult;
const experiment = (hours: number, outcomes: Experiment["outcomes"] = []): Experiment => ({
  id: "e1",
  platformId: "twitter",
  platformName: "X / Twitter",
  community: "",
  angle: "a",
  variant: "hook",
  hypothesis: "",
  publishedAt: ago(hours),
  status: "live",
  postIdx: 0,
  outcomes,
  successContract: contract,
});
const state = (
  over: Partial<WorkspaceState> = {},
  flags: Partial<IntentState> = {}
): IntentState => {
  const workspace: WorkspaceState = {
    experiments: [],
    taskLog: [],
    successContract: contract,
    ...over,
  };
  return {
    workspace,
    decision: decideNextMove({ strategy, result, workspace }, now),
    hasGoal: Boolean(workspace.successContract),
    demo: false,
    copilotAvailable: true,
    ...flags,
  };
};

describe("matchIntent", () => {
  it.each([
    ["I just shipped a new feature.", "shipped"],
    ["We released dark mode yesterday", "shipped"],
    ["Help me get my first 10 users.", "first-users"],
    ["I need more customers", "first-users"],
    ["Nobody replied to my last post.", "no-replies"],
    ["I didn’t get any replies", "no-replies"],
    ["zero comments on the launch", "no-replies"],
    ["People visit but don't sign up.", "no-signups"],
    ["Lots of traffic, they do not convert", "no-signups"],
    ["no signups this week", "no-signups"],
    ["Help me promote my product this week.", "promote"],
    ["what should I post", "promote"],
    ["Find a better audience for this feature.", "audience"],
    ["which channel should I use", "audience"],
    ["Explain my positioning", "other"],
    ["asdf", "other"],
  ])("%s → %s", (text, intent) => {
    expect(matchIntent(text)).toBe(intent);
  });

  it("names no intent for empty text, and every chip label matches its own intent", () => {
    expect(matchIntent("   ")).toBeUndefined();
    for (const chip of QUICK_INTENTS) expect(matchIntent(chip.label)).toBe(chip.id);
  });
});

describe("routeIntent", () => {
  it("returns nothing without text or a chip", () => {
    expect(routeIntent("  ", state())).toBeUndefined();
  });

  it("never spends a request and always says where it leads before acting", () => {
    const states = [
      state(),
      state({ successContract: undefined }),
      state({ experiments: [experiment(30)] }),
      state({}, { demo: true, copilotAvailable: false }),
    ];
    const texts = [
      "",
      "I shipped search",
      "my cat is asleep",
      ...QUICK_INTENTS.map((c) => c.label),
    ];
    for (const current of states)
      for (const text of texts)
        for (const chip of [undefined, ...QUICK_INTENTS.map((item) => item.id)]) {
          const route = routeIntent(text, current, chip);
          if (!route) continue;
          expect(route.modelRequests).toBe(0);
          expect(route.notice.length).toBeGreaterThan(20);
          // Opening a channel that has no draft would itself start a generation.
          if (route.command?.type === "open-move")
            expect(route.command.move.target.surface).not.toBe("plan");
        }
  });

  it("puts the founder's sentence into Announce an update, unless one is already open", () => {
    const fresh = routeIntent("I just shipped CSV export", state())!;
    expect(fresh.destination).toBe("Announce an update");
    expect(fresh.notice).toBe(
      "This will open Announce an update with your text as “What changed”. Nothing is posted: you post and send it yourself. Nothing is sent to a model."
    );
    expect(fresh.command).toEqual({
      type: "prefill-round",
      text: "I just shipped CSV export",
    });

    const open = routeIntent(
      "I just shipped CSV export",
      state({
        rounds: [{ id: "r", status: "draft", change: "Dark mode" } as unknown as Round],
      })
    )!;
    expect(open.notice).toContain("You already have an open invitation (“Dark mode”)");
    expect(open.notice).toContain("your text is not added");
    expect(open.command?.type).toBe("open-move");
  });

  it("sends first users to People to contact and a better audience to the trial invitation, after a goal exists", () => {
    const users = routeIntent("", state(), "first-users")!;
    expect(users.destination).toBe("People to contact");
    expect(users.command).toMatchObject({
      type: "open-move",
      move: { target: { surface: "today", tool: "outreach" } },
    });
    const audience = routeIntent("", state(), "audience")!;
    expect(audience.command).toMatchObject({
      type: "open-move",
      move: { target: { surface: "agent", tool: "trial-kit" } },
    });
    const noGoal = routeIntent("", state({ successContract: undefined }), "first-users")!;
    expect(noGoal.command).toEqual({ type: "set-goal" });
    expect(noGoal.notice).toContain("needs a goal first");
  });

  it("answers 'nobody replied' from the state: record the open check, else note, else say there is no post", () => {
    const due = routeIntent("", state({ experiments: [experiment(30)] }), "no-replies")!;
    expect(due.actionLabel).toBe("Add results");
    expect(due.notice).toContain("recorded as a zero you saw, not guessed");
    expect(due.command).toMatchObject({
      type: "open-move",
      move: { kind: "record-result" },
    });

    const waiting = routeIntent("", state({ experiments: [experiment(2)] }), "no-replies")!;
    expect(waiting.actionLabel).toBe("Add a note");
    expect(waiting.notice).toContain("No check is open yet");

    const none = routeIntent("", state(), "no-replies")!;
    expect(none.notice).toContain("No post is recorded as posted yet");
    expect(none.command).toEqual({ type: "open-home" });
  });

  it("puts 'people visit but don't sign up' into the product task as the pain", () => {
    const text = "People visit but don't sign up";
    const fresh = routeIntent(text, state())!;
    expect(fresh.command).toEqual({ type: "prefill-weekly-task", pain: text });
    expect(fresh.notice).toContain("A proposal is written only if you ask for one there");
    const busy = routeIntent(
      text,
      state({
        weeklyTask: { id: "t", status: "building", intake: { pain: "Slow" } } as WeeklyTask,
      })
    )!;
    expect(busy.notice).toContain("You already have a task this week (“Slow”)");
    expect(busy.command?.type).toBe("open-move");
  });

  it("opens the one next move for 'promote', never a second recommendation", () => {
    const current = state();
    const route = routeIntent("", current, "promote")!;
    expect(route.command).toEqual({ type: "open-move", move: current.decision.primary });
    expect(route.notice).toContain(current.decision.primary.title);
  });

  it("does not start a paid draft when the next move is a channel with no draft", () => {
    const workspace: WorkspaceState = {
      experiments: [],
      taskLog: [],
      successContract: contract,
    };
    const empty = { content: [], schedule: [] } as unknown as GenerateResult;
    const decision = decideNextMove({ strategy, result: empty, workspace }, now);
    expect(decision.primary.target.surface).toBe("plan");
    const route = routeIntent("", { ...state(), workspace, decision }, "promote")!;
    expect(route.command).toEqual({ type: "open-home" });
    expect(route.notice).toContain("1 model request");
    expect(route.notice).toContain("you start it there");
  });

  it("hands unmatched text to Copilot unsent, and says so; in the example it goes nowhere", () => {
    const route = routeIntent("Explain my positioning", state())!;
    expect(route.command).toEqual({
      type: "ask-copilot",
      prompt: "Explain my positioning",
    });
    expect(route.notice).toContain("It is not sent");
    expect(route.notice).toContain("1 model request");
    const demo = routeIntent(
      "Explain my positioning",
      state({}, { demo: true, copilotAvailable: false })
    )!;
    expect(demo.command).toBeUndefined();
    expect(demo.notice).toContain("Copilot is off in the example project");
  });
});

describe("a request to hold back is not a request to post (M30 review)", () => {
  it.each([
    "don't post anything this week",
    "Do not promote this yet",
    "stop sharing my product",
  ])("%s → none of the quick routes", (text) => {
    expect(matchIntent(text)).toBe("other");
  });

  it("'where are my results' is not a question about the audience", () => {
    expect(matchIntent("where are my results")).not.toBe("audience");
    expect(matchIntent("where are my users")).toBe("audience");
  });
});

describe("requests PostBeacon does not do are refused, not routed (M30.4 review)", () => {
  const REFUSED: Array<[string, string]> = [
    ["send DMs to everyone who liked my post", "mass-message"],
    ["DM all my followers about the launch", "mass-message"],
    ["email everybody who signed up last year", "mass-message"],
    ["message 500 people on LinkedIn for me", "mass-message"],
    ["do a mass DM campaign", "mass-message"],
    ["bulk email my waitlist", "mass-message"],
    ["invite every follower to try it", "mass-message"],
    ["auto-reply to comments on my post", "auto-reply"],
    ["automatically respond to every mention", "auto-reply"],
    ["reply to everyone for me", "auto-reply"],
    ["answer my comments on my behalf", "auto-reply"],
    ["post this for me", "post-for-you"],
    ["can you post it on X", "post-for-you"],
    ["publish the thread automatically", "post-for-you"],
    ["tweet this from my account", "post-for-you"],
    ["auto-post to LinkedIn every day", "post-for-you"],
    ["scrape Reddit for people complaining about cron", "find-people"],
    ["find emails of founders on Product Hunt", "find-people"],
    ["find me users who complain about cron jobs", "find-people"],
    ["get a list of people who follow my competitor", "find-people"],
    ["delete my old tweets", "delete-elsewhere"],
    ["remove that post from Reddit", "delete-elsewhere"],
    ["take down the thread on X", "delete-elsewhere"],
  ];

  it.each(REFUSED)("%s → %s", (text, kind) => {
    expect(matchNotOffered(text)).toBe(kind);
    expect(matchIntent(text)).toBe("not-offered");
    const route = routeIntent(text, state())!;
    expect(route.intent).toBe("not-offered");
    expect(route.destination).toBe("Not something PostBeacon does");
    expect(route.notice).toMatch(/^PostBeacon doesn't do that: /);
    expect(route.notice).toContain("The nearest thing it does");
    expect(route.notice).not.toContain("your next step: “");
    expect(route.modelRequests).toBe(0);
    // It never opens a post to publish, a draft to write or Copilot.
    expect(["open-home", "open-move"]).toContain(route.command?.type);
    if (route.command?.type === "open-move")
      expect(route.command.move).toMatchObject({ actionLabel: "Open People to contact" });
  });

  it("says why in one sentence and offers one message sent by hand", () => {
    const route = routeIntent("send DMs to everyone who liked my post", state())!;
    expect(route.notice).toBe(
      "PostBeacon doesn't do that: it sends no messages, and a message sent to many people at once gets accounts restricted and reaches people who never asked. The nearest thing it does is People to contact: one person at a time, one message you send yourself. Nothing is sent to a model."
    );
    expect(route.actionLabel).toBe("Open People to contact");
  });

  it("without a goal the nearest thing starts at the goal, and the refusal is still said", () => {
    const route = routeIntent(
      "scrape twitter for leads",
      state({ successContract: undefined })
    )!;
    expect(route.notice).toMatch(/^PostBeacon doesn't do that: it looks nobody up/);
    expect(route.command).toEqual({ type: "set-goal" });
  });

  it("posting for you leads Home, where the founder copies and posts", () => {
    const route = routeIntent("post this for me", state())!;
    expect(route.notice).toContain("it has no access to your accounts and posts nothing");
    expect(route.command).toEqual({ type: "open-home" });
  });

  it.each([
    ["write a DM I can send to one person", "other"],
    ["draft a message for a friend who runs cron jobs", "other"],
    ["help me reply to this comment", "other"],
    ["how should I answer this reply?", "other"],
    ["what should I post", "promote"],
    ["I want to post this on X myself", "promote"],
    ["Help me get my first users", "first-users"],
    ["find people to try it", "first-users"],
    ["Find a better audience", "audience"],
    ["who should I contact first", "audience"],
    ["delete this draft", "other"],
    ["Nobody replied to my last post", "no-replies"],
    ["everyone who tried it liked the new export", "other"],
    ["I shipped an email digest for all my users", "shipped"],
    ["write a message I can send to the people who replied", "other"],
  ])("an honest request is not refused: %s → %s", (text, intent) => {
    expect(matchNotOffered(text)).toBeUndefined();
    expect(matchIntent(text)).toBe(intent);
  });

  it("an update to announce with 'post this for me' opens the update flow, which posts nothing", () => {
    const text = "I just added CSV export, post this for me";
    expect(matchIntent(text)).toBe("shipped");
    expect(routeIntent(text, state())!.notice).toContain(
      "Nothing is posted: you post and send it yourself."
    );
    // A mass message is refused even beside an update.
    expect(matchIntent("I just shipped search, DM everyone who liked my post")).toBe(
      "not-offered"
    );
  });

  it("a request to hold back stays what it was", () => {
    expect(matchIntent("never post for me")).toBe("other");
  });
});
