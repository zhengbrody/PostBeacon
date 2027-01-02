"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";
import type { GrowthAgentControls } from "@/hooks/useGrowthAgent";
import type { OutreachController } from "@/hooks/useOutreach";
import type { RoundController } from "@/hooks/useRound";
import type { WeeklyTaskController } from "@/hooks/useWeeklyTask";
import {
  NOTHING_RUNNING,
  agentActivity,
  agentCenterInput,
  agentInProgress,
  agentInbox,
  agentObjective,
  toolMove,
  type AgentActivityEvent,
  type AgentCenterInput,
  type AgentCommand,
  type AgentVerb,
  type StandingMissionHandle,
} from "@/lib/agentInbox";
import { permissionSwitches } from "@/lib/agentPermissions";
import type { NextMove, NextMoveDecision } from "@/lib/nextMove";
import type {
  AnalysisReceipt,
  Fact,
  GenerateResult,
  MarketingStrategy,
  ProductMemory,
  ProductProfile,
  WorkspaceState,
} from "@/lib/types";
import { AgentCommandInput } from "./AgentCommandInput";
import { PermissionMatrix } from "./PermissionMatrix";

const H2 = "text-base font-semibold text-neutral-100";
const ROW = "rounded-xl border border-line p-4";
const EXAMPLE =
  "rounded border border-amber-700/60 px-1.5 py-0.5 text-xs font-medium text-amber-300";
const EMPTY = "text-[15px] text-neutral-400";

function ago(at: string, now: Date): string {
  const minutes = Math.floor((now.getTime() - Date.parse(at)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return days < 30 ? `${days} d ago` : at.slice(0, 10);
}

function requests(event: AgentActivityEvent): string | undefined {
  if (event.modelRequests === undefined) return undefined;
  if (event.modelRequests === 0) return "No model request";
  return `${event.modelRequestsAtLeast ? "At least " : ""}${event.modelRequests} model request${event.modelRequests === 1 ? "" : "s"}`;
}

/** An item's buttons. A verb that discards something asks once, in place. */
function Verbs({
  owner,
  verbs,
  filled,
  onCommand,
}: {
  owner: string;
  verbs: AgentVerb[];
  /** The surface's one filled button is the first item's first verb. */
  filled: boolean;
  onCommand: (command: AgentCommand) => void;
}) {
  const [asking, setAsking] = useState<AgentVerb>();
  if (!verbs.length) return null;
  if (asking)
    return (
      <div className="mt-3 space-y-2" role="group" aria-label={`${asking.label}: confirm`}>
        <p className="text-sm text-neutral-200">{asking.confirm}</p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            className="min-h-11"
            onClick={() => {
              setAsking(undefined);
              onCommand(asking.command);
            }}
          >
            Yes, {asking.label.toLowerCase()}
          </Button>
          <Button variant="ghost" className="min-h-11" onClick={() => setAsking(undefined)}>
            Keep it
          </Button>
        </div>
      </div>
    );
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {verbs.map((item, index) =>
        item.command.type === "open-source" ? (
          <a
            key={`${owner}:${item.label}`}
            href={item.command.href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center rounded-lg border border-line px-5 text-sm font-medium text-neutral-200 hover:border-accent-500"
          >
            {item.label} ↗
          </a>
        ) : (
          <Button
            key={`${owner}:${item.label}`}
            variant={filled && index === 0 ? "primary" : index === 0 ? "outline" : "ghost"}
            className="min-h-11"
            onClick={() => (item.confirm ? setAsking(item) : onCommand(item.command))}
          >
            {item.label}
          </Button>
        )
      )}
    </div>
  );
}

export interface AgentCenterProps {
  /** THE next move (`lib/nextMove.ts`): the inbox keeps its order. */
  decision: NextMoveDecision;
  launchDate?: string;
  strategy: MarketingStrategy | null;
  result: GenerateResult | null;
  workspace: WorkspaceState;
  profile: ProductProfile | null;
  facts: Fact[];
  memory: ProductMemory;
  productUrl?: string;
  analysisReceipt?: AnalysisReceipt | null;
  growthAgent: GrowthAgentControls;
  weeklyTask: WeeklyTaskController;
  outreach: OutreachController;
  round: RoundController;
  /** The plan's own request (analyse, rank, write drafts) is in flight. */
  loading: boolean;
  loadingMessage?: string;
  demo: boolean;
  now: Date;
  /** The standing daily-research authorization, reported by its own card. */
  mission?: StandingMissionHandle | null;
  /** The two switch rows' own one-line states, when their cards reported them. */
  switchStatus?: { publishing?: string; dailyResearch?: string };
  /** Copilot is mounted for this project. */
  copilotAvailable: boolean;
  onOpenMove: (move: NextMove) => void;
  onSkipMove: (move: NextMove) => void;
  onCancelPlanned: (planId: string) => void;
  onClearResearch: () => void;
  onReviewAgent: (runId: string) => void;
  onSetGoal: () => void;
  onOpenHome: () => void;
  /** Puts the founder's own sentence into a tool's empty form. */
  onPrefill: (prefill: { tool: "round" | "weekly-task"; text: string }) => void;
  onAskCopilot: (prompt: string) => void;
  /** Set while the project is read-only: called instead of any command that writes. */
  onRefused?: () => void;
  /** The nine-step plan, kept for transparency under "How the agent works". */
  plan: ReactNode;
}

/**
 * M30.3 the Agent surface: what the agent has done and what needs the
 * founder's decision. Everything shown is derived by `lib/agentInbox.ts` from
 * state that already exists; this component adds no state of its own beyond
 * what is typed into the box, and every button runs an existing command. It
 * has one filled button: the main verb of the first thing that waits.
 */
/** Commands that only open a place; they change nothing and spend nothing. */
const LOOKS_ONLY = new Set<AgentCommand["type"]>([
  "open-move",
  "open-source",
  "open-home",
  "set-goal",
]);
export const READ_ONLY_REFUSAL =
  "Nothing was changed. This project is read-only here: reload the page, then do that again.";

export function AgentCenter(props: AgentCenterProps) {
  const {
    decision,
    launchDate,
    strategy,
    result,
    workspace,
    profile,
    facts,
    memory,
    productUrl,
    analysisReceipt,
    growthAgent,
    weeklyTask,
    outreach,
    round,
    loading,
    loadingMessage,
    demo,
    now,
    mission,
    copilotAvailable,
  } = props;
  const runs = growthAgent.runs;
  const runsChecked = !growthAgent.checking && !growthAgent.error;
  const input: AgentCenterInput = useMemo(
    () =>
      agentCenterInput({
        decision,
        launchDate,
        strategy,
        result,
        workspace,
        profile,
        facts,
        memory,
        productUrl,
        analysisReceipt,
        demo,
        runs,
        runsChecked,
        planLoading: loading,
        planMessage: loadingMessage,
        roundDrafting: round.drafting,
        contactsDrafting: outreach.drafting,
        taskPlanning: weeklyTask.planning,
        researchBusy: growthAgent.busy,
        mission,
      }),
    [
      decision,
      launchDate,
      strategy,
      result,
      workspace,
      profile,
      facts,
      memory,
      productUrl,
      analysisReceipt,
      demo,
      runs,
      runsChecked,
      loading,
      loadingMessage,
      round.drafting,
      outreach.drafting,
      weeklyTask.planning,
      growthAgent.busy,
      mission,
    ]
  );
  const objective = useMemo(() => agentObjective(input, now), [input, now]);
  const inbox = useMemo(() => agentInbox(input, now), [input, now]);
  const progress = useMemo(() => agentInProgress(input, now), [input, now]);
  const activity = useMemo(() => agentActivity(input, now), [input, now]);
  const [status, setStatus] = useState("");

  /** The only place a command becomes a call: each one is an existing handler. */
  const run = (command: AgentCommand) => {
    // A read-only project can be looked at and navigated. Anything else is
    // refused here, so no line ever says a command worked when it did not.
    if (props.onRefused && !LOOKS_ONLY.has(command.type)) {
      props.onRefused();
      setStatus(READ_ONLY_REFUSAL);
      return;
    }
    const at = new Date().toISOString();
    const said = ((): string | null => {
      switch (command.type) {
        case "open-move":
          props.onOpenMove(command.move);
          return "";
        case "skip-move":
          props.onSkipMove(command.move);
          return "Put aside. Nothing you recorded was changed.";
        case "cancel-planned":
          props.onCancelPlanned(command.planId);
          return "Follow-up cancelled. Posts and results you recorded are unchanged.";
        case "archive-round":
          return (
            round.send({
              type: "archive",
              roundId: command.roundId,
              revision: command.revision,
              at,
            }) ?? "Invitation dismissed."
          );
        case "abandon-weekly-task":
          return (
            weeklyTask.send({ type: "abandoned", taskId: command.taskId, at }) ??
            "Task abandoned."
          );
        case "cancel-weekly-plan":
          weeklyTask.cancelPlanning();
          return "";
        case "clear-research":
          props.onClearResearch();
          return "Research cleared.";
        case "review-run":
          props.onReviewAgent(command.runId);
          props.onOpenMove(toolMove("trial-kit", "Review result"));
          return "";
        case "resume-run":
          void growthAgent.resume(command.runId);
          return "Resume requested. The task's row shows what the server answers.";
        case "cancel-run":
          void growthAgent.cancel(command.runId);
          return "Cancel requested. A request that was already sent may still finish.";
        case "pause-mission":
          mission?.pause();
          return "Pause requested. The daily search row shows the result.";
        case "set-goal":
          props.onSetGoal();
          return "";
        case "open-home":
          props.onOpenHome();
          return "";
        case "prefill-round":
          props.onPrefill({ tool: "round", text: command.text });
          props.onOpenMove(toolMove("round", "Open Announce an update"));
          return "";
        case "prefill-weekly-task":
          props.onPrefill({ tool: "weekly-task", text: command.pain });
          props.onOpenMove(toolMove("weekly-task", "Open the product task"));
          return "";
        case "ask-copilot":
          props.onAskCopilot(command.prompt);
          return "Copilot is open with your text. It is not sent until you press Send.";
        case "open-source":
          return "";
      }
    })();
    setStatus(said ?? "");
  };

  return (
    <div
      role="region"
      aria-label="Agent command centre"
      className="no-print mx-auto max-w-3xl space-y-8"
    >
      {demo && (
        <p className="text-sm text-amber-300">
          <span className={EXAMPLE}>Fictional example</span> Everything on this page is
          example data. Nothing here calls a model, posts or is saved.
        </p>
      )}

      <AgentCommandInput
        state={{
          workspace,
          decision,
          hasGoal: Boolean(workspace.successContract),
          demo,
          copilotAvailable,
        }}
        onCommand={run}
      />

      <p role="status" className={status ? "text-sm text-accent-200" : "sr-only"}>
        {status}
      </p>

      <section aria-labelledby="agent-objective" className="space-y-1">
        <h2 id="agent-objective" className={H2}>
          Current objective
        </h2>
        <p className="text-lg text-neutral-100">{objective.sentence}</p>
        {objective.detail && (
          <p className="text-sm leading-relaxed text-neutral-400">{objective.detail}</p>
        )}
        {objective.action && (
          <Verbs
            owner="objective"
            verbs={[objective.action]}
            filled={inbox.length === 0}
            onCommand={run}
          />
        )}
      </section>

      <section aria-labelledby="agent-inbox" className="space-y-3">
        <h2 id="agent-inbox" className={H2}>
          Needs your approval{inbox.length ? ` (${inbox.length})` : ""}
        </h2>
        {inbox.length === 0 ? (
          <p className={EMPTY}>Nothing is waiting for your decision.</p>
        ) : (
          <ul className="space-y-3">
            {inbox.map((item, index) => (
              <li key={item.id} className={ROW}>
                <p className="flex flex-wrap items-center gap-2 text-[13px] text-neutral-400">
                  <span>
                    {item.preparedBy === "agent" ? "Prepared by the agent" : "Yours"}
                  </span>
                  {item.example && <span className={EXAMPLE}>Fictional example</span>}
                </p>
                <h3 className="mt-1 text-base font-medium text-neutral-100">
                  {item.title}
                </h3>
                <p className="mt-1 break-words text-sm leading-relaxed text-neutral-300">
                  {item.detail}
                </p>
                <Verbs
                  owner={item.id}
                  verbs={item.verbs}
                  filled={index === 0}
                  onCommand={run}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="agent-progress" className="space-y-3">
        <h2 id="agent-progress" className={H2}>
          In progress
        </h2>
        {progress.length === 0 ? (
          <p className={EMPTY}>{NOTHING_RUNNING}</p>
        ) : (
          <ul className="space-y-3">
            {progress.map((row) => (
              <li key={row.id} className={ROW}>
                <p className="flex flex-wrap items-center gap-2 text-[13px] text-neutral-400">
                  <span>
                    {
                      {
                        request: "Running now",
                        "agent-task": "Running on the server",
                        "waiting-for-check": "Waiting for the clock",
                        "waiting-for-you": "Waiting for you",
                        standing: "Standing authorization",
                      }[row.kind]
                    }
                  </span>
                  {row.example && <span className={EXAMPLE}>Fictional example</span>}
                </p>
                <h3 className="mt-1 text-base font-medium text-neutral-100">{row.title}</h3>
                <p className="mt-1 break-words text-sm leading-relaxed text-neutral-300">
                  {row.detail}
                </p>
                <Verbs owner={row.id} verbs={row.verbs} filled={false} onCommand={run} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="agent-activity" className="space-y-3">
        <h2 id="agent-activity" className={H2}>
          Recent activity
        </h2>
        {activity.length === 0 ? (
          <p className={EMPTY}>Nothing has been recorded in this project yet.</p>
        ) : (
          <ol className="space-y-3">
            {activity.map((event) => (
              <li key={event.id} className="border-l-2 border-line pl-3">
                <p className="flex flex-wrap items-center gap-2 text-[13px] text-neutral-400">
                  <span
                    className={
                      event.actor === "agent"
                        ? "font-semibold text-accent-300"
                        : "font-semibold"
                    }
                  >
                    {event.actor === "agent" ? "Agent" : "You"}
                  </span>
                  <time dateTime={event.at} title={event.at}>
                    {ago(event.at, now)}
                  </time>
                  {requests(event) && <span>{requests(event)}</span>}
                  {event.needsApproval && (
                    <span className="text-amber-300">Waits for your decision</span>
                  )}
                  {event.example && <span className={EXAMPLE}>Fictional example</span>}
                </p>
                <p className="mt-0.5 break-words text-[15px] text-neutral-100">
                  {event.what}
                </p>
                {event.changed && (
                  <p className="break-words text-sm leading-relaxed text-neutral-400">
                    {event.changed}
                  </p>
                )}
                {event.next && (
                  <p className="break-words text-sm text-neutral-400">Next: {event.next}</p>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      <Disclosure label="How the agent works">
        <div className="space-y-6 p-4">
          <p className="text-sm leading-relaxed text-neutral-400">
            The agent prepares and you decide. It runs only while a step you started is in
            flight, or inside a daily search authorization you gave. These are its steps,
            and below them what it may and may not do.
          </p>
          {props.plan}
          <PermissionMatrix switches={permissionSwitches(props.switchStatus ?? {})} />
        </div>
      </Disclosure>
    </div>
  );
}
