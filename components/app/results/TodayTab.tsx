"use client";

import type { ReactNode } from "react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";
import { ExecutionProgress } from "./ExecutionProgress";
import { InlinePostWorkbench } from "./InlinePostWorkbench";
import { experimentLifecycle } from "@/lib/execution";
import { normalizeTrackedUrl } from "@/lib/trackedUrl";
import { successContractSummary } from "@/lib/successContract";
import { todayHeaderLine, type TodayAction, type TodayView } from "@/lib/today";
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

interface TodayActions {
  loading: boolean;
  onPublish: (platformId: string, postIdx?: number) => void;
  onRecord: (action: TodayAction) => void;
  onSkip: (action: TodayAction) => void;
  onDoneCustom: (action: TodayAction) => void;
  onOpenContent: (platformId?: string) => void;
  onOpenReview: () => void;
  onOpenAgent?: () => void;
  onAskCopilot: (action: TodayAction, direction?: string, postIdx?: number) => void;
  onRegenerate: (platformId: string) => void;
  onUpdatePost: (platformId: string, idx: number, patch: Partial<PlatformPost>) => void;
  onPreparePlanned: (id: string) => void;
}

function ActionButtons({
  action: a,
  primary,
  handlers,
}: {
  action: TodayAction;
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
  } = handlers;

  return (
    <div className="flex flex-wrap gap-2">
      {a.kind === "record" && (
        <Button disabled={loading} onClick={() => onRecord(a)}>
          Record results
        </Button>
      )}
      {a.kind === "prepare" && a.plannedExperimentId && (
        <Button
          disabled={loading}
          onClick={() => handlers.onPreparePlanned(a.plannedExperimentId!)}
        >
          Prepare this experiment
        </Button>
      )}
      {a.kind === "post" && a.platformId && (
        <>
          <Button disabled={loading} onClick={() => onPublish(a.platformId!, a.postIdx)}>
            I published it
          </Button>
          <Button variant="outline" onClick={() => onOpenContent(a.platformId)}>
            Review draft
          </Button>
        </>
      )}
      {a.kind === "custom" && (
        <Button disabled={loading} onClick={() => onDoneCustom(a)}>
          Done
        </Button>
      )}
      {a.kind === "review" && <Button onClick={onOpenReview}>Open weekly review</Button>}
      {a.kind === "research" && (
        <Button onClick={handlers.onOpenAgent ?? (() => onOpenContent())}>
          Open Growth Agent
        </Button>
      )}
      {primary && (
        <Button variant="outline" disabled={loading} onClick={() => onAskCopilot(a)}>
          ✦ Ask Copilot
        </Button>
      )}
      {a.kind !== "review" && a.kind !== "research" && (
        <Button variant="ghost" disabled={loading} onClick={() => onSkip(a)}>
          Skip
        </Button>
      )}
    </div>
  );
}

function AlternativeMove({
  action,
  handlers,
}: {
  action: TodayAction;
  handlers: TodayActions;
}) {
  return (
    <div className="border-t border-line px-4 py-3 first:border-t-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-medium text-neutral-200">{action.title}</h4>
            <span className="text-xs text-neutral-500">~{action.estMinutes} min</span>
            {!action.due && <span className="text-xs text-neutral-500">up next</span>}
          </div>
          <p className="mt-1 text-xs leading-relaxed text-neutral-500">{action.whyNow}</p>
        </div>
        <ActionButtons action={action} primary={false} handlers={handlers} />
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
            Active experiment · {experiment.platformName}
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
          <Button size="sm" onClick={onRecordEarly}>
            Record an early result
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
 * M18 command center: one dominant next move. Existing M15 actions stay
 * available, but alternatives no longer compete above the fold. Since M29.1
 * the header is one block and the week's detail lives on Progress.
 */
export function TodayTab({
  view,
  productName,
  primaryGoal,
  successContract,
  facts,
  profile,
  primaryContent,
  primaryRecommendation,
  posted,
  activeExperiment,
  primaryExperiment,
  notice,
  onDismissNotice,
  recordEditor,
  productUrl,
  primaryPlan,
  currentTrialContextKey,
  trialPlans,
  bannedClaims,
  moveScope,
  onAskExperiment,
  onRecordEarly,
  onOpenProgress,
  ...handlers
}: TodayActions & {
  view: TodayView;
  productName?: string;
  primaryGoal?: string;
  successContract?: SuccessContract;
  productUrl?: string;
  primaryPlan?: PlannedExperiment;
  currentTrialContextKey?: string;
  trialPlans?: PlannedExperiment[];
  bannedClaims?: string[];
  moveScope?: number;
  facts: Fact[];
  profile?: ProductProfile | null;
  primaryContent?: PlatformContent;
  primaryRecommendation?: PlatformRecommendation;
  posted: Record<string, boolean>;
  activeExperiment?: Experiment;
  primaryExperiment?: Experiment;
  notice?: { title: string; detail: string } | null;
  onDismissNotice: () => void;
  recordEditor?: ReactNode;
  onAskExperiment: (experiment: Experiment) => void;
  onRecordEarly: (experiment: Experiment) => void;
  onOpenProgress: () => void;
}) {
  const primary = view.primaryAction;
  const activeIsPrimaryRecord =
    primary.kind === "record" && primary.experimentId === activeExperiment?.id;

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

      {activeExperiment && !activeIsPrimaryRecord && !recordEditor && (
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
            <h3 className="text-xs font-semibold text-accent-300">Next best move</h3>
            <span className="text-xs text-neutral-400">
              ~{primary.estMinutes} min{primary.due ? " · due now" : " · up next"}
            </span>
          </div>
          <h4 className="mt-1 text-xl font-semibold text-neutral-50">
            {recordEditor ? "Record results and get the read" : primary.title}
          </h4>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-neutral-300">
            {recordEditor
              ? "Enter only what you actually observed. The verdict and next action update here immediately."
              : primary.whyNow}
          </p>
          {recordEditor ? (
            <div className="mt-5 border-t border-line pt-5">{recordEditor}</div>
          ) : primary.kind === "post" && primaryContent && profile ? (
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
              posted={posted}
              defaultPostIdx={primary.postIdx}
              loading={handlers.loading}
              onUpdatePost={handlers.onUpdatePost}
              onRegenerate={handlers.onRegenerate}
              onPublish={(platformId, postIdx) => handlers.onPublish(platformId, postIdx)}
              onAskCopilot={(direction, postIdx) =>
                handlers.onAskCopilot(primary, direction, postIdx)
              }
              onOpenLibrary={() => handlers.onOpenContent(primary.platformId)}
            />
          ) : (
            <div className="mt-5 space-y-4">
              {primary.kind === "record" && primaryExperiment && (
                <ExecutionProgress
                  steps={experimentLifecycle(primaryExperiment, new Date()).steps}
                />
              )}
              <ActionButtons action={primary} primary handlers={handlers} />
            </div>
          )}
        </div>
      </Card>

      {!recordEditor && view.alternatives.length > 0 && (
        <Disclosure
          label={`Other valid moves (${view.alternatives.length})`}
          className="overflow-hidden bg-surface/40"
        >
          {view.alternatives.map((action) => (
            <AlternativeMove key={action.id} action={action} handlers={handlers} />
          ))}
        </Disclosure>
      )}
    </section>
  );
}
