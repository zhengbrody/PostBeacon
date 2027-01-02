// @vitest-environment jsdom
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useAgentRun } from "@/hooks/useAgentRun";
import { deriveAgentPlan, type AgentAction, type AgentPlanInput } from "@/lib/agentPlan";
import type { MarketingStrategy, SuccessContract } from "@/lib/types";

/** A stand-in for the launch flow: each step takes one tick, then changes state. */
type Sim = { strategy: boolean; result: boolean; loading: boolean; error: boolean };
let api: {
  run: ReturnType<typeof useAgentRun>;
  sim: Sim;
  finish: (patch: Partial<Sim>) => void;
  /** The founder turns to another workspace while a step is in flight. */
  switchTo: (scope: string, sim: Sim) => void;
};
let calls: AgentAction[];
let container: HTMLDivElement;
let root: Root;

const input = (sim: Sim): AgentPlanInput => ({
  url: "https://example.com",
  hasProfile: true,
  facts: [],
  successContract: { primaryGoal: "5 signups" } as SuccessContract,
  strategy: sim.strategy
    ? ({ recommendations: [{}] } as unknown as MarketingStrategy)
    : null,
  selectedCount: sim.strategy ? 1 : 0,
  hasResult: sim.result,
  workspace: { experiments: [], taskLog: [] },
  loading: sim.loading,
  demo: false,
  now: new Date("2026-11-27T00:00:00Z"),
});

function Harness() {
  const [sim, setSim] = useState<Sim>({
    strategy: false,
    result: false,
    loading: false,
    error: false,
  });
  const [scope, setScope] = useState("A:1:false");
  const run = useAgentRun({
    scope,
    plan: deriveAgentPlan(input(sim)),
    loading: sim.loading,
    failed: sim.error,
    run: (action) => {
      calls.push(action);
      setSim((current) => ({ ...current, loading: true, error: false }));
    },
  });
  api = {
    run,
    sim,
    finish: (patch) => setSim((c) => ({ ...c, loading: false, ...patch })),
    switchTo: (next, nextSim) => {
      setScope(next);
      setSim(nextSim);
    },
  };
  return null;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  calls = [];
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(createElement(Harness)));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("useAgentRun", () => {
  it("does nothing until started", () => {
    expect(calls).toEqual([]);
    expect(api.run.active).toBe(false);
  });

  it("runs both agent steps once each and ends at the founder's step", () => {
    act(() => api.run.start());
    expect(calls).toEqual(["strategy"]);
    act(() => api.finish({ strategy: true }));
    expect(calls).toEqual(["strategy", "generate"]);
    act(() => api.finish({ result: true }));
    expect(calls).toEqual(["strategy", "generate"]);
    expect(api.run.active).toBe(false);
    expect(api.run.stopped).toBe("needs-you");
  });

  it("stops after a failed step without running the next one", () => {
    act(() => api.run.start());
    act(() => api.finish({ error: true }));
    expect(calls).toEqual(["strategy"]);
    expect(api.run.stopped).toBe("failed");
  });

  it("does not continue after the founder stops it mid-step", () => {
    act(() => api.run.start());
    act(() => api.run.stop());
    act(() => api.finish({ strategy: true }));
    expect(calls).toEqual(["strategy"]);
    expect(api.run.stopped).toBe("by-you");
  });

  it("stops rather than repeating a step that produced nothing", () => {
    act(() => api.run.start());
    act(() => api.finish({}));
    expect(calls).toEqual(["strategy"]);
    expect(api.run.stopped).toBe("incomplete");
  });

  // M30.0 P1-2: project B has a strategy and no drafts, which is exactly the
  // state in which a run left over from project A used to start a paid generate.
  const projectB: Sim = { strategy: true, result: false, loading: false, error: false };
  it.each([
    ["another project", "A:2:false"],
    ["the example", "A:2:true"],
    ["another account or sign-out", ":2:false"],
  ])("ends with no further step when the founder opens %s", (_label, scope) => {
    act(() => api.run.start());
    expect(calls).toEqual(["strategy"]);
    act(() => api.switchTo(scope, projectB));
    expect(calls).toEqual(["strategy"]);
    expect(api.run.active).toBe(false);
    expect(api.run.stopped).toBeNull();
    // Nothing later revives it: a render, a finished request, a failure.
    act(() => api.finish({}));
    act(() => api.finish({ error: true }));
    expect(calls).toEqual(["strategy"]);
    expect(api.run.active).toBe(false);
  });

  it("a run started in the new workspace is that workspace's own", () => {
    act(() => api.run.start());
    act(() => api.switchTo("A:2:false", projectB));
    act(() => api.run.start());
    expect(calls).toEqual(["strategy", "generate"]);
    expect(api.run.active).toBe(true);
  });

  it("a stop message does not follow the founder either", () => {
    act(() => api.run.start());
    act(() => api.finish({ error: true }));
    expect(api.run.stopped).toBe("failed");
    act(() => api.switchTo("A:2:false", projectB));
    expect(api.run.stopped).toBeNull();
  });
});
