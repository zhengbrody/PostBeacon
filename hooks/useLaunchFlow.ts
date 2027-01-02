"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useWeeklyTask } from "./useWeeklyTask";
import { useOutreach } from "./useOutreach";
import { useRound } from "./useRound";
import { useGrowthAgent } from "./useGrowthAgent";
import { createAsyncScope, StaleRequestError } from "@/lib/asyncScope";
import { clearDraft, loadDraft } from "@/lib/storage";
import { NEWER_SCHEMA_MESSAGE } from "@/lib/schemaVersion";
import { refuseCommands } from "@/lib/readOnly";
import { clearOpenProject } from "@/lib/openProject";
import { DEMO_PROJECT } from "@/lib/demo";
import { PLATFORMS } from "@/lib/platforms";
import type { ContextField } from "@/lib/facts";
import { variantDirection } from "@/lib/today";
import { followUpDirection } from "@/lib/experimentQueue";
import { exampleOpportunityResearch, researchContextKey } from "@/lib/opportunityResearch";
import { proposalStale } from "@/lib/copilotActions";
import {
  effectiveExperimentVerdict,
  completedScheduledVerdict,
} from "@/lib/experimentHistory";
import type { AgentAction } from "@/lib/agentPlan";
import { verdictFor } from "@/lib/today";
import { PRODUCT_EVENTS, trackProductEvent } from "@/lib/productAnalytics";
import {
  applyActionPlan,
  applyKindOf,
  isDestructive,
  summaryOf,
  type ActionContext,
  type ApplyKind,
} from "@/lib/copilotActions";
import {
  flowReducer,
  initialFlowState,
  type FlowState,
  type LoadedProject,
  type Step,
} from "./launchFlowReducer";
import type {
  Provider,
  Experiment,
  MarketingStrategy,
  Outcome,
  PlatformPost,
  PlatformRecommendation,
  ProductProfile,
  ProposedAction,
  ScheduleItem,
  TaskRecord,
  ProviderRunMeta,
  EvidenceSourceInput,
  SuccessContract,
  PlannedExperiment,
  TrialResearchInput,
} from "@/lib/types";

export type { Step };

/** The state a request was computed from; it is compared by identity. */
type RequestInputs = (state: FlowState) => readonly unknown[];
const NO_INPUTS: RequestInputs = () => [];
const productInputs: RequestInputs = (s) => [
  s.profile,
  s.facts,
  s.workspace.successContract,
];
const planInputs: RequestInputs = (s) => [...productInputs(s), s.strategy];
/** Regenerating replaces a channel's unpublished drafts, so they are inputs too. */
const channelInputs =
  (platformId: string): RequestInputs =>
  (s) => [
    ...productInputs(s),
    s.result?.content.find((channel) => channel.platformId === platformId)?.posts,
  ];

export const INPUTS_CHANGED_MESSAGE =
  "What this request was based on changed while it was running, so its answer was not used and nothing was changed. Run it again when you are ready.";

/**
 * The whole 4-step launch flow as one hook. All plan state lives in the pure
 * reducer (hooks/launchFlowReducer.ts) — this hook adds the async API actions
 * and ephemeral UI state (loading/error/paywall), and keeps the same public
 * surface components have always consumed.
 */
export function useLaunchFlow(accountId?: string | null) {
  const [state, dispatch] = useReducer(flowReducer, initialFlowState);
  const growthAgent = useGrowthAgent(accountId, state.projectId, state.demo);
  const currentState = useRef(state);
  currentState.current = state;
  const requests = useRef(createAsyncScope());
  const observedAccount = useRef(accountId);
  if (observedAccount.current !== accountId) {
    requests.current.invalidate();
    observedAccount.current = accountId;
  }
  const [provider, setProvider] = useState<Provider>("claude");
  const [availProviders, setAvailProviders] = useState<Provider[]>([]);
  const [retentionDays, setRetentionDays] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState("");
  // Which plan step the request in flight belongs to, so the agent plan calls
  // only that step "Working". Read-only for the page; null for any other request.
  const [loadingStep, setLoadingStep] = useState<AgentAction | null>(null);
  const [error, setError] = useState("");
  const [paywall, setPaywall] = useState<"auth" | "limit" | null>(null);
  const weeklyTask = useWeeklyTask(
    state,
    dispatch,
    accountId,
    availProviders.includes("openai")
  );
  const outreach = useOutreach(
    state,
    dispatch,
    accountId,
    availProviders.includes("openai")
  );
  const round = useRound(state, dispatch, accountId, availProviders.includes("openai"));
  const [generations, setGenerations] = useState(0); // bumps once per successful generate (usage refetch trigger)
  const [pendingDraft, setPendingDraft] = useState<LoadedProject | null>(null); // saved draft offered for resume on mount
  // Bumps in the same render a saved project or draft is loaded, so autosave
  // can tell "just opened" from "edited" (hooks/useAutosave.ts).
  const [loadRevision, setLoadRevision] = useState(0);
  // Bumps whenever the page turns to another workspace: a saved project, the
  // example, a blank start or another account. Work that belongs to one
  // workspace (an agent run) is bound to it; a project id alone cannot say
  // this, because a new project receives its id after its first save.
  const [workspaceEpoch, setWorkspaceEpoch] = useState(0);

  useEffect(() => {
    api
      .providers()
      .then((d) => {
        setRetentionDays(typeof d.retentionDays === "number" ? d.retentionDays : null);
        if (d.providers?.length) {
          setAvailProviders(d.providers);
          setProvider(d.providers[0]);
        }
      })
      .catch(() => {});
  }, []);

  const cancelPending = useCallback(() => {
    requests.current.invalidate();
    setLoading(false);
    setLoadingMsg("");
    setLoadingStep(null);
  }, []);
  /** Every way of leaving the open workspace: its requests and runs end here. */
  const leaveWorkspace = useCallback(() => {
    cancelPending();
    setWorkspaceEpoch((epoch) => epoch + 1);
  }, [cancelPending]);

  useEffect(() => () => requests.current.invalidate(), []);

  /**
   * One model request at a time. Its answer is applied unless the request no
   * longer belongs here: the workspace or account was left (that aborts it,
   * silently), or one of the things it was computed from (`inputs`) changed
   * while it ran (that is said, because the request was paid for). Anything
   * else the founder did meanwhile — a contact, a note, a weekly task — is
   * not a reason to throw a finished answer away.
   */
  const run = useCallback(
    async (
      fn: (check: () => void, signal: AbortSignal) => Promise<void>,
      msg: string,
      inputs: RequestInputs = NO_INPUTS,
      step: AgentAction | null = null
    ) => {
      // A project saved by a newer build is shown, never changed: no step
      // may spend a model request on it.
      if (currentState.current.newerSchemaVersion !== undefined) {
        setError(NEWER_SCHEMA_MESSAGE);
        return false;
      }
      const used = inputs(currentState.current);
      const ticket = requests.current.begin(() => {
        const now = inputs(currentState.current);
        return now.length === used.length && now.every((value, i) => value === used[i]);
      });
      setError("");
      setLoading(true);
      setLoadingMsg(msg);
      setLoadingStep(step);
      try {
        await fn(ticket.check, ticket.signal);
        return true;
      } catch (e) {
        // Aborted = this workspace was left or a newer request took over.
        if (!ticket.signal.aborted)
          setError(
            e instanceof StaleRequestError
              ? INPUTS_CHANGED_MESSAGE
              : e instanceof Error
                ? e.message
                : "Something went wrong"
          );
        return false;
      } finally {
        // A state-changing success no longer matches its source references, so
        // use signal cancellation (not context equality) for loading ownership.
        if (!ticket.signal.aborted) {
          setLoading(false);
          setLoadingMsg("");
          setLoadingStep(null);
        }
        ticket.release();
      }
    },
    []
  );

  const { url, profile, facts, selected } = state;

  // Once a fallback succeeds, make that healthy provider the primary for the
  // rest of this browser flow instead of repeatedly hitting a dead key first.
  const adoptFallback = (meta?: ProviderRunMeta) => {
    if (meta?.fallbackFrom) setProvider(meta.provider);
  };

  const analyze = (evidenceSources: EvidenceSourceInput[] = []) =>
    run(
      async (check, signal) => {
        const { profile, facts, questions, meta, receipt } = await api.analyze(
          url,
          provider,
          evidenceSources,
          signal
        );
        check();
        adoptFallback(meta);
        dispatch({
          type: "ANALYZED",
          profile,
          facts: facts ?? [],
          questions: questions ?? [],
          receipt,
        });
        trackProductEvent(PRODUCT_EVENTS.analysisCompleted, {
          mode: "signed-in",
          provider: meta.provider,
        });
      },
      "Validating and analyzing your submitted sources…",
      (s) => [s.url]
    );

  const buildStrategy = () =>
    run(
      async (check, signal) => {
        if (!profile) return;
        if (!state.workspace.successContract) {
          throw new Error("Define how this experiment will be judged before continuing.");
        }
        const strategy = await api.strategy(
          profile,
          provider,
          facts,
          state.workspace.successContract,
          signal
        );
        check();
        adoptFallback(strategy.meta);
        dispatch({ type: "STRATEGY_BUILT", strategy });
        trackProductEvent(PRODUCT_EVENTS.strategyCompleted, {
          mode: "signed-in",
          provider: strategy.meta?.provider ?? provider,
        });
      },
      "Scanning every platform & ranking your channels…",
      productInputs,
      "strategy"
    );

  const researchOpportunities = (input: TrialResearchInput, deepseekConsent = false) => {
    if (!state.demo) {
      if (!state.profile || !state.workspace.successContract || provider === "claude") {
        setError(
          "Prepare a success definition and choose OpenAI or DeepSeek before research."
        );
        return;
      }
      return growthAgent.start(
        input,
        provider,
        researchContextKey(
          state.profile,
          state.facts,
          state.workspace.successContract,
          state.url,
          state.memory.bannedClaims
        ),
        deepseekConsent
      );
    }
    return run(
      async (check, signal) => {
        if (!state.profile || !state.workspace.successContract || !state.result)
          throw new Error(
            "Prepare a plan and success definition before researching trials."
          );
        const research = exampleOpportunityResearch(
          state.profile,
          state.facts,
          state.workspace.successContract,
          state.url,
          state.memory.bannedClaims,
          input
        );
        check();
        const current = currentState.current;
        if (
          !current.profile ||
          current.projectId !== state.projectId ||
          research.contextKey !==
            researchContextKey(
              current.profile,
              current.facts,
              current.workspace.successContract,
              current.url,
              current.memory.bannedClaims
            )
        )
          throw new Error(
            "The project or evidence changed while research was running. The old response was discarded; review the current context and retry."
          );
        dispatch({
          type: "OPPORTUNITY_RESEARCH_RECEIVED",
          projectId: state.projectId,
          research,
        });
      },
      state.demo
        ? "Loading fictional trial data — no model call…"
        : "Checking only your submitted sources and preparing tentative invitations…"
    );
  };

  const reviewAgentResearch = (runId: string) => {
    const research = growthAgent.runs.find((r) => r.id === runId)?.research;
    if (
      !research ||
      !state.profile ||
      research.contextKey !==
        researchContextKey(
          state.profile,
          state.facts,
          state.workspace.successContract,
          state.url,
          state.memory.bannedClaims
        )
    ) {
      setError(
        "This task used a different project version. Its historical result is preserved; start a new task with the current facts."
      );
      return;
    }
    dispatch({
      type: "OPPORTUNITY_RESEARCH_RECEIVED",
      projectId: state.projectId,
      research,
    });
  };

  const generate = () =>
    run(
      async (check, signal) => {
        if (!profile) return;
        setPaywall(null);
        try {
          const result = await api.generate(
            profile,
            selected,
            provider,
            facts,
            state.workspace.successContract,
            signal
          );
          check();
          adoptFallback(result.content.find((c) => c.meta?.fallbackFrom)?.meta);
          dispatch({ type: "GENERATED", result });
          setGenerations((n) => n + 1);
          trackProductEvent(PRODUCT_EVENTS.planGenerated, {
            mode: "signed-in",
            provider:
              result.content.find((channel) => channel.meta?.provider)?.meta?.provider ??
              provider,
          });
        } catch (e) {
          check();
          if (isGateError(e, "auth")) return setPaywall("auth");
          if (isGateError(e, "paywall")) return setPaywall("limit");
          throw e;
        }
      },
      "Preparing one focused experiment…",
      (s) => [...planInputs(s), s.selected],
      "generate"
    );

  // Rewrite one platform's content in place, leaving the rest of the results intact.
  const regeneratePost = (platformId: string) =>
    run(
      async (check, signal) => {
        if (!profile) return;
        const { posts, playbook, meta } = await api.regenerate(
          profile,
          platformId,
          provider,
          facts,
          state.workspace.successContract,
          signal
        );
        check();
        adoptFallback(meta);
        dispatch({
          type: "CHANNEL_CONTENT_REPLACED",
          channel: { platformId, posts, playbook, meta },
        });
      },
      "Rewriting this channel…",
      channelInputs(platformId)
    );

  /**
   * One request for a rewrite of a channel's drafts, handed back and not
   * applied: the founder compares it with the draft first. Empty when the
   * request brought nothing (the reason is in `error`).
   */
  const proposeRewrite = async (platformId: string): Promise<PlatformPost[]> => {
    let proposed: PlatformPost[] = [];
    await run(
      async (check, signal) => {
        if (!profile) return;
        const { posts, meta } = await api.regenerate(
          profile,
          platformId,
          provider,
          facts,
          state.workspace.successContract,
          signal
        );
        check();
        adoptFallback(meta);
        proposed = posts;
      },
      "Writing another version…",
      channelInputs(platformId)
    );
    return proposed;
  };

  // that failed — the reducer slots it into content/calendar/selection and
  // clears any failure entry, all in one transition.
  const upsertChannel = (platformId: string, msg: string) => {
    const platform = PLATFORMS.find((p) => p.id === platformId);
    if (!platform) return Promise.resolve();
    return run(
      async (check, signal) => {
        if (!profile) return;
        setPaywall(null);
        try {
          const { posts, playbook, meta } = await api.regenerate(
            profile,
            platformId,
            provider,
            facts,
            state.workspace.successContract,
            signal
          );
          check();
          adoptFallback(meta);
          dispatch({
            type: "CHANNEL_UPSERTED",
            channel: { platformId, posts, playbook, meta },
          });
        } catch (e) {
          check();
          if (isGateError(e, "auth")) return setPaywall("auth");
          if (isGateError(e, "paywall")) return setPaywall("limit");
          throw e;
        }
      },
      msg,
      channelInputs(platformId)
    );
  };

  const addChannel = (platformId: string) => {
    const name = PLATFORMS.find((p) => p.id === platformId)?.name ?? platformId;
    return upsertChannel(platformId, `Writing content for ${name}…`);
  };

  const retryFailed = (platformId: string) => {
    const name = PLATFORMS.find((p) => p.id === platformId)?.name ?? platformId;
    return upsertChannel(platformId, `Retrying ${name}…`);
  };

  // Follow-up variant for an analyzed experiment: the ONLY model call in the
  // loop, on demand. Direction is built in code from the outcome data; the
  // rewrite lands as a new draft on that channel. Never auto-posts.
  const generateVariant = (experiment: Experiment) => {
    const verdict = effectiveExperimentVerdict(experiment);
    if (!verdict) return Promise.resolve();
    return run(
      async (check, signal) => {
        if (!profile || !state.strategy) return;
        const platform = PLATFORMS.find((p) => p.id === experiment.platformId);
        const res = await api.copilot(
          {
            provider,
            profile,
            strategy: state.strategy,
            result: state.result,
            facts,
            workspace: state.workspace,
            memory: state.memory,
            launchDate: state.launchDate,
            action: "rewrite",
            targetPlatformId: experiment.platformId,
            question: variantDirection(experiment, verdict),
          },
          signal
        );
        check();
        adoptFallback(res.meta);
        const variant = res.actions.find(
          (a) => a.tool === "generate_variant" && a.hook && a.body
        );
        if (
          !variant ||
          variant.tool !== "generate_variant" ||
          !variant.hook ||
          !variant.body
        ) {
          throw new Error("No variant came back — try again.");
        }
        dispatch({
          type: "VARIANT_ADDED",
          platformId: experiment.platformId,
          post: {
            hook: variant.hook,
            body: variant.body,
            imageSuggestion: "",
            bestTime: platform?.bestTime ?? "",
            caveats: "",
          },
          note: `Generated a follow-up variant for ${experiment.platformName}`,
        });
      },
      `Writing a follow-up variant for ${experiment.platformName}…`,
      planInputs
    );
  };

  const preparePlannedExperiment = (id: string) =>
    run(
      async (check, signal) => {
        const plan = state.workspace.plannedExperiments?.find(
          (item) => item.id === id && item.status === "planned"
        );
        const source = state.workspace.experiments.find(
          (item) => item.id === plan?.sourceExperimentId
        );
        if (!plan || !source || !profile || !state.strategy || !state.result) return;
        const sourcePost =
          source.snapshot?.draft ??
          state.result.content.find((item) => item.platformId === source.platformId)?.posts[
            source.postIdx
          ];
        if (!sourcePost)
          throw new Error(
            "The source draft is unavailable. Choose an exploratory experiment instead."
          );
        const existing = state.result.content.find(
          (item) => item.platformId === plan.platformId
        );
        if ((existing?.posts.length ?? 0) >= 12)
          throw new Error(
            "This channel has reached the 12-draft limit. Export your history and start a new plan."
          );
        let post: PlatformPost;
        if (state.demo) {
          post = {
            hook: "Example follow-up: try another opening",
            body: sourcePost.body,
            imageSuggestion: "Example data only",
            bestTime: "",
            caveats: "Fictional walkthrough; nothing is posted or sent to a model.",
          };
        } else {
          const seed = { ...sourcePost, imageSuggestion: "", bestTime: "", caveats: "" };
          const contextResult = {
            ...state.result,
            content: [
              ...state.result.content.filter((item) => item.platformId !== plan.platformId),
              {
                platformId: plan.platformId,
                platformName: plan.platformName,
                posts: [seed],
              },
            ],
          };
          const res = await api.copilot(
            {
              provider,
              profile: {
                ...profile,
                audience: source.snapshot?.audience ?? profile.audience,
                publisherVoice: source.snapshot?.publisherVoice ?? profile.publisherVoice,
              },
              strategy: state.strategy,
              result: contextResult,
              facts: source.snapshot?.facts ?? facts,
              workspace: {
                ...state.workspace,
                experiments: [
                  ...state.workspace.experiments
                    .filter((item) => item.id !== source.id)
                    .slice(-29),
                  source,
                ],
              },
              memory: state.memory,
              launchDate: state.launchDate,
              action: "rewrite",
              targetPlatformId: plan.platformId,
              targetPostIdx: 0,
              question: followUpDirection(plan, source),
            },
            signal
          );
          check();
          adoptFallback(res.meta);
          const proposal = res.actions.find(
            (item) =>
              item.tool === "generate_variant" &&
              item.platformId === plan.platformId &&
              item.hook &&
              item.body
          );
          if (
            !proposal ||
            proposal.tool !== "generate_variant" ||
            !proposal.hook ||
            !proposal.body
          )
            throw new Error(
              "No complete draft was returned. The experiment is still queued; retry when ready."
            );
          post = {
            hook: plan.variable === "cta" ? sourcePost.hook : proposal.hook,
            body:
              plan.variable === "hook" && source.snapshot ? sourcePost.body : proposal.body,
            imageSuggestion: "",
            bestTime: "",
            caveats: "Manual experiment; no causal inference is claimed.",
          };
        }
        check();
        dispatch({ type: "PLANNED_DRAFT_PREPARED", id, post });
      },
      "Preparing the queued experiment — nothing will be posted…",
      planInputs
    );

  // ---- Copilot action engine (M16). The ONLY bridge from a proposal to
  // ---- state, and it only runs from an explicit user confirmation.

  const actionCtx = (): ActionContext => ({
    strategy: state.strategy,
    result: state.result,
    facts: state.facts,
    workspace: state.workspace,
    memory: state.memory,
    launchDate: state.launchDate,
  });

  const audit = (
    a: ProposedAction,
    decision: "applied" | "rejected",
    destructive: boolean
  ) =>
    dispatch({
      type: "AUDIT_LOGGED",
      entry: {
        id: a.id,
        at: new Date().toISOString(),
        tool: a.tool,
        summary: summaryOf(a),
        decision,
        destructive,
        evidenceVerified: a.evidence.length,
        evidenceCited: a.evidence.length + a.droppedEvidence,
      },
    });

  /** Confirmed by the user → dispatch its plan + audit it. Returns the apply
   *  kind so the panel can open dialogs / trigger the rewrite call. */
  const applyAction = (a: ProposedAction): ApplyKind => {
    const ctx = actionCtx();
    if (proposalStale(a, ctx)) {
      auditBlocked(1);
      return "blocked";
    }
    const kind = applyKindOf(a);
    for (const action of applyActionPlan(a, ctx)) {
      dispatch(
        action.type === "STRATEGY_PATCHED" ||
          action.type === "RECOMMENDATION_PATCHED" ||
          action.type === "POST_PATCHED"
          ? { ...action, origin: "copilot" }
          : action
      );
    }
    if (a.tool === "generate_variant" && a.hook && a.body) {
      dispatch({
        type: "MEMORY_REWRITE_FEEDBACK",
        feedback: {
          platformId: a.platformId,
          direction: "accepted",
          summary: a.hook.slice(0, 80),
          at: new Date().toISOString(),
        },
      });
    }
    audit(a, "applied", isDestructive(a, ctx));
    return kind;
  };

  const rejectAction = (a: ProposedAction) => {
    if (a.tool === "generate_variant" && (a.hook || a.direction)) {
      dispatch({
        type: "MEMORY_REWRITE_FEEDBACK",
        feedback: {
          platformId: a.platformId,
          direction: "rejected",
          summary: (a.hook || a.direction || "variant").slice(0, 80),
          at: new Date().toISOString(),
        },
      });
    }
    audit(a, "rejected", isDestructive(a, actionCtx()));
  };

  /** Server-side blocked proposals (invalid schema / unknown ids) get one
   *  aggregate audit entry so the log shows what never reached the UI. */
  const auditBlocked = (count: number) => {
    if (count <= 0) return;
    dispatch({
      type: "AUDIT_LOGGED",
      entry: {
        id: crypto.randomUUID(),
        at: new Date().toISOString(),
        tool: "unknown",
        summary: count + " invalid proposal(s) blocked by the schema validator",
        decision: "blocked",
        destructive: false,
        evidenceVerified: 0,
        evidenceCited: 0,
      },
    });
  };

  const loadProject = (p: LoadedProject) => {
    leaveWorkspace();
    setLoadRevision((revision) => revision + 1);
    dispatch({ type: "PROJECT_LOADED", project: p, demo: false });
  };

  // Load the baked-in example plan (no API call, works with zero keys). Marked
  // as `demo` so autosave skips it and it never overwrites the user's own draft.
  const loadDemo = useCallback(() => {
    leaveWorkspace();
    setError("");
    dispatch({ type: "PROJECT_LOADED", project: DEMO_PROJECT, demo: true });
  }, [leaveWorkspace]);

  // Resume / discard the in-progress draft surfaced on mount.
  const resumeDraft = () => {
    if (pendingDraft) loadProject(pendingDraft);
    setPendingDraft(null);
  };
  // Discarding also removes the draft from this device (M17: "clear local
  // draft"). Merely hiding the banner left a zombie copy that re-offered
  // itself next visit or got silently overwritten by the next run. The note of
  // which saved project is open is a different thing and is left alone.
  const clearLocalDraft = () => {
    clearDraft();
    setPendingDraft(null);
  };

  // Auth user A -> signed-out/user B must not leave A's in-memory plan or
  // browser draft visible to the next account on the same device.
  const resetAccountBoundary = useCallback(() => {
    leaveWorkspace();
    clearDraft();
    setPendingDraft(null);
    setError("");
    setPaywall(null);
    dispatch({ type: "RESET" });
    // The example is nobody's data, and `?demo=1` always shows it: put a fresh
    // copy back after the wipe rather than leaving a blank or reopened page.
    if (demoDeepLink())
      dispatch({ type: "PROJECT_LOADED", project: DEMO_PROJECT, demo: true });
  }, [leaveWorkspace]);

  // On mount: a `?demo=1` deep link opens the example; otherwise we *offer* to
  // resume a browser draft (a banner on the input step) rather than silently
  // loading it. A signed-in founder's open saved project is a separate path:
  // a reload returns to it once their project list arrives (lib/openProject.ts).
  useEffect(() => {
    if (demoDeepLink()) {
      loadDemo();
      return;
    }
    const draft = loadDraft();
    if (draft && (draft.profile || draft.url)) setPendingDraft(draft);
  }, [loadDemo]);

  // Stable identity unless the contents change — lets autosave depend on the
  // object reference instead of re-serializing it every render.
  const snapshot = useMemo(
    () => ({
      url: state.url,
      profile: state.profile,
      strategy: state.strategy,
      result: state.result,
      posted: state.posted,
      selected: state.selected,
      facts: state.facts,
      analysisReceipt: state.analysisReceipt,
      workspace: state.workspace,
      memory: state.memory,
    }),
    [
      state.url,
      state.profile,
      state.strategy,
      state.result,
      state.posted,
      state.selected,
      state.facts,
      state.analysisReceipt,
      state.workspace,
      state.memory,
    ]
  );

  const readOnly = state.newerSchemaVersion !== undefined;
  const refuseReadOnly = () => setError(NEWER_SCHEMA_MESSAGE);

  return {
    step: state.step,
    setStep: (step: Step) => dispatch({ type: "STEP_SET", step }),
    url: state.url,
    setUrl: (u: string) => dispatch({ type: "URL_SET", url: u }),
    provider,
    setProvider,
    availProviders,
    retentionDays,
    loading,
    loadingMsg,
    loadingStep,
    error,
    profile: state.profile,
    setProfile: (p: ProductProfile) => dispatch({ type: "PROFILE_SET", profile: p }),
    facts: state.facts,
    analysisReceipt: state.analysisReceipt,
    reanalyzeWithSources: (sources: EvidenceSourceInput[]) => analyze(sources),
    questions: state.questions,
    confirmFact: (id: string) => dispatch({ type: "FACT_CONFIRMED", id }),
    correctFact: (id: string, claim: string) =>
      dispatch({ type: "FACT_CORRECTED", id, claim }),
    deleteFact: (id: string) => dispatch({ type: "FACT_DELETED", id }),
    answerQuestion: (id: ContextField, answer: string) =>
      dispatch({ type: "QUESTION_ANSWERED", id, answer }),
    retryFailed,
    strategy: state.strategy,
    selected: state.selected,
    selectPlatform: (platformId: string) => dispatch({ type: "SELECTION_SET", platformId }),
    result: state.result,
    posted: state.posted,
    togglePosted: (id: string) => dispatch({ type: "POSTED_TOGGLED", id }),
    regeneratePost,
    proposeRewrite,
    updatePost: (platformId: string, idx: number, patch: Partial<PlatformPost>) =>
      dispatch({ type: "POST_PATCHED", platformId, idx, patch }),
    updateStrategy: (patch: Partial<MarketingStrategy>) =>
      dispatch({ type: "STRATEGY_PATCHED", patch }),
    updateRecommendation: (platformId: string, patch: Partial<PlatformRecommendation>) =>
      dispatch({ type: "RECOMMENDATION_PATCHED", platformId, patch }),
    updateScheduleItem: (idx: number, patch: Partial<ScheduleItem>) =>
      dispatch({ type: "SCHEDULE_ITEM_PATCHED", idx, patch }),
    removeScheduleItem: (idx: number) => dispatch({ type: "SCHEDULE_ITEM_REMOVED", idx }),
    addScheduleItem: (item: ScheduleItem) =>
      dispatch({ type: "SCHEDULE_ITEM_ADDED", item }),
    removeChannel: (platformId: string) =>
      dispatch({ type: "CHANNEL_REMOVED", platformId }),
    addChannel,
    launchDate: state.launchDate,
    setLaunchDate: (date: string) => dispatch({ type: "LAUNCH_DATE_SET", date }),
    projectId: state.projectId,
    /** The open project was saved by a newer build: it is shown but never saved. */
    readOnly,
    setProjectId: (id: string) => dispatch({ type: "PROJECT_ID_SET", id }),
    paywall,
    setPaywall,
    generations,
    demo: state.demo,
    loadDemo,
    pendingDraft,
    resumeDraft,
    clearLocalDraft,
    resetAccountBoundary,
    analyze,
    buildStrategy,
    generate,
    openPreparedDemo: () => dispatch({ type: "FOCUSED_RESULT_OPENED" }),
    reset: () => {
      leaveWorkspace();
      // Starting over is a decision to leave the open project, so a reload must
      // not bring it back. Leaving the example decides nothing about real work.
      if (!state.demo) clearOpenProject();
      dispatch({ type: "RESET" });
    },
    loadProject,
    loadRevision,
    workspaceEpoch,
    snapshot,
    // ---- workspace (M15) ----
    workspace: state.workspace,
    planExperiment: (plan: PlannedExperiment) =>
      dispatch({ type: "EXPERIMENT_PLANNED", plan }),
    cancelPlannedExperiment: (id: string) =>
      dispatch({ type: "PLANNED_EXPERIMENT_CANCELLED", id }),
    preparePlannedExperiment,
    researchOpportunities,
    // Read-only: the tool cards show what is saved, and none of their
    // commands (a proposal, drafts, wording, an agent task) can run.
    growthAgent: readOnly ? refuseCommands(growthAgent, refuseReadOnly) : growthAgent,
    weeklyTask: readOnly ? refuseCommands(weeklyTask, refuseReadOnly) : weeklyTask,
    outreach: readOnly ? refuseCommands(outreach, refuseReadOnly) : outreach,
    round: readOnly ? refuseCommands(round, refuseReadOnly) : round,
    reviewAgentResearch,
    clearOpportunityResearch: () => dispatch({ type: "OPPORTUNITY_RESEARCH_CLEARED" }),
    queueOpportunity: (
      researchId: string,
      opportunityId: string,
      rulesUserChecked: boolean,
      trialUserChecked: boolean
    ) =>
      dispatch({
        type: "OPPORTUNITY_QUEUED",
        researchId,
        opportunityId,
        rulesUserChecked,
        trialUserChecked,
        at: new Date().toISOString(),
      }),
    successContract: state.workspace.successContract,
    setSuccessContract: (contract: SuccessContract) =>
      dispatch({ type: "SUCCESS_CONTRACT_SET", contract }),
    // ---- copilot action engine + memory (M16) ----
    memory: state.memory,
    applyAction,
    rejectAction,
    auditBlocked,
    setTone: (tone?: string) => dispatch({ type: "MEMORY_TONE_SET", tone }),
    addBannedClaim: (claim: string) => dispatch({ type: "MEMORY_BANNED_ADDED", claim }),
    removeBannedClaim: (idx: number) => dispatch({ type: "MEMORY_BANNED_REMOVED", idx }),
    setWeeklyMinutes: (minutes?: number) =>
      dispatch({ type: "WEEKLY_MINUTES_SET", minutes }),
    setEmailReminders: (enabled: boolean, timezone?: string) =>
      dispatch({
        type: "EMAIL_REMINDERS_SET",
        enabled,
        timezone,
        at: new Date().toISOString(),
      }),
    actTask: (record: TaskRecord) => dispatch({ type: "TASK_ACTED", record }),
    publishExperiment: (experiment: Experiment, taskId?: string) => {
      dispatch({ type: "EXPERIMENT_CREATED", experiment, taskId });
      if (!state.demo) {
        trackProductEvent(PRODUCT_EVENTS.publishConfirmed, { mode: "signed-in" });
      }
    },
    recordOutcome: (experimentId: string, outcome: Outcome) => {
      dispatch({ type: "OUTCOME_RECORDED", experimentId, outcome });
      if (!state.demo) {
        trackProductEvent(PRODUCT_EVENTS.outcomeRecorded, {
          mode: "signed-in",
          checkpoint: outcome.checkpoint,
        });
        // Manual early reads are useful, but the retention north star counts
        // only a scheduled 24h/72h learning loop.
        const source = state.workspace.experiments.find((item) => item.id === experimentId);
        const read = source
          ? verdictFor(outcome, {
              platformName: source.platformName,
              angle: source.angle,
              successContract: source.successContract,
            })
          : undefined;
        if (
          outcome.checkpoint !== "manual" &&
          read &&
          read.assessment !== "insufficient" &&
          read.assessment !== "invalidated" &&
          source &&
          !completedScheduledVerdict(source) &&
          completedScheduledVerdict({
            ...source,
            outcomes: [...source.outcomes, { ...outcome, verdict: read }],
          })
        ) {
          trackProductEvent(PRODUCT_EVENTS.learningLoopCompleted, {
            mode: "signed-in",
            checkpoint: outcome.checkpoint,
          });
        }
      }
    },
    stopExperiment: (experimentId: string) =>
      dispatch({ type: "EXPERIMENT_STOPPED", experimentId }),
    generateVariant,
  };
}

function demoDeepLink(): boolean {
  return (
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("demo") === "1"
  );
}

/** Narrow an api.ts ApiError without `any`: gated 401/402s carry a code. */
function isGateError(e: unknown, code: "auth" | "paywall"): boolean {
  return typeof e === "object" && e !== null && (e as { code?: string }).code === code;
}
