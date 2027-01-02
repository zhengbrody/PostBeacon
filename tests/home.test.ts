import { describe, expect, it } from "vitest";
import type { AgentRun } from "@/lib/agentRuns";
import {
  deriveAgentActivity,
  deriveWeekFigures,
  figureText,
  goalLine,
  homeHeadline,
  type AgentActivityInput,
} from "@/lib/home";
import type { NextMove } from "@/lib/nextMove";
import { defaultSuccessContract } from "@/lib/successContract";
import type { TodayAction } from "@/lib/today";
import type {
  Experiment,
  MarketingStrategy,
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

  it("a contact the founder marked as replied this week is one reply", () => {
    const contact = (status: OutreachContact["status"], hours: number) =>
      ({ id: `${status}-${hours}`, status, updatedAt: ago(hours) }) as OutreachContact;
    const figures = week(
      [],
      [],
      [contact("replied", 5), contact("replied", 300), contact("sent", 2)]
    );
    expect(figures.replies.value).toBe(1);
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

describe("agent activity: real records only", () => {
  const input = (patch: Partial<AgentActivityInput> = {}): AgentActivityInput => ({
    strategy: null,
    result: null,
    workspace: {},
    runs: [],
    loading: false,
    agentBusy: false,
    tools: [],
    ...patch,
  });
  const run = (patch: Partial<AgentRun>) =>
    ({
      id: "r",
      status: "ready",
      updatedAt: ago(1),
      interrupted: false,
      ...patch,
    }) as AgentRun;

  it("is empty, and not working, when nothing happened", () => {
    expect(deriveAgentActivity(input())).toEqual({
      events: [],
      waiting: [],
      working: false,
    });
  });

  it("lists what exists, newest first, at most three", () => {
    const activity = deriveAgentActivity(
      input({
        strategy: {
          recommendations: [{}, {}],
          meta: { generatedAt: ago(40) },
        } as unknown as MarketingStrategy,
        result: {
          content: [
            { meta: { generatedAt: ago(30) } },
            { meta: { generatedAt: ago(29) } },
            {},
          ],
          schedule: [],
        } as never,
        workspace: {
          rounds: [
            {
              ...round("r1", undefined),
              updatedAt: ago(3),
              invitation: { source: "agent" },
            } as Round,
            {
              ...round("r2", undefined),
              updatedAt: ago(2),
              invitation: { source: "founder" },
            } as Round,
          ],
          outreach: [
            { message: "m", messageSource: "agent", updatedAt: ago(5) },
            { message: "m", messageSource: "founder", updatedAt: ago(1) },
          ] as OutreachContact[],
        },
      })
    );
    expect(activity.events.map((event) => event.text)).toEqual([
      "Drafted the wording for your update",
      "Drafted 1 contact message for you to send",
      "Wrote drafts for 2 channels",
    ]);
  });

  it("an example trial invitation is not something the agent did", () => {
    const research = { completedAt: ago(1), sources: [{}], example: true };
    const events = (example: boolean) =>
      deriveAgentActivity(
        input({ workspace: { opportunityResearch: { ...research, example } as never } })
      ).events;
    expect(events(true)).toEqual([]);
    expect(events(false)[0].text).toBe("Read 1 source and prepared a trial invitation");
  });

  it("says 'working' only while something is in flight", () => {
    const working = (patch: Partial<AgentActivityInput>) =>
      deriveAgentActivity(input(patch)).working;
    expect(working({ loading: true })).toBe(true);
    expect(working({ agentBusy: true })).toBe(true);
    expect(working({ runs: [run({ status: "running" })] })).toBe(true);
    expect(working({ runs: [run({ status: "queued" })] })).toBe(true);
    // A task whose worker stopped, and finished or failed tasks, are not work.
    expect(working({ runs: [run({ status: "running", interrupted: true })] })).toBe(false);
    expect(working({ runs: [run({ status: "ready" }), run({ status: "failed" })] })).toBe(
      false
    );
  });

  it("a stopped task is reported as stopped, a finished one as waiting for review", () => {
    const texts = deriveAgentActivity(
      input({
        runs: [
          run({ status: "ready", updatedAt: ago(1) }),
          run({ status: "running", interrupted: true, updatedAt: ago(2) }),
        ],
      })
    ).events.map((event) => event.text);
    expect(texts).toEqual([
      "Finished a research task; it waits for your review",
      "A research task stopped before it finished",
    ]);
  });

  it("waiting is every tool that needs the founder, and a working tool is said once", () => {
    const activity = deriveAgentActivity(
      input({
        agentBusy: true,
        tools: [
          {
            id: "trial-kit",
            title: "Trial invitation",
            status: { text: "Working", attention: true },
          },
          {
            id: "daily-research",
            title: "Daily search",
            status: { text: "Ready for your review", attention: true },
          },
          {
            id: "scheduled-publishing",
            title: "Scheduled posting",
            status: { text: "Not connected", attention: false },
          },
          { title: "Agent tools", status: { text: "Setup needed", attention: true } },
        ],
      })
    );
    expect(activity.working).toBe(true);
    expect(activity.waiting).toEqual([
      { id: "daily-research", title: "Daily search", status: "Ready for your review" },
      { title: "Agent tools", status: "Setup needed" },
    ]);
  });
});
