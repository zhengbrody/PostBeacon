"use client";

import type { ReactNode } from "react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";
import { ExecutionProgress } from "./ExecutionProgress";
import { InlinePostWorkbench } from "./InlinePostWorkbench";
import { experimentLifecycle, formatCountdown } from "@/lib/execution";
import { normalizeTrackedUrl } from "@/lib/trackedUrl";
import { successContractSummary } from "@/lib/successContract";
import { todayHeaderLine, type TodayAction, type TodayView } from "@/lib/today";
import type { NextMove } from "@/lib/nextMove";
import type {
  Experiment,
  Fact,
  PlatformContent,
  PlatformPost,
  PlatformRecommendation,
  ProductProfile,
  SuccessContract,
  PlannedExperiment,
} from "@/lib/types";

/** The Today action a move carries, when it is one. */
function actionOf(move: NextMove): TodayAction | undefined {
  return move.target.surface === "today" && "action" in move.target
    ? move.target.action
    : undefined;
}

interface TodayActions {
  loading: boolean;
  onPublish: (platformId: string, postIdx?: number) => void;
  onRecord: (action: TodayAction) => void;
  onSkip: (move: NextMove) => void;
  onDoneCustom: (action: TodayAction) => void;
  onOpenContent: (platformId?: string) => void;
  onOpenReview: () => void;
  onOpenAgent?: () => void;
  /** Opens a move that is not a Today action: a tool, Review, or another draft. */
  onOpenMove: (move: NextMove) => void;
  onAskCopilot: (move: NextMove, direction?: string, postIdx?: number) => void;
  onRegenerate: (platformId: string) => void;
  onUpdatePost: (platformId: string, idx: number, patch: Partial<PlatformPost>) => void;
  onPreparePlanned: (id: string) => void;
}

function MoveButtons({
  move,
  primary,
  handlers,
}: {
  move: NextMove;
  primary: boolean;
  handlers: TodayActions;
}) {
  const {
    loading,
    onPublish,
    onRecord,
    onSkip,
    onDoneCustom,
    onOpenContent,
    onOpenReview,
    onAskCopilot,
    onOpenMove,
  } = handlers;
  const a = actionOf(move);
  // A draft that is not the card's own is opened on Today first, never
  // recorded as posted from a list.
  const opensDraft = move.kind === "test-channel" || (!primary && a?.kind === "post");

  return (
    <div className="flex flex-wrap gap-2">
      {a?.kind === "record" && (
        <Button disabled={loading} onClick={() => onRecord(a)}>
          Record results
        </Button>
      )}
      {a?.kind === "prepare" && a.plannedExperimentId && (
        <Button
          disabled={loading}
          onClick={() => handlers.onPreparePlanned(a.plannedExperimentId!)}
        >
          Prepare this experiment · 1 model request
        </Button>
      )}
      {a?.kind === "post" && a.platformId && !opensDraft && (
        <>
          <Button disabled={loading} onClick={() => onPublish(a.platformId!, a.postIdx)}>
            I published it
          </Button>
          <Button variant="outline" onClick={() => onOpenContent(a.platformId)}>
            Review draft
          </Button>
        </>
      )}
      {a?.kind === "custom" && (
        <Button disabled={loading} onClick={() => onDoneCustom(a)}>
          Done
        </Button>
      )}
      {a?.kind === "review" && <Button onClick={onOpenReview}>Open weekly review</Button>}
      {a?.kind === "research" && (
        <Button onClick={handlers.onOpenAgent ?? (() => onOpenContent())}>
          Open Growth Agent
        </Button>
      )}
      {(!a || opensDraft) && move.actionLabel && (
        <Button
          variant={primary ? "primary" : "outline"}
          disabled={loading && move.modelRequests > 0}
          onClick={() => onOpenMove(move)}
        >
          {move.actionLabel}
          {move.modelRequests > 0 &&
            ` · ${move.modelRequests} model request${move.modelRequests === 1 ? "" : "s"}`}
        </Button>
      )}
      {primary && move.kind !== "wait" && (
        <Button variant="outline" disabled={loading} onClick={() => onAskCopilot(move)}>
          ✦ Ask Copilot
        </Button>
      )}
      {move.skippable && (
        <Button variant="ghost" disabled={loading} onClick={() => onSkip(move)}>
          Skip
        </Button>
      )}
    </div>
  );
}

function OtherMove({ move, handlers }: { move: NextMove; handlers: TodayActions }) {
  const action = actionOf(move);
  return (
    <div className="border-t border-line px-4 py-3 first:border-t-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded border border-line px-1.5 py-0.5 text-xs text-neutral-400">
              {move.label === "later" ? "Later" : "Alternative"}
            </span>
            <h4 className="text-sm font-medium text-neutral-200">{move.title}</h4>
            {action && move.label !== "later" && (
              <span className="text-xs text-neutral-500">~{action.estMinutes} min</span>
            )}
          </div>
          <p className="mt-1 text-xs leading-relaxed text-neutral-500">{move.why}</p>
        </div>
        <MoveButtons move={move} primary={false} handlers={handlers} />
      </div>
    </div>
  );
}

function ActiveExperimentCard({
  experiment,
  onAsk,
  onRecordEarly,
  onOpenProgress,
}: {
  experiment: Experiment;
  onAsk: () => void;
  onRecordEarly: () => void;
  onOpenProgress: () => void;
}) {
  const lifecycle = experimentLifecycle(experiment, new Date());
  const trackedHref = normalizeTrackedUrl(experiment.trackedUrl);
  return (
    <Card className="border-emerald-900/70 bg-emerald-950/10 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xs font-semibold text-emerald-300">
            Posted by you · {experiment.platformName}
          </div>
          <h3 className="mt-1 text-base font-semibold text-neutral-100">
            {lifecycle.headline}
          </h3>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-neutral-400">
            {lifecycle.detail}
          </p>
        </div>
        {trackedHref ? (
          <a
            href={trackedHref}
            target="_blank"
            rel="noreferrer"
            className="text-xs font-medium text-accent-300 hover:underline"
          >
            Open live post →
          </a>
        ) : experiment.trackedUrl ? (
          <span className="text-xs text-neutral-500">Saved live-post link is invalid</span>
        ) : null}
      </div>
      <div className="mt-4">
        <ExecutionProgress steps={lifecycle.steps} />
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-500">
        <span>Angle: {experiment.angle || "Not recorded"}</span>
        <span>Published {new Date(experiment.publishedAt).toLocaleString()}</span>
        {experiment.community && <span>Venue: {experiment.community}</span>}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {!lifecycle.complete && !lifecycle.due && (
          <Button size="sm" variant="outline" onClick={onRecordEarly}>
            Add a note before the {lifecycle.nextCheckpoint} check
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={onAsk}>
          ✦ What should I measure?
        </Button>
        <Button size="sm" variant="ghost" onClick={onOpenProgress}>
          View experiment progress →
        </Button>
      </div>
    </Card>
  );
}

/**
 * M18 command center: one dominant next move. Since M30.0 the move is the one
 * decision of `lib/nextMove.ts`; everything else is listed under it, labelled
 * as an alternative or as something for later. Since M29.1 the header is one
 * block and the week's detail lives on Progress.
 */
export function TodayTab({
  view,
  move,
  recommended,
  alternatives,
  later,
  onBackToRecommended,
  productName,
  primaryGoal,
  successContract,
  facts,
  profile,
  primaryContent,
  primaryRecommendation,
  posted,
  activeExperiment,
  moveExperiment,
  explainer,
  notice,
  onDismissNotice,
  recordEditor,
  productUrl,
  primaryPlan,
  currentTrialContextKey,
  trialPlans,
  bannedClaims,
  moveScope,
  draftFocusSignal,
  onSelectDraft,
  onAskExperiment,
  onRecordEarly,
  onOpenProgress,
  ...handlers
}: TodayActions & {
  view: TodayView;
  /** The move in the card: the decision's primary, or one the founder opened. */
  move: NextMove;
  /** Set when the founder opened another move: what the decision recommends. */
  recommended?: NextMove;
  alternatives: NextMove[];
  later: NextMove[];
  onBackToRecommended: () => void;
  productName?: string;
  primaryGoal?: string;
  successContract?: SuccessContract;
  productUrl?: string;
  primaryPlan?: PlannedExperiment;
  currentTrialContextKey?: string;
  trialPlans?: PlannedExperiment[];
  bannedClaims?: string[];
  moveScope?: number;
  /** Bump to bring the draft into view and focus it. */
  draftFocusSignal?: number;
  onSelectDraft?: (platformId: string, postIdx: number) => void;
  facts: Fact[];
  profile?: ProductProfile | null;
  primaryContent?: PlatformContent;
  primaryRecommendation?: PlatformRecommendation;
  posted: Record<string, boolean>;
  activeExperiment?: Experiment;
  /** The experiment the move is about, when it is about one. */
  moveExperiment?: Experiment;
  /** What the two checks mean, while a post is live or a result is open. Said once here. */
  explainer?: string;
  notice?: { title: string; detail: string } | null;
  onDismissNotice: () => void;
  recordEditor?: ReactNode;
  onAskExperiment: (experiment: Experiment) => void;
  onRecordEarly: (experiment: Experiment) => void;
  onOpenProgress: () => void;
}) {
  const action = actionOf(move);
  // While waiting, the one optional thing to do sits on the card itself.
  const note =
    move.kind === "wait"
      ? alternatives.find(
          (item) => item.kind === "add-note" && item.experimentId === move.experimentId
        )
      : undefined;
  const others = [...alternatives, ...later].filter(
    (item) => item.id !== move.id && item.id !== note?.id
  );
  const now = new Date();
  const opensIn =
    move.kind === "wait" && move.dueAt
      ? `opens in ${formatCountdown(Date.parse(move.dueAt) - now.getTime())}`
      : undefined;

  return (
    <section className="space-y-4">
      {notice && (
        <div
          className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-emerald-800 bg-emerald-950/30 px-4 py-3"
          role="status"
        >
          <div>
            <div className="text-sm font-semibold text-emerald-200">✓ {notice.title}</div>
            <div className="mt-0.5 text-xs text-emerald-300/70">{notice.detail}</div>
          </div>
          <button
            type="button"
            onClick={onDismissNotice}
            className="text-xs text-emerald-300/60 hover:text-emerald-200"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* One header: the product, its mode and the week on one line, then the
          goal and its rule on the next. */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold text-neutral-100">
            {productName ||
              (view.mode === "launch"
                ? "Get your first real signal"
                : "Keep the experiment moving")}
            <span className="rounded-full border border-accent-700/60 bg-accent-600/15 px-2 py-0.5 text-xs font-medium text-accent-300">
              {view.mode === "launch" ? "Launch mode" : "Growth mode"}
            </span>
          </h2>
          <p className="text-xs text-neutral-500">{todayHeaderLine(view)}</p>
        </div>
        <p className="mt-0.5 text-sm text-neutral-400">
          Goal: <span className="text-neutral-200">{primaryGoal || "Not set"}</span>
          {successContract && (
            <span className="text-neutral-500">
              {" "}
              · {successContractSummary(successContract)}
            </span>
          )}
        </p>
      </div>

      {/* A post the move is not about keeps its own status card; the post the
          move IS about is shown inside the move. */}
      {activeExperiment && activeExperiment.id !== moveExperiment?.id && !recordEditor && (
        <ActiveExperimentCard
          experiment={activeExperiment}
          onAsk={() => onAskExperiment(activeExperiment)}
          onRecordEarly={() => onRecordEarly(activeExperiment)}
          onOpenProgress={onOpenProgress}
        />
      )}

      <Card className="overflow-hidden border-accent-700/60 bg-gradient-to-br from-accent-950/50 to-surface/80">
        <div className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-accent-300">
              {recommended ? "Opened by you" : "Next best move"}
            </h3>
            <span className="text-xs text-neutral-400">
              {action
                ? `~${action.estMinutes} min${action.due ? " · due now" : " · up next"}`
                : (opensIn ?? "")}
            </span>
          </div>
          <h4 className="mt-1 text-xl font-semibold text-neutral-50">{move.title}</h4>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-neutral-300">
            {move.why}
          </p>
          {explainer && (
            <p className="mt-1 max-w-2xl text-xs text-neutral-400">{explainer}</p>
          )}
          {recommended && !recordEditor && (
            <p className="mt-2 text-xs text-neutral-400">
              The recommended next move is still “{recommended.title}”.{" "}
              <button
                type="button"
                onClick={onBackToRecommended}
                className="font-medium text-accent-300 hover:text-accent-200 max-sm:min-h-11"
              >
                Back to it
              </button>
            </p>
          )}
          {recordEditor ? (
            <div className="mt-5 border-t border-line pt-5">{recordEditor}</div>
          ) : action?.kind === "post" && primaryContent && profile ? (
            <InlinePostWorkbench
              content={primaryContent}
              facts={facts}
              profile={profile}
              recommendation={primaryRecommendation}
              successContract={primaryPlan?.successContract ?? successContract}
              productUrl={productUrl}
              plan={primaryPlan}
              currentTrialContextKey={currentTrialContextKey}
              trialPlans={trialPlans}
              bannedClaims={bannedClaims}
              moveScope={moveScope}
              focusSignal={draftFocusSignal}
              onSelectDraft={onSelectDraft}
              posted={posted}
              defaultPostIdx={action.postIdx}
              loading={handlers.loading}
              onUpdatePost={handlers.onUpdatePost}
              onRegenerate={handlers.onRegenerate}
              onPublish={(platformId, postIdx) => handlers.onPublish(platformId, postIdx)}
              onAskCopilot={(direction, postIdx) =>
                handlers.onAskCopilot(move, direction, postIdx)
              }
              onOpenLibrary={() => handlers.onOpenContent(move.platformId)}
            />
          ) : (
            <div className="mt-5 space-y-4">
              {moveExperiment && (
                <ExecutionProgress steps={experimentLifecycle(moveExperiment, now).steps} />
              )}
              <div className="flex flex-wrap gap-2">
                <MoveButtons move={move} primary handlers={handlers} />
                {note && (
                  <Button variant="outline" onClick={() => handlers.onOpenMove(note)}>
                    {note.title}
                  </Button>
                )}
                {move.kind === "wait" && moveExperiment && (
                  <>
                    <Button
                      variant="outline"
                      onClick={() => onAskExperiment(moveExperiment)}
                    >
                      ✦ What should I measure?
                    </Button>
                    <Button variant="ghost" onClick={onOpenProgress}>
                      View experiment progress →
                    </Button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </Card>

      {!recordEditor && others.length > 0 && (
        <Disclosure
          label={`Other moves (${others.length})`}
          className="overflow-hidden bg-surface/40"
        >
          {others.map((item) => (
            <OtherMove key={item.id} move={item} handlers={handlers} />
          ))}
        </Disclosure>
      )}
    </section>
  );
}
