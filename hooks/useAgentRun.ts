"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  nextAgentRunStep,
  type AgentAction,
  type AgentPlan,
  type AgentRunStop,
} from "@/lib/agentPlan";

/**
 * Runs the plan's agent steps in a row after one explicit start. Every decision
 * is `nextAgentRunStep`; this hook only holds "a run is active" and which steps
 * it already tried. Nothing is stored, so a reload always ends a run.
 *
 * A run belongs to the workspace it was started in. `scope` names that
 * workspace (account, opened project or example); the moment it differs, the
 * run is over: nothing is started, and no message from it follows the founder.
 */
export function useAgentRun({
  plan,
  loading,
  failed,
  run,
  scope,
}: {
  plan: AgentPlan;
  loading: boolean;
  failed: boolean;
  run: (action: AgentAction) => void;
  scope: string;
}) {
  const [state, setState] = useState<{
    scope: string;
    active: boolean;
    stopped: AgentRunStop | "by-you" | null;
  }>({ scope, active: false, stopped: null });
  // Read during render, so the first render of another workspace already sees
  // no run, before any effect could act on its plan.
  const mine = state.scope === scope;
  const active = mine && state.active;
  const stopped = mine ? state.stopped : null;
  const attempted = useRef(new Set<AgentAction>());
  const runRef = useRef(run);
  runRef.current = run;

  useEffect(() => {
    if (!active) return;
    const decision = nextAgentRunStep(plan, attempted.current, { loading, failed });
    if (decision.kind === "wait") return;
    if (decision.kind === "stop") {
      setState({ scope, active: false, stopped: decision.reason });
      return;
    }
    attempted.current.add(decision.action);
    runRef.current(decision.action);
  }, [active, plan, loading, failed, scope]);

  const start = useCallback(() => {
    attempted.current = new Set();
    setState({ scope, active: true, stopped: null });
  }, [scope]);
  /** Ends the run after the step in flight; it does not cancel that request. */
  const stop = useCallback(
    () => setState({ scope, active: false, stopped: "by-you" }),
    [scope]
  );

  return { active, stopped, start, stop };
}
