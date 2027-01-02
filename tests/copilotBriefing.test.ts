// @vitest-environment jsdom
// M30.0 — the Copilot's opener prints the page's decision; it never ranks again.
import { act, createElement, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { CopilotPanel } from "@/components/app/CopilotPanel";
import { initialFlowState } from "@/hooks/launchFlowReducer";
import type { AgentRun } from "@/lib/agentRuns";
import { DEMO_PROJECT } from "@/lib/demo";
import { decideNextMove } from "@/lib/nextMove";

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  vi.unstubAllGlobals();
});

it("opens with the move the page decided, including what only the page knows", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Element.prototype.scrollTo = () => undefined;
  const plan = {
    launchDate: "",
    strategy: DEMO_PROJECT.strategy,
    result: DEMO_PROJECT.result,
    workspace: { experiments: [], taskLog: [] },
    profile: DEMO_PROJECT.profile,
    facts: DEMO_PROJECT.facts,
    memory: initialFlowState.memory,
  };
  // The page also knows the server's agent tasks; the panel's own props do not.
  const stopped = { id: "a", status: "failed", updatedAt: new Date().toISOString() };
  const decision = decideNextMove(
    { ...plan, remote: { runs: [stopped as unknown as AgentRun], checked: true } },
    new Date()
  );
  const alone = decideNextMove(plan, new Date());
  expect(decision.primary.title).not.toBe(alone.primary.title);

  const noop = vi.fn();
  const props = {
    ...plan,
    decision,
    provider: "openai",
    loading: false,
    onAuthRequired: noop,
    applyAction: noop,
    rejectAction: noop,
    auditBlocked: noop,
    setTone: noop,
    addBannedClaim: noop,
    removeBannedClaim: noop,
    publishExperiment: noop,
    recordOutcome: noop,
    stopExperiment: noop,
    generateVariant: noop,
    onProviderFallback: noop,
  } as unknown as ComponentProps<typeof CopilotPanel>;
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  await act(async () => root.render(createElement(CopilotPanel, props)));
  await act(async () => container.querySelector("button")!.click());
  expect(container.textContent).toContain(`Next move: ${decision.primary.title}`);
  expect(container.textContent).not.toContain(`Next move: ${alone.primary.title}`);
});
