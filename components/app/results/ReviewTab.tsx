import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { ExecutionProgress } from "./ExecutionProgress";
import { weeklyReview } from "@/lib/today";
import { experimentLifecycle, latestRelevantExperiment } from "@/lib/execution";
import { clipString } from "@/lib/coerce";
import type { NextMove, NextMoveDecision } from "@/lib/nextMove";
import { callLabel } from "@/lib/resultLabels";
import type { MarketingStrategy, WorkspaceState } from "@/lib/types";

const buttonLabel = (move: NextMove): string => {
  const action =
    move.target.surface === "today" && "action" in move.target
      ? move.target.action
      : undefined;
  if (action?.kind === "record") return `Record ${action.checkpoint ?? ""} results`;
  const requests =
    move.modelRequests > 0
      ? ` · ${move.modelRequests} model request${move.modelRequests === 1 ? "" : "s"}`
      : "";
  return `${move.actionLabel || "Open on Today"}${requests}`;
};

/**
 * Weekly learning surface, projected from the same experiment state as Today.
 * What to do next is the one next-move decision, passed in: this tab prints
 * it and ranks nothing itself.
 */
export function ReviewTab({
  workspace,
  strategy,
  decision,
  explainer,
  now = new Date(),
  onOpenMove,
}: {
  workspace: WorkspaceState;
  strategy: MarketingStrategy | null;
  decision: NextMoveDecision;
  /** What the two checks mean, when no result receipt above already says it. */
  explainer?: string;
  now?: Date;
  /** Opens a move where it is done: Today, a tool, or the follow-up choices. */
  onOpenMove: (move: NextMove) => void;
}) {
  const review = weeklyReview({ workspace, strategy }, now);
  const activeExperiment = latestRelevantExperiment(workspace);
  const lifecycle = activeExperiment
    ? experimentLifecycle(activeExperiment, now)
    : undefined;
  const measuredChannels = review.channels.filter((channel) => channel.outcomes > 0);
  const others = [...decision.alternatives, ...decision.later];

  return (
    <section className="space-y-5">
      <Card className="p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
              Completed experiments · last 7 days
            </h2>
            <p className="mt-1 text-5xl font-bold text-accent-300">
              {review.loopsThisWeek}
            </p>
            <p className="mt-1 max-w-xl text-xs text-neutral-500">
              Complete means you published, recorded a result and received a verdict. Drafts
              alone do not count.
            </p>
          </div>
          {review.bestAngle && (
            <div className="max-w-sm rounded-lg bg-surface-2 px-4 py-3 text-right">
              <div className="text-xs uppercase tracking-wide text-neutral-500">
                Target-reaching angle · {review.bestAngleEvidence}
              </div>
              <div className="mt-1 text-sm text-neutral-200">
                “{clipString(review.bestAngle, 90)}”
              </div>
            </div>
          )}
        </div>
      </Card>

      <Card className="border-accent-800/70 bg-accent-950/20 p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-accent-300">
              Next move
            </h3>
            <p className="mt-1 text-lg font-semibold text-neutral-100">
              {decision.primary.title}
            </p>
            <p className="mt-1 max-w-2xl text-sm text-neutral-400">
              {decision.primary.why}
            </p>
          </div>
          {decision.primary.kind !== "wait" && (
            <Button onClick={() => onOpenMove(decision.primary)}>
              {buttonLabel(decision.primary)}
            </Button>
          )}
        </div>
        {activeExperiment && lifecycle && !lifecycle.complete && (
          <div className="mt-5">
            <p className="mb-2 text-xs text-neutral-500">
              {activeExperiment.platformName}: {lifecycle.headline}
              {explainer ? ` · ${explainer}` : ""}
            </p>
            <ExecutionProgress steps={lifecycle.steps} />
          </div>
        )}
        {others.length > 0 && (
          <ul className="mt-5 space-y-2 border-t border-line pt-4" aria-label="Other moves">
            {others.map((move) => (
              <li
                key={move.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface-2/50 px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm text-neutral-200">
                    <span className="rounded border border-line px-1.5 py-0.5 text-xs text-neutral-400">
                      {move.label === "later" ? "Later" : "Alternative"}
                    </span>
                    {move.title}
                  </div>
                  <p className="mt-1 text-xs text-neutral-500">{move.why}</p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="min-h-11"
                  onClick={() => onOpenMove(move)}
                >
                  {buttonLabel(move)}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {measuredChannels.length > 0 && (
        <Card className="p-6">
          <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-500">
            Evidence by channel
          </h3>
          <div className="space-y-1.5 text-sm">
            {measuredChannels.map((channel) => (
              <div
                key={channel.platformId}
                className="flex flex-wrap items-center gap-3 rounded-lg bg-surface-2 px-3 py-2"
              >
                <span className="min-w-0 flex-1 font-medium text-neutral-100">
                  {channel.platformName}
                </span>
                <span className="text-xs text-neutral-500">
                  {channel.experiments} experiment
                  {channel.experiments === 1 ? "" : "s"} · {channel.outcomes} result
                  {channel.outcomes === 1 ? "" : "s"}
                </span>
                {channel.bestCall && (
                  <span className="rounded-full bg-surface px-2 py-0.5 text-xs text-neutral-300">
                    best result: {callLabel(channel.bestCall)}
                  </span>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}
    </section>
  );
}
