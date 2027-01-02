"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useLaunchFlow, type Step } from "@/hooks/useLaunchFlow";
import { useAutosave } from "@/hooks/useAutosave";
import { Stepper } from "@/components/app/Stepper";
import { AppBottomBar, AppSidebar, ProductNavLink } from "@/components/app/AppNav";
import {
  DEFAULT_SURFACE,
  appNavTarget,
  deriveAppNav,
  sameNavContext,
  surfaceAfter,
  type NavContext,
  type AppNavId,
  type Surface,
} from "@/lib/appNav";
import { decideNextMove, type NextMoveDecision } from "@/lib/nextMove";
import { useNow } from "@/hooks/useNow";
import { AgentPlanCard } from "@/components/app/AgentPlanCard";
import { deriveAgentPlan, type AgentAction } from "@/lib/agentPlan";
import { useAgentRun } from "@/hooks/useAgentRun";
import { UrlStep } from "@/components/app/UrlStep";
import { DiagnoseStep } from "@/components/app/DiagnoseStep";
import { DEMO_PROJECT } from "@/lib/demo";
import { diagnoseToolForStep, exampleStrategyNotice } from "@/lib/setupSummary";
import type { ToolId } from "@/lib/toolStatus";
import { StrategyView } from "@/components/app/StrategyView";
import { ResultsView } from "@/components/app/ResultsView";
import { ProjectBar } from "@/components/app/ProjectBar";
import { Paywall } from "@/components/app/Paywall";
import { HistoryGuardDialog } from "@/components/app/HistoryGuardDialog";
import {
  historyAtRisk,
  productChange,
  type HistoryGuardAction,
  type ProductChange,
} from "@/lib/historyGuard";
import { NEWER_SCHEMA_MESSAGE } from "@/lib/schemaVersion";
import { UsageBadge } from "@/components/app/UsageBadge";
import { FeedbackCTA } from "@/components/app/FeedbackCTA";
import { CopilotPanel, type CopilotOpenRequest } from "@/components/app/CopilotPanel";
import { AuthScreen } from "@/components/app/AuthScreen";
import { useSupabaseUser } from "@/components/app/SignIn";
import { supabaseConfigured } from "@/lib/supabase/client";
import { Spinner } from "@/components/ui/Spinner";
import { Button } from "@/components/ui/Button";
import { shouldResetForAccountBoundary } from "@/lib/accountBoundary";
import { clearOpenProject, rememberOpenProject } from "@/lib/openProject";
import {
  clearPreviewHandoff,
  consumePreviewHandoffForAuthReturn,
  shouldClearPreviewHandoff,
  type PreviewHandoff,
} from "@/lib/previewHandoff";
import { PRODUCT_EVENTS, trackProductEvent } from "@/lib/productAnalytics";

export default function AppPage() {
  const { userId, userEmail, supabase, loading: authLoading } = useSupabaseUser();
  // The identity whose boundary has been handled. It is state, not a ref: the
  // wipe of an already-empty flow changes nothing, so recording the identity
  // has to be what re-renders the page out of the pending spinner.
  const [settledUserId, setSettledUserId] = useState<string | null | undefined>(undefined);
  const boundaryPending =
    !authLoading && shouldResetForAccountBoundary(settledUserId, userId);
  const f = useLaunchFlow(authLoading ? undefined : userId);
  const { resetAccountBoundary } = f;
  const { lastSaved, saveError, saving, leaving, saveNow, flush, discard } = useAutosave(
    f,
    {
      userId,
      supabase,
      loading: authLoading || boundaryPending,
    }
  );
  // An edit still waiting in the autosave debounce is written before the
  // founder leaves this project. If that save fails they stay where they are,
  // next to the save error, instead of losing the edit.
  const afterSaving = (go: () => void) => () =>
    void flush().then((saved) => {
      if (saved) go();
    });
  const [previewHandoff, setPreviewHandoff] = useState<PreviewHandoff | null>(null);
  const [handoffAccepted, setHandoffAccepted] = useState(false);
  const [handoffReadyToSave, setHandoffReadyToSave] = useState(false);

  const clearHandoffState = useCallback(() => {
    clearPreviewHandoff();
    setPreviewHandoff(null);
    setHandoffAccepted(false);
    setHandoffReadyToSave(false);
  }, []);

  useEffect(() => {
    if (authLoading || settledUserId === userId) return;
    const previous = settledUserId;
    if (shouldResetForAccountBoundary(previous, userId)) {
      resetAccountBoundary();
      // A guest handoff may cross the initial signed-out → signed-in redirect,
      // but it must never survive a real account switch or sign-out.
      if (shouldClearPreviewHandoff(previous, userId)) {
        clearHandoffState();
      }
    }
    // The remembered open project belongs to one account. Signed out, or a
    // different account arriving, nothing of it may remain on this device.
    if (!userId || (typeof previous === "string" && previous !== userId)) {
      clearOpenProject();
    }
    setSettledUserId(userId);
  }, [authLoading, userId, settledUserId, resetAccountBoundary, clearHandoffState]);

  // Reopening is decided at most once per page load, and only on a page nobody
  // has used. Both facts live here because ProjectBar unmounts for the example
  // and remounts afterwards; "used" latches, so typing and deleting counts.
  const reopenSettled = useRef(false);
  const flowInUse = Boolean(f.demo || f.url || f.profile || f.projectId || f.loading);
  const [flowTouched, setFlowTouched] = useState(false);
  useEffect(() => {
    if (flowInUse) setFlowTouched(true);
  }, [flowInUse]);

  // Remember only which saved project is open (two ids, no content), so a
  // reload can return to it. Never the example, never across an account switch.
  const openProjectId = f.demo ? "" : f.projectId;
  useEffect(() => {
    if (authLoading || boundaryPending || !userId || !openProjectId) return;
    rememberOpenProject(userId, openProjectId);
  }, [authLoading, boundaryPending, userId, openProjectId]);

  useEffect(() => {
    if (authLoading || !userId) return;
    const current = new URL(window.location.href);
    const nonce = current.searchParams.get("preview_handoff");
    if (!nonce) return;
    setPreviewHandoff(consumePreviewHandoffForAuthReturn(nonce));
    current.searchParams.delete("preview_handoff");
    window.history.replaceState(
      {},
      "",
      `${current.pathname}${current.search}${current.hash}`
    );
  }, [authLoading, userId]);

  useEffect(() => {
    if (!handoffReadyToSave || !handoffAccepted || !previewHandoff || !f.profile) return;
    setHandoffReadyToSave(false);
    void saveNow().then((saved) => {
      // Clear only after the authenticated project write succeeds. A failed
      // save keeps the browser handoff available for retry/recovery.
      if (saved) clearHandoffState();
    });
  }, [
    handoffReadyToSave,
    handoffAccepted,
    previewHandoff,
    f.profile,
    saveNow,
    clearHandoffState,
  ]);

  // Login gate: required only when Supabase is configured. The demo bypasses it
  // so anyone can explore the example; with no Supabase keys the app stays open.
  const gateOn = supabaseConfigured() && !f.demo;
  const checkingAuth = gateOn && (authLoading || boundaryPending);
  const needsAuth = gateOn && !authLoading && !userEmail;
  const showHeaderTools = !checkingAuth && !needsAuth && !f.demo;

  // The one navigation (M29.0). Which workspace surface shows is ephemeral page
  // state that belongs to one workspace: it is kept beside the context it was
  // chosen in, and `surfaceAfter` decides what survives a change of context.
  const { step, setStep, result, strategy, workspace, launchDate } = f;
  const navContext: NavContext = {
    userId: userId ?? null,
    projectId: f.projectId,
    demo: f.demo,
    inWorkspace: step === "results",
  };
  const [view, setView] = useState({ context: navContext, surface: DEFAULT_SURFACE });
  let surface = view.surface;
  if (!sameNavContext(view.context, navContext)) {
    surface = surfaceAfter(view.context, navContext, view.surface);
    setView({ context: navContext, surface });
  }
  const setSurface = useCallback(
    (next: Surface) => setView((current) => ({ ...current, surface: next })),
    []
  );
  // A different step or surface is a different page: it starts at its top.
  // Jumps inside one surface (the trial invitation row, a publish receipt) keep the
  // founder where they are.
  const shownView = useRef({ step, surface });
  useEffect(() => {
    if (shownView.current.step === step && shownView.current.surface === surface) return;
    shownView.current = { step, surface };
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [step, surface]);
  const reachable = useMemo(() => {
    const steps: Step[] = ["input"];
    if (f.profile) steps.push("profile");
    if (strategy) steps.push("strategy");
    if (result) steps.push("results");
    return steps;
  }, [f.profile, strategy, result]);
  const now = useNow();
  const agentRuns = f.growthAgent.runs;
  const agentChecked = !f.growthAgent.checking && !f.growthAgent.error;
  // M30.0 the one next move: the Today count and the agent plan's heading
  // read the same decision the workspace shows.
  const nextMove = useMemo(
    () =>
      result
        ? decideNextMove(
            {
              launchDate,
              strategy,
              result,
              workspace,
              profile: f.profile,
              facts: f.facts,
              memory: f.memory,
              productUrl: f.url,
              remote: { runs: agentRuns, checked: agentChecked },
            },
            now
          )
        : undefined,
    [
      launchDate,
      strategy,
      result,
      workspace,
      f.profile,
      f.facts,
      f.memory,
      f.url,
      agentRuns,
      agentChecked,
      now,
    ]
  );
  const nav = deriveAppNav({
    step,
    surface,
    hasResult: Boolean(result) && !checkingAuth && !needsAuth,
    reachable,
    waitingCount: nextMove?.attentionCount ?? 0,
  });
  const navigate = (id: AppNavId) => {
    const target = appNavTarget(id, reachable);
    if (!target) return;
    if (target.surface) setSurface(target.surface);
    setStep(target.step);
  };
  const setupItem = nav.items.find((item) => item.id === "setup");
  const workspaceNav = nav.mode === "workspace";
  const brand = (
    <Link href="/" className="text-xl font-bold tracking-tight">
      Post<span className="text-accent-400">Beacon</span>
    </Link>
  );

  return (
    // Below `lg` the workspace keeps room under the page for the bottom bar
    // (57 px with its border), the move card's floating button pinned above
    // it below `sm` (61 px) and 24 px of air: 142 px plus the safe area.
    <main
      className={`mx-auto max-w-4xl px-5 ${
        workspaceNav
          ? "pb-[calc(8.875rem+env(safe-area-inset-bottom))] pt-4 sm:pt-8 lg:flex lg:max-w-6xl lg:items-start lg:gap-8 lg:pb-8 print:block print:pb-8"
          : "py-8"
      }`}
    >
      {workspaceNav && (
        <div className="no-print sticky top-8 hidden w-48 shrink-0 lg:block">
          {brand}
          <AppSidebar items={nav.items} onSelect={navigate} />
        </div>
      )}
      <div className={workspaceNav ? "min-w-0 flex-1" : undefined}>
        {/* From lg up the workspace's brand sits above its sidebar, so the header
          row keeps only the account tools and is gone when there are none. */}
        <header
          className={`flex items-start justify-between gap-4 ${
            workspaceNav
              ? `mb-4 sm:mb-8 ${showHeaderTools ? "lg:mb-5" : "lg:hidden print:flex"}`
              : "mb-8"
          }`}
        >
          <div className="flex items-center gap-3">
            {workspaceNav ? <span className="lg:hidden print:inline">{brand}</span> : brand}
            {showHeaderTools && <UsageBadge refreshKey={f.generations} />}
            {setupItem && <ProductNavLink item={setupItem} onSelect={navigate} />}
          </div>
          {showHeaderTools && (
            <ProjectBar
              key={userId ?? "signed-out"}
              snapshot={f.snapshot}
              onLoad={(project) => afterSaving(() => f.loadProject(project))()}
              onBeforeSignOut={flush}
              openProjectId={f.demo ? "" : f.projectId}
              onBeforeDeleteOpen={discard}
              onDeletedOpen={f.reset}
              retentionDays={f.retentionDays}
              reopenSettled={reopenSettled}
              reopenGuard={{
                demo: f.demo,
                handoffPending: Boolean(previewHandoff),
                flowStarted: flowInUse || flowTouched,
              }}
              lastSaved={lastSaved}
              saveError={saveError}
              saving={saving}
              leaving={leaving}
              onSaveNow={async () => {
                const saved = await saveNow();
                if (saved && handoffAccepted && previewHandoff && f.profile) {
                  clearHandoffState();
                }
                return saved;
              }}
            />
          )}
        </header>

        {checkingAuth ? (
          <div className="mt-16 flex justify-center text-accent-300">
            <Spinner />
          </div>
        ) : needsAuth ? (
          <AuthScreen onDemo={f.loadDemo} />
        ) : (
          <AppFlow
            key={userId ?? "local"}
            ownerId={userId}
            showStepper={nav.showStepper}
            reachable={reachable}
            surface={surface}
            onSurface={setSurface}
            nextMove={nextMove}
            f={{ ...f, reset: afterSaving(f.reset), loadDemo: afterSaving(f.loadDemo) }}
            onSaveProject={saveNow}
            canReceiveEmail={Boolean(userEmail)}
            previewHandoff={previewHandoff}
            handoffAccepted={handoffAccepted}
            onAcceptHandoff={afterSaving(() => {
              if (!previewHandoff) return;
              f.reset();
              f.setUrl(previewHandoff.url);
              setHandoffAccepted(true);
              trackProductEvent(PRODUCT_EVENTS.guestHandoffAccepted, {
                mode: "signed-in",
                source: "guest-handoff",
              });
            })}
            onHandoffAnalyzed={() => setHandoffReadyToSave(true)}
            onClearHandoff={clearHandoffState}
          />
        )}
      </div>
      {workspaceNav && <AppBottomBar items={nav.items} onSelect={navigate} />}
    </main>
  );
}

function AppFlow({
  ownerId,
  showStepper,
  reachable,
  surface,
  onSurface,
  nextMove,
  f,
  onSaveProject,
  canReceiveEmail,
  previewHandoff,
  handoffAccepted,
  onAcceptHandoff,
  onHandoffAnalyzed,
  onClearHandoff,
}: {
  ownerId: string | null | undefined;
  showStepper: boolean;
  reachable: Step[];
  surface: Surface;
  onSurface: (surface: Surface) => void;
  nextMove: NextMoveDecision | undefined;
  f: ReturnType<typeof useLaunchFlow>;
  onSaveProject: () => Promise<boolean>;
  canReceiveEmail: boolean;
  previewHandoff: PreviewHandoff | null;
  handoffAccepted: boolean;
  onAcceptHandoff: () => void;
  onHandoffAnalyzed: () => void;
  onClearHandoff: () => void;
}) {
  const [copilotOpenRequest, setCopilotOpenRequest] = useState<CopilotOpenRequest | null>(
    null
  );
  const copilotRequestId = useRef(0);
  const openCopilot = (
    prompt: string,
    targetPlatformId?: string,
    targetPostIdx?: number
  ) => {
    copilotRequestId.current += 1;
    setCopilotOpenRequest({
      id: copilotRequestId.current,
      prompt,
      targetPlatformId,
      targetPostIdx,
    });
  };
  const agentPlan = deriveAgentPlan({
    url: f.url,
    hasProfile: Boolean(f.profile),
    facts: f.facts,
    successContract: f.successContract,
    strategy: f.strategy,
    selectedCount: f.selected.length,
    hasResult: Boolean(f.result),
    workspace: f.workspace,
    loading: f.loading,
    inFlight: f.loadingStep,
    demo: f.demo,
    now: new Date(),
    nextMove,
  });
  // Replacing a plan that has published experiments is asked first, once, here:
  // every rebuild and re-analysis entry point on this page goes through it.
  const [historyGuard, setHistoryGuard] = useState<{
    action: HistoryGuardAction;
    proceed: () => void;
    change: ProductChange | null;
  } | null>(null);
  const historyRisk = f.demo ? null : historyAtRisk(f.workspace);
  const guardHistory = (
    action: HistoryGuardAction,
    proceed: () => void,
    change: ProductChange | null = null
  ) => {
    if (historyRisk || change) setHistoryGuard({ action, proceed, change });
    else proceed();
  };
  // Analysing another site inside an analysed project replaces that project:
  // asked first, whatever it holds. The example is nobody's project.
  const otherProduct = () =>
    f.demo || !f.profile
      ? null
      : productChange({ receipt: f.analysisReceipt, facts: f.facts }, f.url);
  const runAgentStep = (action: AgentAction) => {
    if (action === "strategy") guardHistory("strategy", () => void f.buildStrategy());
    else if (f.demo) f.openPreparedDemo();
    else void f.generate();
  };
  const agentRun = useAgentRun({
    plan: agentPlan,
    loading: f.loading,
    failed: Boolean(f.error) || Boolean(f.paywall),
    run: runAgentStep,
    scope: `${ownerId ?? ""}:${f.workspaceEpoch}:${f.demo}`,
  });

  const [diagnoseJump, setDiagnoseJump] = useState<{ id: ToolId; count: number } | null>(
    null
  );
  const diagnoseJumps = useRef(0);
  const clearDiagnoseJump = useCallback(() => setDiagnoseJump(null), []);
  const exampleNotice = exampleStrategyNotice({
    demo: f.demo,
    goal: f.successContract?.primaryGoal,
    preparedGoal: DEMO_PROJECT.profile.conversionGoal,
  });

  // In the workspace the plan is its own surface (Agent), opened; on the setup
  // steps it is a closed bar: above Diagnose and Strategy, below the URL field
  // on Analyze.
  const inWorkspace = f.step === "results";
  const agentPlanCard = (
    <AgentPlanCard
      plan={agentPlan}
      view={f.step}
      expanded={inWorkspace}
      loading={f.loading}
      demo={f.demo}
      onRun={runAgentStep}
      agentRun={agentRun}
      onOpen={(view, stepId) => {
        if (!reachable.includes(view)) return;
        if (view === "results") onSurface(DEFAULT_SURFACE);
        // On Diagnose the step's card sits in a closed row: open and land on it.
        const tool = view === "profile" ? diagnoseToolForStep(stepId) : undefined;
        if (tool) {
          diagnoseJumps.current += 1;
          setDiagnoseJump({ id: tool, count: diagnoseJumps.current });
        }
        f.setStep(view);
      }}
    />
  );

  return (
    <>
      {showStepper && <Stepper step={f.step} enabled={reachable} onNavigate={f.setStep} />}

      {f.step !== "input" && !inWorkspace && agentPlanCard}

      {previewHandoff && f.step === "input" && !f.demo && (
        <div className="no-print mb-6 rounded-xl border border-accent-700/50 bg-accent-950/20 p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-accent-300">
                Your preview is ready
              </p>
              <h2 className="mt-1 font-semibold text-neutral-100">
                {previewHandoff.preview.product.name} ·{" "}
                {previewHandoff.preview.channel.platformName}
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-neutral-400">
                {handoffAccepted
                  ? "The URL is restored below. Read the product again, signed in, to check its facts and build a saved project."
                  : "This browser kept the one-channel preview while you signed in. Nothing is imported or assigned to this account until you choose to continue."}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {!handoffAccepted && (
                <Button size="sm" onClick={onAcceptHandoff}>
                  Continue with this URL
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={onClearHandoff}>
                Discard preview
              </Button>
            </div>
          </div>
        </div>
      )}

      {f.step === "input" && f.pendingDraft && !f.demo && (
        <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-surface-2 px-4 py-3 text-[13px]">
          <span className="text-neutral-300">
            Pick up where you left off
            {f.pendingDraft.profile?.name ? ` — ${f.pendingDraft.profile.name}` : ""}?
          </span>
          <span className="flex gap-2">
            <Button size="sm" onClick={f.resumeDraft}>
              Continue
            </Button>
            <Button size="sm" variant="outline" onClick={f.clearLocalDraft}>
              Discard draft
            </Button>
          </span>
        </div>
      )}

      {/* In the workspace the example notice is part of the walkthrough strip. */}
      {f.demo && !inWorkspace && (
        <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-3 rounded-md border border-accent-700/50 bg-accent-600/10 px-4 py-3 text-[13px] text-accent-200">
          <span>
            <span className="font-semibold">Fictional example · never saved.</span> This
            walkthrough makes no model calls and never posts anything.
          </span>
          <Button size="sm" variant="outline" onClick={f.reset}>
            Try your own URL →
          </Button>
        </div>
      )}

      {f.availProviders.length === 0 && !f.demo && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-md bg-amber-950/60 px-4 py-3 text-[13px] text-amber-300">
          <span>
            {process.env.NODE_ENV === "development"
              ? "No model API key detected. Add ANTHROPIC_API_KEY, OPENAI_API_KEY, or DEEPSEEK_API_KEY to .env and restart — or explore the example plan."
              : "PostBeacon can't reach its AI provider right now. You can still explore the example plan."}
          </span>
          <Button size="sm" variant="outline" onClick={f.loadDemo}>
            See an example →
          </Button>
        </div>
      )}

      {f.readOnly && (
        <div
          role="alert"
          className="no-print mb-6 flex flex-wrap items-center justify-between gap-3 rounded-md bg-amber-950/60 px-4 py-3 text-[13px] text-amber-300"
        >
          <span>{NEWER_SCHEMA_MESSAGE}</span>
          <Button size="sm" variant="outline" onClick={() => window.location.reload()}>
            Reload
          </Button>
        </div>
      )}

      {f.error && (
        <div className="mb-6 rounded-md bg-red-950/60 px-4 py-3 text-sm text-red-300">
          {f.error}
        </div>
      )}

      {f.loading && (
        <div className="mb-6 flex items-center gap-3 rounded-md bg-accent-600/15 px-4 py-3 text-sm text-accent-200">
          <Spinner />
          {f.loadingMsg}
        </div>
      )}

      {f.step === "input" && (
        <UrlStep
          url={f.url}
          setUrl={f.setUrl}
          provider={f.provider}
          setProvider={f.setProvider}
          availProviders={f.availProviders}
          loading={f.loading}
          onAnalyze={() =>
            guardHistory(
              "analysis",
              () => {
                void f.analyze().then((succeeded) => {
                  if (succeeded && handoffAccepted) onHandoffAnalyzed();
                });
              },
              otherProduct()
            )
          }
          onDemo={f.loadDemo}
        />
      )}

      {/* On Analyze the URL field is the first action, so the plan follows it. */}
      {f.step === "input" && <div className="mt-6">{agentPlanCard}</div>}

      {f.step === "profile" && f.profile && (
        <DiagnoseStep
          f={f}
          profile={f.profile}
          // The example already holds its strategy: opening it keeps the
          // walkthrough's promise that no step calls a model.
          onBuildStrategy={() =>
            f.demo && f.strategy
              ? f.setStep("strategy")
              : guardHistory("strategy", () => void f.buildStrategy())
          }
          onReanalyze={(sources) =>
            guardHistory(
              "analysis",
              () => void f.reanalyzeWithSources(sources),
              otherProduct()
            )
          }
          jump={diagnoseJump}
          onJumpDone={clearDiagnoseJump}
        />
      )}

      {f.step === "strategy" && f.strategy && exampleNotice && (
        <p role="note" className="no-print mb-4 text-[13px] text-neutral-400">
          {exampleNotice}
        </p>
      )}

      {f.step === "strategy" && f.strategy && (
        <StrategyView
          strategy={f.strategy}
          selected={f.selected}
          successContract={f.successContract}
          preparablePlatformIds={
            f.demo ? f.result?.content.map((channel) => channel.platformId) : undefined
          }
          onSelect={f.selectPlatform}
          loading={f.loading}
          onBack={() => f.setStep("profile")}
          onGenerate={f.demo ? f.openPreparedDemo : f.generate}
        />
      )}

      {f.step === "results" && f.result && (
        <ResultsView
          readOnly={f.readOnly}
          surface={surface}
          onSurface={onSurface}
          agentSurface={agentPlanCard}
          ownerId={ownerId}
          result={f.result}
          strategy={f.strategy}
          profile={f.profile}
          facts={f.facts}
          analysisReceipt={f.analysisReceipt}
          workspace={f.workspace}
          memory={f.memory}
          posted={f.posted}
          onTogglePosted={f.togglePosted}
          onRegenerate={f.regeneratePost}
          onProposeRewrite={f.proposeRewrite}
          onUpdatePost={f.updatePost}
          onUpdateStrategy={f.updateStrategy}
          onUpdateRecommendation={f.updateRecommendation}
          onUpdateScheduleItem={f.updateScheduleItem}
          onRemoveScheduleItem={f.removeScheduleItem}
          onAddScheduleItem={f.addScheduleItem}
          onRemoveChannel={f.removeChannel}
          onAddChannel={f.addChannel}
          onRetryFailed={f.retryFailed}
          onActTask={f.actTask}
          onPublishExperiment={f.publishExperiment}
          onRecordOutcome={f.recordOutcome}
          onStopExperiment={f.stopExperiment}
          onGenerateVariant={f.generateVariant}
          onPlanExperiment={f.planExperiment}
          onPreparePlanned={f.preparePlannedExperiment}
          onCancelPlanned={f.cancelPlannedExperiment}
          productUrl={f.url}
          provider={f.provider}
          onResearchOpportunities={f.researchOpportunities}
          onClearOpportunityResearch={f.clearOpportunityResearch}
          onQueueOpportunity={f.queueOpportunity}
          growthAgent={f.growthAgent}
          weeklyTask={f.weeklyTask}
          outreach={f.outreach}
          round={f.round}
          onReviewAgent={f.reviewAgentResearch}
          projectId={f.projectId}
          onCompleteSetup={() => f.setStep("profile")}
          onSaveProject={onSaveProject}
          launchDate={f.launchDate}
          setLaunchDate={f.setLaunchDate}
          loading={f.loading}
          loadingMessage={f.loadingMsg}
          demo={f.demo}
          onReset={f.reset}
          onAskCopilot={openCopilot}
          emailRemindersAvailable={
            canReceiveEmail && process.env.NEXT_PUBLIC_EMAIL_REMINDERS_ENABLED === "true"
          }
          onToggleEmailReminders={f.setEmailReminders}
        />
      )}

      {/* The feedback ask sits on Results, where the founder is already looking back. */}
      {f.step === "results" && f.result && surface === "results" && (
        <div className="mt-8">
          <FeedbackCTA />
        </div>
      )}

      {f.step === "results" &&
        f.result &&
        f.profile &&
        f.strategy &&
        nextMove &&
        !f.readOnly &&
        !f.demo && (
          <CopilotPanel
            key={f.projectId || f.url}
            decision={nextMove}
            profile={f.profile}
            strategy={f.strategy}
            result={f.result}
            facts={f.facts}
            workspace={f.workspace}
            memory={f.memory}
            launchDate={f.launchDate}
            provider={f.provider}
            loading={f.loading}
            onAuthRequired={() => f.setPaywall("auth")}
            applyAction={f.applyAction}
            rejectAction={f.rejectAction}
            auditBlocked={f.auditBlocked}
            setTone={f.setTone}
            addBannedClaim={f.addBannedClaim}
            removeBannedClaim={f.removeBannedClaim}
            publishExperiment={f.publishExperiment}
            recordOutcome={f.recordOutcome}
            stopExperiment={f.stopExperiment}
            generateVariant={f.generateVariant}
            onProviderFallback={f.setProvider}
            openRequest={copilotOpenRequest}
          />
        )}

      {f.paywall && <Paywall reason={f.paywall} onClose={() => f.setPaywall(null)} />}
      {historyGuard && (historyRisk || historyGuard.change) && (
        <HistoryGuardDialog
          action={historyGuard.action}
          risk={historyRisk}
          change={historyGuard.change}
          onKeep={() => {
            // Keeping the project also puts its own address back in the field.
            if (historyGuard.change?.fromUrl) f.setUrl(historyGuard.change.fromUrl);
            setHistoryGuard(null);
          }}
          onProceed={() => {
            setHistoryGuard(null);
            historyGuard.proceed();
          }}
        />
      )}
    </>
  );
}
