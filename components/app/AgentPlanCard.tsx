"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { AGENT_STEP_REQUESTS, canRunAhead } from "@/lib/agentPlan";
import type {
  AgentAction,
  AgentPlan,
  AgentStep,
  AgentStepId,
  AgentStepStatus,
  AgentView,
} from "@/lib/agentPlan";

const STATUS: Record<AgentStepStatus, { label: string; tone: string; mark: string }> = {
  done: { label: "Done", tone: "border-emerald-700/60 text-emerald-300", mark: "✓" },
  running: { label: "Working", tone: "border-accent-600 text-accent-200", mark: "…" },
  ready: { label: "Ready", tone: "border-accent-700/60 text-accent-300", mark: "→" },
  "needs-you": {
    label: "Needs you",
    tone: "border-amber-700/60 text-amber-300",
    mark: "!",
  },
  waiting: { label: "Waiting", tone: "border-line text-neutral-500", mark: "·" },
};

function StepRow({
  step,
  current,
  view,
  expanded,
  onOpen,
}: {
  step: AgentStep;
  current: boolean;
  view: AgentView;
  expanded: boolean;
  onOpen: (view: AgentView, stepId: AgentStepId) => void;
}) {
  const status = STATUS[step.status];
  // On its own surface the plan is not the step it describes, so every step
  // that has a view can be opened from it, the workspace's included.
  const canOpen =
    step.view && (expanded || step.view !== view) && step.status !== "waiting";
  return (
    <li
      aria-current={current ? "step" : undefined}
      className={`rounded-lg border px-3 py-2.5 ${
        current ? "border-accent-700/60 bg-accent-950/20" : "border-line/60"
      }`}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span
          className={`rounded border px-1.5 py-0.5 text-xs font-semibold ${status.tone}`}
        >
          <span aria-hidden>{status.mark} </span>
          {status.label}
        </span>
        <span className="min-w-0 flex-1 text-sm font-medium text-neutral-100">
          {step.title}
        </span>
        <span className="text-xs text-neutral-500">
          {step.owner === "agent" ? "Agent" : "You"}
        </span>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-neutral-400">{step.detail}</p>
      {canOpen && (
        <button
          type="button"
          className="mt-1.5 text-xs font-medium text-accent-300 hover:text-accent-200"
          onClick={() => onOpen(step.view!, step.id)}
        >
          {step.openLabel}
        </button>
      )}
    </li>
  );
}

/**
 * One place to see what the agent has done, what it will do next and where it
 * stops for the founder. It adds no state and no model route: every status is
 * derived by `deriveAgentPlan`, and the single button runs an existing step.
 * `expanded` is the workspace's Agent surface, where the plan is kept, opened
 * and unframed, under "How the agent works" (M30.3). On a setup step it is a
 * closed bar whose summary line says what is next. Above
 * Diagnose its step button is quiet: that page has one primary action, and
 * it is the same step.
 */
export function AgentPlanCard({
  plan,
  view,
  loading,
  demo,
  expanded = false,
  onRun,
  onOpen,
  agentRun,
}: {
  plan: AgentPlan;
  view: AgentView;
  expanded?: boolean;
  loading: boolean;
  demo: boolean;
  onRun: (action: AgentAction) => void;
  onOpen: (view: AgentView, stepId: AgentStepId) => void;
  agentRun: {
    active: boolean;
    stopped: "needs-you" | "failed" | "incomplete" | "by-you" | null;
    start: () => void;
    stop: () => void;
  };
}) {
  const current = plan.current;
  const runAheadRequests =
    AGENT_STEP_REQUESTS.channel + AGENT_STEP_REQUESTS.draftsPerChannel;
  const requests = plan.remainingModelRequests;
  const [open, setOpen] = useState(expanded);
  const panelId = useId();
  // Under "How the agent works" the plan sits inside that panel: no second frame.
  const Frame = expanded ? "div" : Card;
  return (
    <Frame className={expanded ? "no-print" : "no-print mb-6 p-4 sm:p-5"}>
      {/* A heading, so the plan is reachable by heading navigation. */}
      <h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((current) => !current)}
          className="flex min-h-11 w-full flex-wrap items-center justify-between gap-2 text-left"
        >
          <span className="min-w-0">
            <span className="block text-xs font-semibold text-accent-300">
              Marketing agent
            </span>
            <span className="mt-0.5 block text-sm font-semibold text-neutral-100">
              {plan.headline}
            </span>
          </span>
          <span className="text-xs text-neutral-400">
            {plan.doneCount} of {plan.steps.length} steps done ·{" "}
            {open ? "hide plan" : "show plan"}
          </span>
        </button>
      </h2>
      <div id={panelId} hidden={!open}>
        <ol className="mt-4 space-y-2" aria-label="Agent plan">
          {plan.steps.map((step) => (
            <StepRow
              key={step.id}
              step={step}
              current={step.id === current?.id}
              view={view}
              expanded={expanded}
              onOpen={onOpen}
            />
          ))}
        </ol>
        <p className="mt-3 text-xs leading-relaxed text-neutral-500">
          {demo
            ? "Fictional example: no step here calls a model."
            : requests > 0
              ? `The remaining agent steps use about ${requests} model request${requests === 1 ? "" : "s"} from your daily allowance.`
              : "No agent step is left that calls a model."}{" "}
          The agent prepares and never posts. Every step marked You waits for you.
        </p>
      </div>
      {agentRun.active ? (
        <div className="mt-4 flex flex-wrap items-center gap-3" role="status">
          <span className="text-xs text-accent-200">
            Running the agent steps in a row. It stops at the next step that needs you.
          </span>
          <Button size="sm" variant="outline" onClick={agentRun.stop}>
            Stop after this step
          </Button>
        </div>
      ) : (
        current?.action && (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button
              size="sm"
              variant={view === "profile" ? "outline" : "primary"}
              disabled={loading}
              onClick={() => onRun(current.action!)}
            >
              {current.actionLabel}
            </Button>
            {!demo && canRunAhead(plan) && (
              <Button
                size="sm"
                variant="outline"
                disabled={loading}
                onClick={agentRun.start}
              >
                Run through to drafts
              </Button>
            )}
            {!demo && (
              <span className="text-xs text-neutral-500">
                One step uses about {current.modelRequests} model request
                {current.modelRequests === 1 ? "" : "s"}.
                {canRunAhead(plan) &&
                  ` Running through uses about ${runAheadRequests} and writes drafts for the agent's top channel without asking you first.`}
              </span>
            )}
          </div>
        )
      )}
      {!agentRun.active && agentRun.stopped && (
        <p className="mt-3 text-xs leading-relaxed text-neutral-400" role="status">
          {
            {
              "needs-you": "The run finished its steps. The next step is yours.",
              failed: "The run stopped because a step failed. Nothing after it was run.",
              incomplete:
                "The run stopped because a step did not finish, usually because the project changed while it ran. Nothing after it was run.",
              "by-you": "You stopped the run. A step already in flight may still finish.",
            }[agentRun.stopped]
          }
        </p>
      )}
    </Frame>
  );
}
