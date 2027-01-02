export type Provider = "claude" | "openai" | "deepseek";

/** Actual provider/model used for one call. `fallbackFrom` is present only
 * when the user's primary provider failed and a clear-policy alternative
 * completed the request. */
export interface ProviderRunMeta {
  provider: Provider;
  model: string;
  fallbackFrom?: Provider;
}

export type EvidenceSourceKind =
  "primary" | "pricing" | "docs" | "changelog" | "github" | "other";

/** A page the operator explicitly submits as product evidence. PostBeacon
 * never discovers or crawls adjacent pages implicitly. */
export interface EvidenceSourceInput {
  kind: Exclude<EvidenceSourceKind, "primary">;
  url: string;
}

export interface EvidenceSourceReceipt {
  kind: EvidenceSourceKind;
  requestedUrl: string;
  canonicalUrl?: string;
  title?: string;
  status: "fetched" | "failed";
  method?: "static" | "rendered";
  textTruncated?: boolean;
  /** Bounded public failure label. Never includes submitted content or an
   * upstream error body. */
  failure?: "invalid-url" | "duplicate" | "fetch-failed";
}

/** Server-authored proof of what Analyze actually inspected. It deliberately
 * contains no page body, prompt, identity or raw error. */
export interface AnalysisReceipt {
  completedAt: string;
  sources: EvidenceSourceReceipt[];
  checks: {
    urlsValidated: number;
    pagesFetched: number;
    factsExtracted: number;
    claimsVerified: number;
    claimsInferred: number;
    claimsUnknown: number;
    claimsDemoted: number;
  };
  foundAreas: string[];
  notFoundAreas: string[];
  provider: GenerationMeta;
  limitation: string;
}

/** Server-authored capability contract for the signed-out preview. The browser
 * must not reconstruct provider routing or privacy warnings from public env. */
export interface GuestPreviewProviderCapability {
  enabled: boolean;
  primaryProvider: Provider | null;
  eligibleFallbackProviders: Provider[];
  deepseek: {
    eligible: boolean;
    guestDataOptIn: boolean;
    mayReceivePreviewData: boolean;
    priorWarningRequired: boolean;
    region: string;
    policyUrl: string;
    notice: string;
  };
}

/** Minimal, non-persistent response for the signed-out URL preview. It is
 * deliberately not a partial saved project: no fact ledger, strategy corpus,
 * playbook, schedule, or provider prompt leaves the server. */
export interface GuestPreviewResult {
  source: {
    url: string;
    hostname: string;
  };
  product: {
    name: string;
    tagline: string;
    valueProp: string;
    audience: string;
    confidence?: Confidence;
    /** True when the server's high-risk outcome rule applies to this product.
     * One boolean, so the browser can apply the same rule to an edit. */
    regulated?: true;
  };
  channel: {
    platformId: string;
    platformName: string;
    score: number;
    rationale: string;
    angle: string;
    venue?: string;
    provenance?: "grounded" | "inferred";
  };
  draft: {
    hook: string;
    body: string;
    imageSuggestion: string;
    bestTime: string;
    caveats: string;
    truthCheck: "passed";
  };
  provenance: {
    analysis: ProviderRunMeta;
    scoring: ProviderRunMeta[];
    content: ProviderRunMeta;
  };
}

/** How grounded a model's conclusion is vs. inferred from a thin page. */
export type Confidence = "high" | "medium" | "low";

// ---- Fact Ledger (M13): every claim carries provenance ----

/**
 * observed       — evidence quote verified against the scraped page BY CODE.
 * user-confirmed — set only by an explicit user action, never by the model.
 * inferred       — model conclusion without verifying evidence.
 * unknown        — the source doesn't say; must not be filled by guessing.
 */
export type FactStatus = "observed" | "user-confirmed" | "inferred" | "unknown";
export type FactSourceType = "page" | "user" | "model" | "search";

export interface Fact {
  id: string;
  field?: string; // profile field this fact backs (name/audience/stage/…)
  claim: string; // "" when unknown
  evidence?: string; // verbatim page quote — required for observed
  sourceUrl?: string;
  sourceType: FactSourceType;
  status: FactStatus;
  confidence: number; // 0..1
  lastVerifiedAt: string; // ISO — evidence verified / user confirmed
}

/** One of the ≤3 high-value questions asked when key context is missing. */
export interface ClarifyingQuestion {
  id: "stage" | "conversionGoal" | "assets";
  question: string;
  why: string; // what the answer unlocks in the plan
  options?: string[]; // quick-pick chips; free text always allowed
}

// ---- Output provenance (M13): who produced this, with which prompt, when ----

export interface GenerationMeta {
  provider: Provider;
  model: string;
  fallbackFrom?: Provider;
  promptVersion: string;
  generatedAt: string; // ISO
}

export interface GenerationFailure {
  platformId: string;
  platformName: string;
  error: string; // user-safe message
}

export interface ProductProfile {
  name: string;
  tagline: string;
  valueProp: string;
  audience: string;
  differentiators: string[];
  features: string[];
  tone: string;
  category: string;
  // --- business diagnosis (M7) — formed by /api/analyze, not just scraped ---
  whatItIs?: string; // plain language: what it actually does for a person
  whyCare?: string; // the real pain / reason someone would care
  useCase?: string; // a concrete moment where someone reaches for it
  confidence?: Confidence; // how much of this is grounded vs. inferred
  confidenceNote?: string; // what had to be inferred (shown when not "high")
  // --- launch context (M13) — usually unknown from the page; filled by the
  // --- clarifying questions, never by model guesses.
  stage?: string; // where the product is right now (pre-launch / launched / growing)
  conversionGoal?: string; // the single conversion that matters most right now
  assets?: string; // existing audience / assets / constraints
  /** Who the generated copy is allowed to speak as. Brand is the safe default:
   * it cannot invent a founder biography in order to sound human. */
  publisherVoice?: "brand" | "founder";
}

export interface PlatformPost {
  hook: string; // headline / first line — the thing that decides life or death
  hookVariants?: string[]; // alternative hooks to A/B test (same body works for each)
  body: string;
  imageSuggestion: string;
  bestTime: string;
  caveats: string; // platform-specific do-nots
}

/** Operational guidance for ONE platform — how a founder actually runs it. */
export interface PlatformPlaybook {
  whyThisPlatform: string; // why it fits THIS product (1-2 sentences)
  howToPost: string; // mechanics: where exactly, format, what to lead with
  whatToAvoid: string; // the move that gets you flagged / ignored here
  firstReplies: string[]; // 2-3 replies the founder can drop to seed discussion
  postingWindow: string; // the specific best window to post
}

export interface PlatformContent {
  platformId: string;
  platformName: string;
  posts: PlatformPost[];
  playbook?: PlatformPlaybook; // M7 — per-platform operating guidance
  meta?: GenerationMeta; // M13 — provider/model/promptVersion/time of this output
}

export interface ScheduleItem {
  day: number; // day offset from launch (day 1 = launch day)
  date?: string;
  platformId: string;
  platformName: string;
  action: string;
}

export interface GenerateResult {
  content: PlatformContent[];
  schedule: ScheduleItem[];
  failures?: GenerationFailure[]; // M13 — channels that failed (individually retryable)
}

export type Priority = "high" | "medium" | "low";

// ---- Explainable scoring (M13): the model rates dimensions with reasons; the
// ---- total and priority are computed deterministically in code (lib/scoring.ts).

export interface ScoreDimension {
  score: number; // 0..10
  reason: string; // grounded one-liner
  evidence?: string; // supporting quote/fact text
  factIds?: string[]; // ledger facts this rating leans on
}

export type ScoreDimensionKey =
  | "audienceFit" // is this product's audience actually here
  | "intentFit" // are they here with intent this product can catch
  | "nativeContentFit" // does the product make content natives upvote
  | "founderAccess" // can THIS founder credibly show up here
  | "effort" // code-derived from the catalog (cost, inverted in the total)
  | "risk" // 10 = most likely to get flagged/buried (inverted in the total)
  | "evidenceQuality"; // code-derived from fact grounding

export type ScoreBreakdown = Record<ScoreDimensionKey, ScoreDimension>;

export interface PlatformRecommendation {
  platformId: string;
  platformName: string;
  score: number; // 0-100 — computed by code from the breakdown (never by the model)
  priority: Priority; // derived from score thresholds in code
  effort?: "low" | "medium" | "high"; // attached from the platform catalog
  confidence?: Confidence; // the model's confidence in this fit call
  rationale: string; // why this platform, for this product
  angle: string; // the specific marketing angle to use here
  bestMove?: string; // the single highest-leverage action on this channel
  breakdown?: ScoreBreakdown; // M13 — per-dimension scores + reasons (absent on legacy saves)
  venue?: string; // M13 — the exact community/venue the bestMove targets
  sources?: string[]; // M13 — grounding URLs (only ever from validated discoveries)
  provenance?: "grounded" | "inferred"; // M13 — "grounded" only with real sources
  fallback?: boolean; // M13 — deterministic placeholder (model never assessed it)
}

// ---- The CMO plan (M7): the strategic narrative around the channel ranking ----

export interface AudienceSegment {
  tier: "primary" | "secondary" | "early-adopter";
  label: string; // e.g. "Solo SaaS founders shipping their first paid product"
  description: string; // who they are and what they actually want
  whereTheyHang: string; // the channels / communities they already live in
}

export interface GtmPhase {
  window: string; // e.g. "Cold start", "Days 1–14", "Days 15–30"
  focus: string; // the single goal of this phase
  actions: string[]; // concrete moves, in order
}

export interface FounderTask {
  when: string; // "Daily", "Day 1", "Week 1"
  task: string; // the concrete action
}

export interface RiskItem {
  area: string; // a platform or a theme, e.g. "Reddit", "Sounding like an ad"
  risk: string; // what can go wrong
  mitigation: string; // how to avoid it
}

export interface IterationMetric {
  signal: string; // what to watch after posting
  read: string; // what a strong / weak reading means
  ifWeak: string; // the adjustment to make if it's weak
}

export interface MarketingStrategy {
  executiveSummary?: string; // M7 — the 3-4 sentence read a CMO would open with
  positioning: string; // the core narrative to lead with everywhere
  antiPositioning?: string; // M7 — how NOT to position / what to never say
  overallStrategy: string; // the CMO's plan in a few sentences
  coldStart?: string; // M7 — the very first traction path (0 → first users)
  phases?: GtmPhase[]; // M7 — the sequenced 14 / 30-day plan
  audienceSegments?: AudienceSegment[]; // M7 — primary / secondary / early adopter
  founderChecklist?: FounderTask[]; // M7 — what the founder does, by cadence
  risks?: RiskItem[]; // M7 — where launches go sideways + mitigations
  iterationLoop?: IterationMetric[]; // M7 — what to measure and how to adjust
  recommendations: PlatformRecommendation[]; // ALL platforms, scored & ranked
  // Phase-2: communities/subreddits/competitor mentions discovered live on the web
  discoveries?: DiscoveredChannel[];
  meta?: GenerationMeta; // M13 — provider/model/promptVersion/time of this plan
}

export interface DiscoveredChannel {
  name: string;
  url: string;
  why: string;
  source: string; // how it was found (e.g. "Tavily" when grounded, "AI" otherwise)
  validated?: boolean; // true if the URL was confirmed reachable / came from live search
  searchBacked?: boolean;
  reachable?: boolean;
  sourceId?: string;
  contentRead?: boolean;
  rulesReviewed?: boolean;
}

// ---- Launch Copilot (M10): a CMO assistant scoped to the CURRENT plan ----

export type CopilotAction =
  | "explain-plan" // walk me through the plan's logic
  | "next-steps" // what do I do next, concretely
  | "improve-posts" // find + rewrite the posts that smell like AI
  | "rewrite" // rewrite the posts for one platform (targetPlatformId)
  | "first-replies" // replies to seed one platform's thread (targetPlatformId)
  | "review-feedback" // read pasted comments/results against the plan
  | "ask"; // free-form question about this launch

export interface CopilotMessage {
  role: "user" | "assistant";
  content: string;
}

export interface CopilotRequest {
  provider?: Provider;
  profile: ProductProfile;
  strategy: MarketingStrategy;
  result?: GenerateResult | null;
  facts?: Fact[]; // M13 — the copilot answers with the same provenance discipline
  workspace?: WorkspaceState; // M16 — experiments + outcomes for evidence refs
  memory?: ProductMemory; // M16 — lean product memory in the context
  launchDate?: string;
  action: CopilotAction;
  question?: string; // free question / rewrite direction / pasted feedback
  targetPlatformId?: string; // required for "rewrite" and "first-replies"
  targetPostIdx?: number;
  history?: CopilotMessage[]; // last few turns, session-scoped (not persisted)
}

// ---- Launch workspace (M15): the continuing loop after the plan ----
// PostBeacon NEVER auto-posts. Experiments record what the founder published
// by hand; outcomes are typed or pasted in; verdicts are computed in code.

export type ExperimentStatus = "live" | "analyzed" | "stopped";
export type OutcomeCheckpoint = "24h" | "72h" | "manual";
export type VerdictCall = "supported" | "promising" | "weak" | "no-signal";
export type OutcomeMetric =
  | "impressions"
  | "replies"
  | "clicks"
  | "signups"
  | "revenue"
  | "stars"
  | "issues"
  | "repoVisits"
  | "upvotes"
  | "comments"
  | "qualifiedReplies"
  | "visits"
  | "custom";
export type SuccessWindow = "24h" | "72h";

/** The founder's explicit definition of a meaningful experiment result.
 * It is copied onto an Experiment at publish time so changing the workspace
 * goal later never rewrites the decision contract of historical tests. */
export interface SuccessContract {
  primaryGoal: string;
  primarySignal: OutcomeMetric;
  baseline?: number;
  minimumResult: number;
  evaluationWindow: SuccessWindow;
  customSignalLabel?: string;
}

/** One check-in's results. Absent numbers mean "not measured", never 0. */
export interface Outcome {
  id: string;
  checkpoint: OutcomeCheckpoint;
  recordedAt: string; // ISO
  impressions?: number;
  replies?: number;
  clicks?: number;
  signups?: number;
  revenue?: number;
  stars?: number;
  issues?: number;
  repoVisits?: number;
  upvotes?: number;
  comments?: number;
  qualifiedReplies?: number;
  visits?: number;
  custom?: number;
  unavailableMetrics?: OutcomeMetric[];
  invalidatedReason?:
    "post-removed" | "tracking-broken" | "wrong-audience" | "external-event" | "other";
  qualitativeFeedback?: string; // typed or pasted — comments, DMs, notes
  verdict?: ExperimentVerdict; // the contemporaneous read for THIS checkpoint
  /** Present when this entry replaced an earlier one for the same scheduled
   * checkpoint: the founder's correction, recorded rather than silent. */
  correction?: OutcomeCorrection;
}

export interface OutcomeCorrection {
  replacedAt: string; // ISO — when the correction was entered
  previousRecordedAt: string; // ISO — when the first entry was made
  previousCall?: VerdictCall; // the read the replaced entry had produced
  count: number; // how many times this checkpoint was corrected
}

/** The code-computed read on an experiment (rule-based, explainable). */
export interface ExperimentVerdict {
  call: VerdictCall;
  reason: string; // the rule that fired, in plain language
  advice: string; // continue/stop + which angle/channel
  decidedAt: string; // ISO — a completed learning loop counts from here
  assessment?:
    | "target-reached"
    | "improved"
    | "early"
    | "target-missed"
    | "insufficient"
    | "invalidated";
}

/** One hand-published post being tracked. Created by the Publish dialog. */
export interface Experiment {
  id: string;
  platformId: string;
  platformName: string;
  community: string; // e.g. "r/selfhosted"
  angle: string;
  variant: string; // the hook actually used
  hypothesis: string;
  trackedUrl?: string;
  publishedAt: string; // ISO
  status: ExperimentStatus;
  postIdx: number; // which draft was published
  outcomes: Outcome[];
  successContract?: SuccessContract; // immutable snapshot for this experiment
  plannedExperimentId?: string;
  snapshot?: PublishSnapshot;
  opportunity?: TrialOpportunitySnapshot; // immutable source/trial provenance on execution
  /** Latest/final summary for compatibility. Historical projects may have
   * only this value; consumers must not pretend it belonged to every Outcome. */
  verdict?: ExperimentVerdict;
}

/** A Today card the user acted on (done/skipped). Cards themselves are
 *  derived fresh each render; only actions taken are stored. */
export interface TaskRecord {
  id: string; // the derived card's stable id
  kind: "post" | "record" | "custom";
  title: string;
  status: "done" | "skipped";
  estMinutes: number;
  at: string; // ISO
}

/** Everything the workspace persists beyond the plan itself. */
export interface WorkspaceState {
  weeklyMinutes?: number; // intake: weekly time budget
  successContract?: SuccessContract; // current contract used by the next experiment
  reminderPreferences?: {
    email: boolean; // explicit opt-in; in-app due states are always on
    timezone?: string; // browser IANA zone, used only to time useful reminders
    updatedAt: string;
  };
  experiments: Experiment[];
  /** Experiments of earlier plans in this project: read-only, never judged again (≤50). */
  archivedExperiments?: Experiment[];
  plannedExperiments?: PlannedExperiment[];
  opportunityResearch?: OpportunityResearch;
  taskLog: TaskRecord[];
  auditLog?: AuditEntry[]; // M16 — copilot proposals and their fates (≤100)
  weeklyTask?: WeeklyTask; // M27.1 — the one current weekly task
  weeklyTaskHistory?: WeeklyTaskRecord[]; // finished tasks (≤20)
  outreach?: OutreachContact[]; // people the founder decided to contact (≤20)
  rounds?: Round[]; // M28.1 — one update, one invitation (≤10, at most one not archived)
}

/* ---------- M28.1 round: one update becomes one invitation ---------- */

/** How far the change really is. Only a public change may be offered to try. */
export type RoundAvailability =
  "code-complete" | "self-checked" | "public" | "customer-used";

/** draft → confirmed → archived. Code owns every transition. */
export type RoundStatus = "draft" | "confirmed" | "archived";

export interface RoundInvitation {
  /** One public post. Present only when the change is public. */
  publicPost?: string;
  /** A message for someone the founder already knows. */
  directMessage: string;
  /** A second message for someone who has not answered. */
  followUp?: string;
  source: "agent" | "founder";
  factIds: string[]; // verified ledger facts the agent used; resolved by code
}

/**
 * What the founder saw after handing a round over. Entered by hand, never
 * judged. A number that is absent was not observed; 0 means the founder saw none.
 */
export interface RoundCheckIn {
  /** "early" was saved before the 24h check-in opened and never counts as it. */
  checkpoint: "early" | "24h" | "72h";
  recordedAt: string;
  replies?: number;
  tried?: number; // people who tried it
  note?: string;
  /** The founder closed this check-in without looking. Never set with a number. */
  notChecked?: true;
}

/**
 * One shipped change, one group of people, one thing to try and one question.
 * PostBeacon posts and sends nothing: every time below is the founder's report.
 * A round names no third party; the people it is sent to stay in `outreach`.
 */
export interface Round {
  id: string;
  /** Bumps on every accepted change; a command carrying an older value is refused. */
  revision: number;
  status: RoundStatus;
  change: string; // what shipped, in the founder's words
  availability: RoundAvailability;
  audience: string; // who should try it
  tryAction: string; // the one thing they can do
  question: string; // the one thing the founder wants to hear back
  invitation?: RoundInvitation;
  /** The facts behind the invitation as they read at confirmation. */
  frozenFacts?: { id: string; claim: string }[];
  /** The verified weekly task this round announces, with a copy of its title. */
  origin?: { kind: "weekly-task"; taskId: string; taskTitle: string };
  /**
   * The founder's own report of the handoff. Only `postedAt` means the public
   * post was posted and only `sentAt` means the one-to-one message was sent.
   */
  handoff?: {
    copiedAt?: string;
    openedAt?: string;
    postedAt?: string;
    postUrl?: string;
    postedText?: string; // the post exactly as it was when recorded
    sentAt?: string;
  };
  /** At most one 24h and one 72h check-in, plus a few early notes. Never rewritten. */
  checkIns?: RoundCheckIn[];
  createdAt: string;
  updatedAt: string;
  confirmedAt?: string;
  archivedAt?: string;
}

/* ---------- Outreach: people the founder contacts personally ---------- */
export type OutreachStatus = "new" | "drafted" | "sent" | "replied" | "no-reply";

/**
 * One person or public thread the founder chose to answer. PostBeacon never
 * sends the message: "sent" and "replied" are the founder's own report.
 * `label` and `url` identify a third party and are never sent to a model.
 */
export interface OutreachContact {
  id: string;
  revision: number; // bumped on every accepted change; commands carry it
  label: string;
  url?: string;
  need: string; // what this person said they need, in the founder's words or a quote
  origin: "founder" | "research";
  sourceId?: string; // research source it came from
  status: OutreachStatus;
  message?: string;
  messageSource?: "agent" | "founder" | "example";
  factIds?: string[];
  reply?: string; // founder's note on what came back
  createdAt: string;
  updatedAt: string;
  sentAt?: string;
  closedAt?: string;
  /**
   * The founder's report that this person was invited with a confirmed round.
   * `change` is a copy of the round's sentence, kept after the round is dropped.
   */
  invitedRound?: { roundId: string; change: string; at: string };
  /** "Not now": left out of draft requests until the founder resumes. */
  pausedAt?: string;
  /** While set, the card builds no draft request for them and code refuses sent and invited. */
  doNotContactAt?: string;
  example?: boolean; // fictional demo data; never saved into a real project
}

/* ---------- M27.1 weekly task: one reviewed, verifiable product task ---------- */

/** planning → proposed → building → verifying → verified. Code owns every transition. */
export type WeeklyTaskStatus =
  "planning" | "proposed" | "building" | "verifying" | "verified";

/** "product-improvement" needs a verified product fact; the other two are the
 * honest options when evidence is thin. */
export type WeeklyTaskKind = "product-improvement" | "validate-demand" | "usability-check";

export interface WeeklyTaskIntake {
  pain: string; // the user pain this week should address, in the founder's words
  successSignal: string; // what observable result would count
  hoursAvailable: number; // realistic time this week
}

export interface WeeklyTaskProposal {
  kind: WeeklyTaskKind;
  title: string;
  rationale: string; // why this, why now — a hypothesis, never observed demand
  factIds: string[]; // verified ledger facts only; resolved by code
  minimalScope: string[];
  assumptions: string[];
  nonGoals: string[];
  acceptance: string[]; // observable scenarios the founder can check
  tests: string[]; // test requirements for the coding agent
  unknowns: string[]; // what the evidence does not establish
}

export type WeeklyTaskScenarioResult = "passed" | "failed" | "not-checked";

export interface WeeklyTaskEvidence {
  changeSummary: string; // what actually changed, written by the founder
  proof: string; // what was observed when checking the acceptance scenarios
  proofUrl?: string; // optional public link; never fetched or verified by PostBeacon
  results: WeeklyTaskScenarioResult[]; // one per acceptance scenario, same order
  submittedAt: string;
}

export interface WeeklyTask {
  id: string;
  /** Bumps on every accepted change; a command carrying an older value is refused. */
  revision: number;
  status: WeeklyTaskStatus;
  intake: WeeklyTaskIntake;
  /** Exact product/fact/contract version the proposal was written against. */
  contextKey?: string;
  proposal?: WeeklyTaskProposal;
  proposalSource?: "model" | "founder" | "example";
  founderEdited?: boolean;
  meta?: ProviderRunMeta;
  confirmedAt?: string;
  /** Claims the brief cites, frozen at confirmation so later ledger edits cannot rewrite it. */
  confirmedFacts?: { id: string; claim: string }[];
  progress: { at: string; note: string }[]; // founder-reported, never evidence
  evidence?: WeeklyTaskEvidence;
  verifiedAt?: string;
  createdAt: string;
  updatedAt: string;
  example?: boolean; // fictional demo data
  /** Phase-2 seam: the trial experiment prepared from this task. Unused in M27.1. */
  linkedPlannedExperimentId?: string;
}

/** A finished task, kept small: enough to show "what did we do last week". */
export interface WeeklyTaskRecord {
  id: string;
  title: string;
  kind: WeeklyTaskKind;
  outcome: "verified" | "abandoned";
  endedAt: string;
}

export type TestedVariable = "hook" | "cta" | "venue" | "angle" | "exploratory";

export interface PublishSnapshot {
  audience: string;
  publisherVoice: "brand" | "founder";
  facts: Fact[];
  draft: Pick<PlatformPost, "hook" | "body">;
  variable: TestedVariable;
  heldConstant: string;
  successContract?: SuccessContract;
}

export interface PlannedExperiment {
  id: string;
  templateId: string;
  sourceExperimentId: string;
  sourceOutcomeId?: string;
  platformId: string;
  platformName: string;
  venue: string;
  angle: string;
  variable: TestedVariable;
  heldConstant: string;
  successContract?: SuccessContract;
  status: "planned" | "ready" | "published" | "cancelled";
  postIdx?: number;
  executionId?: string;
  createdAt: string;
  opportunity?: TrialOpportunitySnapshot;
}

/** Bounded, user-initiated research output; NOT a durable background Agent job. */
export interface OpportunitySourceInput {
  url: string;
  quote: string;
  fetchAllowed: boolean;
}

export interface TrialResearchInput {
  mode?: "product-led" | "evidence-led"; // absent preserves legacy source-backed behavior
  audience: string;
  task: string;
  entryUrl: string;
  platformId: string;
  steps: [string, string, string];
  venue: string; // publication venue, distinct from a demand/evidence source URL
  feedbackQuestion: string;
  sources: OpportunitySourceInput[];
}

export interface OpportunitySource {
  id: string;
  url: string;
  quote: string;
  verification: "user-provided" | "quote-found" | "quote-not-found" | "fetch-failed";
  checkedAt: string;
  title?: string;
  truncated?: boolean;
  rules: "unknown";
}

export interface TrialOpportunity {
  id: string;
  sourceId?: string;
  whyFit: string; // explicitly a hypothesis, never observed demand/permission
  factIds: string[];
  draft: PlatformPost;
}

export interface OpportunityResearch {
  id: string;
  contextKey: string; // exact canonical product/contract version; not authorization
  input: TrialResearchInput;
  sources: OpportunitySource[];
  opportunities: TrialOpportunity[];
  completedAt: string;
  meta?: ProviderRunMeta;
  example?: boolean;
}

export interface TrialOpportunitySnapshot {
  researchId: string;
  contextKey?: string; // current product/goal version at approval, never authorization
  mode?: "product-led" | "evidence-led";
  factIds?: string[];
  source?: OpportunitySource;
  audience: string;
  task: string;
  entryUrl: string;
  steps: [string, string, string];
  feedbackQuestion: string;
  rulesUserCheckedAt: string;
}

// ---- Copilot action engine (M16): the model proposes, the user disposes ----

export type CopilotTool =
  | "ask_clarifying_question"
  | "propose_next_actions"
  | "update_positioning"
  | "update_channel_priority"
  | "create_experiment"
  | "generate_variant"
  | "record_outcome"
  | "diagnose_outcome"
  | "stop_or_continue_channel";

/** A pointer at a real plan object. Server-verified — refs that don't
 *  resolve are dropped and counted, never displayed as evidence. */
export interface EvidenceRef {
  type: "fact" | "experiment" | "recommendation" | "post" | "memory";
  id: string; // fact id · experiment id · platformId · `${platformId}#${idx}` · mem key
}

interface ProposedBase {
  id: string; // assigned at validation time — audit entries correlate on it
  rationale: string;
  evidence: EvidenceRef[]; // verified refs only
  droppedEvidence: number; // refs the model cited that didn't resolve
  confidence: "grounded" | "unknown"; // computed from verified evidence, never model-claimed
  /** When confidence is unknown, the model is told to propose how to find out. */
  validationExperiment?: {
    platformId: string;
    community: string;
    angle: string;
    hypothesis: string;
  };
}

export type ProposedAction = ProposedBase &
  (
    | { tool: "ask_clarifying_question"; question: string; why: string; options?: string[] }
    | {
        tool: "propose_next_actions";
        items: { title: string; whyNow: string; estMinutes: number; platformId?: string }[];
      }
    | { tool: "update_positioning"; positioning?: string; antiPositioning?: string }
    | { tool: "update_channel_priority"; platformId: string; priority: Priority }
    | {
        tool: "create_experiment";
        platformId: string;
        community: string;
        angle: string;
        hypothesis: string;
        postIdx?: number;
      }
    | {
        tool: "generate_variant";
        platformId: string;
        postIdx?: number;
        direction?: string;
        hook?: string;
        body?: string;
        sourceDraft?: Pick<PlatformPost, "hook" | "body">;
      }
    | { tool: "record_outcome"; experimentId: string; checkpoint: "24h" | "72h" | "manual" }
    | {
        tool: "diagnose_outcome";
        experimentId: string;
        diagnosis: string;
        suggestion: string;
      }
    | {
        tool: "stop_or_continue_channel";
        platformId: string;
        decision: "stop" | "continue";
      }
  );

/** What the copilot endpoint returns now: prose + proposals, never mutations. */
export interface CopilotReplyV2 {
  reply: string;
  actions: ProposedAction[];
  blocked: number; // schema-invalid / unknown-id proposals dropped server-side
  meta?: ProviderRunMeta;
}

// ---- Product Memory (M16): persistent, lean — never the chat transcript ----

export interface AngleRecord {
  angle: string;
  platformId: string;
  verdict: "winning" | "losing" | "inconclusive";
  evidenceState?: "early evidence" | "repeated evidence" | "conflicting evidence";
  outcomeId?: string;
  historical?: boolean;
  experimentId: string; // the evidence
  at: string;
}

export interface RewriteFeedback {
  platformId: string;
  direction: "accepted" | "rejected";
  summary: string; // short label, never the full text
  at: string;
}

export interface ProductMemory {
  tone?: string; // preferred writing tone (user-editable)
  bannedClaims: string[]; // things never to claim (≤20)
  angles: AngleRecord[]; // auto-appended when verdicts land (≤20)
  rewriteFeedback: RewriteFeedback[]; // accepted/rejected variants (≤30)
  userEditedFields: string[]; // hand-edited plan fields → overwrite needs double confirm
}

/** One audited copilot decision. Applied entries also surface on the Timeline. */
export interface AuditEntry {
  id: string; // the proposal's id
  at: string;
  tool: CopilotTool | "unknown";
  summary: string;
  decision: "applied" | "rejected" | "blocked";
  destructive: boolean;
  evidenceVerified: number;
  evidenceCited: number;
}
