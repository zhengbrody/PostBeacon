import { describe, expect, it } from "vitest";
import {
  agentCenterInput,
  agentInbox,
  homeAgentSummary,
  withToolAttention,
} from "@/lib/agentInbox";
import type { AgentRun } from "@/lib/agentRuns";
import { DEMO_PROJECT } from "@/lib/demo";
import { deriveWeekFigures, figureText, goalLine, homeHeadline } from "@/lib/home";
import type { NextMove } from "@/lib/nextMove";
import { defaultSuccessContract } from "@/lib/successContract";
import type { TodayAction } from "@/lib/today";
import type {
  Experiment,
  Outcome,
  OutreachContact,
  Round,
  RoundCheckIn,
} from "@/lib/types";

/** M30.1: what Home says is derived, and counts only what the founder entered. */
const NOW = new Date("2027-01-01T12:00:00.000Z");
const ago = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000).toISOString();

const outcome = (
  checkpoint: Outcome["checkpoint"],
  hours: number,
  values: Partial<Outcome> = {}
): Outcome => ({
  id: `${checkpoint}-${hours}`,
  checkpoint,
  recordedAt: ago(hours),
  ...values,
});
const post = (id: string, hours: number, outcomes: Outcome[] = []): Experiment => ({
  id,
  platformId: "twitter",
  platformName: "X / Twitter",
  community: "",
  angle: "a",
  variant: "v",
  hypothesis: "",
  publishedAt: ago(hours),
  status: "live",
  postIdx: 0,
  outcomes,
});
const round = (
  id: string,
  handoff: Round["handoff"],
  checkIns: RoundCheckIn[] = []
): Round => ({
  id,
  revision: 1,
  status: "confirmed",
  change: "c",
  availability: "public",
  audience: "a",
  tryAction: "t",
  question: "q",
  handoff,
  checkIns,
  createdAt: ago(100),
  updatedAt: ago(1),
});
const week = (
  experiments: Experiment[] = [],
  rounds: Round[] = [],
  outreach: OutreachContact[] = []
) => deriveWeekFigures({ experiments, rounds, outreach }, NOW);

describe("this week: only what the founder recorded", () => {
  it("nothing entered is 'Not recorded', never 0", () => {
    const empty = week();
    expect(empty.published).toBe(0);
    for (const figure of [empty.replies, empty.trials, empty.payingCustomers]) {
      expect(figure.value).toBeNull();
      expect(figureText(figure)).toBe("Not recorded");
    }
    // A post with no result entered adds to Published and to nothing else.
    const posted = week([post("a", 30)]);
    expect(posted.published).toBe(1);
    expect(posted.replies).toEqual({ value: null, missing: 0 });
    expect(posted.signups).toBeNull();
    expect(posted.revenue).toBeNull();
  });

  it("a zero the founder observed is 0", () => {
    const figures = week([post("a", 30, [outcome("24h", 2, { replies: 0, signups: 0 })])]);
    expect(figures.replies).toEqual({ value: 0, missing: 0 });
    expect(figureText(figures.replies)).toBe("0");
    expect(figures.signups).toBe(0);
  });

  it("uses one read per post: the 72h number replaces the 24h one, it is not added", () => {
    const figures = week([
      post("a", 80, [
        outcome("24h", 50, { replies: 4, signups: 1 }),
        outcome("72h", 2, { replies: 9, signups: 3 }),
      ]),
    ]);
    expect(figures.replies.value).toBe(9);
    expect(figures.signups).toBe(3);
  });

  it("keeps the 24h number when the 72h read left that field empty", () => {
    const figures = week([
      post("a", 80, [
        outcome("24h", 50, { replies: 4 }),
        outcome("72h", 2, { signups: 2 }),
      ]),
    ]);
    expect(figures.replies.value).toBe(4);
    expect(figures.signups).toBe(2);
  });

  it("adds across posts, and says how many have no entry instead of counting them as 0", () => {
    const figures = week([
      post("a", 30, [outcome("24h", 2, { replies: 2 })]),
      post("b", 40, [outcome("24h", 3, { replies: 5 })]),
      post("c", 10),
    ]);
    expect(figures.published).toBe(3);
    expect(figures.replies).toEqual({ value: 7, missing: 1 });
  });

  it("includes updates: posted or sent counts once, and their check-ins carry replies and trials", () => {
    const figures = week(
      [],
      [
        round("r1", { postedAt: ago(60), sentAt: ago(59) }, [
          { checkpoint: "early", recordedAt: ago(50), replies: 1 },
          { checkpoint: "24h", recordedAt: ago(30), replies: 2, tried: 1 },
          { checkpoint: "72h", recordedAt: ago(1), notChecked: true },
        ]),
      ]
    );
    expect(figures.published).toBe(1);
    expect(figures.replies.value).toBe(2);
    expect(figures.trials.value).toBe(1);
  });

  it("copying or opening an update is not publishing it", () => {
    const figures = week([], [round("r1", { copiedAt: ago(5), openedAt: ago(4) })]);
    expect(figures.published).toBe(0);
    expect(figures.trials.value).toBeNull();
  });

  it("signups on a post are shown beside trials, never added to them", () => {
    const figures = week(
      [post("a", 30, [outcome("24h", 2, { signups: 4 })])],
      [
        round("r1", { sentAt: ago(40) }, [
          { checkpoint: "24h", recordedAt: ago(10), tried: 2 },
        ]),
      ]
    );
    expect(figures.trials.value).toBe(2);
    expect(figures.signups).toBe(4);
  });

  it("no record holds paying customers: always 'Not recorded', whatever revenue was typed", () => {
    const figures = week([post("a", 30, [outcome("24h", 2, { revenue: 120 })])]);
    expect(figures.payingCustomers.value).toBeNull();
    expect(figures.revenue).toBe(120);
  });

  it("leaves out what is older than seven days, unless its result was entered this week", () => {
    const old = week([post("a", 200, [outcome("72h", 190, { replies: 3 })])]);
    expect(old.published).toBe(0);
    expect(old.replies.value).toBeNull();
    const late = week([post("a", 200, [outcome("72h", 5, { replies: 3 })])]);
    expect(late.published).toBe(0);
    expect(late.replies.value).toBe(3);
  });

  it("a number entered before this week is not this week's number", () => {
    // Posted 20 days ago, its 24h result 19 days ago; only a note this week.
    const figures = week([
      post("a", 480, [
        outcome("24h", 456, { replies: 50, signups: 7, revenue: 900 }),
        outcome("72h", 5, { qualitativeFeedback: "quiet" }),
      ]),
    ]);
    expect(figures.replies.value).toBeNull();
    expect(figures.signups).toBeNull();
    expect(figures.revenue).toBeNull();
  });

  it("a result set aside as not counted adds nothing", () => {
    const figures = week([
      post("a", 30, [
        { ...outcome("24h", 5, { replies: 9 }), invalidatedReason: "tracking-broken" },
      ]),
    ]);
    expect(figures.replies.value).toBeNull();
  });

  it("contacts marked as replied are their own line, never added to Replies", () => {
    const contact = (status: OutreachContact["status"], hours: number, edited = hours) =>
      ({
        id: `${status}-${hours}`,
        status,
        closedAt: ago(hours),
        updatedAt: ago(edited),
      }) as OutreachContact;
    const round = {
      id: "r1",
      status: "confirmed",
      handoff: { sentAt: ago(30) },
      checkIns: [{ checkpoint: "24h", recordedAt: ago(2), replies: 1 }],
    } as unknown as Round;
    const figures = week(
      [],
      [round],
      // The same reply, also marked on the contact; an old reply edited today;
      // a contact still waiting.
      [contact("replied", 5), contact("replied", 300, 1), contact("sent", 2)]
    );
    expect(figures.replies.value).toBe(1);
    expect(figures.contactReplies).toBe(1);
  });

  it("an update posted earlier and sent this week counts as published this week", () => {
    const round = {
      id: "r1",
      status: "confirmed",
      handoff: { postedAt: ago(240), sentAt: ago(20) },
    } as unknown as Round;
    expect(week([], [round]).published).toBe(1);
  });
});

describe("the goal, in one line", () => {
  it("names the signal, the minimum and the window", () => {
    const contract = { ...defaultSuccessContract("Signups / installs"), minimumResult: 3 };
    expect(goalLine(contract)).toBe("Signups / installs: at least 3 within 72 hours");
    expect(goalLine({ ...contract, evaluationWindow: "24h" })).toContain("within 24 hours");
  });
  it("falls back to the stated goal, then to 'Not set'", () => {
    expect(goalLine(undefined, " More signups ")).toBe("More signups");
    expect(goalLine(undefined)).toBe("Not set");
  });
});

describe("the one task's headline", () => {
  const action = (patch: Partial<TodayAction>): TodayAction =>
    ({
      id: "a",
      kind: "post",
      title: "t",
      whyNow: "",
      estMinutes: 5,
      ...patch,
    }) as TodayAction;
  const move = (patch: Partial<NextMove>): NextMove => ({
    id: "m",
    kind: "publish-scheduled",
    rank: 5,
    title: "Post to X / Twitter",
    why: "",
    label: "primary",
    target: { surface: "today", action: action({}) },
    actionLabel: "",
    modelRequests: 0,
    waitsForYou: true,
    skippable: true,
    ...patch,
  });
  const say = (patch: Partial<NextMove>, channel: string | undefined = "X / Twitter") =>
    homeHeadline(move(patch), { channel, now: NOW });

  it("a draft that is ready", () => {
    expect(say({})).toEqual({
      headline: "Your next post is ready",
      status: "X / Twitter · Ready to review",
    });
    expect(say({ kind: "test-channel" }).status).toBe(
      "X / Twitter · A channel you have not tried"
    );
  });

  it("a check that is open", () => {
    expect(
      say({
        kind: "record-result",
        target: { surface: "today", action: action({ kind: "record", checkpoint: "72h" }) },
      })
    ).toEqual({
      headline: "Add your 72h results",
      status: "X / Twitter · 72h check is open",
    });
    expect(
      say(
        {
          kind: "record-result",
          title: "Record the 24h check-in for your update",
          target: { surface: "today", tool: "round" },
        },
        undefined
      )
    ).toEqual({
      headline: "Add your 24h check-in",
      status: "Your update · 24h check-in is open",
    });
  });

  it("waiting: says when the check opens, and nothing once that time has passed", () => {
    const waiting = {
      kind: "wait" as const,
      title: "Wait for the 72h check on X / Twitter",
    };
    expect(
      say({ ...waiting, dueAt: new Date(NOW.getTime() + 5 * 3_600_000).toISOString() })
    ).toEqual({
      headline: "Waiting for results on X / Twitter",
      status: "Posted by you · 72h check opens in 5h",
    });
    expect(say({ ...waiting, dueAt: ago(1) }).status).toBe("Posted by you");
  });

  it("after the deciding result, a follow-up to prepare, and a channel with no draft", () => {
    expect(say({ kind: "decide-after-result" }).headline).toBe("Choose what's next");
    expect(
      say({
        kind: "continue-planned",
        target: { surface: "today", action: action({ kind: "prepare" }) },
      })
    ).toEqual({
      headline: "Prepare your next post",
      status: "X / Twitter · You chose this follow-up",
    });
    expect(
      say(
        { kind: "test-channel", target: { surface: "plan", platformId: "reddit" } },
        "Reddit"
      )
    ).toEqual({ headline: "Try Reddit", status: "No draft yet" });
  });

  it("a blocked draft keeps its own title and says it is not ready", () => {
    expect(say({ kind: "fix-blocker", title: "Fix the draft for X / Twitter" })).toEqual({
      headline: "Fix the draft for X / Twitter",
      status: "X / Twitter · Not ready to post",
    });
  });

  it("nothing waiting", () => {
    expect(say({ kind: "review-progress" }, undefined)).toEqual({
      headline: "Nothing is waiting for you",
      status: "You are up to date",
    });
  });
});

describe("Home's agent activity is the Agent page's own records", () => {
  const run = (patch: Partial<AgentRun>) =>
    ({
      id: "run-1",
      projectId: "p1",
      status: "ready",
      phase: "ready",
      provider: "openai",
      interrupted: false,
      canResume: false,
      modelAttempted: true,
      sourceCount: 1,
      checkedSources: 1,
      updatedAt: ago(1),
      createdAt: ago(2),
      input: {
        mode: "product-led",
        sources: [],
        brief: { audience: "a", task: "t", feedback: "f" },
      },
      ...patch,
    }) as AgentRun;
  const input = (patch: Partial<Parameters<typeof agentCenterInput>[0]> = {}) =>
    agentCenterInput({
      strategy: DEMO_PROJECT.strategy,
      result: DEMO_PROJECT.result,
      workspace: { experiments: [], taskLog: [] },
      profile: DEMO_PROJECT.profile,
      facts: DEMO_PROJECT.facts,
      demo: false,
      runs: [],
      runsChecked: true,
      planLoading: false,
      roundDrafting: false,
      contactsDrafting: false,
      taskPlanning: false,
      researchBusy: false,
      ...patch,
    });

  it("says nothing is running unless a request or a task is in flight", () => {
    expect(homeAgentSummary(input(), NOW).working).toBeUndefined();
    expect(homeAgentSummary(input({ researchBusy: true }), NOW).working).toBe(
      "Sending your research task request"
    );
    expect(
      homeAgentSummary(input({ planLoading: true, planMessage: "Ranking channels…" }), NOW)
        .working
    ).toBe("Ranking channels…");
    expect(
      homeAgentSummary(input({ runs: [run({ status: "running" })] }), NOW).working
    ).toMatch(/^Research task: /);
    // A task whose worker stopped, and a finished one, are not work in progress.
    for (const stopped of [run({ status: "running", interrupted: true }), run({})])
      expect(homeAgentSummary(input({ runs: [stopped] }), NOW).working).toBeUndefined();
  });

  it("lists what the agent prepared, in the inbox's order, without Home's own task", () => {
    const state = input({ runs: [run({})] });
    const prepared = agentInbox(state, NOW).filter((item) => item.preparedBy === "agent");
    expect(prepared.length).toBeGreaterThan(0);
    expect(homeAgentSummary(state, NOW).waiting.map((item) => item.id)).toEqual(
      prepared.map((item) => item.id)
    );
    expect(
      homeAgentSummary(state, NOW, prepared[0].id).waiting.map((item) => item.id)
    ).toEqual(prepared.slice(1).map((item) => item.id));
  });

  it("a daily-search authorization to review waits on Home and opens its own row", () => {
    const mission = {
      enabled: true,
      needsReview: true,
      expiresAt: ago(-24),
      example: false,
    };
    const item = homeAgentSummary(input({ mission }), NOW).waiting.find(
      (waiting) => waiting.id === "mission:review"
    );
    expect(item).toMatchObject({
      id: "mission:review",
      note: "Waiting for you",
      move: { target: { surface: "agent", tool: "daily-research" } },
    });
  });

  it("an agent tool that needs attention is added once, with its own status", () => {
    const state = input({ runs: [run({})] });
    const summary = homeAgentSummary(state, NOW);
    const opened = summary.waiting.flatMap(({ move }) =>
      move.target.surface === "agent" ? [move.target.tool] : []
    );
    expect(opened).toContain("trial-kit");
    const merged = withToolAttention(summary, [
      // Already opened by the finished research above: not named twice.
      { id: "trial-kit", title: "Trial invitation", status: "Ready for your review" },
      {
        id: "scheduled-publishing",
        title: "Scheduled posting",
        status: "Reconnect Buffer",
      },
    ]);
    expect(merged.waiting.slice(summary.waiting.length)).toEqual([
      expect.objectContaining({
        id: "tool:scheduled-publishing",
        title: "Scheduled posting",
        note: "Reconnect Buffer",
        move: expect.objectContaining({
          target: { surface: "agent", tool: "scheduled-publishing" },
        }),
      }),
    ]);
  });

  it("shows at most three events, all the agent's own, newest first", () => {
    const events = homeAgentSummary(
      input({ runs: [run({}), run({ id: "run-2", status: "failed", updatedAt: ago(3) })] }),
      NOW
    ).events;
    expect(events.length).toBeGreaterThan(0);
    expect(events.length).toBeLessThanOrEqual(3);
    expect(events.every((event) => event.actor === "agent")).toBe(true);
    const times = events.map((event) => event.at);
    expect([...times].sort().reverse()).toEqual(times);
  });
});
