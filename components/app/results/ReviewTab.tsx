import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { weeklyReview } from "@/lib/today";
import { clipString } from "@/lib/coerce";
import type { NextMove, NextMoveDecision } from "@/lib/nextMove";
import { callLabel } from "@/lib/resultLabels";
import type { AngleRecord, MarketingStrategy, WorkspaceState } from "@/lib/types";

const buttonLabel = (move: NextMove): string => {
  const action =
    move.target.surface === "today" && "action" in move.target
      ? move.target.action
      : undefined;
  if (action?.kind === "record") return `Add ${action.checkpoint ?? ""} results`;
  const requests =
    move.modelRequests > 0
      ? ` · ${move.modelRequests} model request${move.modelRequests === 1 ? "" : "s"}`
      : "";
  return `${move.actionLabel || "Open on Home"}${requests}`;
};

/** How often an opening reached its target. Once is not proof, and says so. */
const SEEN: Record<NonNullable<AngleRecord["evidenceState"]>, string> = {
  "early evidence": "seen once, which can be luck",
  "repeated evidence": "seen more than once",
  "conflicting evidence": "results disagree",
};

/**
 * The end of Results: what worked, by channel, and what to do next. What to
 * do next is the one next-move decision, passed in: this prints it and ranks
 * nothing itself.
 */
export function ReviewTab({
  workspace,
  strategy,
  decision,
  choiceFilled = false,
  now = new Date(),
  onOpenMove,
}: {
  workspace: WorkspaceState;
  strategy: MarketingStrategy | null;
  decision: NextMoveDecision;
  /** A follow-up choice above on this page already holds the filled button. */
  choiceFilled?: boolean;
  now?: Date;
  /** Opens a move where it is done: Home, a tool, or the follow-up choices. */
  onOpenMove: (move: NextMove) => void;
}) {
  const review = weeklyReview({ workspace, strategy }, now);
  const measuredChannels = review.channels.filter((channel) => channel.outcomes > 0);
  const others = [...decision.alternatives, ...decision.later];

  return (
    <section className="space-y-6">
      {(review.bestAngle || measuredChannels.length > 0) && (
        <Card className="p-5 sm:p-6">
          <h2 className="text-base font-semibold text-neutral-100">What worked</h2>
          {review.bestAngle && (
            <p className="mt-2 text-[15px] text-neutral-200">
              “{clipString(review.bestAngle, 90)}” reached your target
              {review.bestAngleEvidence ? ` (${SEEN[review.bestAngleEvidence]})` : ""}.
            </p>
          )}
          {measuredChannels.length > 0 && (
            <ul
              className="mt-3 divide-y divide-line text-sm"
              aria-label="Results by channel"
            >
              {measuredChannels.map((channel) => (
                <li
                  key={channel.platformId}
                  className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2"
                >
                  <span className="min-w-0 flex-1 text-[15px] font-medium text-neutral-100">
                    {channel.platformName}
                  </span>
                  <span className="text-neutral-400">
                    {channel.experiments} post{channel.experiments === 1 ? "" : "s"} ·{" "}
                    {channel.outcomes} result{channel.outcomes === 1 ? "" : "s"}
                  </span>
                  {channel.bestCall && (
                    <span className="text-neutral-200">
                      best so far: {callLabel(channel.bestCall)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      <Card className="border-accent-800/70 p-5 sm:p-6">
        <h2 className="text-base font-semibold text-neutral-100">What next</h2>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-medium text-neutral-100">
              {decision.primary.title}
            </p>
            <p className="mt-1 max-w-2xl text-sm text-neutral-400">
              {decision.primary.why}
            </p>
          </div>
          {decision.primary.kind !== "wait" && (
            // One filled button per screen: when a recommended choice above is
            // filled, the pointer to it is not filled a second time. When none
            // is recommended, this is the page's one filled button.
            <Button
              touch
              variant={
                decision.primary.target.surface === "review" && choiceFilled
                  ? "outline"
                  : "primary"
              }
              onClick={() => onOpenMove(decision.primary)}
            >
              {buttonLabel(decision.primary)}
            </Button>
          )}
        </div>
        {others.length > 0 && (
          <ul
            className="mt-4 divide-y divide-line border-t border-line"
            aria-label="Other things you can do"
          >
            {others.map((move) => (
              <li
                key={move.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] text-neutral-200">
                    {move.title}
                    <span className="ml-2 text-[13px] text-neutral-400">
                      {move.label === "later" ? "Later" : "You could do this now"}
                    </span>
                  </p>
                  <p className="mt-1 text-sm text-neutral-400">{move.why}</p>
                </div>
                <Button size="sm" variant="outline" touch onClick={() => onOpenMove(move)}>
                  {buttonLabel(move)}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}
