import {
  applyWeeklyTaskCommand,
  contextFingerprint,
  type WeeklyTaskCommand,
  type WeeklyTaskContext,
} from "@/lib/weeklyTask";
import {
  applyOutreachCommand,
  outreachAfterReanalysis,
  type OutreachCommand,
} from "@/lib/outreach";
import { applyRoundCommand, type RoundCommand, type RoundContext } from "@/lib/round";
import { PLATFORMS } from "@/lib/platforms";
import {
  answerFact,
  applyFactToProfile,
  confirmFact,
  correctFact,
  type ContextField,
} from "@/lib/facts";
import { orderByRecommendation, scheduleEntryFor, sortSchedule } from "@/lib/plan";
import { verdictFor } from "@/lib/today";
import { migrateWorkspaceHistory, outcomeVerdict } from "@/lib/experimentHistory";
import { draftExecutionKey } from "@/lib/experimentIdentity";
import { auditDraftSafety } from "@/lib/contentSafety";
import { archiveExperiments } from "@/lib/historyGuard";
import { isNewerSchema } from "@/lib/schemaVersion";
import { normalizeAnalysisReceipt } from "@/lib/sourceCoverage";
import { defaultSuccessContract, normalizeSuccessContract } from "@/lib/successContract";
import { rankRecommendations, recommendedPlatformId } from "@/lib/strategyDecision";
import { refreshLearningMemory } from "@/lib/learningEvidence";
import {
  normalizeOpportunityResearch,
  normalizeTrialSnapshot,
  researchContextKey,
  trialSafety,
  trialPublicationIssues,
} from "@/lib/opportunityResearch";
import {
  normalizePlannedExperiments,
  normalizePublishSnapshot,
  comparisonBoundary,
  MAX_PLANNED_EXPERIMENTS,
} from "@/lib/experimentQueue";
import type {
  AuditEntry,
  AnalysisReceipt,
  ClarifyingQuestion,
  Experiment,
  Fact,
  GenerateResult,
  GenerationMeta,
  MarketingStrategy,
  Outcome,
  OpportunityResearch,
  PlannedExperiment,
  PlatformPlaybook,
  PlatformPost,
  PlatformRecommendation,
  ProductMemory,
  ProductProfile,
  RewriteFeedback,
  ScheduleItem,
  SuccessContract,
  TaskRecord,
  WorkspaceState,
} from "@/lib/types";

/**
 * The launch flow as an explicit state machine. Every plan mutation goes
 * through this pure reducer, and `normalize()` re-establishes the invariants
 * after EVERY action, so contradictory states (a result without its strategy,
 * a selection referencing channels that no longer exist, posted marks for
 * removed content, a step with no data behind it) are impossible by
 * construction — not by every call site remembering to clean up.
 */

export type Step = "input" | "profile" | "strategy" | "results";

/** The id of the built-in example (lib/demo.ts). It is never a saved project. */
export const EXAMPLE_PROJECT_ID = "demo";

export interface FlowState {
  step: Step;
  url: string;
  profile: ProductProfile | null;
  facts: Fact[];
  analysisReceipt: AnalysisReceipt | null;
  questions: ClarifyingQuestion[];
  strategy: MarketingStrategy | null;
  selected: string[]; // channels checked for generation (⊆ strategy recs)
  result: GenerateResult | null;
  posted: Record<string, boolean>; // `${platformId}-${postIdx}` → done
  launchDate: string;
  projectId: string; // stable id for autosave upsert
  demo: boolean; // viewing the baked-in example (autosave paused)
  workspace: WorkspaceState; // M15 — experiments, task log, weekly budget
  memory: ProductMemory; // M16 — lean product memory (never the chat transcript)
  /** Set when the open project was saved by a newer build: shown, never saved. */
  newerSchemaVersion?: number;
}

export const emptyWorkspace: WorkspaceState = {
  reminderPreferences: { email: false, updatedAt: "" },
  experiments: [],
  taskLog: [],
  auditLog: [],
};

export const emptyMemory: ProductMemory = {
  bannedClaims: [],
  angles: [],
  rewriteFeedback: [],
  userEditedFields: [],
};

const MEMORY_CAPS = { bannedClaims: 20, angles: 20, rewriteFeedback: 30, edits: 40 };
const AUDIT_CAP = 100;
/** Drafts one channel may hold (variants and queued drafts stop at the same number). */
const MAX_CHANNEL_DRAFTS = 12;

export const initialFlowState: FlowState = {
  step: "input",
  url: "",
  profile: null,
  facts: [],
  analysisReceipt: null,
  questions: [],
  strategy: null,
  selected: [],
  result: null,
  posted: {},
  launchDate: "",
  projectId: "",
  demo: false,
  workspace: emptyWorkspace,
  memory: emptyMemory,
};

/** Payload for one channel's freshly generated content (regenerate/add/retry). */
interface ChannelPayload {
  platformId: string;
  posts: PlatformPost[];
  playbook?: PlatformPlaybook;
  meta?: GenerationMeta;
}

/** A saved project/draft in any historical shape (see lib/storage.ts). */
export interface LoadedProject {
  schemaVersion?: number;
  id?: string;
  url?: string;
  profile?: ProductProfile | null;
  strategy?: MarketingStrategy | null;
  result?: GenerateResult | null;
  posted?: Record<string, boolean>;
  selected?: string[];
  launchDate?: string;
  facts?: Fact[];
  analysisReceipt?: AnalysisReceipt | null;
  workspace?: WorkspaceState;
  memory?: ProductMemory;
  meta?: {
    schemaVersion?: number;
    selected?: string[];
    launchDate?: string;
    facts?: Fact[];
    analysisReceipt?: AnalysisReceipt | null;
    workspace?: WorkspaceState;
    memory?: ProductMemory;
  } | null;
}

export type FlowAction =
  | { type: "RESET" }
  | { type: "URL_SET"; url: string }
  | { type: "STEP_SET"; step: Step }
  | { type: "PROJECT_LOADED"; project: LoadedProject; demo: boolean }
  | {
      type: "ANALYZED";
      profile: ProductProfile;
      facts: Fact[];
      questions: ClarifyingQuestion[];
      receipt?: AnalysisReceipt;
    }
  | { type: "PROFILE_SET"; profile: ProductProfile }
  | { type: "FACT_CONFIRMED"; id: string }
  | { type: "FACT_CORRECTED"; id: string; claim: string }
  | { type: "FACT_DELETED"; id: string }
  | { type: "QUESTION_ANSWERED"; id: ContextField; answer: string }
  | { type: "STRATEGY_BUILT"; strategy: MarketingStrategy }
  | {
      type: "STRATEGY_PATCHED";
      patch: Partial<MarketingStrategy>;
      origin?: "user" | "copilot";
    }
  | {
      type: "RECOMMENDATION_PATCHED";
      platformId: string;
      patch: Partial<PlatformRecommendation>;
      origin?: "user" | "copilot";
    }
  | { type: "SELECTION_SET"; platformId: string }
  | { type: "GENERATED"; result: GenerateResult }
  | { type: "FOCUSED_RESULT_OPENED" }
  | { type: "CHANNEL_CONTENT_REPLACED"; channel: ChannelPayload }
  | { type: "CHANNEL_UPSERTED"; channel: ChannelPayload } // add-channel + retry-failed
  | { type: "CHANNEL_REMOVED"; platformId: string }
  | {
      type: "POST_PATCHED";
      platformId: string;
      idx: number;
      patch: Partial<PlatformPost>;
      origin?: "user" | "copilot";
    }
  | { type: "SCHEDULE_ITEM_PATCHED"; idx: number; patch: Partial<ScheduleItem> }
  | { type: "SCHEDULE_ITEM_REMOVED"; idx: number }
  | { type: "SCHEDULE_ITEM_ADDED"; item: ScheduleItem }
  | { type: "POSTED_TOGGLED"; id: string }
  | { type: "LAUNCH_DATE_SET"; date: string }
  | { type: "PROJECT_ID_SET"; id: string }
  // ---- workspace (M15) ----
  | { type: "WEEKLY_MINUTES_SET"; minutes?: number }
  | { type: "SUCCESS_CONTRACT_SET"; contract: SuccessContract }
  | { type: "EMAIL_REMINDERS_SET"; enabled: boolean; timezone?: string; at: string }
  | { type: "TASK_ACTED"; record: TaskRecord }
  | { type: "EXPERIMENT_CREATED"; experiment: Experiment; taskId?: string }
  | { type: "OUTCOME_RECORDED"; experimentId: string; outcome: Outcome }
  | { type: "EXPERIMENT_STOPPED"; experimentId: string }
  | { type: "EXPERIMENT_PLANNED"; plan: PlannedExperiment }
  | { type: "PLANNED_EXPERIMENT_CANCELLED"; id: string }
  | { type: "PLANNED_DRAFT_PREPARED"; id: string; post: PlatformPost }
  | {
      type: "OPPORTUNITY_RESEARCH_RECEIVED";
      projectId: string;
      research: OpportunityResearch;
    }
  | { type: "OPPORTUNITY_RESEARCH_CLEARED" }
  | { type: "WEEKLY_TASK_COMMAND"; projectId: string; command: WeeklyTaskCommand }
  | { type: "OUTREACH_COMMAND"; projectId: string; command: OutreachCommand }
  | { type: "ROUND_COMMAND"; projectId: string; command: RoundCommand }
  | {
      type: "OPPORTUNITY_QUEUED";
      researchId: string;
      opportunityId: string;
      rulesUserChecked: boolean;
      trialUserChecked: boolean;
      at: string;
    }
  | { type: "VARIANT_ADDED"; platformId: string; post: PlatformPost; note: string }
  // ---- memory + audit (M16) ----
  | { type: "MEMORY_TONE_SET"; tone?: string }
  | { type: "MEMORY_BANNED_ADDED"; claim: string }
  | { type: "MEMORY_BANNED_REMOVED"; idx: number }
  | { type: "MEMORY_REWRITE_FEEDBACK"; feedback: RewriteFeedback }
  | { type: "AUDIT_LOGGED"; entry: AuditEntry };

// New strategies start with exactly one decision. The full 19-channel ranking
// remains available for comparison and later on-demand generation.
export function defaultSelection(recs?: PlatformRecommendation[]): string[] {
  const platformId = recommendedPlatformId(recs);
  return platformId ? [platformId] : [];
}

/** The deepest step the state has data for. */
function deepestStep(s: FlowState): Step {
  if (s.result) return "results";
  if (s.strategy) return "strategy";
  if (s.profile) return "profile";
  return "input";
}

const STEP_ORDER: Step[] = ["input", "profile", "strategy", "results"];

/**
 * Re-establish every invariant. Called on the result of each transition:
 *  1. no profile  ⇒ no facts/questions/strategy (and everything below)
 *  2. no strategy ⇒ no selection, no result (and everything below)
 *  3. selection   ⊆ strategy's channels
 *  4. no result   ⇒ no posted marks
 *  5. posted marks ⇒ only for posts that exist in result content
 *  6. step        ⇒ never deeper than the data supports
 */
export function normalize(s: FlowState): FlowState {
  let next = s;
  if (
    !next.profile &&
    (next.facts.length || next.analysisReceipt || next.questions.length || next.strategy)
  ) {
    next = {
      ...next,
      facts: [],
      analysisReceipt: null,
      questions: [],
      strategy: null,
    };
  }
  if (!next.strategy && (next.selected.length || next.result)) {
    next = { ...next, selected: [], result: null };
  }
  if (next.strategy && next.selected.length) {
    const known = new Set(next.strategy.recommendations.map((r) => r.platformId));
    const kept = next.selected.filter((id) => known.has(id));
    if (kept.length !== next.selected.length) next = { ...next, selected: kept };
  }
  if (next.strategy && !next.result && next.selected.length !== 1) {
    const ranked = rankRecommendations(next.strategy.recommendations);
    const focused =
      ranked.find((rec) => next.selected.includes(rec.platformId)) ?? ranked[0];
    next = { ...next, selected: focused ? [focused.platformId] : [] };
  }
  if (!next.result && Object.keys(next.posted).length) {
    next = { ...next, posted: {} };
  }
  if (
    !next.result &&
    (next.workspace.experiments.length ||
      next.workspace.taskLog.length ||
      next.workspace.plannedExperiments?.length)
  ) {
    // No generated plan ⇒ no active workspace history (fresh analyze / rebuilt
    // strategy start a fresh campaign; per-channel edits never clear this).
    // Published experiments are archived in the project, never destroyed.
    const archivedExperiments = next.demo ? undefined : archiveExperiments(next.workspace);
    next = {
      ...next,
      workspace: {
        ...next.workspace,
        ...(archivedExperiments ? { archivedExperiments } : {}),
        experiments: [],
        taskLog: [],
        plannedExperiments: [],
        opportunityResearch: undefined,
      },
    };
    // What those experiments taught goes with them: no archived result may
    // keep steering the new plan.
    next = { ...next, memory: refreshLearningMemory(next.memory, next.workspace) };
  }
  if (next.result && Object.keys(next.posted).length) {
    const valid = new Set(
      next.result.content.flatMap((c) => c.posts.map((_, i) => `${c.platformId}-${i}`))
    );
    const entries = Object.entries(next.posted).filter(([k]) => valid.has(k));
    if (entries.length !== Object.keys(next.posted).length) {
      next = { ...next, posted: Object.fromEntries(entries) };
    }
  }
  const deepest = deepestStep(next);
  if (STEP_ORDER.indexOf(next.step) > STEP_ORDER.indexOf(deepest)) {
    next = { ...next, step: deepest };
  }
  return next;
}

/** The exact product version a weekly-task command is judged against. */
export function weeklyTaskContext(s: FlowState): WeeklyTaskContext {
  return {
    facts: s.facts,
    contextKey: s.profile
      ? contextFingerprint(
          researchContextKey(
            s.profile,
            s.facts,
            s.workspace.successContract,
            s.url,
            s.memory.bannedClaims
          )
        )
      : "",
    demo: s.demo,
  };
}

/** The product version a round command is judged against. */
export function roundContext(s: FlowState): RoundContext {
  return {
    facts: s.facts,
    profile: s.profile,
    contextKey: weeklyTaskContext(s).contextKey,
  };
}

/** Remember hand-edited plan fields (drives the copilot overwrite confirm). */
function withUserEdits(s: FlowState, fields: string[]): FlowState {
  const merged = Array.from(new Set([...s.memory.userEditedFields, ...fields])).slice(
    -MEMORY_CAPS.edits
  );
  return { ...s, memory: { ...s.memory, userEditedFields: merged } };
}

/**
 * A fresh analysis starts a fresh plan: anything derived from the previous
 * product (strategy/result/selection/marks) is stale by definition and
 * dropped, so steps 3-4 can never show the old product.
 */
function analyzed(s: FlowState, a: Extract<FlowAction, { type: "ANALYZED" }>): FlowState {
  return {
    ...s,
    demo: false,
    profile: a.profile,
    facts: a.facts,
    analysisReceipt: normalizeAnalysisReceipt(a.receipt),
    questions: a.questions,
    strategy: null,
    selected: [],
    result: null,
    posted: {},
    workspace: {
      ...emptyWorkspace,
      weeklyMinutes: s.workspace.weeklyMinutes,
      reminderPreferences: s.workspace.reminderPreferences,
      // A confirmed task is a self-contained snapshot and survives
      // re-analysis; an unconfirmed one answered the old facts.
      ...(s.workspace.weeklyTask?.confirmedAt
        ? { weeklyTask: s.workspace.weeklyTask }
        : {}),
      weeklyTaskHistory: s.workspace.weeklyTaskHistory,
      // Published experiments ride along so normalize() archives them.
      experiments: s.workspace.experiments,
      archivedExperiments: s.workspace.archivedExperiments,
      // People already contacted, invited, paused or marked "don't contact
      // again" stay on record across a re-analysis; unsent drafts are dropped.
      ...(outreachAfterReanalysis(s.workspace.outreach ?? []).length
        ? { outreach: outreachAfterReanalysis(s.workspace.outreach ?? []) }
        : {}),
      // An invitation is the founder's own record of what they said and
      // posted; a new reading of the page does not change it.
      ...(s.workspace.rounds ? { rounds: s.workspace.rounds } : {}),
      ...(a.profile.conversionGoal?.trim()
        ? { successContract: defaultSuccessContract(a.profile.conversionGoal) }
        : {}),
    },
    // Tone + banned claims are durable preferences; angle verdicts,
    // rewrite feedback and edit tracking belong to the old plan.
    memory: {
      ...emptyMemory,
      tone: s.memory.tone,
      bannedClaims: s.memory.bannedClaims,
    },
    step: "profile",
  };
}

/**
 * One read per scheduled checkpoint. A second 24h (or 72h) entry is the
 * founder correcting the first: it takes that entry's place, keeps its position
 * in the history and says what it replaced, so the earlier read is never
 * silently overwritten and never counted twice. Early notes are not scheduled
 * reads and are all kept.
 */
function withOutcome(outcomes: Outcome[], outcome: Outcome): Outcome[] {
  const same = outcomes.findIndex((item) => item.id === outcome.id);
  if (same >= 0) return outcomes.map((item, idx) => (idx === same ? outcome : item));
  const earlier =
    outcome.checkpoint === "manual"
      ? -1
      : outcomes.findLastIndex((item) => item.checkpoint === outcome.checkpoint);
  if (earlier < 0) return [...outcomes, outcome];
  const replaced = outcomes[earlier];
  // A correction fixes what was entered; it is not a new result. It keeps the
  // entry's id (so the mirror row is written over, not left beside it), and
  // the time the check was first recorded and decided (so an old experiment
  // does not re-enter "completed this week"). When it was corrected is the
  // correction's own `replacedAt`.
  const corrected: Outcome = {
    ...outcome,
    id: replaced.id,
    recordedAt: replaced.recordedAt,
    ...(outcome.verdict
      ? {
          verdict: {
            ...outcome.verdict,
            decidedAt: replaced.verdict?.decidedAt ?? replaced.recordedAt,
          },
        }
      : {}),
    correction: {
      replacedAt: outcome.recordedAt,
      previousRecordedAt: replaced.recordedAt,
      ...(replaced.verdict ? { previousCall: replaced.verdict.call } : {}),
      count: (replaced.correction?.count ?? 0) + 1,
    },
  };
  return outcomes.map((item, idx) => (idx === earlier ? corrected : item));
}

/**
 * A regenerated channel gets new drafts, but a draft that was published (or is
 * the reviewed draft of a ready trial) is a record: it stays at its index, so
 * its experiment keeps pointing at the text that was posted. New drafts fill
 * the other places and are appended after them; a hand-made "posted" mark and
 * the hand-edit note belong to the draft they were made on and go with it.
 */
function channelRegenerated(s: FlowState, channel: ChannelPayload): FlowState {
  const current = s.result?.content.find((c) => c.platformId === channel.platformId);
  if (!s.result || !current) return s;
  const kept = new Set<number>();
  for (const experiment of s.workspace.experiments)
    if (experiment.platformId === channel.platformId) kept.add(experiment.postIdx);
  for (const plan of s.workspace.plannedExperiments ?? [])
    if (
      plan.platformId === channel.platformId &&
      plan.postIdx !== undefined &&
      (plan.status === "ready" || plan.status === "published")
    )
      kept.add(plan.postIdx);
  const fresh = [...channel.posts];
  const lastKept = Math.max(-1, ...[...kept].filter((idx) => idx < current.posts.length));
  const posts: PlatformPost[] = [];
  const replaced = new Set<number>();
  for (let idx = 0; idx <= lastKept; idx += 1) {
    const next = kept.has(idx) ? undefined : fresh.shift();
    // A place before a kept draft cannot be removed without moving that draft.
    posts.push(next ?? current.posts[idx]);
    if (next) replaced.add(idx);
  }
  for (const post of fresh.slice(0, Math.max(0, MAX_CHANNEL_DRAFTS - posts.length))) {
    replaced.add(posts.length);
    posts.push(post);
  }
  for (let idx = posts.length; idx < current.posts.length; idx += 1) replaced.add(idx);
  const isReplaced = (key: string, separator: string) => {
    const prefix = channel.platformId + separator;
    return key.startsWith(prefix) && replaced.has(Number(key.slice(prefix.length)));
  };
  return {
    ...s,
    result: {
      ...s.result,
      content: s.result.content.map((c) =>
        c.platformId === channel.platformId
          ? {
              ...c,
              posts,
              playbook: channel.playbook ?? c.playbook,
              meta: channel.meta ?? c.meta,
            }
          : c
      ),
    },
    posted: Object.fromEntries(
      Object.entries(s.posted).filter(([key]) => !isReplaced(key, "-"))
    ),
    memory: {
      ...s.memory,
      userEditedFields: s.memory.userEditedFields.filter(
        (field) => !field.startsWith("post:") || !isReplaced(field.slice(5), "#")
      ),
    },
  };
}

function transition(s: FlowState, a: FlowAction): FlowState {
  switch (a.type) {
    case "RESET":
      return initialFlowState;

    case "URL_SET":
      return { ...s, url: a.url };

    case "STEP_SET":
      // normalize() clamps to the deepest step the data supports.
      return { ...s, step: a.step };

    case "PROJECT_LOADED": {
      const p = a.project;
      let workspace = migrateWorkspaceHistory({
        ...emptyWorkspace,
        ...(p.workspace ?? p.meta?.workspace ?? {}),
      });
      // Example data belongs to the demo only, however it reached storage.
      if (!a.demo && workspace.weeklyTask?.example)
        workspace = { ...workspace, weeklyTask: undefined };
      if (!a.demo && workspace.outreach?.some((c) => c.example))
        workspace = {
          ...workspace,
          outreach: workspace.outreach.filter((c) => !c.example),
        };
      if (!workspace.successContract && p.profile?.conversionGoal?.trim()) {
        workspace = {
          ...workspace,
          successContract: defaultSuccessContract(p.profile.conversionGoal),
        };
      }
      const loadedProfile = p.profile
        ? {
            ...p.profile,
            conversionGoal:
              workspace.successContract?.primaryGoal ?? p.profile.conversionGoal,
          }
        : null;
      const savedFacts = p.facts ?? p.meta?.facts ?? [];
      // Hydration is not a new confirmation. Preserve unchanged goal provenance:
      // research context versions include verification time, so restamping it
      // would invalidate an otherwise unchanged receipt on every refresh.
      // A goal the page only suggested stays as it was saved, too: a reload is
      // not the founder confirming it, and replacing it made every weekly-task
      // proposal stale the moment the project was reopened.
      const goal = workspace.successContract?.primaryGoal;
      const isGoalFact = (fact: Fact) =>
        fact.id === "conversionGoal" || fact.field === "conversionGoal";
      const keptFacts = savedFacts.filter(
        (fact) => !isGoalFact(fact) || fact.claim === goal
      );
      const loadedFacts =
        goal === undefined
          ? savedFacts
          : keptFacts.some(isGoalFact)
            ? keptFacts
            : [...keptFacts, answerFact("conversionGoal", goal)];
      return {
        step: "input", // normalize derives the real step via the clamp below
        url: p.url || "",
        profile: loadedProfile,
        strategy: p.strategy || null,
        result: p.result || null,
        posted: p.posted || {},
        launchDate: p.launchDate || p.meta?.launchDate || "",
        // The example's id names no saved project, whatever carried it here.
        projectId: !a.demo && p.id === EXAMPLE_PROJECT_ID ? "" : p.id || "",
        // Facts: flat field (local draft) or meta (Supabase row); pre-M13
        // saves have neither → empty ledger.
        facts: loadedFacts,
        analysisReceipt: normalizeAnalysisReceipt(
          p.analysisReceipt ?? p.meta?.analysisReceipt
        ),
        questions: [], // questions are an analyze-time artifact, not persisted
        // Three generations of saved data: flat `selected`, `meta`, or neither
        // (pre-M11) → derive a fresh default.
        selected:
          p.selected ?? p.meta?.selected ?? defaultSelection(p.strategy?.recommendations),
        // Workspace: flat field (local draft v4) or meta (Supabase row);
        // pre-M15 saves have neither → empty loop history.
        workspace,
        // Memory: v5 flat field or meta; pre-M16 saves → empty memory.
        memory: refreshLearningMemory(p.memory ?? p.meta?.memory ?? emptyMemory, workspace),
        demo: a.demo,
        ...(!a.demo && isNewerSchema(p.schemaVersion ?? p.meta?.schemaVersion)
          ? { newerSchemaVersion: p.schemaVersion ?? p.meta?.schemaVersion }
          : {}),
        // Open at the deepest step the loaded data supports.
        ...(p.result
          ? { step: "results" as Step }
          : p.strategy
            ? { step: "strategy" as Step }
            : p.profile
              ? { step: "profile" as Step }
              : {}),
      };
    }

    case "ANALYZED": {
      // The example is nobody's project: analysing a real URL from inside it
      // starts from nothing (no "demo" id, launch date, workspace or memory).
      const from = s.demo ? { ...initialFlowState, url: s.url } : s;
      return analyzed(from, a);
    }

    case "PROFILE_SET":
      return { ...s, profile: a.profile };

    case "FACT_CONFIRMED":
      return {
        ...s,
        facts: s.facts.map((f) => (f.id === a.id ? confirmFact(f) : f)),
      };

    case "FACT_CORRECTED": {
      const target = s.facts.find((f) => f.id === a.id);
      if (!target) return s;
      const fixed = correctFact(target, a.claim);
      return {
        ...s,
        facts: s.facts.map((f) => (f.id === a.id ? fixed : f)),
        // Correcting a fact also syncs the profile field it backs, so the
        // ledger and the form never disagree.
        profile: s.profile ? applyFactToProfile(s.profile, fixed) : s.profile,
      };
    }

    case "FACT_DELETED":
      return { ...s, facts: s.facts.filter((f) => f.id !== a.id) };

    case "QUESTION_ANSWERED": {
      const trimmed = a.answer.trim();
      const remaining = s.questions.filter((q) => q.id !== a.id);
      if (!trimmed) return { ...s, questions: remaining }; // skip = honest unknown
      const fact = answerFact(a.id, trimmed);
      const profile = s.profile ? applyFactToProfile(s.profile, fact) : s.profile;
      return {
        ...s,
        questions: remaining,
        facts: [...s.facts.filter((f) => f.id !== a.id), fact],
        profile,
        workspace:
          a.id === "conversionGoal"
            ? { ...s.workspace, successContract: defaultSuccessContract(trimmed) }
            : s.workspace,
      };
    }

    case "STRATEGY_BUILT":
      // A rebuilt strategy invalidates content generated under the old one.
      return {
        ...s,
        strategy: a.strategy,
        selected: defaultSelection(a.strategy.recommendations),
        result: null,
        posted: {},
        step: "strategy",
      };

    case "STRATEGY_PATCHED": {
      if (!s.strategy) return s;
      const next = { ...s, strategy: { ...s.strategy, ...a.patch } };
      if (a.origin === "copilot") return next;
      // Hand edits are remembered so a copilot overwrite needs double confirm.
      const edited: string[] = [];
      if ("positioning" in a.patch) edited.push("positioning");
      if ("antiPositioning" in a.patch) edited.push("antiPositioning");
      return edited.length ? withUserEdits(next, edited) : next;
    }

    case "RECOMMENDATION_PATCHED": {
      if (!s.strategy) return s;
      const next = {
        ...s,
        strategy: {
          ...s.strategy,
          recommendations: s.strategy.recommendations.map((r) =>
            r.platformId === a.platformId ? { ...r, ...a.patch } : r
          ),
        },
      };
      if (a.origin === "copilot") return next;
      const edited: string[] = [];
      if ("angle" in a.patch) edited.push("angle:" + a.platformId);
      if ("bestMove" in a.patch) edited.push("bestMove:" + a.platformId);
      return edited.length ? withUserEdits(next, edited) : next;
    }

    case "SELECTION_SET":
      if (!s.strategy?.recommendations.some((r) => r.platformId === a.platformId)) {
        return s;
      }
      return { ...s, selected: [a.platformId] };

    case "GENERATED":
      return { ...s, result: a.result, step: "results" };

    case "FOCUSED_RESULT_OPENED": {
      // Fictional walkthrough only: project one already-baked channel into the
      // workspace without calling a provider or pretending an absent draft exists.
      if (!s.demo || !s.result || s.selected.length !== 1) return s;
      const platformId = s.selected[0];
      if (!s.result.content.some((channel) => channel.platformId === platformId)) {
        return s;
      }
      return {
        ...s,
        result: {
          ...s.result,
          content: s.result.content.filter((channel) => channel.platformId === platformId),
          schedule: s.result.schedule.filter((item) => item.platformId === platformId),
          failures: (s.result.failures ?? []).filter(
            (failure) => failure.platformId === platformId
          ),
        },
        posted: {},
        workspace: {
          ...s.workspace,
          experiments: [],
          taskLog: [],
        },
        step: "results",
      };
    }

    case "CHANNEL_CONTENT_REPLACED":
      return channelRegenerated(s, a.channel);

    case "CHANNEL_UPSERTED": {
      // Write content for one more channel (or retry a failed one), slotting
      // it into the plan at its ranked position — content order, calendar,
      // selection and the failure list move together.
      const platform = PLATFORMS.find((p) => p.id === a.channel.platformId);
      if (!s.result || !platform) return s;
      const block = {
        platformId: platform.id,
        platformName: platform.name,
        posts: a.channel.posts,
        playbook: a.channel.playbook,
        meta: a.channel.meta,
      };
      return {
        ...s,
        result: {
          ...s.result,
          content: orderByRecommendation(
            [...s.result.content.filter((c) => c.platformId !== platform.id), block],
            s.strategy?.recommendations
          ),
          schedule: sortSchedule([
            ...s.result.schedule.filter((x) => x.platformId !== platform.id),
            scheduleEntryFor(platform),
          ]),
          failures: (s.result.failures ?? []).filter((f) => f.platformId !== platform.id),
        },
        selected: s.selected.includes(platform.id)
          ? s.selected
          : [...s.selected, platform.id],
      };
    }

    case "CHANNEL_REMOVED":
      // Content, calendar steps, posted marks and the generation set go
      // together so counts and re-generates never drift.
      return {
        ...s,
        result: s.result
          ? {
              ...s.result,
              content: s.result.content.filter((c) => c.platformId !== a.platformId),
              schedule: s.result.schedule.filter((x) => x.platformId !== a.platformId),
            }
          : s.result,
        selected: s.selected.filter((x) => x !== a.platformId),
        // posted marks for the removed channel are pruned by normalize()
      };

    case "POST_PATCHED":
      if (s.result && a.origin !== "copilot") {
        s = withUserEdits(s, ["post:" + a.platformId + "#" + a.idx]);
      }
      return s.result
        ? {
            ...s,
            result: {
              ...s.result,
              content: s.result.content.map((c) =>
                c.platformId === a.platformId
                  ? {
                      ...c,
                      posts: c.posts.map((p, i) =>
                        i === a.idx ? { ...p, ...a.patch } : p
                      ),
                    }
                  : c
              ),
            },
          }
        : s;

    case "SCHEDULE_ITEM_PATCHED":
      // Re-sort by day inside the transition, so the render and the next
      // index-based edit always see the same order.
      return s.result
        ? {
            ...s,
            result: {
              ...s.result,
              schedule: sortSchedule(
                s.result.schedule.map((x, i) => (i === a.idx ? { ...x, ...a.patch } : x))
              ),
            },
          }
        : s;

    case "SCHEDULE_ITEM_REMOVED":
      return s.result
        ? {
            ...s,
            result: {
              ...s.result,
              schedule: s.result.schedule.filter((_, i) => i !== a.idx),
            },
          }
        : s;

    case "SCHEDULE_ITEM_ADDED":
      return s.result
        ? {
            ...s,
            result: { ...s.result, schedule: sortSchedule([...s.result.schedule, a.item]) },
          }
        : s;

    case "POSTED_TOGGLED":
      return { ...s, posted: { ...s.posted, [a.id]: !s.posted[a.id] } };

    case "LAUNCH_DATE_SET":
      return { ...s, launchDate: a.date };

    case "PROJECT_ID_SET":
      return { ...s, projectId: a.id };

    // ---- memory + audit (M16) ----

    case "MEMORY_TONE_SET":
      return { ...s, memory: { ...s.memory, tone: a.tone?.trim() || undefined } };

    case "MEMORY_BANNED_ADDED": {
      const claim = a.claim.trim().slice(0, 200);
      if (!claim || s.memory.bannedClaims.includes(claim)) return s;
      return {
        ...s,
        memory: {
          ...s.memory,
          bannedClaims: [...s.memory.bannedClaims, claim].slice(-MEMORY_CAPS.bannedClaims),
        },
      };
    }

    case "MEMORY_BANNED_REMOVED":
      return {
        ...s,
        memory: {
          ...s.memory,
          bannedClaims: s.memory.bannedClaims.filter((_, i) => i !== a.idx),
        },
      };

    case "MEMORY_REWRITE_FEEDBACK":
      return {
        ...s,
        memory: {
          ...s.memory,
          rewriteFeedback: [...s.memory.rewriteFeedback, a.feedback].slice(
            -MEMORY_CAPS.rewriteFeedback
          ),
        },
      };

    case "AUDIT_LOGGED":
      return {
        ...s,
        workspace: {
          ...s.workspace,
          auditLog: [...(s.workspace.auditLog ?? []), a.entry].slice(-AUDIT_CAP),
        },
      };

    // ---- workspace (M15) ----

    case "WEEKLY_MINUTES_SET":
      return { ...s, workspace: { ...s.workspace, weeklyMinutes: a.minutes } };

    case "SUCCESS_CONTRACT_SET": {
      const contract = normalizeSuccessContract(a.contract);
      if (!contract) return s;
      return {
        ...s,
        profile: s.profile
          ? { ...s.profile, conversionGoal: contract.primaryGoal }
          : s.profile,
        facts: [
          ...s.facts.filter(
            (fact) => fact.id !== "conversionGoal" && fact.field !== "conversionGoal"
          ),
          answerFact("conversionGoal", contract.primaryGoal),
        ],
        workspace: { ...s.workspace, successContract: contract },
      };
    }

    case "EMAIL_REMINDERS_SET":
      return {
        ...s,
        workspace: {
          ...s.workspace,
          reminderPreferences: {
            email: a.enabled,
            timezone: a.timezone,
            updatedAt: a.at,
          },
        },
      };

    case "TASK_ACTED":
      // One record per card id — acting twice replaces (idempotent).
      return {
        ...s,
        workspace: {
          ...s.workspace,
          taskLog: [...s.workspace.taskLog.filter((t) => t.id !== a.record.id), a.record],
        },
      };

    case "EXPERIMENT_CREATED": {
      if (s.workspace.experiments.some((experiment) => experiment.id === a.experiment.id))
        return s;
      const plan = s.workspace.plannedExperiments?.find(
        (item) =>
          (!a.experiment.plannedExperimentId ||
            item.id === a.experiment.plannedExperimentId) &&
          item.status === "ready" &&
          item.platformId === a.experiment.platformId &&
          item.postIdx === a.experiment.postIdx
      );
      if (a.experiment.plannedExperimentId && !plan) return s;
      if (
        s.workspace.experiments.some(
          (item) =>
            item.platformId === a.experiment.platformId &&
            item.postIdx === a.experiment.postIdx
        )
      )
        return s;
      // Publishing by hand: the experiment starts the loop, the draft is
      // marked posted, and the Today card (if any) is logged done — one
      // transition so they can never drift apart.
      const baseExperiment = plan
        ? {
            ...a.experiment,
            plannedExperimentId: plan.id,
            successContract: plan.successContract,
            opportunity: plan.opportunity,
          }
        : a.experiment.successContract
          ? a.experiment
          : { ...a.experiment, successContract: s.workspace.successContract };
      const draft = s.result?.content.find(
        (item) => item.platformId === a.experiment.platformId
      )?.posts[a.experiment.postIdx];
      if (!draft) return s;
      // The Truth Gate belongs to the transition, not only to the buttons that
      // lead here: a draft that fails it is never recorded as published.
      if (
        !s.profile ||
        !auditDraftSafety(draft, s.facts, s.profile, a.experiment.platformId).ready
      )
        return s;
      if (
        plan?.opportunity &&
        (trialPublicationIssues(plan.opportunity, draft, s.memory.bannedClaims).length ||
          (plan.opportunity.contextKey
            ? plan.opportunity.contextKey !==
              researchContextKey(
                s.profile,
                s.facts,
                s.workspace.successContract,
                s.url,
                s.memory.bannedClaims
              )
            : plan.opportunity.mode === "product-led"))
      )
        return s;
      let snapshot = normalizePublishSnapshot({
        audience: plan?.opportunity?.audience ?? s.profile?.audience ?? "",
        publisherVoice: s.profile?.publisherVoice ?? "brand",
        facts: s.facts,
        draft,
        variable: plan?.variable ?? a.experiment.snapshot?.variable ?? "exploratory",
        heldConstant: "Intended variable only; no controlled comparison claimed",
        successContract: baseExperiment.successContract,
      })!;
      if (plan)
        snapshot = {
          ...snapshot,
          ...comparisonBoundary(
            s.workspace.experiments.find((item) => item.id === plan.sourceExperimentId),
            snapshot,
            baseExperiment.community,
            baseExperiment.angle
          ),
        };
      const experiment: Experiment = { ...baseExperiment, snapshot };
      const taskLog = a.taskId
        ? [
            ...s.workspace.taskLog.filter((t) => t.id !== a.taskId),
            {
              id: a.taskId,
              kind: "post" as const,
              title: `Post to ${experiment.platformName}`,
              status: "done" as const,
              estMinutes: 0,
              at: experiment.publishedAt,
            },
          ]
        : s.workspace.taskLog;
      return {
        ...s,
        posted: {
          ...s.posted,
          [draftExecutionKey(experiment.platformId, experiment.postIdx)]: true,
        },
        workspace: {
          ...s.workspace,
          experiments: [...s.workspace.experiments, experiment],
          plannedExperiments: (s.workspace.plannedExperiments ?? []).map((item) =>
            item.id === plan?.id
              ? { ...item, status: "published", executionId: experiment.id }
              : item
          ),
          taskLog,
        },
      };
    }

    case "OUTCOME_RECORDED": {
      // Verdict is computed HERE, deterministically — recording results and
      // getting the read are one atomic step (a completed learning loop).
      const target = s.workspace.experiments.find((e) => e.id === a.experimentId);
      if (!target) return s;
      const verdict = verdictFor(a.outcome, {
        platformName: target.platformName,
        angle: target.angle,
        goal: s.profile?.conversionGoal,
        successContract: target.successContract,
      });
      const outcomes = withOutcome(target.outcomes, { ...a.outcome, verdict });
      const workspace: WorkspaceState = {
        ...s.workspace,
        experiments: s.workspace.experiments.map((e) =>
          e.id !== a.experimentId
            ? e
            : {
                ...e,
                outcomes,
                // The summary is the latest read in order, which a correction
                // of an earlier checkpoint does not become.
                verdict: outcomeVerdict({ ...e, outcomes })?.verdict ?? verdict,
                status:
                  e.status === "stopped" || a.outcome.invalidatedReason
                    ? "stopped"
                    : "analyzed",
              }
        ),
      };
      return {
        ...s,
        memory: refreshLearningMemory(s.memory, workspace),
        workspace,
      };
    }

    case "OPPORTUNITY_RESEARCH_RECEIVED": {
      const research = normalizeOpportunityResearch(a.research);
      if (
        !research ||
        !s.profile ||
        !s.result ||
        a.projectId !== s.projectId ||
        research.contextKey !==
          researchContextKey(
            s.profile,
            s.facts,
            s.workspace.successContract,
            s.url,
            s.memory.bannedClaims
          )
      )
        return s;
      return { ...s, workspace: { ...s.workspace, opportunityResearch: research } };
    }
    case "OPPORTUNITY_RESEARCH_CLEARED":
      return { ...s, workspace: { ...s.workspace, opportunityResearch: undefined } };
    case "WEEKLY_TASK_COMMAND": {
      if (a.projectId !== s.projectId) return s;
      const applied = applyWeeklyTaskCommand(s.workspace, a.command, weeklyTaskContext(s));
      return applied.ok ? { ...s, workspace: { ...s.workspace, ...applied.next } } : s;
    }
    case "OUTREACH_COMMAND": {
      if (a.projectId !== s.projectId) return s;
      const applied = applyOutreachCommand(s.workspace, a.command, {
        facts: s.facts,
        profile: s.profile,
      });
      return applied.ok ? { ...s, workspace: { ...s.workspace, ...applied.next } } : s;
    }
    case "ROUND_COMMAND": {
      if (a.projectId !== s.projectId) return s;
      const applied = applyRoundCommand(s.workspace, a.command, roundContext(s));
      return applied.ok ? { ...s, workspace: { ...s.workspace, ...applied.next } } : s;
    }
    case "OPPORTUNITY_QUEUED": {
      const research = s.workspace.opportunityResearch;
      const opportunity = research?.opportunities.find((o) => o.id === a.opportunityId);
      const source = research?.sources.find((item) => item.id === opportunity?.sourceId);
      const productLed = research?.input.mode === "product-led";
      const queue = s.workspace.plannedExperiments ?? [];
      if (
        !s.profile ||
        !s.result ||
        !s.workspace.successContract ||
        !research ||
        !opportunity ||
        (!productLed && !source) ||
        (productLed && research.contextKey.length > 50_000) ||
        research.id !== a.researchId ||
        !a.rulesUserChecked ||
        !a.trialUserChecked ||
        research.contextKey !==
          researchContextKey(
            s.profile,
            s.facts,
            s.workspace.successContract,
            s.url,
            s.memory.bannedClaims
          ) ||
        trialSafety(research, opportunity.id, s.facts, s.profile, s.memory.bannedClaims)
          .length ||
        queue.length >= MAX_PLANNED_EXPERIMENTS ||
        queue.some((p) => p.id === opportunity.id)
      )
        return s;
      const platform = PLATFORMS.find((p) => p.id === research.input.platformId);
      if (!platform) return s;
      const channel = s.result.content.find((c) => c.platformId === platform.id);
      const postIdx = channel?.posts.length ?? 0;
      if (postIdx >= MAX_CHANNEL_DRAFTS) return s;
      const opportunitySnapshot = normalizeTrialSnapshot({
        researchId: research.id,
        contextKey: research.contextKey,
        ...(research.input.mode ? { mode: research.input.mode } : {}),
        factIds: opportunity.factIds,
        ...(productLed ? {} : { source }),
        audience: research.input.audience,
        task: research.input.task,
        entryUrl: research.input.entryUrl,
        steps: research.input.steps,
        feedbackQuestion: research.input.feedbackQuestion,
        rulesUserCheckedAt: a.at,
      });
      if (!opportunitySnapshot) return s;
      const plan: PlannedExperiment = {
        id: opportunity.id,
        templateId: "product-trial",
        sourceExperimentId: "",
        platformId: platform.id,
        platformName: platform.name,
        venue: research.input.venue,
        angle: research.input.task,
        variable: "exploratory",
        heldConstant: productLed
          ? "Exploratory product-fact trial. No external demand evidence; venue permission and causality remain unverified."
          : "Exploratory product trial. Source excerpt is not proof of demand, current venue rules or causality.",
        successContract: s.workspace.successContract,
        status: "ready",
        postIdx,
        createdAt: a.at,
        opportunity: opportunitySnapshot,
      };
      return {
        ...s,
        result: {
          ...s.result,
          content: channel
            ? s.result.content.map((c) =>
                c.platformId === platform.id
                  ? { ...c, posts: [...c.posts, opportunity.draft] }
                  : c
              )
            : [
                ...s.result.content,
                {
                  platformId: platform.id,
                  platformName: platform.name,
                  posts: [opportunity.draft],
                },
              ],
        },
        workspace: { ...s.workspace, plannedExperiments: [...queue, plan] },
      };
    }
    case "EXPERIMENT_PLANNED": {
      const plan = normalizePlannedExperiments([a.plan])[0];
      const queue = s.workspace.plannedExperiments ?? [];
      if (
        !plan ||
        plan.status !== "planned" ||
        !s.workspace.experiments.some(
          (item) =>
            item.id === plan.sourceExperimentId &&
            (!plan.sourceOutcomeId ||
              item.outcomes.some((outcome) => outcome.id === plan.sourceOutcomeId))
        ) ||
        queue.length >= MAX_PLANNED_EXPERIMENTS ||
        queue.some(
          (item) =>
            item.id === plan.id ||
            (item.status !== "published" &&
              item.status !== "cancelled" &&
              item.sourceExperimentId === plan.sourceExperimentId &&
              item.templateId === plan.templateId &&
              item.platformId === plan.platformId &&
              item.venue === plan.venue)
        )
      )
        return s;
      return { ...s, workspace: { ...s.workspace, plannedExperiments: [...queue, plan] } };
    }
    case "PLANNED_EXPERIMENT_CANCELLED":
      return {
        ...s,
        workspace: {
          ...s.workspace,
          plannedExperiments: s.workspace.plannedExperiments?.map((item) =>
            item.id === a.id && item.status !== "published"
              ? { ...item, status: "cancelled" }
              : item
          ),
        },
      };
    case "PLANNED_DRAFT_PREPARED": {
      const plan = s.workspace.plannedExperiments?.find(
        (item) => item.id === a.id && item.status === "planned"
      );
      if (!plan || !s.result) return s;
      const content = s.result.content.find((item) => item.platformId === plan.platformId);
      const postIdx = content?.posts.length ?? 0;
      if (postIdx >= MAX_CHANNEL_DRAFTS) return s;
      const nextContent = content
        ? s.result.content.map((item) =>
            item.platformId === plan.platformId
              ? { ...item, posts: [...item.posts, a.post] }
              : item
          )
        : [
            ...s.result.content,
            {
              platformId: plan.platformId,
              platformName: plan.platformName,
              posts: [a.post],
            },
          ];
      return {
        ...s,
        result: { ...s.result, content: nextContent },
        workspace: {
          ...s.workspace,
          plannedExperiments: s.workspace.plannedExperiments?.map((item) =>
            item.id === plan.id ? { ...item, status: "ready", postIdx } : item
          ),
        },
      };
    }

    case "EXPERIMENT_STOPPED":
      return {
        ...s,
        workspace: {
          ...s.workspace,
          experiments: s.workspace.experiments.map((e) =>
            e.id === a.experimentId ? { ...e, status: "stopped" as const } : e
          ),
        },
      };

    case "VARIANT_ADDED":
      // Append the follow-up variant as a new draft on that channel, and log
      // it so the timeline shows the loop continuing.
      if (!s.result) return s;
      return {
        ...s,
        result: {
          ...s.result,
          content: s.result.content.map((c) =>
            c.platformId === a.platformId ? { ...c, posts: [...c.posts, a.post] } : c
          ),
        },
        workspace: {
          ...s.workspace,
          taskLog: [
            ...s.workspace.taskLog,
            {
              id: `variant:${a.platformId}:${Date.now()}`,
              kind: "custom",
              title: a.note,
              status: "done",
              estMinutes: 0,
              at: new Date().toISOString(),
            },
          ],
        },
      };
  }
}

export function flowReducer(state: FlowState, action: FlowAction): FlowState {
  return normalize(transition(state, action));
}
