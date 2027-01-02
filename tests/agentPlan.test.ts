import { describe, expect, it } from "vitest";
import {
  canRunAhead,
  deriveAgentPlan,
  nextAgentRunStep,
  type AgentAction,
  type AgentPlanInput,
} from "@/lib/agentPlan";
import type { Experiment, Fact, MarketingStrategy, SuccessContract } from "@/lib/types";

const now = new Date("2026-11-26T12:00:00Z");
const fact = (id: string, status: Fact["status"]): Fact => ({
  id,
  claim: `claim ${id}`,
  sourceType: "page",
  status,
  confidence: 0.8,
  lastVerifiedAt: now.toISOString(),
});
const contract: SuccessContract = {
  primaryGoal: "Get 5 signups",
  primarySignal: "signups",
  minimumResult: 5,
  evaluationWindow: "72h",
} as SuccessContract;
const strategy = { recommendations: [{}, {}, {}] } as unknown as MarketingStrategy;
const experiment = (hoursAgo: number, checkpoints: string[] = []): Experiment =>
  ({
    id: "e1",
    status: "live",
    publishedAt: new Date(now.getTime() - hoursAgo * 3_600_000).toISOString(),
    outcomes: checkpoints.map((checkpoint) => ({ id: checkpoint, checkpoint })),
  }) as unknown as Experiment;

const base: AgentPlanInput = {
  url: "",
  hasProfile: false,
  facts: [],
  strategy: null,
  selectedCount: 0,
  hasResult: false,
  workspace: { experiments: [], taskLog: [] },
  loading: false,
  demo: false,
  now,
};
const plan = (patch: Partial<AgentPlanInput>) => deriveAgentPlan({ ...base, ...patch });
const step = (patch: Partial<AgentPlanInput>, id: string) =>
  plan(patch).steps.find((item) => item.id === id)!;
const analyzed = {
  url: "https://example.com",
  hasProfile: true,
  facts: [fact("a", "observed"), fact("b", "user-confirmed"), fact("c", "inferred")],
};

describe("deriveAgentPlan", () => {
  it("starts by asking for the URL and offers no agent action", () => {
    const result = plan({});
    expect(result.current?.id).toBe("read");
    expect(result.current?.status).toBe("needs-you");
    expect(result.steps.every((item) => !item.action)).toBe(true);
    expect(result.remainingModelRequests).toBe(4);
  });

  it("never points below the plan for the URL field, which now sits above it", () => {
    for (const url of ["", "https://example.com"]) {
      expect(step({ url }, "read").detail).not.toMatch(/below/i);
    }
  });

  it("counts verified facts from state and stops for the founder's goal", () => {
    const result = plan(analyzed);
    expect(result.steps[0].detail).toContain(
      "3 facts on record: 2 verified, 1 not verified"
    );
    expect(result.current?.id).toBe("confirm");
    expect(result.current?.owner).toBe("you");
    // Without a goal the agent may not rank channels.
    expect(step(analyzed, "channel").action).toBeUndefined();
    expect(step(analyzed, "channel").status).toBe("waiting");
  });

  it("offers channel ranking only after the goal is set", () => {
    const result = plan({ ...analyzed, successContract: contract });
    expect(result.current?.id).toBe("channel");
    expect(result.current?.action).toBe("strategy");
    expect(result.current?.modelRequests).toBe(2);
  });

  it("writes drafts only on an explicit approval of a selected channel", () => {
    const ranked = { ...analyzed, successContract: contract, strategy };
    expect(step(ranked, "drafts").status).toBe("needs-you");
    expect(step(ranked, "drafts").action).toBeUndefined();
    const selected = step({ ...ranked, selectedCount: 2 }, "drafts");
    expect(selected.action).toBe("generate");
    expect(selected.actionLabel).toContain("Approve");
    expect(selected.modelRequests).toBe(2);
  });

  it("never gives the agent an action for posting or measuring", () => {
    const ready = {
      ...analyzed,
      successContract: contract,
      strategy,
      selectedCount: 1,
      hasResult: true,
    };
    const result = plan(ready);
    expect(result.current?.id).toBe("publish");
    expect(result.current?.owner).toBe("you");
    expect(result.steps.every((item) => !item.action)).toBe(true);
    expect(result.remainingModelRequests).toBe(0);
  });

  it("waits until a check is due, then asks for the numbers", () => {
    const ready = {
      ...analyzed,
      successContract: contract,
      strategy,
      selectedCount: 1,
      hasResult: true,
    };
    const fresh = { experiments: [experiment(2)], taskLog: [] };
    expect(step({ ...ready, workspace: fresh }, "measure").status).toBe("waiting");
    const due = { experiments: [experiment(30)], taskLog: [] };
    expect(step({ ...ready, workspace: due }, "measure").status).toBe("needs-you");
    // M30.0: a 24h result is not the end of measuring; the 72h check is open work.
    const recorded = { experiments: [experiment(30, ["24h"])], taskLog: [] };
    const waiting = step({ ...ready, workspace: recorded }, "measure");
    expect(waiting.status).toBe("waiting");
    expect(waiting.detail).toContain("24h result recorded");
    expect(waiting.detail).toContain("72h check");
    const both = { experiments: [experiment(80, ["24h", "72h"])], taskLog: [] };
    expect(step({ ...ready, workspace: both }, "measure").status).toBe("done");
    const second = { experiments: [experiment(80, ["24h"])], taskLog: [] };
    expect(step({ ...ready, workspace: second }, "measure").status).toBe("needs-you");
  });

  it("shows running instead of an action while a request is in flight", () => {
    const busy = step(
      { ...analyzed, successContract: contract, loading: true, inFlight: "strategy" },
      "channel"
    );
    expect(busy.status).toBe("running");
    expect(busy.action).toBeUndefined();
  });

  it("spends nothing in the fictional demo", () => {
    const result = plan({ ...analyzed, successContract: contract, demo: true });
    expect(result.remainingModelRequests).toBe(0);
  });

  it("keeps the weekly task beside the path, never as the current step", () => {
    const ready = { ...analyzed, successContract: contract };
    expect(step(ready, "improve").status).toBe("ready");
    expect(plan(ready).current?.id).not.toBe("improve");
    expect(step(analyzed, "improve").status).toBe("waiting");
  });
});

describe("deriveAgentPlan: contacting people", () => {
  const person = (status: string) => ({ status }) as never;
  const withPeople = (...statuses: string[]) => ({
    ...analyzed,
    successContract: contract,
    workspace: { experiments: [], taskLog: [], outreach: statuses.map(person) },
  });
  it("waits for the confirmed goal, then is available beside the path", () => {
    expect(step(analyzed, "reach").status).toBe("waiting");
    const ready = plan({ ...analyzed, successContract: contract });
    expect(ready.steps.find((s) => s.id === "reach")).toMatchObject({
      status: "ready",
      owner: "you",
      modelRequests: 0,
    });
    // It never becomes the current step and never gives the agent an action.
    expect(ready.current?.id).toBe("channel");
    expect(ready.steps.find((s) => s.id === "reach")?.action).toBeUndefined();
  });
  it("needs the founder while a message is unsent or a reply is awaited", () => {
    expect(step(withPeople("new"), "reach").status).toBe("needs-you");
    expect(step(withPeople("replied", "sent"), "reach").status).toBe("needs-you");
    expect(step(withPeople("sent"), "reach").detail).toContain("1 awaiting a reply");
  });
  it("is done only when every contacted person is closed", () => {
    expect(step(withPeople("replied", "no-reply"), "reach").status).toBe("done");
  });
});

describe("deriveAgentPlan: research", () => {
  const source = (verification: string) => ({ verification });
  const researched = (example = false) => ({
    ...analyzed,
    successContract: contract,
    strategy,
    selectedCount: 1,
    hasResult: true,
    workspace: {
      experiments: [],
      taskLog: [],
      opportunityResearch: {
        example,
        sources: [source("quote-found"), source("fetch-failed"), source("user-provided")],
        opportunities: [{}],
      },
    } as never,
  });
  it("opens only in the workspace and never becomes the current step", () => {
    expect(step(analyzed, "research").status).toBe("waiting");
    const ready = plan({ ...researched(), workspace: { experiments: [], taskLog: [] } });
    expect(ready.steps.find((s) => s.id === "research")?.status).toBe("ready");
    expect(ready.current?.id).toBe("publish");
  });
  it("counts only sources whose quote was really found, and calls proposals hypotheses", () => {
    const done = step(researched(), "research");
    expect(done.status).toBe("done");
    expect(done.detail).toContain("2 sources with a real quote, 1 proposed invitation");
    expect(done.detail).toContain("not proof of demand");
  });
  it("ignores fictional example research", () => {
    expect(step(researched(true), "research").status).toBe("ready");
  });
});

describe("nextAgentRunStep", () => {
  const goal = { ...analyzed, successContract: contract };
  const ranked = { ...goal, strategy, selectedCount: 1 };
  const idle = { loading: false, failed: false };
  const tried = (...actions: AgentAction[]) => new Set(actions);

  it("is offered only where it does more than one step", () => {
    expect(canRunAhead(plan(goal))).toBe(true);
    expect(canRunAhead(plan(ranked))).toBe(false);
    expect(canRunAhead(plan(analyzed))).toBe(false);
  });

  it("ranks, then writes drafts, then stops at the founder's step", () => {
    expect(nextAgentRunStep(plan(goal), tried(), idle)).toEqual({
      kind: "run",
      action: "strategy",
    });
    expect(nextAgentRunStep(plan(ranked), tried("strategy"), idle)).toEqual({
      kind: "run",
      action: "generate",
    });
    expect(
      nextAgentRunStep(
        plan({ ...ranked, hasResult: true }),
        tried("strategy", "generate"),
        idle
      )
    ).toEqual({ kind: "stop", reason: "needs-you" });
  });

  it("waits while a request is in flight", () => {
    expect(
      nextAgentRunStep(plan({ ...goal, loading: true }), tried("strategy"), {
        loading: true,
        failed: false,
      })
    ).toEqual({ kind: "wait" });
  });

  it("stops on a failure and never retries the step", () => {
    expect(
      nextAgentRunStep(plan(goal), tried("strategy"), { loading: false, failed: true })
    ).toEqual({ kind: "stop", reason: "failed" });
    // The step returned without an error and without its result.
    expect(nextAgentRunStep(plan(goal), tried("strategy"), idle)).toEqual({
      kind: "stop",
      reason: "incomplete",
    });
  });

  it("does not treat an old on-screen error as this run's failure", () => {
    expect(nextAgentRunStep(plan(goal), tried(), { loading: false, failed: true })).toEqual(
      { kind: "run", action: "strategy" }
    );
  });

  it("stops instead of writing drafts when no channel is selected", () => {
    expect(
      nextAgentRunStep(plan({ ...ranked, selectedCount: 0 }), tried("strategy"), idle)
    ).toEqual({ kind: "stop", reason: "needs-you" });
  });
});
