"use client";

import { useState, type ReactNode } from "react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";
import { ExecutionProgress } from "./ExecutionProgress";
import { InlinePostWorkbench } from "./InlinePostWorkbench";
import { PublishedPostCard } from "./PublishedPostCard";
import { WEEK_SOURCE_NOTE, WeekTiles } from "./ProgressSummary";
import { experimentLifecycle } from "@/lib/execution";
import { NOTHING_RUNNING, type HomeAgentSummary } from "@/lib/agentInbox";
import { addResultsLabel } from "@/lib/appLabels";
import { goalLine, homeHeadline, type WeekFigures } from "@/lib/home";
import { ROUND_LIMITS } from "@/lib/round";
import { normalizeTrackedUrl } from "@/lib/trackedUrl";
import type { TodayAction } from "@/lib/today";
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
  onOpenResults: () => void;
  onOpenAgent: () => void;
  /** Opens a move that is not a Today action: a tool, Results, or another draft. */
  onOpenMove: (move: NextMove) => void;
  onAskCopilot: (move: NextMove, direction?: string, postIdx?: number) => void;
  /** One request for a rewrite of a channel's drafts; nothing is replaced by it. */
  onProposeRewrite: (platformId: string) => Promise<PlatformPost[] | null | undefined>;
  onUpdatePost: (platformId: string, idx: number, patch: Partial<PlatformPost>) => void;
  onPreparePlanned: (id: string) => void;
}

/** Written into Copilot's box for a post that is waiting; the founder sends it. */
export const WATCH_QUESTION =
  "This post is live and I am waiting for its next check. Tell me exactly what to look for and how each number would change what I do next. Do not invent results.";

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
    onOpenResults,
    onAskCopilot,
    onOpenMove,
  } = handlers;
  const a = actionOf(move);
  // A draft that is not the card's own is opened on Home first, never
  // recorded as posted from a list.
  const opensDraft = move.kind === "test-channel" || (!primary && a?.kind === "post");
  // One filled button per screen: the main task's.
  const variant = primary ? "primary" : "outline";
  const size = primary ? "md" : "sm";

  return (
    <div className="flex flex-wrap gap-2">
      {a?.kind === "record" && (
        <Button
          variant={variant}
          size={size}
          touch
          disabled={loading}
          onClick={() => onRecord(a)}
        >
          {addResultsLabel(a.checkpoint)}
        </Button>
      )}
      {a?.kind === "prepare" && a.plannedExperimentId && (
        <Button
          variant={variant}
          size={size}
          touch
          disabled={loading}
          onClick={() => handlers.onPreparePlanned(a.plannedExperimentId!)}
        >
          Prepare my post · 1 model request
        </Button>
      )}
      {a?.kind === "post" && a.platformId && !opensDraft && (
        <>
          <Button
            variant={variant}
            size={size}
            touch
            disabled={loading}
            onClick={() => onPublish(a.platformId!, a.postIdx)}
          >
            Record this post
          </Button>
          <Button
            variant="outline"
            size={size}
            touch
            onClick={() => onOpenContent(a.platformId)}
          >
            Open the draft
          </Button>
        </>
      )}
      {a?.kind === "custom" && (
        <Button
          variant={variant}
          size={size}
          touch
          disabled={loading}
          onClick={() => onDoneCustom(a)}
        >
          Mark as done
        </Button>
      )}
      {a?.kind === "review" && (
        <Button variant={variant} size={size} touch onClick={onOpenResults}>
          Open results
        </Button>
      )}
      {a?.kind === "research" && (
        <Button variant={variant} size={size} touch onClick={() => onOpenMove(move)}>
          Open Agent
        </Button>
      )}
      {(!a || opensDraft) && move.actionLabel && (
        <Button
          variant={variant}
          size={size}
          touch
          disabled={loading && move.modelRequests > 0}
          onClick={() => onOpenMove(move)}
        >
          {move.actionLabel}
          {move.modelRequests > 0 &&
            ` · ${move.modelRequests} model request${move.modelRequests === 1 ? "" : "s"}`}
        </Button>
      )}
      {primary && move.kind !== "wait" && (
        <Button
          variant="outline"
          touch
          disabled={loading}
          onClick={() => onAskCopilot(move)}
        >
          Ask about this
        </Button>
      )}
      {move.skippable && (
        <Button
          variant="ghost"
          size={size}
          touch
          disabled={loading}
          onClick={() => onSkip(move)}
        >
          Skip
        </Button>
      )}
    </div>
  );
}

function OtherMove({ move, handlers }: { move: NextMove; handlers: TodayActions }) {
  return (
    <div className="border-t border-line px-4 py-3 first:border-t-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h4 className="text-[15px] font-medium text-neutral-100">
            {move.title}
            <span className="ml-2 text-[13px] font-normal text-neutral-400">
              {move.label === "later" ? "Later" : "You could do this now"}
            </span>
          </h4>
          <p className="mt-1 text-sm leading-relaxed text-neutral-400">{move.why}</p>
        </div>
        <MoveButtons move={move} primary={false} handlers={handlers} />
      </div>
    </div>
  );
}

/** A live post the main task is not about: one line under it, not a second card. */
function OtherPostLine({
  experiment,
  onAddNote,
  onOpenResults,
}: {
  experiment: Experiment;
  onAddNote: () => void;
  onOpenResults: () => void;
}) {
  const lifecycle = experimentLifecycle(experiment, new Date());
  const trackedHref = normalizeTrackedUrl(experiment.trackedUrl);
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-line px-4 py-3">
      <p className="min-w-0 flex-1 basis-56 text-sm text-neutral-300">
        <span className="font-medium text-neutral-100">
          Posted by you on {experiment.platformName}
        </span>{" "}
        · {lifecycle.headline}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {!lifecycle.complete && !lifecycle.due && (
          <Button size="sm" variant="outline" touch onClick={onAddNote}>
            Add a note before the {lifecycle.nextCheckpoint} check
          </Button>
        )}
        <Button size="sm" variant="ghost" touch onClick={onOpenResults}>
          See results
        </Button>
        {trackedHref ? (
          <a
            href={trackedHref}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center text-sm font-medium text-accent-300 hover:underline max-sm:min-h-11"
          >
            Open live post ↗
          </a>
        ) : experiment.trackedUrl ? (
          <span className="text-[13px] text-neutral-400">
            The saved link to the post is not valid
          </span>
        ) : null}
      </div>
    </div>
  );
}

/**
 * "What changed since your last update?" One field that hands its text to the
 * existing update form. It asks no model and stores nothing: the update starts
 * only when the founder submits that form.
 */
function NewUpdateEntry({
  inProgress,
  onStart,
  onContinue,
}: {
  inProgress: boolean;
  onStart: (change: string) => void;
  onContinue: () => void;
}) {
  const [change, setChange] = useState("");
  if (inProgress)
    return (
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="text-sm text-neutral-300">You have an update in progress.</p>
        <Button size="sm" variant="outline" touch onClick={onContinue}>
          Continue your update
        </Button>
      </div>
    );
  return (
    <form
      className="mt-3 flex gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        onStart(change.trim());
        setChange("");
      }}
    >
      <label htmlFor="home-update" className="sr-only">
        What changed since your last update?
      </label>
      <input
        id="home-update"
        value={change}
        maxLength={ROUND_LIMITS.change}
        onChange={(event) => setChange(event.target.value)}
        placeholder="What changed since your last update?"
        className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-surface-2 px-3 text-base text-neutral-100 outline-none placeholder:text-neutral-400 focus:border-accent-500 sm:text-[15px]"
      />
      <Button type="submit" variant="outline" className="min-h-11 shrink-0">
        New update
      </Button>
    </form>
  );
}

const SECTION_TITLE = "text-base font-semibold text-neutral-100";
const SECTION_LINK =
  "inline-flex items-center text-sm font-medium text-accent-300 hover:text-accent-200 max-sm:min-h-11";

/**
 * Home (M30.1). Top to bottom: the product and a field for a new update; the
 * one task from `lib/nextMove.ts` with its content in place; the week in the
 * founder's own numbers; what the agent really did; everything else, closed.
 * Below `sm` the example strip moves under the task, so the task stays in the
 * first screen.
 */
export function TodayTab({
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
  onRecordEarly,
  week,
  activity,
  update,
  exampleStrip,
  taskCardOpen = false,
  ...handlers
}: TodayActions & {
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
  onRecordEarly: (experiment: Experiment) => void;
  /** The last seven days, from the founder's own records. */
  week: WeekFigures;
  /** The Agent surface's own records, cut down for Home. */
  activity: HomeAgentSummary;
  /** The update form's entry; absent when no update can be started here. */
  update?: {
    inProgress: boolean;
    onStart: (change: string) => void;
    onContinue: () => void;
  };
  /** The example's one strip. Above the task from `sm`, under it below. */
  exampleStrip?: ReactNode;
  /**
   * The task is a tool whose card is already open further down Home. That
   * card holds the filled button, so the task's own only leads to it.
   */
  taskCardOpen?: boolean;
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
  const { headline, status } = homeHeadline(move, {
    channel:
      primaryContent?.platformName ??
      moveExperiment?.platformName ??
      primaryRecommendation?.platformName,
    now,
  });
  const showsDraft = action?.kind === "post" && Boolean(primaryContent && profile);
  // A draft that is ready speaks for itself: its reason goes under it. Any
  // other task, and a draft that must be fixed, says why first.
  const reasonFirst = !showsDraft || move.kind === "fix-blocker";
  const reason = (
    <p className="max-w-2xl text-[15px] leading-relaxed text-neutral-300">{move.why}</p>
  );

  return (
    <section className="flex flex-col gap-4" aria-labelledby="home-task">
      {notice && (
        <div
          className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-emerald-800 bg-emerald-950/30 px-4 py-3"
          role="status"
        >
          <div>
            <div className="text-[15px] font-semibold text-emerald-200">
              ✓ {notice.title}
            </div>
            <div className="mt-0.5 text-sm text-emerald-200/80">{notice.detail}</div>
          </div>
          <button
            type="button"
            onClick={onDismissNotice}
            className="text-sm text-emerald-200/80 hover:text-emerald-100 max-sm:min-h-11"
          >
            Dismiss
          </button>
        </div>
      )}

      {exampleStrip && <div className="max-sm:order-3">{exampleStrip}</div>}

      <div className="max-sm:order-1">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <h1 className="text-xl font-semibold text-neutral-50">
            {productName || "Your product"}
          </h1>
          <p className="text-sm text-neutral-400">
            Goal:{" "}
            <span className="text-neutral-200">
              {goalLine(successContract, primaryGoal)}
            </span>
          </p>
        </div>
        {update && !recordEditor && <NewUpdateEntry {...update} />}
      </div>

      <Card className="overflow-hidden border-accent-700/60 bg-gradient-to-br from-accent-950/50 to-surface/80 max-sm:order-2">
        <div className="p-4 sm:p-6">
          <h3 id="home-task" className="text-xl font-semibold text-neutral-50">
            {headline}
          </h3>
          <p className="mt-0.5 text-sm text-neutral-300">
            {recommended ? "Opened by you · " : ""}
            {status}
          </p>
          {reasonFirst && <div className="mt-2">{reason}</div>}
          {explainer && (
            <p className="mt-1 max-w-2xl text-[13px] text-neutral-400">{explainer}</p>
          )}
          {recommended && !recordEditor && (
            <p className="mt-2 text-sm text-neutral-400">
              The recommended next step is still “{recommended.title}”.{" "}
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
            <div className="mt-4 border-t border-line pt-4">{recordEditor}</div>
          ) : showsDraft && action && primaryContent && profile ? (
            <>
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
                onProposeRewrite={handlers.onProposeRewrite}
                onPublish={(platformId, postIdx) => handlers.onPublish(platformId, postIdx)}
                onAskCopilot={(direction, postIdx) =>
                  handlers.onAskCopilot(move, direction, postIdx)
                }
                onOpenCampaigns={() => handlers.onOpenContent(move.platformId)}
              />
              {!reasonFirst && <div className="mt-4">{reason}</div>}
            </>
          ) : (
            <div className="mt-4 space-y-4">
              {/* A recorded post: where it went and what to watch. The one way
                  to add an early result is on this card. */}
              {moveExperiment &&
                (move.kind === "wait" ? (
                  <PublishedPostCard
                    experiment={moveExperiment}
                    now={now}
                    early={
                      note
                        ? { label: note.title, onOpen: () => handlers.onOpenMove(note) }
                        : undefined
                    }
                  />
                ) : (
                  <ExecutionProgress
                    steps={experimentLifecycle(moveExperiment, now).steps}
                  />
                ))}
              <div className="flex flex-wrap gap-2">
                <MoveButtons move={move} primary={!taskCardOpen} handlers={handlers} />
                {move.kind === "wait" && (
                  <>
                    <Button variant="ghost" touch onClick={handlers.onOpenResults}>
                      See results
                    </Button>
                    <Button
                      variant="ghost"
                      touch
                      disabled={handlers.loading}
                      onClick={() => handlers.onAskCopilot(move, WATCH_QUESTION)}
                    >
                      ✦ What should I watch for?
                      <span className="text-[13px] font-normal text-neutral-400">
                        1 model request if you send it
                      </span>
                    </Button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </Card>

      <div className="flex flex-col gap-6 max-sm:order-4">
        {/* A post the task is not about keeps one line; the post the task IS
            about is the task. */}
        {activeExperiment &&
          activeExperiment.id !== moveExperiment?.id &&
          !recordEditor && (
            <OtherPostLine
              experiment={activeExperiment}
              onAddNote={() => onRecordEarly(activeExperiment)}
              onOpenResults={handlers.onOpenResults}
            />
          )}

        <section aria-labelledby="home-week">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4">
            <h3 id="home-week" className={SECTION_TITLE}>
              This week
            </h3>
            <button type="button" onClick={handlers.onOpenResults} className={SECTION_LINK}>
              See results
            </button>
          </div>
          <div className="mt-2">
            <WeekTiles figures={week} />
          </div>
          <p className="mt-2 text-[13px] text-neutral-400">{WEEK_SOURCE_NOTE}</p>
        </section>

        <section aria-labelledby="home-agent" className="border-t border-line pt-4">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4">
            <h3 id="home-agent" className={SECTION_TITLE}>
              Agent activity
            </h3>
            <button type="button" onClick={handlers.onOpenAgent} className={SECTION_LINK}>
              See all in Agent
            </button>
          </div>
          {activity.working && (
            <p className="mt-2 text-sm text-accent-200" role="status">
              Running now: {activity.working}
            </p>
          )}
          {activity.waiting.length > 0 && (
            <ul className="mt-2 space-y-1" aria-label="Waiting for your decision">
              {activity.waiting.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => handlers.onOpenMove(item.move)}
                    className="flex min-h-11 w-full flex-wrap items-center justify-between gap-x-4 gap-y-0.5 rounded-lg px-2 text-left text-sm hover:bg-white/5"
                  >
                    <span className="font-medium text-neutral-100">{item.title}</span>
                    <span className="text-accent-200">{item.note}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {activity.events.length > 0 ? (
            <ul className="mt-2 space-y-1.5" aria-label="Recent">
              {activity.events.map((event) => (
                <li
                  key={event.id}
                  className="flex flex-wrap justify-between gap-x-4 text-sm text-neutral-300"
                >
                  <span>
                    {event.what}
                    {event.example && (
                      <span className="text-neutral-400"> · fictional example</span>
                    )}
                  </span>
                  <time dateTime={event.at} className="text-[13px] text-neutral-400">
                    {new Date(event.at).toLocaleDateString([], {
                      month: "short",
                      day: "numeric",
                    })}
                  </time>
                </li>
              ))}
            </ul>
          ) : (
            !activity.working &&
            activity.waiting.length === 0 && (
              <p className="mt-2 text-sm text-neutral-400">{NOTHING_RUNNING}</p>
            )
          )}
        </section>

        {!recordEditor && others.length > 0 && (
          <Disclosure
            label={`Other things you can do (${others.length})`}
            className="overflow-hidden bg-surface/40"
          >
            {others.map((item) => (
              <OtherMove key={item.id} move={item} handlers={handlers} />
            ))}
          </Disclosure>
        )}
      </div>
    </section>
  );
}
