"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import type { GrowthAgentControls } from "@/hooks/useGrowthAgent";
import { AgentCenter, READ_ONLY_REFUSAL } from "@/components/app/agent/AgentCenter";
import {
  agentCenterInput,
  homeAgentSummary,
  withToolAttention,
  type StandingMissionHandle,
} from "@/lib/agentInbox";
import { FailuresCard } from "@/components/app/results/FailuresCard";
import { TodayTab } from "@/components/app/results/TodayTab";
import { WeeklyTaskCard } from "@/components/app/results/WeeklyTaskCard";
import type { WeeklyTaskController } from "@/hooks/useWeeklyTask";
import { OutreachCard } from "@/components/app/results/OutreachCard";
import type { OutreachController } from "@/hooks/useOutreach";
import { RoundCard } from "@/components/app/results/RoundCard";
import type { RoundController } from "@/hooks/useRound";
import { PlanReport } from "@/components/app/results/PlanReport";
import { TimelineTab } from "@/components/app/results/TimelineTab";
import { normalizeTrackedUrl } from "@/lib/trackedUrl";
import { postTaskId } from "@/lib/experimentIdentity";
import { ReviewTab } from "@/components/app/results/ReviewTab";
import { CampaignsList } from "@/components/app/results/CampaignsList";
import { Disclosure } from "@/components/ui/Disclosure";
import { PrimaryScope } from "@/components/ui/PrimaryScope";
import { deriveCampaigns, type CampaignTarget } from "@/lib/campaigns";
import { DemoGuide, type DemoGuideStep } from "@/components/app/DemoGuide";
import { PublishDialog, type PublishDetails } from "@/components/app/results/PublishDialog";
import { OutcomePanel } from "@/components/app/results/OutcomePanel";
import { OpportunityWorkbench } from "@/components/app/results/OpportunityWorkbench";
import { DailyResearchMission } from "@/components/app/results/DailyResearchMission";
import { BufferPublishingCard } from "@/components/app/results/BufferPublishingCard";
import { ToolDisclosure } from "@/components/app/results/ToolDisclosure";
import { ProgressSummary } from "@/components/app/results/ProgressSummary";
import {
  CHECKING_STATUS,
  outreachStatus,
  agentToolAttention,
  placeTools,
  roundStatus,
  trialKitStatus,
  weeklyTaskStatus,
  type ToolId,
  type ToolRow,
  type ToolStatus,
} from "@/lib/toolStatus";
import { deriveToday, type TodayAction } from "@/lib/today";
import {
  afterResult,
  allMoves,
  decideNextMove,
  plannedActionId,
  type NextMove,
} from "@/lib/nextMove";
import { toSurface, type LegacySurface, type Surface } from "@/lib/appNav";
import { deriveWeekFigures } from "@/lib/home";
import { activeRound } from "@/lib/round";
import { checkpointExplainer, latestRelevantExperiment } from "@/lib/execution";
import { useNow } from "@/hooks/useNow";
import { refuseCommands } from "@/lib/readOnly";
import { researchContextKey } from "@/lib/opportunityResearch";
import { trialDraftIssues } from "@/lib/trialDraftSafety";
import { auditDraftSafety } from "@/lib/contentSafety";
import { successContractSummary } from "@/lib/successContract";
import {
  NextExperimentChoices,
  PlannedExperimentQueue,
} from "@/components/app/results/NextExperimentChoices";
import type {
  Experiment,
  AnalysisReceipt,
  Fact,
  GenerateResult,
  MarketingStrategy,
  Outcome,
  OutcomeCheckpoint,
  PlatformPost,
  PlatformRecommendation,
  ProductProfile,
  ScheduleItem,
  TaskRecord,
  ProductMemory,
  WorkspaceState,
  PlannedExperiment,
  Provider,
  TrialResearchInput,
} from "@/lib/types";

/**
 * The workspace. Home carries the one task and its content; Agent, Campaigns
 * and Results are projections of the same state. Which surface shows is the
 * page's state (M29.0): the one navigation sets it.
 */
function ResultsWorkspace({
  surface: surfaceId,
  onSurface: setSurface,
  agentSurface,
  result,
  strategy,
  profile,
  facts,
  analysisReceipt,
  workspace,
  memory,
  posted,
  onTogglePosted,
  onRegenerate,
  onProposeRewrite,
  onUpdatePost,
  onUpdateStrategy,
  onUpdateRecommendation,
  onUpdateScheduleItem,
  onRemoveScheduleItem,
  onAddScheduleItem,
  onRemoveChannel,
  onAddChannel,
  onRetryFailed,
  onActTask,
  onPublishExperiment,
  onRecordOutcome,
  onStopExperiment,
  onGenerateVariant,
  launchDate,
  setLaunchDate,
  loading,
  loadingMessage,
  demo,
  onReset,
  onAskCopilot,
  emailRemindersAvailable,
  onToggleEmailReminders,
  onPlanExperiment,
  onPreparePlanned,
  onCancelPlanned,
  productUrl,
  provider,
  onResearchOpportunities,
  onClearOpportunityResearch,
  onQueueOpportunity,
  growthAgent,
  weeklyTask,
  outreach,
  round,
  onReviewAgent,
  projectId,
  ownerId,
  onCompleteSetup,
  onRefused,
  onSaveProject,
}: {
  /** An id from before M30.1 (`timeline`, `review`) opens Results. */
  surface: Surface | LegacySurface;
  onSurface: (surface: Surface) => void;
  /** The Marketing agent plan, kept under "How the agent works" on the Agent surface. */
  agentSurface: ReactNode;
  result: GenerateResult;
  strategy: MarketingStrategy | null;
  profile: ProductProfile | null;
  facts: Fact[];
  analysisReceipt: AnalysisReceipt | null;
  workspace: WorkspaceState;
  memory: ProductMemory;
  posted: Record<string, boolean>;
  onTogglePosted: (id: string) => void;
  onRegenerate: (platformId: string) => void;
  /**
   * One request for a rewrite of a channel's drafts. It changes nothing: the
   * drafts come back for the founder to compare. Null: refused, said elsewhere.
   */
  onProposeRewrite: (platformId: string) => Promise<PlatformPost[] | null | undefined>;
  onUpdatePost: (platformId: string, idx: number, patch: Partial<PlatformPost>) => void;
  onUpdateStrategy: (patch: Partial<MarketingStrategy>) => void;
  onUpdateRecommendation: (
    platformId: string,
    patch: Partial<PlatformRecommendation>
  ) => void;
  onUpdateScheduleItem: (idx: number, patch: Partial<ScheduleItem>) => void;
  onRemoveScheduleItem: (idx: number) => void;
  onAddScheduleItem: (item: ScheduleItem) => void;
  onRemoveChannel: (platformId: string) => void;
  onAddChannel: (platformId: string) => void;
  onRetryFailed: (platformId: string) => void;
  onActTask: (record: TaskRecord) => void;
  onPublishExperiment: (experiment: Experiment, taskId?: string) => void;
  onRecordOutcome: (experimentId: string, outcome: Outcome) => void;
  onStopExperiment: (experimentId: string) => void;
  onGenerateVariant: (experiment: Experiment) => void;
  launchDate: string;
  setLaunchDate: (v: string) => void;
  loading: boolean;
  /** What the plan request in flight says it is doing, for the Agent surface. */
  loadingMessage?: string;
  demo: boolean;
  onReset: () => void;
  onAskCopilot: (prompt: string, targetPlatformId?: string, postIdx?: number) => void;
  emailRemindersAvailable: boolean;
  onToggleEmailReminders: (enabled: boolean, timezone?: string) => void;
  onPlanExperiment: (plan: PlannedExperiment) => void;
  onPreparePlanned: (id: string) => void;
  onCancelPlanned: (id: string) => void;
  productUrl?: string;
  provider: Provider;
  onResearchOpportunities: (input: TrialResearchInput, deepseekConsent?: boolean) => void;
  growthAgent: GrowthAgentControls;
  weeklyTask: WeeklyTaskController;
  outreach: OutreachController;
  round: RoundController;
  onReviewAgent: (id: string) => void;
  projectId: string;
  ownerId?: string | null;
  onCompleteSetup: () => void;
  /** Set only for a read-only project: called instead of opening anything that records or requests. */
  onRefused?: () => void;
  onSaveProject: () => Promise<boolean>;
  onClearOpportunityResearch: () => void;
  onQueueOpportunity: (
    researchId: string,
    opportunityId: string,
    rulesChecked: boolean,
    trialChecked: boolean
  ) => void;
}) {
  const surface = toSurface(surfaceId);
  // A jump to a tool row on the Agent surface: which row to open, and a count
  // so the same row can be asked for twice.
  const agentRows = useRef<Partial<Record<ToolId, HTMLDivElement | null>>>({});
  const agentSetup = useRef<HTMLDivElement>(null);
  const [agentJump, setAgentJump] = useState<{ id: ToolId; count: number }>();
  const pendingJump = useRef<ToolId | undefined>(undefined);
  const shownSurface = useRef(surface);
  // The two remote tools know their own state; they report it up for their row.
  const [dailyStatus, setDailyStatus] = useState<ToolStatus>(CHECKING_STATUS);
  const [publishingStatus, setPublishingStatus] = useState<ToolStatus>(CHECKING_STATUS);
  // M30.3 the Agent surface lists the standing authorization its card reports,
  // and can put the founder's own sentence into a tool's empty form.
  const [standingMission, setStandingMission] = useState<StandingMissionHandle | null>(
    null
  );
  const [toolPrefill, setToolPrefill] = useState<{
    tool: "round" | "weekly-task";
    text: string;
    count: number;
  }>();
  // Counted for the page's life, so a later prefill is always a new request
  // to a card that has already used an earlier one.
  const prefillCount = useRef(0);
  const prefillTool = (tool: "round" | "weekly-task", text: string) =>
    setToolPrefill({ tool, text, count: ++prefillCount.current });
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [publishFor, setPublishFor] = useState<{
    platformId: string;
    postIdx: number;
    plannedExperimentId?: string;
  } | null>(null);
  const [outcomeFor, setOutcomeFor] = useState<{
    experimentId: string;
    checkpoint: OutcomeCheckpoint;
  } | null>(null);
  const [notice, setNotice] = useState<{ title: string; detail: string } | null>(null);
  const [demoGuideOpen, setDemoGuideOpen] = useState(demo);
  const [demoPrepared, setDemoPrepared] = useState(false);
  // A move the founder opened from a list. The decision's primary stays the
  // recommendation and is named beside it.
  const [focusedMoveId, setFocusedMoveId] = useState<string>();
  // The draft on screen per channel, as the workbench reports it: every way
  // to record a post starts from it.
  const selectedDrafts = useRef<Record<string, number>>({});
  const onSelectDraft = useCallback((platformId: string, postIdx: number) => {
    selectedDrafts.current[platformId] = postIdx;
  }, []);
  const [draftFocus, setDraftFocus] = useState(0);
  const [followUpOpen, setFollowUpOpen] = useState(0);
  const todayRows = useRef<Partial<Record<ToolId, HTMLDivElement | null>>>({});
  const [todayJump, setTodayJump] = useState<{ id: ToolId; count: number }>();
  const [pendingPublish, setPendingPublish] = useState<{
    id: string;
    platformName: string;
  }>();
  useEffect(() => {
    if (!pendingPublish) return;
    const saved = workspace.experiments.find((item) => item.id === pendingPublish.id);
    if (!saved) return;
    setNotice({
      title: demo
        ? `Example post on ${pendingPublish.platformName} recorded`
        : `Post on ${pendingPublish.platformName} recorded`,
      detail: demo
        ? "Simulated publish only, dated 25 hours ago so the example's 24h check is already open. Nothing was posted."
        : `Recorded as posted by you. The 24h check opens ${new Date(Date.parse(saved.publishedAt) + 24 * 60 * 60 * 1000).toLocaleString()}. Whether the project is saved shows in the project bar.`,
    });
    setPendingPublish(undefined);
    setPublishFor(null);
    setOutcomeFor(null);
    setSurface("today");
    setFocusedMoveId(undefined);
  }, [pendingPublish, workspace.experiments, demo, setSurface]);

  // A check that becomes due while the tab is open changes the next move.
  const now = useNow();
  const derivedToday = useMemo(
    () => deriveToday({ launchDate, strategy, result, workspace }, now),
    [launchDate, strategy, result, workspace, now]
  );
  // THE next move. Home, Results, the follow-up choices and the walkthrough
  // all read this one decision.
  const agentRuns = growthAgent.runs;
  const agentChecked = !growthAgent.checking && !growthAgent.error;
  const decision = useMemo(
    () =>
      decideNextMove(
        {
          launchDate,
          strategy,
          result,
          workspace,
          profile,
          facts,
          memory,
          productUrl,
          remote: { runs: agentRuns, checked: agentChecked },
        },
        now
      ),
    [
      launchDate,
      strategy,
      result,
      workspace,
      profile,
      facts,
      memory,
      productUrl,
      agentRuns,
      agentChecked,
      now,
    ]
  );
  const focusedMove = focusedMoveId
    ? allMoves(decision).find((item) => item.id === focusedMoveId)
    : undefined;
  const move = focusedMove ?? decision.primary;
  // Home's "Agent activity" reads the Agent surface's own projections.
  const activity = useMemo(
    () =>
      homeAgentSummary(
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
          runs: agentRuns,
          runsChecked: agentChecked,
          planLoading: loading,
          planMessage: loadingMessage,
          roundDrafting: round.drafting,
          contactsDrafting: outreach.drafting,
          taskPlanning: weeklyTask.planning,
          researchBusy: growthAgent.busy,
          mission: standingMission,
        }),
        now,
        move.id
      ),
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
      agentRuns,
      agentChecked,
      loading,
      loadingMessage,
      round.drafting,
      outreach.drafting,
      weeklyTask.planning,
      growthAgent.busy,
      standingMission,
      now,
      move.id,
    ]
  );
  const moveAction =
    move.target.surface === "today" && "action" in move.target
      ? move.target.action
      : undefined;
  const primaryPlan = workspace.plannedExperiments?.find(
    (item) => item.id === moveAction?.plannedExperimentId
  );
  const currentTrialContextKey =
    profile && workspace.successContract && productUrl
      ? researchContextKey(
          profile,
          facts,
          workspace.successContract,
          productUrl,
          memory.bannedClaims
        )
      : undefined;

  const toolStatuses: Record<ToolId, ToolStatus> = {
    "weekly-task": weeklyTaskStatus(workspace.weeklyTask),
    round: roundStatus(workspace.rounds, round.now),
    outreach: outreachStatus(workspace.outreach),
    "trial-kit": trialKitStatus({
      research: workspace.opportunityResearch,
      agent: {
        checking: growthAgent.checking,
        busy: growthAgent.busy,
        error: growthAgent.error,
        // A task whose worker stopped is not working, whatever its last status.
        activeRuns: growthAgent.runs.filter(
          (run) => (run.status === "queued" || run.status === "running") && !run.interrupted
        ).length,
        readyRuns: growthAgent.runs.filter((run) => run.status === "ready").length,
        failedRuns: growthAgent.runs.filter(
          (run) => run.status === "failed" || run.interrupted
        ).length,
      },
      readyPlans: (workspace.plannedExperiments ?? []).filter(
        (plan) => plan.status === "planned" || plan.status === "ready"
      ).length,
    }),
    "daily-research": dailyStatus,
    "scheduled-publishing": publishingStatus,
  };
  const tools = placeTools({
    hasProfile: Boolean(profile),
    hasGoal: Boolean(workspace.successContract),
    hasProductUrl: Boolean(productUrl),
    saved: demo || Boolean(projectId),
  });
  const week = useMemo(() => deriveWeekFigures(workspace, now), [workspace, now]);
  /**
   * Opens the Agent surface and lands on what was asked for: a tool row
   * (opened), or the setup card when the agent tools are not set up yet.
   */
  const openAgentTool = (id: ToolId) => {
    pendingJump.current = id;
    setAgentJump((current) => ({ id, count: (current?.count ?? 0) + 1 }));
    setSurface("agent");
  };
  // After the page has put the new surface at its top, bring the target into
  // view. Leaving Agent drops a jump that never found its target.
  useEffect(() => {
    const left = shownSurface.current === "agent" && surface !== "agent";
    shownSurface.current = surface;
    if (left) pendingJump.current = undefined;
    const id = pendingJump.current;
    if (!id || surface !== "agent") return;
    // A timer, not an animation frame: a frame never comes in a hidden tab.
    const timer = setTimeout(() => {
      // Without tool rows (not set up, or saved only in this browser) every
      // jump lands on the card that says what is missing.
      const target =
        tools.agentTools === "ready" ? agentRows.current[id] : agentSetup.current;
      if (!target) return;
      pendingJump.current = undefined;
      target.scrollIntoView({ behavior: "instant", block: "start" });
      target.focus({ preventScroll: true });
    }, 0);
    return () => clearTimeout(timer);
  }, [agentJump, surface, tools.agentTools]);
  /** Opens a tool where its row lives: on Home, or on the Agent surface. */
  const openTool = (id: ToolId) => {
    if (!tools.today.some((row) => row.id === id)) return openAgentTool(id);
    setSurface("today");
    setTodayJump((current) => ({ id, count: (current?.count ?? 0) + 1 }));
  };
  // The same for a tool row on Home: its row opens in the same commit.
  useEffect(() => {
    if (!todayJump || surface !== "today") return;
    const timer = setTimeout(() => {
      const target = todayRows.current[todayJump.id];
      target?.scrollIntoView?.({ behavior: "instant", block: "start" });
      target?.focus({ preventScroll: true });
    }, 0);
    return () => clearTimeout(timer);
  }, [todayJump, surface]);

  // The move belongs to one account and project. A first save (no id, then an
  // id, with the very same plan) is the same project, so an edit in progress
  // is not reset by it. An id that arrives with another plan is another
  // project, opened while this one had no id yet.
  const [moveScope, setMoveScope] = useState({
    ownerId,
    demo,
    projectId,
    result,
    count: 0,
  });
  if (
    moveScope.ownerId !== ownerId ||
    moveScope.demo !== demo ||
    moveScope.projectId !== projectId
  ) {
    const firstSave =
      moveScope.ownerId === ownerId &&
      moveScope.demo === demo &&
      !moveScope.projectId &&
      moveScope.result === result;
    // A sentence typed for one project is never offered to another, nor to
    // the example.
    if (!firstSave) setToolPrefill(undefined);
    setMoveScope({
      ownerId,
      demo,
      projectId,
      result,
      count: firstSave ? moveScope.count : moveScope.count + 1,
    });
  } else if (moveScope.result !== result) setMoveScope({ ...moveScope, result });

  // Print / Cmd+P: force-mount the FULL report so the PDF is the whole plan.
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const before = () => flushSync(() => setPrinting(true));
    const after = () => setPrinting(false);
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);

  const publishContent = publishFor
    ? result.content.find((c) => c.platformId === publishFor.platformId)
    : undefined;
  const outcomeExperiment = outcomeFor
    ? workspace.experiments.find((e) => e.id === outcomeFor.experimentId)
    : undefined;
  const activeExperiment = useMemo(() => latestRelevantExperiment(workspace), [workspace]);
  const demoStep: DemoGuideStep =
    !demoPrepared && !activeExperiment
      ? "prepare"
      : !activeExperiment
        ? "publish"
        : activeExperiment.outcomes.length === 0
          ? "measure"
          : "learn";
  const moveExperiment = move.experimentId
    ? workspace.experiments.find((experiment) => experiment.id === move.experimentId)
    : undefined;
  const primaryContent = move.platformId
    ? result.content.find((content) => content.platformId === move.platformId)
    : undefined;
  const primaryRecommendation = move.platformId
    ? strategy?.recommendations.find(
        (recommendation) => recommendation.platformId === move.platformId
      )
    : undefined;
  // The experiment whose follow-up is the founder's to choose: the one the
  // decision asks about, otherwise the latest with a result.
  const decideMove = allMoves(decision).find((item) => item.kind === "decide-after-result");
  // What the two checks mean, said once per screen while a post is live or a
  // result is open. Each surface decides where; none says it twice.
  const explained =
    outcomeExperiment ??
    moveExperiment ??
    (activeExperiment && activeExperiment.status !== "stopped"
      ? activeExperiment
      : undefined);
  const explainer = explained
    ? checkpointExplainer(explained.successContract?.evaluationWindow)
    : undefined;
  const followUpExperiment = decideMove
    ? workspace.experiments.find((item) => item.id === decideMove.experimentId)
    : activeExperiment && activeExperiment.outcomes.length > 0
      ? activeExperiment
      : undefined;

  function requestPublish(platformId: string, requestedPostIdx?: number) {
    // A read-only project records nothing, so the dialog never opens.
    if (onRefused) return onRefused();
    const content = result.content.find((item) => item.platformId === platformId);
    // Without an explicit draft: the one on screen, then the first not posted.
    const selected = selectedDrafts.current[platformId];
    const free = (index: number | undefined): index is number =>
      index !== undefined &&
      Boolean(content?.posts[index]) &&
      !posted[`${platformId}-${index}`];
    const postIdx =
      requestedPostIdx ??
      (free(selected)
        ? selected
        : Math.max(
            0,
            content?.posts.findIndex((_, index) => !posted[`${platformId}-${index}`]) ?? 0
          ));
    const plan = workspace.plannedExperiments?.find(
      (item) =>
        item.status === "ready" &&
        item.platformId === platformId &&
        item.postIdx === postIdx
    );
    setPublishFor({ platformId, postIdx, plannedExperimentId: plan?.id });
  }

  function confirmPublish(details: PublishDetails) {
    if (!publishContent || pendingPublish) return;
    const draft = publishContent.posts[details.postIdx];
    if (
      !draft ||
      !profile ||
      !auditDraftSafety(draft, facts, profile, publishContent.platformId).ready ||
      workspace.experiments.some(
        (item) =>
          item.platformId === publishContent.platformId && item.postIdx === details.postIdx
      ) ||
      trialDraftIssues(
        publishContent.platformId,
        details.postIdx,
        draft,
        workspace.plannedExperiments,
        currentTrialContextKey,
        memory.bannedClaims
      ).length
    )
      return;
    const rec = strategy?.recommendations.find(
      (r) => r.platformId === publishContent.platformId
    );
    const plan = workspace.plannedExperiments?.find(
      (item) => item.id === publishFor?.plannedExperimentId
    );
    const successContract = plan?.successContract ?? workspace.successContract;
    const goal = successContract?.primaryGoal || profile?.conversionGoal || "conversion";
    const experiment: Experiment = {
      id: crypto.randomUUID(),
      platformId: publishContent.platformId,
      platformName: publishContent.platformName,
      community: details.community,
      angle: details.angle || rec?.angle || "",
      variant: details.variant,
      hypothesis: `"${details.angle || rec?.angle || "this angle"}" on ${
        details.community || publishContent.platformName
      } will produce ${goal} signal${
        successContract ? ` (${successContractSummary(successContract)})` : " within 72h"
      }`,
      trackedUrl: normalizeTrackedUrl(details.trackedUrl),
      // The example cannot wait a day: its simulated post is dated 25 hours
      // back, so the 24h check it records next is a check that is open.
      publishedAt: new Date(Date.now() - (demo ? 25 * 3_600_000 : 0)).toISOString(),
      status: "live",
      postIdx: details.postIdx,
      outcomes: [],
      successContract,
      plannedExperimentId: plan?.id,
      snapshot: {
        audience: profile?.audience ?? "",
        publisherVoice: profile?.publisherVoice ?? "brand",
        facts,
        draft: publishContent.posts[details.postIdx],
        variable: details.variable,
        heldConstant: details.heldConstant,
        successContract,
      },
    };
    onPublishExperiment(experiment, postTaskId(publishContent.platformId, details.postIdx));
    setPendingPublish({ id: experiment.id, platformName: publishContent.platformName });
  }

  /**
   * A scheduled check is recorded once. A second entry is accepted only as the
   * founder's explicit correction, which the reducer records as one.
   */
  function recordOutcome(experimentId: string, outcome: Outcome, correcting = false) {
    const experiment = workspace.experiments.find((item) => item.id === experimentId);
    if (
      !correcting &&
      outcome.checkpoint !== "manual" &&
      experiment?.outcomes.some((item) => item.checkpoint === outcome.checkpoint)
    )
      return;
    onRecordOutcome(experimentId, outcome);
  }

  function demoGuideAction(step: DemoGuideStep) {
    if (!demo) return;
    if (step === "prepare") {
      // Bring the founder to the draft itself; no notice is put above it.
      setSurface("today");
      setDemoPrepared(true);
      setFocusedMoveId(undefined);
      setOutcomeFor(null);
      setDraftFocus((count) => count + 1);
      return;
    }
    if (step === "publish") {
      // The draft on screen, with its edits: never a fixed first draft.
      const platformId = move.platformId ?? result.content[0]?.platformId;
      if (platformId) requestPublish(platformId);
      return;
    }
    if (step === "measure" && activeExperiment) {
      recordOutcome(activeExperiment.id, {
        id: crypto.randomUUID(),
        checkpoint: "24h",
        recordedAt: new Date().toISOString(),
        impressions: 640,
        replies: 5,
        clicks: 24,
        signups: 4,
        qualitativeFeedback:
          "Simulated 24h result for the example: replies focused on the one-line setup and self-host option.",
      });
      setSurface("results");
      setNotice({
        title: "Simulated 24h result recorded",
        detail:
          "In your own project this check opens 24 hours after you post. It is a first signal; the 72h check is the one that decides.",
      });
      return;
    }
    if (step === "learn") {
      setSurface("results");
      setFollowUpOpen((count) => count + 1);
      setDemoGuideOpen(false);
    }
  }

  const demoOnlyNotice = (action: string) =>
    setNotice({
      title: `${action} is paused in the example`,
      detail:
        "The walkthrough never calls a model or saves data. Sign in and use your own project for live generation.",
    });

  const skipMove = (skipped: NextMove) => {
    const a =
      skipped.target.surface === "today" && "action" in skipped.target
        ? skipped.target.action
        : undefined;
    setFocusedMoveId(undefined);
    if (a?.plannedExperimentId) {
      onCancelPlanned(a.plannedExperimentId);
      setNotice({
        title: "Planned post cancelled",
        detail: "Your recorded posts and results are unchanged.",
      });
      return;
    }
    onActTask({
      id: skipped.id,
      kind: a?.kind === "record" ? "record" : a?.kind === "post" ? "post" : "custom",
      title: skipped.title,
      status: "skipped",
      estMinutes: a?.estMinutes ?? 0,
      at: new Date().toISOString(),
    });
    setNotice({
      title: "Skipped",
      detail: "Home now shows the next thing to do.",
    });
  };

  const openAgent = () => {
    if (tools.agentTools === "needs-setup") onCompleteSetup();
    // The trial invitation is a row on the Agent surface: go there and open it.
    // An unsaved project is saved first; a failed save stays on Today
    // with the save error the project bar shows.
    else if (tools.agentTools === "needs-save")
      void onSaveProject().then((saved) => {
        if (saved) openAgentTool("trial-kit");
      });
    else openAgentTool("trial-kit");
  };

  /** Opens a move where it is done. Nothing here records or spends anything,
   *  except the one labelled generation for a channel with no draft. */
  const openMove = (opened: NextMove) => {
    const target = opened.target;
    if (target.surface === "agent") return openAgentTool(target.tool);
    if (target.surface === "plan") {
      if (demo) return demoOnlyNotice("Live generation");
      onAddChannel(target.platformId);
      return setSurface("plan");
    }
    if (target.surface === "review") {
      if (opened.kind === "add-note") {
        setOutcomeFor({ experimentId: target.experimentId, checkpoint: "manual" });
        return setSurface("today");
      }
      if (opened.kind === "decide-after-result") {
        setSurface("results");
        return setFollowUpOpen((count) => count + 1);
      }
      return setSurface("today");
    }
    if ("tool" in target) return openTool(target.tool);
    const a = target.action;
    if (a.kind === "research") return openAgent();
    if (a.kind === "review") return setSurface("results");
    setSurface("today");
    if (a.kind === "record" && a.experimentId && a.checkpoint)
      return setOutcomeFor({ experimentId: a.experimentId, checkpoint: a.checkpoint });
    setOutcomeFor(null);
    setFocusedMoveId(opened.id === decision.primary.id ? undefined : opened.id);
    if (a.kind === "post") setDraftFocus((count) => count + 1);
  };

  const doneCustom = (a: TodayAction) => {
    onActTask({
      id: a.id,
      kind: "custom",
      title: a.title,
      status: "done",
      estMinutes: a.estMinutes,
      at: new Date().toISOString(),
    });
    setNotice({
      title: "Marked as done",
      detail: "Home now shows the next thing to do.",
    });
  };

  const recordEditor =
    outcomeExperiment && outcomeFor ? (
      <OutcomePanel
        key={`${outcomeExperiment.id}:${outcomeFor.checkpoint}`}
        mode="inline"
        experiment={outcomeExperiment}
        checkpoint={outcomeFor.checkpoint}
        strategy={strategy}
        loading={loading}
        step={afterResult(outcomeExperiment, workspace, new Date())}
        onSave={(outcome, correcting) =>
          recordOutcome(outcomeExperiment.id, outcome, correcting)
        }
        onGenerateVariant={() =>
          demo ? demoOnlyNotice("Variant generation") : onGenerateVariant(outcomeExperiment)
        }
        onStop={() => onStopExperiment(outcomeExperiment.id)}
        onClose={() => setOutcomeFor(null)}
        nextExperimentControls={
          <NextExperimentChoices
            experiment={outcomeExperiment}
            evidenceState={
              memory.angles.find((item) => item.experimentId === outcomeExperiment.id)
                ?.evidenceState
            }
            step={afterResult(outcomeExperiment, workspace, new Date())}
            strategy={strategy}
            queue={workspace.plannedExperiments ?? []}
            loading={loading}
            onPlan={(plan) => {
              onPlanExperiment(plan);
              setOutcomeFor(null);
              setNotice({
                title: "Next post chosen",
                detail: `${plan.platformName}. Saved under "Up next"; writing its draft is a separate step.`,
              });
            }}
            onStop={() => onStopExperiment(outcomeExperiment.id)}
          />
        }
      />
    ) : undefined;

  /** One tool as its row. Which surface shows it is `placeTools`' decision. */
  const toolRow = ({ id, title }: ToolRow) => {
    const status = toolStatuses[id];
    if (!profile) return null;
    // A Today row can be opened and landed on from a move that leads to it.
    const todayRow = (card: ReactNode) => (
      <div
        key={id}
        ref={(node) => {
          todayRows.current[id] = node;
        }}
        tabIndex={-1}
        aria-label={title}
        className="outline-none"
      >
        <ToolDisclosure
          title={title}
          status={status}
          openSignal={todayJump?.id === id ? todayJump.count : 0}
        >
          {/* Filled only when this card is Home's task, open in place. */}
          <PrimaryScope
            allowed={
              status.attention &&
              move.target.surface === "today" &&
              "tool" in move.target &&
              move.target.tool === id
            }
          >
            {card}
          </PrimaryScope>
        </ToolDisclosure>
      </div>
    );
    if (id === "weekly-task")
      return todayRow(
        <WeeklyTaskCard
          key={`weekly:${moveScope.count}:${weeklyTask.task?.id ?? ""}`}
          controller={weeklyTask}
          workspace={workspace}
          facts={facts}
          productName={profile.name}
          productUrl={productUrl ?? ""}
          demo={demo}
          prefill={toolPrefill?.tool === "weekly-task" ? toolPrefill : undefined}
        />
      );
    if (id === "round")
      return todayRow(
        <RoundCard
          key={`round:${moveScope.count}`}
          controller={round}
          prefill={toolPrefill?.tool === "round" ? toolPrefill : undefined}
        />
      );
    if (id === "outreach") return todayRow(<OutreachCard controller={outreach} />);
    const contract = workspace.successContract;
    if (!contract || !productUrl) return null;
    return (
      <div
        key={id}
        ref={(node) => {
          agentRows.current[id] = node;
        }}
        tabIndex={-1}
        aria-label={id === "trial-kit" ? "Trial invitation workbench" : title}
      >
        <ToolDisclosure
          title={title}
          status={status}
          openSignal={agentJump?.id === id ? agentJump.count : 0}
        >
          {id === "trial-kit" ? (
            <OpportunityWorkbench
              key={`${projectId}:${productUrl}:${demo}`}
              profile={profile}
              facts={facts}
              contract={contract}
              bannedClaims={memory.bannedClaims}
              productUrl={productUrl}
              provider={provider}
              research={workspace.opportunityResearch}
              queue={workspace.plannedExperiments ?? []}
              draftCounts={Object.fromEntries(
                result.content.map((c) => [c.platformId, c.posts.length])
              )}
              loading={loading}
              demo={demo}
              agent={growthAgent}
              onReviewAgent={onReviewAgent}
              onOpenToday={() => setSurface("today")}
              onResearch={onResearchOpportunities}
              onClear={onClearOpportunityResearch}
              onQueue={(researchId, opportunityId, rulesChecked, trialChecked) => {
                onQueueOpportunity(researchId, opportunityId, rulesChecked, trialChecked);
                setFocusedMoveId(plannedActionId(opportunityId));
              }}
            />
          ) : id === "daily-research" ? (
            <DailyResearchMission
              key={`daily:${ownerId ?? ""}:${projectId}:${demo}`}
              ownerId={ownerId}
              projectId={projectId}
              demo={demo}
              profile={profile}
              facts={facts}
              contract={contract}
              productUrl={productUrl}
              bannedClaims={memory.bannedClaims}
              initialBrief={workspace.opportunityResearch?.input}
              onRunsChanged={growthAgent.refresh}
              onStatus={setDailyStatus}
              onMission={setStandingMission}
            />
          ) : (
            <BufferPublishingCard
              key={`publishing:${ownerId ?? ""}:${projectId}:${demo}`}
              ownerId={ownerId}
              projectId={projectId}
              demo={demo}
              result={result}
              profile={profile}
              facts={facts}
              contract={contract}
              plans={workspace.plannedExperiments ?? []}
              bannedClaims={memory.bannedClaims}
              productUrl={productUrl}
              onStatus={setPublishingStatus}
              active={surface === "today" || surface === "agent"}
            />
          )}
        </ToolDisclosure>
      </div>
    );
  };

  const exampleStrip = demo ? (
    <DemoGuide
      currentStep={demoStep}
      open={demoGuideOpen}
      onPrimaryAction={demoGuideAction}
      onSkip={() => setDemoGuideOpen(false)}
      onTryOwn={onReset}
      busy={loading}
    />
  ) : undefined;
  const openRound = activeRound(workspace.rounds);
  // A prefill is used once. When its tool holds a record the sentence has
  // done its work, so a card mounted again later (a task abandoned, a round
  // archived) starts empty instead of bringing it back.
  if (toolPrefill && (toolPrefill.tool === "round" ? openRound : weeklyTask.task))
    setToolPrefill(undefined);
  const plannedCount = (workspace.plannedExperiments ?? []).filter(
    (plan) => plan.status === "planned" || plan.status === "ready"
  ).length;
  // What the founder chose to post next: closed on Home, open on Campaigns.
  const plannedQueue = (
    <PlannedExperimentQueue
      queue={workspace.plannedExperiments ?? []}
      loading={loading}
      demo={demo}
      onPrepare={onPreparePlanned}
      onOpen={(plan) => {
        setFocusedMoveId(plannedActionId(plan.id));
        setSurface("today");
        setOutcomeFor(null);
      }}
      onCancel={(id) => {
        onCancelPlanned(id);
        setFocusedMoveId(undefined);
        setNotice({
          title: "Planned post cancelled",
          detail: "No post or recorded result was changed. The rest of your list is kept.",
        });
      }}
    />
  );

  const campaigns = deriveCampaigns({ result, workspace, posted }, now);
  /** A Campaigns row opens the draft, the check or the result it names. */
  const openCampaign = (target: CampaignTarget) => {
    if (target.kind === "update") return openTool("round");
    if (target.kind === "result") return setSurface("results");
    if (target.kind === "record") {
      setSurface("today");
      return setOutcomeFor({
        experimentId: target.experimentId,
        checkpoint: target.checkpoint,
      });
    }
    const draft = allMoves(decision).find(
      (item) =>
        item.target.surface === "today" &&
        "action" in item.target &&
        item.target.action.kind === "post" &&
        item.target.action.platformId === target.platformId &&
        item.target.action.postIdx === target.postIdx
    );
    // A draft that is not one of the next steps is read where all drafts are.
    return draft ? openMove(draft) : setLibraryOpen(true);
  };
  const planReport = (
    <PlanReport
      currentTrialContextKey={currentTrialContextKey}
      result={result}
      strategy={strategy}
      profile={profile}
      facts={facts}
      analysisReceipt={analysisReceipt}
      workspace={workspace}
      memory={memory}
      posted={posted}
      onTogglePosted={onTogglePosted}
      onRegenerate={demo ? () => demoOnlyNotice("Regeneration") : onRegenerate}
      onUpdatePost={onUpdatePost}
      onUpdateStrategy={onUpdateStrategy}
      onUpdateRecommendation={onUpdateRecommendation}
      onUpdateScheduleItem={onUpdateScheduleItem}
      onRemoveScheduleItem={onRemoveScheduleItem}
      onAddScheduleItem={onAddScheduleItem}
      onRemoveChannel={onRemoveChannel}
      onAddChannel={demo ? () => demoOnlyNotice("Live generation") : onAddChannel}
      onRequestPublish={requestPublish}
      printing={printing}
      launchDate={launchDate}
      setLaunchDate={setLaunchDate}
      loading={loading}
      demo={demo}
      onReset={onReset}
    />
  );

  return (
    // While the record dialog is open it is the screen: nothing behind it is filled.
    <PrimaryScope allowed={!publishFor}>
      <div className="space-y-6">
        {/* On Home the strip is placed by the page: under the task on a phone. */}
        {(surface !== "today" || printing) && exampleStrip}

        {result.failures && result.failures.length > 0 && (
          <FailuresCard
            failures={result.failures}
            loading={loading}
            onRetry={demo ? () => demoOnlyNotice("Live generation") : onRetryFailed}
          />
        )}

        {surface === "agent" && !printing && <h1 className="sr-only">Agent</h1>}
        {surface === "agent" && !printing && (
          <AgentCenter
            decision={decision}
            launchDate={launchDate}
            strategy={strategy}
            result={result}
            workspace={workspace}
            profile={profile}
            facts={facts}
            memory={memory}
            productUrl={productUrl}
            analysisReceipt={analysisReceipt}
            growthAgent={growthAgent}
            weeklyTask={weeklyTask}
            outreach={outreach}
            round={round}
            loading={loading}
            loadingMessage={loadingMessage}
            demo={demo}
            now={now}
            mission={standingMission}
            switchStatus={
              tools.agentTools === "ready" && !onRefused
                ? { publishing: publishingStatus.text, dailyResearch: dailyStatus.text }
                : undefined
            }
            copilotAvailable={!demo && !onRefused && Boolean(profile && strategy)}
            onOpenMove={openMove}
            onSkipMove={skipMove}
            onCancelPlanned={onCancelPlanned}
            onClearResearch={onClearOpportunityResearch}
            onReviewAgent={onReviewAgent}
            onSetGoal={onCompleteSetup}
            onRefused={onRefused}
            onOpenHome={() => setSurface("today")}
            onPrefill={({ tool, text }) => prefillTool(tool, text)}
            onAskCopilot={(prompt) => onAskCopilot(prompt)}
            plan={agentSurface}
          />
        )}

        {surface === "today" && !printing && (
          <TodayTab
            exampleStrip={exampleStrip}
            taskCardOpen={
              move.target.surface === "today" &&
              "tool" in move.target &&
              toolStatuses[move.target.tool].attention
            }
            week={week}
            activity={withToolAttention(
              activity,
              agentToolAttention(tools, toolStatuses).filter(
                // Home's own task is not listed a second time as waiting.
                (tool) => !(move.target.surface === "agent" && move.target.tool === tool.id)
              )
            )}
            update={
              // Read-only: there is nothing to start, so the entry is not offered.
              !onRefused && tools.today.some((row) => row.id === "round")
                ? {
                    inProgress: Boolean(openRound),
                    onStart: (change) => {
                      prefillTool("round", change);
                      openTool("round");
                    },
                    onContinue: () => openTool("round"),
                  }
                : undefined
            }
            move={move}
            recommended={
              focusedMove && focusedMove.id !== decision.primary.id
                ? decision.primary
                : undefined
            }
            alternatives={decision.alternatives}
            later={decision.later}
            onBackToRecommended={() => setFocusedMoveId(undefined)}
            onOpenMove={openMove}
            draftFocusSignal={draftFocus}
            onSelectDraft={onSelectDraft}
            productName={profile?.name}
            primaryGoal={profile?.conversionGoal}
            successContract={workspace.successContract}
            productUrl={productUrl}
            primaryPlan={primaryPlan}
            currentTrialContextKey={currentTrialContextKey}
            trialPlans={workspace.plannedExperiments}
            bannedClaims={memory.bannedClaims}
            onPreparePlanned={onPreparePlanned}
            facts={facts}
            profile={profile}
            loading={loading}
            onPublish={requestPublish}
            onRecord={(a) => {
              if (a.experimentId && a.checkpoint) {
                setOutcomeFor({ experimentId: a.experimentId, checkpoint: a.checkpoint });
              }
            }}
            onSkip={skipMove}
            onDoneCustom={doneCustom}
            onOpenContent={() => setSurface("plan")}
            onOpenResults={() => setSurface("results")}
            onOpenAgent={() => setSurface("agent")}
            onAskCopilot={(action, direction, postIdx) => {
              if (demo) return demoOnlyNotice("Copilot");
              onAskCopilot(
                direction
                  ? `My current next step is “${action.title}”. ${direction} Use evidence from my plan and propose only changes I can review before applying.`
                  : `Help me with my current next step: “${action.title}”. Explain the sharpest way to do it for this product, use evidence from my plan, and propose only changes I can review before applying.`,
                action.platformId,
                postIdx
              );
            }}
            onProposeRewrite={
              demo
                ? () => {
                    demoOnlyNotice("A rewrite");
                    return Promise.resolve(null);
                  }
                : onProposeRewrite
            }
            onUpdatePost={onUpdatePost}
            primaryContent={primaryContent}
            primaryRecommendation={
              primaryPlan && primaryRecommendation
                ? {
                    ...primaryRecommendation,
                    angle: primaryPlan.angle,
                    venue: primaryPlan.venue,
                  }
                : primaryRecommendation
            }
            posted={posted}
            activeExperiment={activeExperiment}
            moveExperiment={moveExperiment}
            explainer={explainer}
            notice={notice}
            onDismissNotice={() => setNotice(null)}
            recordEditor={recordEditor}
            onRecordEarly={(experiment) =>
              setOutcomeFor({ experimentId: experiment.id, checkpoint: "manual" })
            }
            moveScope={moveScope.count}
          />
        )}

        {surface === "today" && !printing && plannedCount > 0 && (
          <Disclosure
            label={`Up next (${plannedCount})`}
            className="no-print bg-surface/40"
          >
            <div className="p-3 sm:p-4">{plannedQueue}</div>
          </Disclosure>
        )}

        {surface === "today" && !printing && tools.today.length > 0 && (
          <section aria-labelledby="today-tools" className="no-print space-y-2">
            <h2 id="today-tools" className="text-base font-semibold text-neutral-100">
              More tools
            </h2>
            {tools.today.map(toolRow)}
          </section>
        )}

        {/* Mounted on every surface and shown on Agent: a tool's work and its
          status are not lost when the founder looks at Today. */}
        {!printing && (
          <section
            aria-labelledby="agent-tools"
            hidden={surface !== "agent"}
            className="no-print space-y-2"
          >
            <h2 id="agent-tools" className="text-[13px] font-semibold text-neutral-400">
              Agent tools
            </h2>
            {/* The Agent page's filled button is its first waiting item's. */}
            <PrimaryScope allowed={false}>
              {onRefused ? (
                // These tools hold server state and can spend requests of their own.
                <p className="rounded-xl border border-line px-4 py-3 text-sm text-neutral-400">
                  Agent tools are off while this project is read-only. Reload the page to
                  use them.
                </p>
              ) : tools.agentTools === "ready" ? (
                tools.agent.map(toolRow)
              ) : (
                <Card
                  ref={agentSetup}
                  tabIndex={-1}
                  aria-label="Agent setup"
                  className="p-5 sm:p-6"
                >
                  <p className="text-xs font-semibold text-accent-300">Agent</p>
                  <h3 className="mt-2 text-xl font-semibold">
                    Give your next post a clear goal
                  </h3>
                  <p className="my-3 text-sm text-neutral-400">
                    {tools.agentTools === "needs-setup"
                      ? "This saved plan needs a product profile and success definition before preparing a trial invitation. Your old plan is preserved."
                      : "Save this project to your account before starting a persistent task. No research runs in the background yet."}
                  </p>
                  {tools.agentTools === "needs-setup" ? (
                    <Button variant="outline" onClick={onCompleteSetup}>
                      Finish setup →
                    </Button>
                  ) : (
                    <Button variant="outline" onClick={() => void onSaveProject()}>
                      Save project first →
                    </Button>
                  )}
                </Card>
              )}
            </PrimaryScope>
          </section>
        )}

        {surface === "plan" && !printing && (
          <>
            <h1 className="text-xl font-semibold text-neutral-50">Campaigns</h1>
            <CampaignsList
              campaigns={campaigns}
              upNext={plannedCount > 0 ? plannedQueue : undefined}
              onOpen={openCampaign}
            />
            {/* The strategy report and every channel's drafts: kept whole, below. */}
            <Disclosure
              label="Strategy and all drafts"
              open={libraryOpen}
              onOpenChange={setLibraryOpen}
            >
              <div className="p-4 sm:p-5">{planReport}</div>
            </Disclosure>
          </>
        )}
        {printing && planReport}

        {/* Results: what happened first (the week, the live post, the history),
          then what to do about it. The recommendation is the one decision. */}
        {surface === "results" && !printing && (
          <>
            <h1 className="sr-only">Results</h1>
            <ProgressSummary
              view={derivedToday}
              figures={week}
              emailRemindersAvailable={emailRemindersAvailable}
              emailRemindersEnabled={workspace.reminderPreferences?.email === true}
              onToggleEmailReminders={(enabled) =>
                onToggleEmailReminders(
                  enabled,
                  typeof Intl !== "undefined"
                    ? Intl.DateTimeFormat().resolvedOptions().timeZone
                    : undefined
                )
              }
            />
            <TimelineTab
              workspace={workspace}
              activeExperiment={activeExperiment}
              explainer={followUpExperiment ? undefined : explainer}
              onOpenResult={(experimentId, checkpoint) => {
                setOutcomeFor({ experimentId, checkpoint });
                setSurface("today");
              }}
            />
            {followUpExperiment && (
              <NextExperimentChoices
                experiment={followUpExperiment}
                evidenceState={
                  memory.angles.find((item) => item.experimentId === followUpExperiment.id)
                    ?.evidenceState
                }
                step={afterResult(followUpExperiment, workspace, new Date())}
                openSignal={followUpOpen}
                explain
                strategy={strategy}
                queue={workspace.plannedExperiments ?? []}
                loading={loading}
                onPlan={(plan) => {
                  onPlanExperiment(plan);
                  setOutcomeFor(null);
                  setSurface("today");
                  setNotice({
                    title: "Next post chosen",
                    detail:
                      "Your choice is saved. Prepare the draft when you are ready; you still post it yourself.",
                  });
                }}
                onStop={() => onStopExperiment(followUpExperiment.id)}
              />
            )}
            <ReviewTab
              workspace={workspace}
              strategy={strategy}
              decision={decision}
              onOpenMove={openMove}
            />
          </>
        )}

        {publishFor && publishContent && profile && (
          <PublishDialog
            key={`${publishFor.platformId}:${publishFor.postIdx}`}
            recording={Boolean(pendingPublish)}
            content={publishContent}
            facts={facts}
            profile={profile}
            bannedClaims={memory.bannedClaims}
            currentTrialContextKey={currentTrialContextKey}
            trialPlans={workspace.plannedExperiments}
            successContract={
              workspace.plannedExperiments?.find(
                (item) => item.id === publishFor.plannedExperimentId
              )?.successContract ?? workspace.successContract
            }
            rec={strategy?.recommendations.find(
              (r) => r.platformId === publishFor.platformId
            )}
            defaultPostIdx={publishFor.postIdx}
            lockedDraft={Boolean(publishFor.plannedExperimentId)}
            trial={
              workspace.plannedExperiments?.find(
                (item) => item.id === publishFor.plannedExperimentId
              )?.opportunity
            }
            publishedPostIndices={workspace.experiments
              .filter((item) => item.platformId === publishFor.platformId)
              .map((item) => item.postIdx)}
            initialVariable={
              workspace.plannedExperiments?.find(
                (item) => item.id === publishFor.plannedExperimentId
              )?.variable
            }
            initialCommunity={
              workspace.plannedExperiments?.find(
                (item) => item.id === publishFor.plannedExperimentId
              )?.venue
            }
            initialAngle={
              workspace.plannedExperiments?.find(
                (item) => item.id === publishFor.plannedExperimentId
              )?.angle
            }
            heldConstant={
              workspace.plannedExperiments?.find(
                (item) => item.id === publishFor.plannedExperimentId
              )?.heldConstant
            }
            sourceExperiment={workspace.experiments.find(
              (item) =>
                item.id ===
                workspace.plannedExperiments?.find(
                  (plan) => plan.id === publishFor.plannedExperimentId
                )?.sourceExperimentId
            )}
            demo={demo}
            onConfirm={confirmPublish}
            onClose={() => {
              setPublishFor(null);
              setPendingPublish(undefined);
            }}
          />
        )}
      </div>
    </PrimaryScope>
  );
}

type ResultsViewProps = Omit<Parameters<typeof ResultsWorkspace>[0], "onRefused"> & {
  /** The project was saved by a newer build: shown, never changed (M30.0). */
  readOnly?: boolean;
};

/** Props that only look, navigate or leave; every other function prop writes or spends. */
const READ_ONLY_SAFE = new Set([
  "onSurface",
  "onReset",
  "onSaveProject",
  "onCompleteSetup",
]);

/**
 * The workspace, and its read-only form. A project this build must not save
 * can be read on every surface, but nothing that would change it or spend a
 * model request runs: the action is refused and says why, beside the page's
 * own notice.
 */
export function ResultsView({ readOnly = false, ...props }: ResultsViewProps) {
  const [refused, setRefused] = useState(false);
  if (!readOnly) return <ResultsWorkspace {...props} />;
  const refuse = () => setRefused(true);
  const guarded = {
    ...refuseCommands(props, refuse),
    ...Object.fromEntries(Object.entries(props).filter(([key]) => READ_ONLY_SAFE.has(key))),
    // The tool controllers carry their own commands.
    growthAgent: refuseCommands(props.growthAgent, refuse),
    weeklyTask: refuseCommands(props.weeklyTask, refuse),
    outreach: refuseCommands(props.outreach, refuse),
    round: refuseCommands(props.round, refuse),
  } as typeof props;
  return (
    <>
      {refused && (
        <p
          role="status"
          className="no-print sticky top-2 z-10 mb-4 rounded-md border border-amber-700/60 bg-amber-950 px-4 py-3 text-[13px] text-amber-200"
        >
          {READ_ONLY_REFUSAL}
        </p>
      )}
      <ResultsWorkspace {...guarded} onRefused={refuse} />
    </>
  );
}
