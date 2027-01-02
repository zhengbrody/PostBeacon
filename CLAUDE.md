# CLAUDE.md — PostBeacon

> Living architecture + status doc. Keep this updated as the project evolves.

## What PostBeacon is
An AI-CMO SaaS for vibecoders. Paste a product URL → PostBeacon scrapes the page,
distills a product profile, scans 19+ platforms and **scores/ranks** them for that
specific product, then generates **ready-to-post** native content + a launch calendar.
The plan opens into an action-first growth workspace: one next best move → manual publish →
24h/72h result → verdict → next experiment. Launch mode becomes Growth mode after the first
measured publish; weekly completed learning loops are the retention north star.
Since M27 the whole thing presents itself as one **Marketing agent plan**: every step
names its owner (agent or founder), its status and its model cost, and two founder-facing
steps sit beside the channel work — **one reviewed weekly product task** (M27.1) and
**people to contact**, drafted by the agent and sent by hand (M27.2). Since M28.1 a
founder can also skip the plan: say what shipped and get **one invitation** to post and
send by hand.
**No auto-posting** by design (copy-paste keeps users off platform ban radar), and nothing
claims a result the founder did not enter.

- Brand: **PostBeacon**, domain **postbeacon.app** (owned). `postbeacon.com` was also
  free at selection time if a `.com` is wanted later. (Renamed from earlier "PostPilot",
  which collided with an existing marketing company.)

## Stack
Next.js 15 (App Router) · React 19 · Tailwind v4 · TypeScript (strict) · Node 24 · zod 4 ·
Claude/OpenAI/DeepSeek (switchable) · Supabase (optional accounts) · parse5 + Firecrawl
(scraping) · OpenAI SDK 7 · vitest 4 + ESLint + Prettier + GitHub Actions CI (dependency
audit · typecheck · lint · format · offline tests · build). Deploys to Vercel.

## Data flow
```
guest URL ──► /api/preview ──► one safe channel + one truth-checked draft
URL ──► /api/analyze  ──► ProductProfile        (scrape + LLM extract)
        /api/strategy ──► MarketingStrategy      (score & rank ALL platforms + positioning)
        /api/generate ──► GenerateResult         (per-platform content + launch calendar)

beside the plan (each one bounded model request, each optional):
        /api/weekly-task   ──► one reviewed weekly product task     (M27.1)
        /api/outreach      ──► contact-message drafts, founder sends (M27.2)
        /api/round         ──► one invitation's wording, founder posts (M28.1)
        /api/opportunities ──► explicit-source research / trial kit  (C.1)
        /api/agent-runs | /api/agent-missions ──► persistent + standing research
        /api/buffer/*      ──► approved scheduling, default-OFF      (C.5)
```
The frontend drives this as a 4-step flow: input → profile → strategy → results,
and `lib/agentPlan.ts` projects the whole thing as one Marketing-agent plan: who owns
each step (agent or founder), what is next, and where the agent deliberately stops.

## Architecture map
```
app/
  layout.tsx            Root layout, Inter font, metadata/OG
  globals.css           Tailwind v4 @theme design tokens (accent-*, surface, etc.)
  page.tsx              Marketing landing (composes components/landing/*)
  robots.ts             SEO (allow /, disallow /app)
  sitemap.ts            SEO sitemap (/) — makes robots.ts's reference real
  opengraph-image.tsx   Generated OG share card (next/og); twitter-image.tsx re-exports it
  icon.svg              Favicon (beacon mark, brand gradient)
  privacy|terms|subprocessors/page.tsx    Private-beta behavior/data notices (no paid,
                        entity, jurisdiction or liability placeholders), rendered from
                        lib/privacy.ts via components/legal/LegalShell
  app/page.tsx          The tool — thin; wires useLaunchFlow to components/app/*
  api/
    analyze|strategy|generate|regenerate|providers|usage/route.ts   server endpoints
    preview/route.ts           signed-out one-channel first value; persistent atomic quota
    account/{export,delete}/route.ts   data rights (bearer; delete = typed confirm +
                                       service role, fails closed 503 without it)
    retention|reminders/route.ts       CRON_SECRET-gated daily operator jobs; reminders
                                       are explicit opt-in and fail closed without Resend
    metrics/route.ts                   CRON_SECRET-gated aggregate funnel/weekly-retention
                                       report; no identities, content, or outcome values
    copilot/route.ts                                                 Launch Copilot (plan-scoped CMO chat)
    opportunities/route.ts      C.1 signed-in, explicit-source trial research; one model
                                 request, no automatic fallback or autonomous publishing
    agent-runs/route.ts         C.2.0 flag-gated persistent research tasks; owner-scoped
                                 reads, atomic reservations and request-backed fenced worker
    agent-missions/{route,tick/route}.ts C.3 standing public-research authorization and
                                 bounded operator dispatch; separately gated (recorded as
                                 enabled in production 2026-10-26; see docs/BETA-status.md)
    buffer/{connections,callback,deliveries}/route.ts C.5 default-OFF owner-bound
                                 OAuth, exact publishing approvals and delivery receipts
    weekly-task/route.ts        M27.1 signed-in weekly-task proposal; one bounded
                                 model request, no state transition of its own
    outreach/route.ts           M27.2 contact-message drafts from verified facts; the
                                 person's label and link never reach a model
    round/route.ts              M28.1 one invitation's wording: signed in, OpenAI only,
                                 one bounded request; changes no state of its own
    billing/{checkout,webhook}/route.ts                              Polar checkout + webhook
lib/
  types.ts              All shared types (Provider, ProductProfile, MarketingStrategy, ...)
  platforms.ts          THE platform universe (catalog + per-platform voice rules). Most-tuned file.
  llm.ts                Claude/OpenAI/DeepSeek abstraction → generateJson() / generateJsonMeta();
                        retryable failures fail over to eligible providers with actual-provider
                        provenance; DeepSeek requires the disclosed public beta opt-in
  facts.ts              Fact Ledger engine: quote-verified statuses (observed/user-confirmed/
                        inferred/unknown), ≤3 clarifying-question picker, prompt partitioning
  contentSafety.ts      M20 deterministic last-mile truth gate: placeholders, impersonation,
                        invented identity/story/testimonial, unsupported metrics/limitations,
                        and high-risk outcome promises; blocks copy/publish until repaired
  analysis.ts           Analyze engine (profile + enforced facts + questions) — route & evals share it
  scoring.ts            Explainable scoring: model rates dimensions, CODE computes the 0-100 total,
                        19-platform completeness pipeline (retry→fallback), venue grounding
  generate.ts           Per-platform content prompt (generatePlatformPosts) — shared by generate+regenerate
  copilot.ts            Launch Copilot: plan+workspace+memory context builder, tool-based
                        {reply, actions} contract (runCopilot)
  copilotActions.ts     The action engine (M16): strict per-tool schemas, id/evidence
                        verification, destructive detection, impact lines, applyActionPlan
                        — the ONLY proposal→state bridge, used on explicit confirm
  voice.ts              ANTI_AI_RULES — house rules injected into content prompts to kill AI tells
  demo.ts               DEMO_PROJECT — hand-authored full example plan (the no-API-key showcase)
  guestPreview.ts       Minimal scrape→analyze→rank→one draft orchestration; same Truth Gate
  guestPreviewConfig.ts Fail-closed feature/provider/privacy/limit configuration
  guestPreviewQuota.ts  Atomic per-visitor + global Upstash quota (no submitted content)
  guestPreviewToken.ts  Signed random visitor identity + keyed quota digest (no IP/fingerprint)
  previewHandoff.ts     1h browser-only guest result + 30m one-time auth nonce handoff;
                        explicit account continuation, consumed only by matching callback
  productAnalytics.ts  Allowlisted cookieless funnel events; drops content/identity fields
  productMetrics.ts    Pure aggregate funnel + two-window weekly-retention engine and
                       paginated, content-free normalized-table reader
  sourceCoverage.ts    M25.0 server-authored Analyze receipt, persisted-JSON normalizer
                       and deterministic submitted-extract coverage labels
  site.ts               Public config (feedback + monitored privacy contact) —
                        NEXT_PUBLIC_* overridable with safe fallbacks
  privacy.ts            M17 single source for public privacy claims: data inventory,
                        subprocessor list, per-provider API-data notes + clear-policy
                        flag (orders the default), configured-vendor/billing visibility,
                        retentionDays — public pages, the model picker and llm.ts render it
  account.ts            Data rights: exportAccountData (RLS-scoped, no service role
                        needed) + deleteAccountData (transactional DB RPC, then auth
                        user removal; explicit fallback for pre-migration installs)
  conversionGoal.ts     M27.4 pure goal-label rule: strip button ornaments, refuse
                        navigation-only labels (open/launch/sign in/docs); English only
  openProject.ts        M27.4 remembered open project ({userId, projectId} only) and the
                        pure once-per-load reopen decision; never crosses accounts
  accountBoundary.ts    Pure account-switch rule: user A → sign-out/user B clears
                        in-memory/local draft state before the next identity sees it
  retention.ts          Operator retention sweep: stale projects (cascades workspace)
                        + old webhook ids past RETENTION_DAYS cutoff
  reminders.ts          M18 opt-in 24h/72h/weekly event emails: pure due derivation,
                        Resend delivery + provider idempotency, tasks-table delivery ledger
  log.ts                logError/redact — the ONLY sanctioned console sink (eslint
                        no-console repo-wide); strips emails/query strings/tokens
  export.ts             Launch plan → Markdown / JSON; downloadFile helper
  dates.ts              scheduleDate(launchDate, day) for the calendar
  auth.ts               bearer(req) — read the Supabase token from a request
  usage.ts              Service-only atomic daily reservation/success counter; storage
                        failures close before model spend; new usage RPC migration required
  plan.ts               Shared plan shaping: rank ordering, canonical calendar entries (M14)
  today.ts              Workspace engine (M15): Today derivation (≤3 actions), 24h/72h
                        check-in due logic, candidate actions (which one is next is
                        nextMove.ts), rule-based verdicts, first-value path,
                        timeline, weekly review
  growth.ts             M18 Launch/Growth mode boundary + stage-aware primary-goal helper
  successContract.ts    M25.1 bounded success definition, persisted-data normalizer,
                        visible summaries and checkpoint/signal helpers
  strategyDecision.ts   M25.2 deterministic one-experiment ranking, honest comparison,
                        effort and observable-signal projection
  experimentContract.ts M25.3 pure Prepare/Publish contract, draft provenance and bounded
                        X/LinkedIn share-kit projections from canonical plan state
  experimentQueue.ts    M26 A/B bounded planned-test normalization and deterministic
                        comparison boundary; changed held conditions become exploratory
  learningEvidence.ts   M26 A/B Outcome-referenced, final-window angle evidence and
                        observed 72h-minus-24h deltas; unknown/invalid tests excluded
  opportunityResearch.ts C.1/C.2.2 bounded receipts, explicit product-led/evidence-led modes,
                         verified facts and reviewed-context trial provenance; not AgentRun jobs
  trialBrief.ts          Editable three-question CMO Brief suggestions, not feature evidence
  trialDraftSafety.ts    Actual platform/post-index trial exit checks shared by Today/library
  trialEditorial.ts      Deterministic repeated-opening/internal-ID/platform-budget exits;
                         preserves rejected text for explicit review, never silent repair
  opportunityResearchServer.ts Explicit source-only safe fetch and single-request provider
                              orchestration; quote verification is not demand/rules review
  agentRuns.ts                Owner-visible job receipts, bounded status projection; no fake progress
  agentRunServer.ts           Saved-context/owner check, reserve/transition RPC seam and
                              at-most-one-model worker; not an always-on scheduler
  agentMissions.ts / agentMissionServer.ts C.3 owner/revision/expiry authorization,
                              shared-budget daily reservation and bounded dispatch
  autonomousResearch.ts / autonomousResearchServer.ts Approved exact-host public search,
                              independent quote checks and one existing OpenAI attempt
  agentPlan.ts          M27 THE derived Marketing-agent plan: per step owner (agent or
                        you), status, next action and model-request count; research
                        counts only sources whose quote was really found
  agentInbox.ts         M30.3 the Agent surface's four pure projections: objective,
                        what needs approval (the next-move order, filtered), what is
                        really in progress, and dated activity; nothing stored.
                        `agentCenterInput` builds their one input and
                        `homeAgentSummary` is what Home's "Agent activity" prints
  appLabels.ts          M30 the control wording the landing page quotes (URL field,
                        best first test, truth check, the publish question, add
                        results); /app renders the same constants
  agentIntent.ts        M30.3 fixed keyword router from the command box to ONE
                        existing place; shows the route first, never a model request
  agentPermissions.ts   M30.3 the printed permission list (on its own / needs you /
                        never), each row citing its enforcing files; tested against
                        the Copilot tool list and the API routes
  weeklyTask.ts / weeklyTaskServer.ts M27.1 one reviewed weekly product task: pure
                        plan→confirm→build→verify→verified machine, bounded proposal
                        budget, small history; PostBeacon never inspects code or repos
  outreach.ts / outreachServer.ts M27.2 people-to-contact list (≤20, in workspace),
                        founder-voice drafts for up to five people in one request,
                        founder-reported sent/reply; sends nothing, searches for nobody
  round.ts / roundServer.ts M28.1 one update becomes one invitation: the pure
                        draft→confirmed→archived machine, availability rule, truth
                        check, manual handoff record and 24h/72h check-ins (no verdict);
                        the one bounded wording request
  checkpoints.ts        The 24h/72h due rule shared by experiments and rounds
  guestDraftEdit.ts     M28.1 browser-only truth check for an edited guest draft
  openTab.ts            Opens a fixed destination in a new tab and reports whether the
                        browser returned one (round card's Open X)
  roundPrefill.ts       M30.4 pure update-form suggestions from existing state (each
                        marked "Suggested", none confirmed for the founder), the
                        "Can a stranger open this today?" answers on the four stored
                        values, the five situations and three screenshot ideas
  silenceReadout.ts     M30.4 pure reading of a result nobody answered: what cannot
                        be ruled out, one smallest adjustment, never a verdict on
                        the product; silent beside any positive read or a pre-goal post
  execution.ts          M19 Prepare→Publish→Measure→Learn lifecycle projection,
                        countdowns and operator-controlled platform destinations;
                        M30.2 `checkWhen` and `watchFor` for a recorded post; the
                        bar's labels are Draft, Post, First signal, Decision
  publishHandoff.ts     C.2.1 pure Truth-Gate checked, user-initiated X single-post
                        composer shortcut; complete manual fallback, never publication;
                        M30.2 the session-only prepared/copied/opened stages
  draftVersions.ts      M30.2 a draft described from its own text (opening, length,
                        link, closing question), version names and "what changed";
                        no model, no score
  draftHistory.ts       M30.2 the one-level Undo of the most recent draft replacement;
                        `pickProposal`: a rewrite is a proposal until it is chosen
  bufferConfig/Crypto/Connections/Provider.ts C.5 fail-closed setup, AES-GCM vault,
                        browser-safe metadata and fixed OAuth/GraphQL transport
  bufferConnectionServer.ts C.5 staged PKCE/owner/browser binding, rotating refresh
                        lease, DB setup cooldown, metadata and disconnect
  bufferPublishing{,Server,Provider}.ts C.5 canonical truth-checked approval hashes,
                        atomic one-attempt budgets, uncertainty and exact status reads;
                        no automatic experiment bridge or autonomous rewriting
  experimentHistory.ts M24.1 Outcome-owned verdict reads, honest legacy-final fallback
                        and v7 workspace compatibility repair
  experimentIdentity.ts M24.1 draft/execution/checkpoint task identity helpers
  trackedUrl.ts         M24.1 absolute HTTP(S)-only live-post navigation/persistence seam
  projectIdentity.ts    Same-name saved-project labels (product + hostname + updated date)
                        and the M28.0 retention notice / days-left rule
  historyGuard.ts       M28.0 what a re-analysis or rebuilt strategy would replace, and
                        the archive (newest 50) that keeps published experiments
  toolStatus.ts         M28.0 one-line status for a tool row; M29.1 `placeTools`: THE
                        list of tool rows per surface (three on Home, three on
                        Agent), with the M30.1 row titles; `agentToolAttention`:
                        the Agent tools that wait for the founder, as Home's
                        "Waiting for you" rows name them
  campaigns.ts          M30 Campaigns as a projection: current, past and updates,
                        each row with its status and where it opens; nothing stored
  home.ts               M30.1 what Home says, derived: the one task's headline and
                        status line, the goal in one line, the week's figures from
                        founder-entered records only (absent is "Not recorded",
                        never 0); agent activity comes from `lib/agentInbox.ts`
  setupSummary.ts       M29.2 the short Diagnose page in words: fact counts, the closed
                        "More settings" line, why the one button cannot proceed, and
                        the status of the two closed review rows
  appNav.ts             M29.0 THE /app navigation, derived: setup or workspace mode,
                        the items (M30.1: Home, Agent, Campaigns, Results, then
                        Product), the current one, the Home count and where a click
                        leads; `toSurface` maps the old Progress and Review ids
  nextMove.ts           M30.0 THE next move, derived: `decideNextMove` gives one
                        primary, labelled alternatives and later moves, what is
                        being waited on and the Today count; Today, Review, the
                        follow-up choices, the agent plan and the Copilot briefing
                        print it and rank nothing themselves. A post whose draft
                        fails the truth check is never the primary
  resultLabels.ts       M30.0 plain words for a recorded result (check, verdict,
                        what it did to angle memory); stored enums never reach the UI
  schemaVersion.ts      M30.0 DRAFT_SCHEMA_VERSION and the rule for data saved by a
                        newer build: passed through, read-only, never saved
  readOnly.ts           M30.0 `refuseCommands`: a controller with every command
                        replaced by a refusal, for a read-only project
  workspace.ts          Write-through sync to the campaigns/experiments/outcomes/tasks
                        tables (feature-detected, best-effort; meta.workspace hydrates)
  coerce.ts             unknown-typed coercers for loose JSON (replaces per-file any helpers, M14)
  async.ts              mapLimit — bounded-concurrency runner (route + evals share it, M14);
                        withTimeout — give up work that stalls (project saves)
  asyncScope.ts         Ephemeral stale-request/abort boundary and owner/project keyed
                        ordered client writes; not a persistent Agent job system
  errors.ts             PublicError/BlockedUrlError + ApiErrorBody/ApiErrorCode — THE error
                        shape every route returns and the client consumes
  urlPolicy.ts          SSRF URL policy (schemes/ports/hostnames/IPv4+IPv6 ranges); isomorphic,
                        also guards external <a href>s (isSafeExternalHref)
  safeFetch.ts          SSRF-safe fetch for user/model URLs: DNS validated at connect time
                        (anti-rebinding), per-hop redirect revalidation, size/type/time caps
  validate.ts           zod schemas for every API body + readJsonBody size cap + apiError
  billing.ts            Polar webhook verify (signature+timestamp) / event evaluation / idempotency
  fetch.ts              fetchWithTimeout — OPERATOR-configured endpoints only (never user URLs)
  scrape.ts             Landing-page fetch + extract (static → render fallback), via safeFetch
  pageExtract.ts        parse5-only title/description/heading/text extraction (no selectors,
                        iterative walk); replaced cheerio after GHSA-wp8c-jm64-5g84
  render.ts             Headless render seam for SPA pages (Firecrawl; SCRAPE_API_KEY)
  search.ts             Live web search seam (Tavily; SEARCH_API_KEY) for grounding
  discovery.ts          Niche-channel discovery: search→ground→URL-validate, LLM fallback
  api.ts                Browser→server typed client (used by the hook)
  projectSaveError.ts   Bounded Supabase/PostgREST project-save error copy, the save
                        step timeout and the one-line save status label
  storage.ts            Versioned localStorage draft (migrateDraft; the version is in
                        schemaVersion.ts;
                        v12 adds explicit product-led mode, fact IDs and reviewed-context snapshots;
                        v13 the weekly task, v14 rounds;
                        projects.meta carries the authoritative workspace)
  supabase/client.ts    Browser Supabase client (graceful if unconfigured)
  supabase/server.ts    Service-role client (server-only; trust-counts usage)
hooks/
  launchFlowReducer.ts  THE plan state machine: pure reducer + normalize() enforcing the
                        invariants (no result without its strategy, selection ⊆ channels,
                        posted marks ⊆ existing posts, step never deeper than the data)
  useLaunchFlow.ts      Thin hook over the reducer: async API actions + ephemeral UI state
  useAutosave.ts        Debounced persist: localStorage (anon) / Supabase upsert (signed-in);
                        flush() saves a waiting edit before leaving (M28.0); a save step
                        that stalls is given up after 20 s
  useGrowthAgent.ts     Account/project-scoped remote job reads/commands, bounded polling,
                        explicit review into the reducer; no localStorage job ledger
  useBufferPublishing.ts C.5 account/project-scoped reads and explicit publishing
                        commands; aborts stale work, no connect/send on focus or refresh
  useToolJumps.ts       M30 landing on a tool's own row, on Home or Agent: open,
                        scroll, focus
  useHomeAgentActivity.ts M30 Home's "Agent activity", memoized over its records
  usePrinting.ts        True while the browser prints, set before the snapshot
  usePrefillOffer.ts    M30 a sentence offered to a form: taken when the field is
                        empty, asked about when the founder already typed
  useNow.ts             M30.0 the current time on a local minute timer, so a check
                        that becomes due in an open tab changes the next move
  useAgentRun.ts        M27 runs the plan's agent steps in a row after one explicit
                        start; nothing is persisted, so a reload ends the run
  useAgentMission.ts    Standing delegations live on the server; never starts work on
                        polling, rendering or fictional examples
  useWeeklyTask.ts      M27.1 weekly-task reads/commands (one bounded request)
  useOutreach.ts        M27.2 contact list + draft commands; stale requests abort
  useRound.ts           M28.1 round commands + the one wording request; stale requests abort
  useGuestDraftEdit.ts  M28.1 the guest's edit of the preview draft; browser only
components/
  ui/                   Button, Card, Badge, Spinner, Field, Tabs, Disclosure, Dialog
                        (M30.2 opaque, focus-trapped modal that locks the page behind),
                        PrimaryScope (M30 one filled button per screen: outside the
                        screen's task a primary Button renders outlined) — design
                        system primitives
  app/                  Stepper, UrlStep, FactLedger (provenance UI + questions),
                        DiagnoseStep (M29.2 Diagnose as one short page: summary,
                        pending questions, goal, ONE primary button, then closed
                        rows: edit the diagnosis (ProfileForm), evidence, and the
                        three Today tool rows for the path that skips the plan),
                        SourceCoverageReceipt (real fetch/verification/provider receipt +
                        explicit bounded evidence-source inputs),
                        DiagnosisSummary + EvidenceReview (compact first read + full
                        proof behind a closed row),
                        LaunchSetup (the required goal, signal, minimum and window;
                        baseline, date, weekly time and voice in "More settings"),
                        StrategyView (one next experiment + secondary comparisons/full
                        score library), ResultsView (workspace orchestrator:
                        Home + Agent/Campaigns/Results surfaces, chosen by the
                        page's one navigation; M30.1 Results is the week, the
                        status, the history, then what next),
                        PlanSummary, CopilotPanel, ProjectBar, SignIn, AuthScreen (guest
                        preview + explicit login handoff), DemoGuide (M30.1 one
                        line; under the task on a phone),
                        AgentPlanCard (M27: the whole agent plan, its next step and
                        its stopping points; opened, it is the workspace's Agent
                        surface; on setup steps a closed bar), AppNav (M29.0 sidebar from lg, bottom bar below
                        it, Product link in the header; renders lib/appNav.ts),
                        agent/ (M30.3 AgentCenter: command box, objective,
                        approvals, in progress, activity, and the plan plus
                        PermissionMatrix closed under "How the agent works";
                        AgentSetupCard and AgentToolCard are the Agent-surface
                        tool rows' contents; AgentCommandInput is the "What should
                        we work on?" box, read by `lib/agentIntent.ts`, never by a
                        model),
                        WeeklyTaskCard (M27.1),
                        OutreachCard (M27.2 — Today, and a closed row on Diagnose),
                        HistoryGuardDialog (M28.0 confirm-and-archive), Paywall,
                        UsageBadge, FeedbackCTA (on Results)
  app/results/          Interactive workbench (M19/M25.3): TodayTab (M30.1 Home: name,
                        goal and New update, the one task, This week, Agent
                        activity, the rest closed) + InlinePostWorkbench
                        (M30.2: the draft and its actions first, Save/Cancel edit,
                        one Undo, versions and Compare, Improve with a rewrite
                        shown before it replaces anything, the "Did you publish
                        it?" handoff and the quiet "I already posted this"),
                        CampaignsList (M30 Campaigns' first read: Now, Up next,
                        Past posts, Updates), PrefillChoice (M30 replace-or-keep),
                        DraftCompare, PublishedPostCard (M30.2 the card after a
                        recorded post; Home shows it while waiting),
                        DraftDecisionSupport,
                        ExecutionProgress, PublishDialog (M30.2 short record,
                        "Advanced details" closed), OutcomePanel, TimelineTab,
                        ProgressSummary (M30.1 `WeekTiles`, the week's four figures
                        on Home and Results; deciding-result count and reminders on
                        Results),
                        ReviewTab, AgentRunPanel, OpportunityWorkbench, CmoBrief,
                        DailyResearchMission, NextExperimentChoices, DraftSafetyNotice,
                        VoiceHint (M27.3 non-blocking marketing-phrasing hint),
                        BufferPublishingCard (default-OFF approved scheduling),
                        ToolDisclosure (M28.0 status row that opens a tool card;
                        `autoOpen` off on Diagnose, where rows stay closed),
                        RoundCard (M28.1 five answers, wording, checks, manual handoff,
                        24h/72h check-ins; M30.4 suggested answers, the stranger
                        question, situations, screenshot ideas),
                        SilenceNote (M30.4 the no-response reading under a result
                        and under an invitation's check-ins)
                        — plus the full report (PlanReport wrapping
                        the M14 per-tab modules: OverviewTab, ContentTab + ChannelBlock +
                        PostCard, CalendarTab, ExecuteTab, FailuresCard, PrintHeading)
  landing/              Nav, Hero, HowItWorks, Boundaries (M30 what PostBeacon does
                        not do or promise), FAQ, Footer; copy.ts (M30 the one
                        source for the headline, sub-line and both buttons, read by
                        the hero, the metadata and the share card); Pricing (kept,
                        not mounted during beta). PlatformShowcase was removed
  legal/                LegalShell — shared frame for the three legal pages
docs/M13-trust-layer.md Design + migration doc for the trust layer (facts/scoring/partial success)
docs/M15-workspace.md   PRD + state diagram + acceptance criteria for the launch workspace
docs/M16-copilot-actions.md  Design contract for the copilot action engine
docs/M17-privacy-trust.md    Private-beta data-flow map, inventory, threat model and controls
docs/M18-growth-workspace.md Product contract for lifecycle modes, next-best-move and reminders
docs/M19-execution-workbench.md Interaction contract for visible click feedback and the
                        Prepare→Publish→Measure→Learn loop
docs/M20-truthful-execution.md Product contract for explicit publisher voice, deterministic
                        draft truth gates, channel-consistent Copilot and honest zero results
docs/M21-product-system-audit.md Pre-launch audit: journey/state maps, evidenced P0–P3
                        findings, fix scope and acceptance criteria
docs/M23-first-value.md Landing/guest preview/demo/handoff contract and activation boundary
docs/M24-product-measurement.md Guest-preview production acceptance, aggregate funnel,
                               retention definitions and privacy/operator contract
docs/M24.1-correctness.md Outcome Verdict, legacy history, tracked URL and execution-id contract
docs/M25-evidence-receipt.md Server-authored source coverage, multi-page evidence and v8 contract
docs/M25.1-success-contract.md Compact Diagnose, measurable success definition and v9 contract
docs/M25.2-focused-strategy.md One-decision Strategy, deterministic rank/migration contract
docs/M25.3-experiment-contract.md Auditable Prepare/Publish contract, repair Diff and Share Kit
docs/M26-calibrated-continuity.md A/B delivery: honest observations, graded learning,
                                confirmed queue, frozen publish history and QA boundary
docs/M26.C1-source-trials.md Source→trial-kit→confirm→queue slice; budgets, provenance,
                           no-background-job boundary and pending production acceptance
docs/M26-release-acceptance.md Explicit release scope, signed-out smoke evidence,
                              required real-provider/cloud/account acceptance
scripts/release-smoke.mjs  Credential-free public release gates; never labels smoke
                          as full production acceptance or invokes a model/deletion
scripts/research-acceptance.ts  Explicit bounded provider acceptance, controlled scenario,
                               local continuity checks; not authenticated production QA
scripts/mindmarket-fixture.mjs  M30.4 dev-only: prints a console snippet that loads the
                               FICTIONAL MindMarket stage files as a signed-out local
                               draft, times stamped from now; localhost only, no route
docs/M26.C1-provider-acceptance.md Recovery fixes and the exact live-provider evidence boundary
docs/M26.C1-cloud-boundary-audit.md Async ownership/save/export audit, regression fixes,
                                  remaining major dependency and real-account gates
docs/M26.C1-dependency-migration.md Approved Zod 4/OpenAI SDK 7 security migration,
                                  installed-SDK wire regression and release boundaries
docs/M26.C5-approved-buffer-scheduling.md Default-OFF approved scheduling contract,
                        threat/data-rights boundaries and operator installation gates
docs/M26.C2.0-bounded-agent-runs.md  Flag-closed owner-scoped agent jobs, atomic
                        reservations, fenced worker and manual-review boundary
docs/M26.C2.1-assisted-publishing-plan.md  User-initiated composer handoff plus the
                        approved-API distribution contract that is NOT implemented
docs/M26.C2.2-cmo-trial-workbench.md  Editable CMO Brief, product-led trial kit and
                        dual-confirm release evidence
docs/M26.C3-daily-research-pilot.md  Standing public-source research authorization,
                        budgets, expiry and the separate installation/enablement gates
docs/M26.C4-beta-hardening-and-distribution.md  Cross-owner/usage P1 fixes, ownership
                        and atomic-usage migrations and their installation gates
docs/M27.1-weekly-task.md  One reviewed, founder-verified weekly product task (phase 1)
docs/M27.2-outreach.md  People to contact: agent drafts, founder sends; plus the two
                        prompt/truth-check fixes found by the first real draft
docs/M27.3-draft-quality.md  Promise/result/voice guards, the independent review's
                        findings and fixes, real-request evidence, what stays open
docs/M27.4-first-run-fixes.md  Fixes from the first signed-in production pass: goal
                        labels, reload-reopen, open-is-not-save, spinner, review record
docs/M28.0-protect-and-focus.md  History archive, honest zero read, save before
                        leaving, Today order, retention notice, the parse5 extractor
docs/M29.0-navigation-shell.md  One navigation and Today in the first screen: the
                        measured before/after, the contract, what is not verified
docs/M29.1-today-diet.md  Today fits the move: measured before/after, what folded or
                        moved, the per-state checks, what is not verified
docs/M29.2-shorter-setup.md  Diagnose as one short page with one button, the agent
                        plan closed on Analyze: measured before/after, what moved
docs/M30.0-correctness.md  One next-move decision, the example walkthrough, result
                        corrections, data and save rules, the gate's cost and
                        disclaimers: what was wrong, what changed, what is not verified
docs/M30.1-home.md      Four destinations and Home's layers: the contract, what
                        moved where, the words applied, what is not verified
docs/M30.2-workbench.md  The move card as a workbench: order, edit and Undo, versions,
                        Improve, handoff stages, the short record dialog, what is open
docs/M30.3-agent-centre.md  The Agent command centre: what each section reads, what
                        the agent can do alone / with confirmation / never, and what
                        cannot be shown honestly today
docs/M30.4-update-to-campaign.md  The no-contract part of M30.4: what is wired, the
                        MindMarket walk-through (real, simulated, not built), the
                        third review and its fixes, what needs the owner's approval
docs/M28.1-update-to-invitation.md  One update → one invitation: the round contract,
                        the one request, the review and the first production pass
docs/M30-landing.md     The landing page's two candidate promises, the pick and why,
                        what the page claims and does not claim
docs/M30-plan.md        The M30 programme: the goal, the capability inventory by
                        label, the reproduced problems with root cause and fix,
                        the stages M30.0–M30.7 and their status
docs/M30.4-M30.7-plans.md  Plans for the later stages: behaviour, v15 fields, model
                        flows (existing or new), privacy, tests, size, and what
                        needs the owner's approval
docs/BETA-status.md     One page: what is live, what is deployed but switched off, what
                        only the owner can turn on, what is NOT verified on production
docs/growth-agent-roadmap-draft.md  Draft growth-agent roadmap (a draft, not a contract)
tests/                  vitest suites: urlPolicy, safeFetch, billing, webhook route, validate,
                        golden (12-fixture offline evals), generateRoute, flowReducer
                        (state-machine invariants), storage (draft migrations), workspace
                        (Today/verdicts/review), source coverage/analyze route,
                        Success Contract normalization/target reads/history snapshots,
                        execution (lifecycle/countdowns),
                        coerce (metric parsing), export (learning-loop
                        completeness), copilotActions (action boundary, injection,
                        destructive gates, memory), account (deletion coverage vs schema,
                        export), guest preview (quota/config/token/route/orchestration/handoff),
                        retention, log (redaction), privacy (source consistency, provider
                        ordering), success contract, experiment queue/history, trial
                        editorial, agent plan/runs/missions, weekly task, outreach and
                        Buffer publishing, voice lint and Copilot prompt contract;
                        M30: the next-move decision and its rendered surfaces, the
                        reducer and schema rules, Home, the workbench and record
                        dialog, the agent inbox, intent router and permission list,
                        campaigns, landing, one filled button per screen and the
                        terminology pins; M30.4: update-form suggestions, the
                        no-response reading, zero versus not measured, the refusal
                        route, the MindMarket acceptance walk and its script;
                        165 files / 3103 offline tests on the local M30 branch as of
                        2027-01-01 (main: 130 / 2383); eval.live (gated)
tests/golden/           fixtures.ts — 12 product-type golden fixtures with ground truth
tests/fixtures/         mindmarket.ts — the FICTIONAL acceptance scenario (facts only as
                        founder-confirmed, every reply and result labelled fictional) and
                        five date-free stage files written and checked by the walk
supabase/schema.sql     projects + entitlements + webhook_events + M15 campaigns/
                        experiments/outcomes (checkpoint verdict)/tasks tables
                        (owner-only RLS) + delete RPC
supabase/migrations/    11 production-safe, transactional repair + additive migrations
                        (workspace + delete RPC, outcome verdict, agent runs, agent
                        missions, atomic usage, workspace ownership, Buffer
                        connections/deliveries/data rights)
supabase/audit*.sql     single-result PASS/FAIL reports: base (projects/tables/RLS/
                        policies/cascades/RPC) + workspace ownership, usage, agent
                        runs, agent missions, Buffer connections/deliveries/data
                        rights — 59 checks, all PASS in production (2026-10-27)
.github/workflows/ci.yml  dependency audit · typecheck · lint · format:check · offline tests · build on every push/PR
eslint.config.mjs / .prettierrc.json   non-interactive lint + format (next lint is deprecated)
```

## Conventions
- TS strict. Components are presentational; state/effects live in `hooks/` or route handlers.
- Brand color = `accent-*` tokens only (defined in `globals.css`), never raw `violet-*`.
- Reuse `components/ui/*` primitives; don't re-style buttons/cards inline.
- No dead code. Self-review each change for duplication and consistency before moving on.
- LLM calls go through `lib/llm.ts`; browser calls through `lib/api.ts`.
- Plan state changes go through hooks/launchFlowReducer.ts actions — never parallel useState
  that can drift. Loose JSON is normalized with lib/coerce.ts, not `any`. Rank ordering and
  calendar entries come from lib/plan.ts (one source, three consumers).
- A model proposes; CODE transitions. `lib/weeklyTask.ts`, `lib/outreach.ts` and
  `lib/copilotActions.ts` own every state change, and the plan the UI shows is derived
  (`lib/agentPlan.ts`) — never a second hand-kept list of steps. PostBeacon publishes
  nothing and reports no result the founder did not enter: every draft clears
  `lib/contentSafety.ts` before it can be copied, sent or recorded.
- Security invariants (M12): any user/model/search-supplied URL is fetched ONLY via
  `lib/safeFetch.ts` (`lib/fetch.ts` is for operator-configured endpoints); every API body is
  parsed with a `lib/validate.ts` schema (never `as`-casts); routes expose only `PublicError`
  messages via `apiError`; never log or echo user input, tokens, prompts, or keys. Full
  contract: "Security posture" in AGENTS.md.

## Run
```bash
npm install
cp .env.example .env     # ANTHROPIC_API_KEY and/or OPENAI_API_KEY (Supabase keys optional)
npm run dev              # landing at /, tool at /app
npm run typecheck        # tsc --noEmit
npm test                 # vitest (offline suites in tests/; no API keys needed)
npm run lint             # eslint . (flat config, non-interactive)
npm run format:check     # prettier --check . (CI-enforced)
npm run build            # must stay green
RUN_LIVE_EVAL=1 npx vitest run tests/eval.live.test.ts   # live provider eval → eval-results/
```

## Deploy (Vercel)
Import repo → set env (`ANTHROPIC_API_KEY`/`OPENAI_API_KEY`, `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_ANON_KEY`) → point `postbeacon.app` DNS at Vercel. Accounts need
`supabase/schema.sql` run once in the Supabase SQL editor.

Optional env (each degrades gracefully if unset): `SCRAPE_API_KEY` (Firecrawl, SPA scraping),
`SEARCH_API_KEY` (Tavily, grounded discovery), `SITE_URL` (comma-separated allowlist for the
post-checkout redirect; defaults to https://postbeacon.app),
`NEXT_PUBLIC_PRIVACY_EMAIL` (shown on legal pages only after inbound mail is working), and for metering/billing
`SUPABASE_SERVICE_ROLE_KEY` + `POLAR_ACCESS_TOKEN` + `POLAR_PRODUCT_ID` + `POLAR_WEBHOOK_SECRET`
(point the Polar webhook at `/api/billing/webhook`; without the secret the webhook fails closed).
The signed-out preview additionally needs the complete fail-closed set documented in
`.env.example`: `GUEST_PREVIEW_ENABLED`, a ≥32-byte signing secret, and Upstash REST
  URL/token; DeepSeek needs its separate guest-preview opt-in and the visitor's
  server-enforced pre-submit acknowledgement.

**Live (verified 2026-12-02):** Vercel project `zhengbrodys-projects/postbeacon` → **https://postbeacon.app** + www.
Porkbun DNS: apex `A 76.76.21.21`, www `CNAME cname.vercel-dns.com` (nameservers stay on
Porkbun). Merging to `main` auto-deploys production: the alias serves the latest `main`
(M27.3 and its follow-ups, first deployed 2026-12-02), so every M27 change is live.
Production env (names read 2026-11-30): `OPENAI_API_KEY`, `DEEPSEEK_API_KEY`,
`DEFAULT_PROVIDER` (openai) and `NEXT_PUBLIC_DEEPSEEK_FALLBACK` — Claude is intentionally
disabled; Supabase public config plus `SUPABASE_SERVICE_ROLE_KEY` (Sensitive,
Production-only; Preview has only the URL/anon key), so the login gate and server
metering are active; `CRON_SECRET`, `RETENTION_DAYS` (30 days),
`NEXT_PUBLIC_PRIVACY_EMAIL=privacy@postbeacon.app`; the complete guest-preview set
(`GUEST_PREVIEW_ENABLED`, signing secret, Upstash REST URL/token,
`GUEST_PREVIEW_ALLOW_DEEPSEEK`); `SEARCH_API_KEY`, `AGENT_RUNS_ENABLED` and
`AGENT_MISSIONS_ENABLED`; and an explicit `BUFFER_PUBLISHING_ENABLED=false`.
NOT configured, therefore off: Resend/event email, every Polar billing variable,
`SCRAPE_API_KEY` (no Firecrawl SPA rendering) and every Buffer OAuth credential.
The signed-out preview is live (2026-07-25 production acceptance). Eleven migrations are
installed and the unified production audit is 59/59 PASS (2026-10-27). `Pricing` stays
hidden during beta. What only the owner can switch on — and what is still NOT verified
on production — is one page: `docs/BETA-status.md`.
Redeploy: `npx vercel --prod --yes`. Push env from `.env.local`: `~/push-env.sh`.

## Status / changelog
- **2027-01-01**: **M30.4, the part with no contract change — built locally, not
  merged, not deployed.** On `m30/integration` (code at `6d799f8`, documentation commits
  on top), schema still v14, no SQL, env or dependency change, no model request. Wired
  without a contract change; the rest of M30.4 needs the owner's approval
  (`docs/M30.4-M30.7-plans.md`). (1) The update form starts from what is known
  (`lib/roundPrefill.ts`): the founder's sentence, a verified task's summary, the last
  invitation or the profile, each marked "Suggested — edit or confirm" and never
  confirmed for the founder; the question is never filled in. (2) Availability is asked
  as "Can a stranger open this today?", four answers on the four stored values; "open by
  invitation" and "announce before it is live" cannot be recorded and the form says so.
  (3) A task the founder verified has **Announce this**, which opens the form through
  the existing `originTaskId` with no answer chosen for availability. (4) Five situations
  and three screenshot ideas, form-only and not stored. (5) `lib/silenceReadout.ts`: a
  result nobody answered lists what cannot be ruled out and one smallest adjustment, and
  never says the product failed; views not recorded is reach unknown, never low.
  (6) The Agent box refuses what PostBeacon does not do (mass messages, automatic
  replies, posting for the founder, looking people up, deleting elsewhere) in one
  sentence and offers the nearest thing; before, "send DMs to everyone who liked my
  post" led to "post to X". **MindMarket walk-through** (`tests/mindmarketAcceptance.test.ts`,
  a fictional scenario, real reducer and libraries, zero requests, nothing saved as the
  example): of the fourteen steps of the brief's section 17, ten bite; four are simulated
  or absent — step 2 (the change is echoed, not understood), step 5 (the thread is
  hand-written, nothing is generated), step 10 (reply suggestions do not exist) and step
  12 (the next move is the generic follow-up choice and ignores what the feedback said).
  **Third independent review: SHIP AFTER FIXES.** One P1: the no-response note appeared
  under a reached target when the goal was clicks, visits or views (336 of 20,736
  enumerated states) and said a number "was not entered" that was; it now returns nothing
  when the judged number is above zero or the read is positive, and is hidden for posts
  from before there was a goal. Also fixed: an observed zero with unknown reach was
  headed "the main number was not measured" (now "zero recorded, reach unknown" in the
  heading, the history line and the memory line); Results had no filled button when no
  follow-up is recommended; the stage files held absolute dates (now none; the script
  stamps them from the moment it runs); two surviving mutants pinned; the fixture's
  invented score removed. Recorded, not changed: the truth check passes "It is free to
  try." when price is unknown (it predates M30; the narrow rule and its false positives
  are an owner decision in `docs/M30.4-update-to-campaign.md`). Correction to the entry
  below: M30's one-vocabulary commit changed user-facing strings ("Daily research" →
  "Daily search") in `app/api/agent-missions/route.ts`, its `tick/route.ts` and
  `lib/agentMissionServer.ts`; no behaviour, status code or contract changed, but "no
  route change" in the stage documents is true of behaviour only. 3103 offline tests in
  165 files (was 2928 in 159). Checked by the orchestrator in a browser, local and signed
  out:
  the start stage (Home, the 555-character thread with the truth check passed, "New
  update" opening the form with a suggested audience, the stranger question) and the
  silence stage; only `/api/providers` and `/api/usage` requests, no console error. NOT
  verified: the posted, after-72h and second-loop stages, "Announce this", 375 px,
  anything signed in. See `docs/M30.4-update-to-campaign.md`.
- **2027-01-01**: **M29.2 and M30.0–M30.3 — built locally, not merged, not deployed.**
  Production still serves `main` at `72c4fdc` (M29.1). M29.2 is open as PR #48; M30.0 to
  M30.3 and a new landing page are local commits on `m30/integration` (`78d9768`), never
  pushed to `main`, never deployed, with no SQL, env or dependency change, the draft
  schema still v14 and no model request made. **Audits first:** five read-only audits of
  `main` (product and UX, agent runtime, growth, data and reliability, and a browser
  reproduction of the owner's list on the example project). Every reported problem
  reproduced except two: example data reaching real storage (no write found) and the
  speed-test timeouts as an algorithm failure (0 timeouts in 7 full runs; under 28 busy
  processes 14 of 300 repeats exceeded the 100 ms bound, so the cause was a single
  wall-clock sample). Measured on `main`: the action row at 765 px on 1280×720 and about
  1356–1408 px on 375×812, with 260 words and 14 controls above it; the Agent page as 9
  steps with 8 "Open this step"; the publish dialog at 217 words and 1033 px / 1266 px;
  four different next steps on screen for one state. The data audit found no P0, 2 P1,
  11 P2 and 10 P3. **M29.2** (PR #48): Diagnose is one short page with one button and
  the agent plan is closed on Analyze; at 1024×768 on the example, 3236 → 1267 px and
  90 → 30 visible controls. **M30.0 — correctness:** `lib/nextMove.ts` `decideNextMove`
  is the one decision (one primary, labelled alternatives and later, what is being waited
  on, the Home count) and Home, Results, the agent plan, the Copilot briefing and the
  badge print it; after a post the move is to wait for the deciding check. The two P1s:
  analysing an own URL from inside the example kept `projectId: "demo"`, and an agent
  run followed the founder into another project and could start a paid generation there.
  Also: the truth check is a reducer rule, one result per check with an explicit
  correction, a regeneration keeps a published draft, another site in a saved project
  asks first, the Copilot body is an allowlist, newer-schema data is read-only, honest
  disclaimers for a regulated product pass, and a new paying-customers goal is first read
  by replies instead of "Revenue ≥ $1 within 72h". Truth-gate cost is linear: 99k
  characters of one scarcity claim 979 ms → 25 ms, 57k of one metric claim 330 ms →
  51 ms, 0 report differences on 40,000 generated drafts, no limit raised and no test
  removed. Independent review: SHIP AFTER FIXES, two P1 (one Skip on a due check removed
  the wait and recommended a new post; other post rows on Today had only "Skip") and
  five P2 (the briefing could name another move, a correction moved an old experiment
  into this week and left a row in the mirror, the disclaimer rule passed a promise made
  by exception, a cited test did not exist), all fixed with tests. **M30.1 — Home:**
  four destinations (Home, Agent, Campaigns, Results; Product is a link) derived in
  `lib/appNav.ts`, the old Progress and Review ids open Results; Home is the product,
  one "What changed since your last update?" field, one task, the week's four
  founder-entered figures ("Not recorded", never 0) and agent activity. **M30.2 —
  workbench:** the draft first, Save and Cancel, one Undo, whole versions with Compare,
  a rewrite as a proposal, "Did you publish it?" after a copy or an open, and a short
  record dialog (`components/ui/Dialog.tsx`). **M30.3 — Agent centre:** a command box
  read by a fixed keyword table, the objective, approvals, in progress and activity as
  projections of existing records (`lib/agentInbox.ts`), the nine steps and a printed
  permission list closed under "How the agent works". **Landing:** "You built it. Now
  get people to try it.", six real steps, what PostBeacon does not do; `PlatformShowcase`
  removed. Measured by the orchestrator in a real browser on the example project, draft
  ready: "Review & open X" at 599 px (1280×720), 599 px (1440×900), 621 px (1024×768),
  730 px (768×1024), and floating above the bottom bar at 390×844 and 375×812; the
  record dialog 74 words and 532 px tall at 1280×720, 95 words with the confirm button
  inside the screen at 375×812; no horizontal overflow at any of the six sizes, no
  console error, and only `/api/providers` and `/api/usage` requests. Second independent
  review (M30.1–M30.3 and landing): SHIP AFTER FIXES, no P0 or P1, ten P2 (Undo could
  write one project's text into another, "This week" showed numbers entered earlier, one
  reply counted twice, a prefill crossed projects, a read-only Agent page reported
  success, "Approve plan" confirmed a task from its title, and four more), all fixed
  with tests. Open from the two reviews: Results offers "Open the X / Twitter draft"
  while the task is "Fix this draft"; an accepted rewrite and its Undo are tagged as the
  founder's edit; a fully rewritten draft is still "Prepared by the agent"; research
  with 0 sources reads "1 model request"; `OutcomePanel` and `HistoryGuardDialog` keep
  their own modal markup; a signed-in edit has no local copy and two tabs overwrite each
  other; `/api/metrics` still counts a loop at the first scheduled result. 2928 offline
  tests in 159 files (was 2383 in 130) at `78d9768`, before the M30.4 entry above. NOT verified: anything signed in, anything
  against Supabase, any real model request, any real device; in a browser, every state
  but draft-ready, and editing, Undo, Compare, the correction form and the Agent
  surface. See `docs/M30-plan.md`, the stage documents and `docs/M30.4-M30.7-plans.md`.
- **2026-12-31**: **M29.1 — Today fits the move, not the manual** (PR #47). Measured
  first on the example project at 1024×768: Today was 2261 px tall with the "I published
  it" button at 1473 px and 33 visible controls. The header is one block; the move card
  shows the draft right after the lifecycle bar, then one status line and one action row
  (Copy draft, Edit draft, I published it, More). More holds the X composer under its
  draft-in-URL notice, De-AI, Sharpen, Regenerate and Open in Library; the Experiment
  contract, Why this draft and Share kit sit in one closed "Why this move". The week
  detail and the reminders line moved to Progress, the feedback line to Review, and the
  trial kit, daily research and scheduled publishing rows to the Agent surface
  (`placeTools` in `lib/toolStatus.ts` is the one list); an Agent row that needs the
  founder shows a pointer on Today. One build agent, one independent review (SHIP AFTER
  FIXES: the setup pointer landed a screen above its card; three smaller findings), all
  fixed. Measured after: 1226 px, the button at 781 px, 23 controls, 215 words outside the
  draft; at 375 px no overflow and 44 px controls. A blocked truth check, the counter
  states, a due check-in and the active experiment stay unfolded. Presentation only: no
  reducer, SQL, env or dependency change, no model request; 2383 offline tests (was
  2368). NOT verified: anything signed in (Copilot from More, a real save before the
  Agent jump, daily research and scheduled publishing with server state), 375 px after
  the review fixes, a real device. See `docs/M29.1-today-diet.md`.
- **2026-12-30**: **M29.0 — one navigation, and Today in the first screen** (PR #45).
  Measured first on the example project at 1024×768: Today was 3.7 screens, the "Next
  best move" heading started at 1024 px with 19 controls above it, behind a stepper, the
  agent bar, the example banner, the walkthrough card and a tab bar. Once a result exists
  there is now one navigation (`lib/appNav.ts`, `components/app/AppNav.tsx`): a sidebar
  from `lg` and a bottom bar below it with Today, Agent, Library, Progress, Review, and
  Setup; the stepper shows only on setup steps. The agent plan has its own Agent surface
  instead of sitting above Today, and the example banner and walkthrough are one strip.
  The surface is page state bound to the account, project and example flag, so it returns
  to Today when any of them changes, and a change of step or surface opens at the top.
  One build agent, one independent review (SHIP AFTER FIXES: a nav click kept the old
  scroll position; five smaller findings), all fixed. Measured after: the heading at
  387 px with 10 controls above it (the brand link, six nav items and the strip's three
  buttons), Today 2.9 screens; at 375 px no horizontal overflow and five 75×56 px bar
  targets with 13 px labels. Presentation only: no reducer, SQL, env or dependency
  change, no model request; 2368 offline tests (was 2345). NOT verified: anything signed
  in (the header row beside the sidebar, the Copilot button above the bar, a project
  switch), a real print dialog, iOS safe area. See `docs/M29.0-navigation-shell.md`.
- **2026-12-27**: **M28.1 follow-ups: contact and round fixes, and the truth gate's
  second pass** (PRs #40, #41, #42). Three build agents and an independent review agent;
  every PR was SHIP AFTER FIXES first and merged only after its fixes were attacked again.
  (1) **#41** — the Markdown export carries a round's wording in a fence hostile text
  cannot break; `Button` defaults to `type="button"`; round-card controls are 44 px below
  `sm`; `Open X` records "X opened" only when the browser returned a tab
  (`lib/openTab.ts`). A first attempt to correct a wrong device clock let a slow device
  make check-ins recordable an hour after the send; the review reproduced it and the
  correction was removed, so handoff times are exactly as before (82,652 commands on
  honest clocks, 0 differences). (2) **#40** — a contact invited with the confirmed
  round can record that round as sent from its row (a tick bound to the round's
  revision, then the round's own `mark-sent`); one link key for duplicates and "don't
  contact again" that ignores scheme, `www.`, trailing slash, fragment and twelve tracking
  parameters but keeps identifying queries. (3) **#42** — the gate reads a normalised
  copy (fullwidth, invisible and look-alike characters), compares figures by value (10k =
  10,000 = ten thousand), lets a fact carry a traction claim only when it affirms it for
  this product, and adds three narrow issues: `unsupported-social-proof`,
  `unsupported-scarcity`, `unsupported-saving`. Its first version blocked honest sentences
  about other products, product behaviour and a founder's own capacity; each is now a
  pinned must-pass test, and against main's gate the only newly blocked lines in the
  review's honest files are unsupported traction claims. 2345 offline tests (was 1787),
  no SQL, env or dependency change, no model request. Each merge deployed and the public
  paths answered 200. A signed-in pass on 2026-12-29 (no model request) confirmed a due
  24h check-in, the re-add refusals, the four truth-check issues and 44 px round controls
  at 375 px; not verified: record-as-sent from a contact row, the round export. Known and
  open: "Thousands of teams use it." and "It saves you hours." still pass; a badly wrong
  device clock on the first handoff cannot be corrected; the Copilot repair prompt does
  not describe issue codes. See `docs/M28.1-update-to-invitation.md`.
- **2026-12-27**: **M28.1 finished: contacts, check-ins, an editable guest draft, and a
  truth-gate hole closed.** Three build agents in separate worktrees, one fix agent and an
  independent review agent that wrote no code and ran three passes of executed probes;
  every PR was SHIP AFTER FIXES first and merged only after its fixes were re-attacked.
  (1) **#37** — `auditDraftSafety` checked only the first sentence matching an issue
  type, so one fact-supported metric sentence followed by "Already trusted by 10k users."
  passed for signed-in drafts in production; the metric and limitation checks now judge
  every sentence, and each metric in a multi-metric sentence needs a fact stating the same
  figure. 433 distinct gate inputs from the suite: only the hole's own cases changed.
  (2) **#36** — a round has 24h and 72h check-ins counted from the founder's own
  posted or sent record (`mark-sent` is new): replies, people who tried it and a note, all
  optional; absent is never zero, "Nothing yet" is an observed zero, "I didn't check"
  closes a check-in without an observation, an early note never counts as 24h, entries are
  never rewritten, and there is no verdict. The shared 24h/72h rule moved to
  `lib/checkpoints.ts` (48,000 comparisons against main's experiment logic, 0 differences).
  (3) **#34** — a contact can be marked "invited with this update" (a frozen copy of
  the round's change), paused, or "don't contact again" (explicit yes both ways; the card
  builds no draft request for a held contact and nothing can be recorded as sent). Held and
  invited contacts survive re-analysis. The contact prompt no longer asks for the goal's
  signal and the goal is no longer sent to the model.
  (4) **#35** — the signed-out preview draft can be edited and copied; the edit is
  truth-checked in the browser (`lib/guestDraftEdit.ts`: flattened, per sentence and as
  laid out), never leaves the browser, and is not carried into the account. The preview
  response gained one boolean (`product.regulated`). The landing page names the short
  path in How it works and the FAQ.
  1787 offline tests (was 1622), every gate green, no SQL, env or dependency change, no
  model request. Each merge deployed and the public paths answered 200; the example
  project shows both rows with no console error. NOT verified: any of this signed in on
  production, in a real browser beyond that look, or at mobile width; the contact prompt
  and #32 against a real request. Known and open: a multi-metric sentence writing "10k"
  where the fact says "10,000" is blocked; marking a contact invited does not start the
  round's check-ins; a guest limitation on its own line after an approved claim whose full
  stop was removed passes. See `docs/M28.1-update-to-invitation.md`.
- **2026-12-27**: **M28.1 — one update becomes one invitation.** A founder who
  already knows what shipped no longer needs a ranked strategy and a generated plan to
  get something to send. The **Update to invitation** card (Diagnose, and a status row
  under "More tools" on Today) takes five answers — what changed, how far it is
  (code complete / checked myself / public / used by a customer), who should try it, the
  one thing to try, the one question — and holds one **round**: a public post for X
  (only when the change is public), a one-to-one message and an optional follow-up. One
  bounded OpenAI request may draft the wording (`/api/round`: signed in, same origin, 700
  output tokens, no retry, no fallback; the goal, contacts and experiments never reach
  it), or the founder writes it by hand. `lib/round.ts` owns every transition (draft →
  confirmed → archived, each command bound to the round's revision); confirming needs
  an explicit yes and a clean truth check, and a post over 280 characters is kept whole
  and refused. Handoff is `Copy` → `Open X` → `I posted it myself`, the last being the
  founder's own report. Rounds live in `workspace.rounds` (at most 10, one open), draft
  schema v14, no SQL, env or dependency change; they are never sent to Copilot, the
  mirror tables or analytics, and re-analysis does not clear them. Four PRs (#29–#32),
  an independent review (SHIP AFTER FIXES, fixes merged with #31). One signed-in pass on
  production with one approved real gpt-4o request (2026-12-26): the card, the single
  200, reload persistence, the over-long post refusal, confirm and Copy all worked, and
  nothing was posted. It found a public change whose message said "It's not public
  yet."; #32 makes code pick the availability rule per request and refuses that wording
  on a public round. 1622 offline tests (was 1569). NOT verified: #32 against a real
  request, mobile width signed in, `Open X` and `I posted it myself` on production,
  wording quality beyond one sample. Not built: a contact linked to a round, 24h/72h
  states for a round, an editable guest preview. See
  `docs/M28.1-update-to-invitation.md`.
- **2026-12-26**: **M28.0 checked signed in on production; a stalled save is given
  up.** One pass on postbeacon.app with four approved real gpt-4o requests confirmed the
  retention line, save before leaving, the Today order, the history dialog and the
  archive ("Earlier plans" survives a reload); nothing was posted anywhere. The pass saw
  one save sit on "Saving…" with no feedback, so PR #27 gives up each save step after
  20 seconds (`withTimeout` in `lib/async.ts`), aborts the upsert, keeps the edit unsaved
  for a retry, and shows "Saving before you leave…" while a switch waits. Independent
  review, two findings fixed before merge. 1569 offline tests (was 1561). Still not
  verified on production: the final-window "not enough to judge" read, the timeout
  messages, real pages through the parse5 extractor, mobile width. See
  `docs/M28.0-protect-and-focus.md`.
- **2026-12-25**: **M28.0 — protect what the founder recorded; Today leads with one
  move.** Five product PRs (#18–#22), each reviewed by an independent agent and merged
  one at a time, plus two dependency PRs. (1) Re-analysing or rebuilding the strategy
  asks first and archives published experiments (`workspace.archivedExperiments`, newest
  50, shown under "Earlier plans" and in the export, never sent to Copilot) instead of
  deleting them (`lib/historyGuard.ts`). (2) Zero response with unknown reach reads "not
  enough to judge" and is not a losing angle; founder-typed revenue and money-naming
  verdict reasons stay out of Copilot prompts (`reasonForModel`). (3) Opening another
  project, starting a new one or signing out waits for the pending save
  (`useAutosave.flush`), and a failed save is retried. (4) Today opens with the next
  move; the weekly task, contacts, trial kit and agent task are status rows under "More
  tools" (`lib/toolStatus.ts`). (5) The project bar states the retention rule when one is
  configured. Dependencies: vite 8.4.4 (#23), and cheerio replaced by a parse5 8.1.1
  extractor (`lib/pageExtract.ts`, #24) because no fixed cheerio exists — 450,000
  generated pages matched the old output on the same parser. 1561 offline tests (was
  1526), every gate green, no SQL or env change, no model request. NOT verified: any of
  it signed in on production, any real page through the new extractor. Known parser
  difference: an unclosed element inside an SVG title empties the extract (about 0.1% of
  fuzzed pages). See `docs/M28.0-protect-and-focus.md`.
- **2026-12-08**: **M27.4 — first-run fixes: what the production pass found, fixed.**
  Three build agents in separate worktrees, an independent review agent with executed
  probes on the real page, two fix agents, a second review (SHIP). (1) A navigation button
  is never the conversion goal: `lib/conversionGoal.ts` strips ornaments and refuses
  labels that only open the product, sign in or lead to a reference page, including when
  the verifying quote is that button; the goal stays unknown and the founder is asked
  (analyze prompt a6). (2) On Analyze the URL field comes before the nine-step plan.
  (3) A reload returns a signed-in founder to the open project: the browser keeps only
  `{userId, projectId}` (`lib/openProject.ts`), decided once per page load, never across
  accounts, never in the example or a guest handoff. (4) Opening a project is not a save:
  autosave waits for the first difference from the loaded state, so `updated_at` means
  edited, not visited. (5) The sign-in spinner could stick when the session arrived last
  (hit once on production); the settled identity is now state. (6) Contact drafts give
  what the person said as something they said; a non-blocking hint flags "I see your
  post". 1521 offline tests (was 1353), every gate green, no SQL, env or dependency
  change. Measured on production 2026-12-12 with two real requests: the same page now
  gives goal Unknown and asks the founder; the same contact need now opens with what the
  person said, though the product sentence and the question are still weak. See
  `docs/M27.4-first-run-fixes.md`.
- **2026-12-08**: **First signed-in production pass over M27, and the reload bug it
  found.** Three real gpt-4o requests on postbeacon.app (`ab16cc7`): Analyze, one
  weekly-task proposal and one contact draft all returned 200 and survived a reload from
  the account. The pass found a real defect: reopening a project marked the waiting
  proposal as changed and locked Confirm, because `PROJECT_LOADED` replaced a goal the
  page had only suggested with a founder-confirmed fact stamped at load time — which
  also promoted an unconfirmed goal. A reload now keeps the saved goal fact (1353 offline
  tests). Recorded and open: the page's button label "Launch app →" became the
  primary goal, one 15-second spinner on first load, reload lands on an empty Analyze
  step, the URL field is below the fold, and signed-in mobile is still unchecked. See
  `docs/BETA-status.md`.
- **2026-12-01**: **M27.3 — draft quality: honest copy passes, invented results and
  promises do not.** Built by three parallel agents in separate worktrees, attacked by an
  independent review agent, fixed, re-reviewed, then shipped. (1) Contact drafts: the
  prompt lost its parrot-able example question and may not imply the product fixes the
  person's problem unless a verified fact says so; code blocks an assured outcome no fact
  states ("It will fix that") and quotes the phrase, while an implied purpose or a repeated
  closing is a non-blocking hint. (2) `lintVoice` is whole-word and inflection-aware
  (leverages, seamlessly, game-changing) with literal-sense exemptions, and the workbench
  shows a non-blocking "Sounds like marketing copy" hint live (`VoiceHint`, prompt g6).
  (3) The Truth Gate's result check covers elapsed-time, counted-response, "our tests
  show", "early results" and "since launching" phrasings per sentence, and a narrow new
  issue blocks absolute promises (guaranteed, risk-free, never fails, 100% uptime) no fact
  states. (4) Copilot prompts carry a code-computed list of experiments with a recorded
  outcome; any copy-producing request gets the goal and signal only, never the target or
  window; the strategy prompt gets labelled sentences instead of a raw contract (s3). The
  review's first verdict was SHIP AFTER FIXES: six executed false positives in blocking
  checks (bare "100%", curly-quote negations, the honest disclaimer "I can't promise it
  will fix that", capability and builder-story sentences, product-behaviour sentences, the
  Copilot repair button still receiving the target) — all fixed and pinned by tests;
  second verdict SHIP. 1322 offline tests (was 1095), typecheck, lint, format and build
  green; browser-verified at desktop and 375 px. Two real gpt-4o requests: two contact
  messages with distinct person-specific closings and no promise, the unrelated person
  left out; one X draft at 277 characters, truth and voice clean. No SQL, env, dependency
  or schema change. The reviewer's three deferred findings (whole-sentence exemptions,
  a narrow problem object, a negation window that crossed "and") were fixed the next day
  with 30 more tests (1352 total). PR #8 was merged while the CI dependency audit was red
  on newly published advisories; PR #9 patched them (next 15.5.29, 0 vulnerabilities) and
  was the first full CI run over this milestone. Still open: unchecked Copilot reply
  prose, soft capability claims, present-tense promises. See
  `docs/M27.3-draft-quality.md`.
- **2026-11-29**: **Two fixes from the first real contact draft** (PRs #6, #7). One
  approved real `draftOutreachMessages` request exposed a blocking bug: the Truth Gate read
  "I built PostBeacon" as brand impersonation, so an agent-drafted message could never be
  marked sent for a project in brand voice. A contact message is always sent by the
  founder, so the check now reads it in founder voice; reported results are still refused.
  The prompt was then tightened — open with one detail the person actually stated, never
  make a fact stronger than its words, use "I" and never "we", end with a question
  answerable in one line — and a second approved request (2.4 s, gpt-4o) came back clean
  and passed the gate with the project in brand voice. Recorded and NOT fixed: "I built
  PostBeacon to help with this" can read as a promise no fact supports, and the closing
  question is the prompt's own example word for word, so every message may end the same
  way. One draft is one sample; it shows the old failures did not repeat, not how often
  they would. See `docs/M27.2-outreach.md`.
- **2026-11-28**: **M27.2 — people to contact: the agent drafts, the founder sends.**
  A **People to contact** card on Diagnose and Today (`lib/outreach.ts`, `/api/outreach`,
  `OutreachCard`): the founder adds a person (own label, optional public link, the need
  they described) or takes one from a research source whose quote was really found; one
  OpenAI request drafts up to five short messages from verified facts only; the founder
  edits, copies, sends by hand and records sent / reply. A message that reports an
  unverified result, keeps a `[Name]` placeholder or runs too long cannot be copied or
  recorded. PostBeacon sends nothing and searches for nobody; the label and link never
  reach a model. Stored in `workspace.outreach` (≤20), so owner-only RLS, export,
  deletion and retention already cover it — no migration. The same release made the
  **Marketing agent plan** visible (`lib/agentPlan.ts`, `AgentPlanCard`): every step with
  its owner (agent or you), status, next action and model-request count, research included,
  and one explicit start can run ranking and drafts in a row (`useAgentRun.ts`, nothing
  persisted, a reload ends the run). `docs/BETA-status.md` is the new one-page answer to
  "what can a founder do today": live, deployed-but-off, and what only the owner can
  switch on.
- **2026-11-27**: **M27.1 — one reviewed, verifiable weekly task on Today.** Today (and
  Diagnose, right after analysis) opens with **This week's task**: the founder gives the
  user pain, the success signal (prefilled from the Success Contract) and the hours
  available; one bounded model request proposes exactly one task with cited verified facts,
  smallest scope, acceptance scenarios, test requirements, assumptions, non-goals and
  unknowns. The founder confirms or edits or writes it by hand, copies a **Build Brief**
  for Codex / Claude Code / Cursor, logs progress, then records a result per acceptance
  scenario — and only the founder can mark it verified: the card says plainly that
  PostBeacon inspected neither the product nor the repository. `lib/weeklyTask.ts` owns
  every transition (the model returns a proposal, never state); the request budget pins
  prompt + data under 6,500 characters even with a 60-fact ledger. Closing or abandoning a
  task frees the slot and leaves a one-line history. Draft schema v13 rides existing
  project JSON — no SQL. A founder can now go URL → facts → goal →
  weekly task → Build Brief in two model requests without building a channel strategy
  at all. See `docs/M27.1-weekly-task.md`.
- **2026-10-27**: **Production SQL installed; release accepted with Buffer OFF.** The
  owner's five approved migrations (C.4 workspace ownership + atomic usage, C.5 Buffer
  connections / deliveries / data rights) were installed in the production project in
  ownership → usage → connections → deliveries → data-rights order.
  The unified audit is **59 PASS, zero FAIL** (base 9, workspace ownership 7, usage 4,
  Buffer connection 8, delivery 8, data rights 5, Agent 8, mission 10). Revision `ec6e29b`
  is READY at postbeacon.app; nine signed-out HTTP probes pass and the five-minute
  error/fatal scan is empty. The C.5 feature itself — approved Buffer scheduling to X
  and LinkedIn — is implemented and deployed **default-OFF**: exact canonical
  draft/account/UTC review, short-lived explicit approval, one scheduling attempt, OAuth
  PKCE + owner/browser state, AES-GCM server-only grants, rotating refresh leases,
  duplicate-content guard, atomic user/account/global limits, and export that excludes
  vault/OAuth keys. `BUFFER_PUBLISHING_ENABLED=false` is explicit in production with no
  OAuth credentials installed; real OAuth and one real approved post remain owner gates.
  This was never real publication. See `docs/M26.C5-approved-buffer-scheduling.md`.
- **2026-10-26**: **C.3 beta released; the persistent agent is on, daily search is
  fail-closed. C.4 hardening accepted locally.** Production has `AGENT_RUNS_ENABLED=true`
  and `AGENT_MISSIONS_ENABLED=true`, both agent migrations installed (base 9 + agent 8 +
  mission 10 audit rows PASS), and Vercel confirms the authenticated mission tick once
  daily at 12:00 UTC — but `SEARCH_API_KEY` is absent in this project, so effective
  daily missions stay unavailable by design rather than guessing. (Superseded the same
  afternoon: the owner saved `SEARCH_API_KEY` as a Production secret and one bounded task
  ran one search and no model request; see `docs/M26.C3-daily-research-pilot.md`.) A dedicated synthetic QA
  project completed exactly one product-led `gpt-4o` task; published executions remain
  zero. The tested draft repeated its opening and exposed an inline fact ID, so editorial
  review stayed required rather than claimed publication-ready. C.4 (same day, local)
  closed a confirmed cross-owner workspace-parent attachment and racy fail-open daily
  usage, plus silent dispatcher outages, stale A→B→A busy locks and partial
  fail-open account config; autonomous source fetching now permits at most two approved
  same-origin redirects with per-hop SSRF/DNS checks. See `docs/M26.C3-daily-research-pilot.md`
  and `docs/M26.C4-beta-hardening-and-distribution.md`.
- **2026-10-25**: **C.3 daily research pilot (local) + C.2.2 CMO Brief and trial kit
  (released).** Today gained explicit query/domain delegation with separate search and
  OpenAI approvals, revision and 30-day expiry, Check now and Pause — no automatic
  posts, no automatic contacts, no standing DeepSeek fallback, shared atomic budgets, owner
  isolation, and export/delete coverage. C.2.2 shipped the editable audience/task/feedback
  **CMO Brief** → review → dual confirm → matching Today draft, with
  product-led invitations requiring verified facts, reviewed-context and banned-claim checks
  guarding real draft identities, and canonical queue state driving step feedback.
  Production investigation that day confirmed the agent tables were still absent (eight
  audit rows FAIL), which is why installation came separately on 2026-10-26.
- **2026-10-24**: **C.2.0 bounded agent runs (code released, execution OFF) + C.2.1
  assisted publishing handoff + the approved dependency migration.** Flag-closed
  owner-scoped agent tasks with a composite project-owner FK, transactional user/global UTC
  daily reservations, one fenced worker attempt, explicit pre-model resume and cancellation
  fencing; completed jobs still require manual review before the dual-confirm queue. The
  code shipped with no `AGENT_RUNS_ENABLED` variable in production, and the new agent
  routes returned 401 / 403 as expected. C.2.1 added a fixed-origin X single-post composer
  prefill behind the current Truth Gate with conservative length limits, no truncation and
  an explicit draft-in-URL disclosure — opening the composer never records a publish or
  consumes an experiment, and every other channel stays copy-and-open. Dependencies moved
  to **Zod 4 and OpenAI SDK 7** under an approved migration with installed-SDK wire
  regression tests. See `docs/M26.C2.0-bounded-agent-runs.md`,
  `docs/M26.C2.1-assisted-publishing-plan.md`, `docs/M26.C1-dependency-migration.md`.
- **2026-10-11**: **M26 A/B — calibrated learning and continuous experiments** (plus
  C.1 source-backed trials, deployed 2026-10-12). Unknown or unavailable observations no
  longer become zero; invalid tests keep their history without becoming losing memory;
  channel-specific signals, custom labels and 72h deltas lead Measure. Angle memory is
  rebuilt from eligible FINAL Outcome reads and distinguishes early / repeated /
  conflicting evidence instead of promoting a promising read into a win. Explicit follow-up
  confirmation creates an independently identified planned test, preparation appends a new
  draft, and publishing consumes the queue atomically; changed held conditions downgrade a
  comparison to exploratory. Publish freezes audience, voice, facts, draft and success
  rule. C.1 added bounded explicit-source research with provenance and budgets
  (`lib/opportunityResearch.ts`, `/api/opportunities`) — one model request, no automatic
  fallback, no autonomous publishing. Schema v10/v11 on existing project JSON; no SQL.
- **2026-08-12**: **M25.3 — Prepare and Publish are auditable.** The primary draft opens
  with one **Experiment Contract** assembled from canonical profile, recommendation and
  Success Contract state: audience/venue, one tested Hook, the held-constant angle and the
  exact 24h/72h decision rule. Hook selection emits a visible before/after receipt. `Why
  this draft` exposes only recommendation-cited Fact IDs, the deterministic catalog rule,
  the selected angle and explicit inference warnings — missing legacy evidence stays
  missing. A blocked Truth Gate now opens a tightly scoped Copilot repair request, and the
  existing proposal/confirm boundary shows Hook and Body diffs, preserves the original and
  reruns the deterministic gate. A lightweight Share Kit gives three ordered screenshot
  jobs, focus notes, alt text, a redaction reminder and bounded X/LinkedIn copy.
- **2026-08-10**: **M25.2 — Strategy is one executable decision.** Strategy no longer
  opens with a report and four preselected channels: a deterministic projection selects
  exactly one recommendation by computed score, canonical catalog order and platform ID,
  and the first card exposes venue provenance, best move, goal fit, a labelled effort
  estimate, stored risk, the Success Contract signal and the factual reason #1 outranks #2.
  `Prepare this experiment` sends one platform to generation; top-three comparison, all
  ranked channels and the full narrative become secondary disclosures. Replacement cannot
  leave zero or multiple choices; old multi-select projects focus their highest-ranked
  selected channel and historical multi-channel plans stay unchanged.
- **2026-08-04**: **M25.1 — compact Diagnose + a real Success Contract** (and **M25.0**,
  same day, the **visible evidence boundary**). Diagnose now opens with Product, Audience,
  Main value, Primary goal and deterministic verified/inferred/unknown counts, with quotes,
  source coverage and the full Fact Ledger under one `Review all evidence` disclosure.
  Primary Goal became real: the founder picks a primary signal, optional baseline,
  meaningful minimum result and 24h/72h window; one validated contract feeds Strategy,
  generation, Copilot, Today and export, and the reducer snapshots it onto every published
  Experiment so later goal changes cannot rewrite history. Verdict reads that stored target
  (reached / baseline-improving / early / unmeasured / final-miss, each explaining its
  rule); pre-v9 experiments keep the legacy rule instead of a fabricated target. M25.0 made
  signed-in Analyze return and persist a server-authored receipt (validated/fetched source
  counts, static vs rendered, truncation, final URLs, fact statuses, actual
  provider/model/fallback), let operators add up to four Pricing/Docs/Changelog/GitHub
  pages through the existing SSRF policy with no adjacent-page crawling, and made
  multi-page fact verification find the exact corpus containing each quote. Draft schema
  v8/v9 on existing JSON; no SQL.
- **2026-08-02**: **M24.1 — correct experiment history and safe tracked links.** Each
  new Outcome owns the deterministic Verdict produced at that checkpoint
  (`lib/experimentHistory.ts`); `Experiment.verdict` is only the latest compatibility
  summary, so Timeline, export, lifecycle and Copilot stop projecting a 72h read backwards
  onto 24h. Unrecoverable pre-v7 reads are labelled "Historical final verdict —
  checkpoint unavailable" and never fabricated into old rows. Live-post URLs cross one
  absolute HTTP(S)-only input/render/mirror seam (`lib/trackedUrl.ts`), so `javascript:`,
  `data:`, `mailto:`, relative and protocol-relative values stay inert. Publish task
  identity became draft-specific (`post:<platform>:<index>`), so a generated variant on the
  same channel can become its own experiment. The additive `outcomes.verdict jsonb`
  migration deliberately backfills nothing.
- **2026-07-25**: **M24 — guest-preview acceptance + privacy-safe product metrics.** The
  live guest route passed a fresh production run (one truth-checked channel and draft with
  real provider provenance), same-visitor repeat limit with `Retry-After`, DeepSeek
  acknowledgement rejection and cross-origin rejection — so the signed-out preview is
  live, not merely deployed. First-value and execution stages now emit a fixed cookieless
  Vercel funnel through one central guard that permits only provider/checkpoint/mode/source
  enums and structurally drops URLs, content, identities and outcome values
  (`lib/productAnalytics.ts`). A `CRON_SECRET`-gated `/api/metrics` reads only keys and
  timestamps from the existing normalized mirrors and returns aggregate saved → plan
  → publish → measure → learning-loop conversion, current/prior 7-day
  activity, returned users and completed loops; sub-10 baselines are labelled directional
  and it fails rather than truncating. Manual early reads never inflate completed loops.
- **2026-07-21**: **M23 — first value before the full report.** Public positioning now
  leads with verified facts → one experiment → manual publish → measured result → next move,
  including metadata and OG. Signed-out users can receive one best channel and one
  truth-checked draft through a new fail-closed preview route: same-origin + SSRF policy,
  signed random visitor token, atomic persistent visitor/global quota before any scrape or
  model call, provider provenance, no project write and no URL/content/IP/UA/fingerprint in
  the quota store. Provider routing and any DeepSeek risk appear before submit, with the
  acknowledgement enforced server-side. A canonical source receipt prevents stale results;
  browser waiting can be stopped after 90s with honest quota copy. A separate one-hour
  browser handoff uses a 30-minute, one-time callback nonce, then requires an explicit
  continue action and clears on account switches. The fictional demo
  now walks through the real Prepare→Publish→Measure→Learn projections without model calls,
  publishing or autosave; live generation controls explain the boundary instead. Privacy,
  vendor inventory, FAQ and operator env contract were synchronized in
  `docs/M23-first-value.md`. 368 offline tests, typecheck, lint, format and production build
  are green. Browser-verified on desktop and 375 px: no horizontal overflow, ≥44 px primary
  onboarding controls, the complete four-step state transition, reload-to-canonical demo,
  SSRF rejection before work, deployment-aware privacy copy and zero console errors.
- **2026-07-15**: **M22 — generation quality quantified.** The live golden eval now runs
  the M20/M21 truth gate and character budget over every generated draft and reports
  truth-gate clean rate, issue-code distribution and the single-fit / thread-only /
  UNPOSTABLE split per provider (openai content sample widened to 4 fixtures). Live run
  (openai + deepseek, 20 drafts): **zero unpostable X drafts** on either provider — the
  M21 prompt contract holds, so no generation-side retry was added (decision recorded:
  a retry would hide gate failures the product intentionally surfaces as editable,
  regeneratable drafts). deepseek writes long (10/12 X drafts need the thread path —
  the workbench's amber hint covers exactly this); the tightened metric gate catches
  real fabrication in the wild (unsupported-metric/brand-impersonation/
  unsupported-limitation seen on 61% of deepseek drafts, 25% of openai drafts, all
  blocked from Copy/publish until repaired). Voice lint (seamless/leverage/unlock)
  remains the weakest content metric — noted for a future voice.ts pass, no code
  change. eval-results/report.{md,json} carry the new sections.
- **2026-07-15**: **M21 — executable platform contract + tighter truth gate.** Pre-launch
  audit first (docs/M21-product-system-audit.md: journey map, state flow, P0–P3 findings
  with file/repro evidence, confirmed-vs-hypothesis split). Two P1s fixed: (1) the
  unsupported-metric gate missed the abbreviation formats models actually fabricate —
  "10k users", "1M downloads", "$50k in revenue", "2k+ signups", "40% of teams" all
  passed; the matcher now handles magnitude suffixes, currency prefixes and "% of"
  linkage while ledger-confirmed numbers still pass. (2) X posts had no character
  contract anywhere (prompt, code or UI) — the demo's own single post was 389 chars and
  unpublishable. PlatformDef gains charLimit (twitter 280, threads 500), the generate
  prompt states the hard limit, and contentSafety adds an over-limit gate that blocks
  only truly unpostable drafts (a blank-line thread whose every segment fits stays
  executable); the workbench shows a live three-state counter (fits single / post as a
  thread / too long) and the demo post was rewritten to 273 chars. Also fixed: "Open
  platform" no longer claims success when the popup was blocked, and CLAUDE.md regained
  the M20 sections it had lost (contentSafety/projectIdentity map rows, M20 doc line and
  changelog). 14 new tests incl. a demo-passes-its-own-bar suite; 333 offline tests,
  typecheck, lint, format and production build green. Browser-verified on desktop and
  375px mobile: counter states, over-limit blocking with exact excerpt, "10k users"
  flagged, thread hint with Copy enabled, zero console errors. Deferred with evidence:
  sub-32px secondary touch targets (P3, needs a design pass).
- **2026-07-15**: **M20 — truthful execution.** A real MindMarket run exposed fluent but
  invented founder identity, anecdotes, testimonials, traction, limitations and a demo-link
  placeholder. Publisher voice is now explicit (brand-safe default or founder); analyze/generate
  prompts forbid those inventions and code strips impossible first replies from non-thread
  channels. More importantly, every draft now runs a deterministic last-mile truth audit beside
  the copy: the exact issue and repair are visible, while Copy, Copy all and every experiment
  entry point stay locked until it passes. Today now opens Copilot on the same channel instead
  of silently defaulting elsewhere; thread-only actions hide when structurally invalid. Result
  check-ins add one-click observed zero response without conflating empty with zero. Duplicate
  saved-project names now show hostname + updated date. The Fact Ledger accepts an exact
  page-verified claim when a model paraphrases only its evidence field. 10 new tests; 319 offline
  tests green.
- **2026-07-14**: **M19 — interactive execution workbench.** Today now keeps the
  recommended post inside the dominant action card: switch hook/draft variants, edit,
  copy, open the known platform destination, regenerate or ask the Copilot without
  navigating through the report. Every click produces nearby status feedback. Confirming
  a manual publish creates a visible receipt, an active-experiment card and a shared
  **Prepare → Publish → Measure → Learn** lifecycle with a live 24h/72h countdown. Founders
  may record a real early signal immediately; it returns an inline deterministic read and
  next actions but cannot inflate the completed-experiment metric before a scheduled
  checkpoint. Due results use the same inline card and replace the form with the verdict.
  Progress projects the current lifecycle; Learn & next replaces empty scoreboards with
  actionable record/prepare controls. No auto-posting, metric fabrication, new SQL or
  parallel state. Desktop/mobile browser verification covered edit, copy failure feedback,
  publish receipt, early-result verdict, Progress and Learn. 8 new tests; 309 offline tests,
  typecheck, lint, format and production build green.
- **2026-07-14**: **M18 — report → growth workspace.** Product contract first
  (`docs/M18-growth-workspace.md`). The same founder now moves automatically from **Launch
  mode** (no measured publish yet) to **Growth mode** (first experiment created). Today became
  a command center with exactly one visually dominant **Next best move**, why-now/time/goal,
  a contextual Copilot entry that prefills the current move without auto-sending, and up to two
  alternatives behind disclosure; the report is now **Strategy Library**, with Progress and
  Weekly Review secondary. A concrete primary growth goal is mandatory; “Help me decide” maps
  stage to a real deterministic goal instead of vague prompt text. Draft schema v6 persists an
  explicit per-project event-email preference. In-app 24h/72h/review reminders stay always on;
  optional Resend delivery is CRON_SECRET-gated, fails closed until every env is set, derives
  only due events, uses Resend idempotency keys plus existing tasks as its delivery ledger, and
  remains off in production. Desktop/mobile browser verification covered action hierarchy,
  alternative disclosure, contextual Copilot, and Launch→Growth; zero console errors. 11 new
  tests; 301 offline tests green.
- **2026-07-13**: **Project-wide bug audit + public README.** Architect pass over
  the whole codebase (baseline: 283 tests green, madge no cycles, zero
  TODO/console). Fixed four real issues: (1) **pasted outcome metrics poisoned
  state** — "12,000" in the results panel became NaN (`Math.max(0, NaN)`),
  silently mis-verdicting the experiment, serializing to null, and then
  **400-ing every later copilot call** for that project; new `parseMetric`
  (lib/coerce.ts) strips separators and rejects non-finite values at the
  source, and the copilot workspace schema's new `metricSchema`
  (null→undefined) stops historical bad data from locking copilot out.
  (2) **Plan export dropped the learning loop** — Markdown/JSON export (the
  ONLY egress for anonymous users) omitted experiments/outcomes/memory;
  ExportSnapshot now carries workspace+memory, Markdown gains an "Experiment
  log" section, wired app page → ResultsView → PlanReport. (3) buildBriefing
  keyed on review suggestion COPY ("no experiment yet"); WeeklyReview now
  exposes structured `unprovenChannel`. (4) sliceJson's error message embedded
  model output — now static (log-hygiene defense in depth). README rewritten to
  the current product (trust layer, workspace, action engine, privacy posture,
  badges, accurate env table); stale claims removed ("bring your own key" era
  copy was already gone; roadmap no longer lists effect tracking, shipped in
  M15). +8 tests (290 offline). Browser-verified: demo publish → timeline →
  export buttons, zero console errors.
- **2026-07-13**: **M17.6 — production project-save contract repair.** A real signed-in
  save exposed `PGRST204`: the production `projects` table predated M11 and its PostgREST
  schema did not contain every field used by the browser upsert (most likely `meta`). Added
  an idempotent, data-preserving migration that installs the full mutable save-column contract
  and explicitly reloads the PostgREST schema cache; `schema.sql` now repairs every historical
  project column instead of only the latest one. The production audit gains an eighth,
  11-column save-contract check so valid RLS/FKs can no longer hide column drift. The UI now
  names a safe missing column for `PGRST204` without echoing arbitrary database detail. Code is
  ready; production remains pending until the operator runs the M17.6 migration and confirms
  all eight audit rows PASS.
- **2026-07-13**: **M17.5 — private-beta truth + save/export hardening.** Public
  Privacy/Private-beta-use/Data-vendors pages now describe only current behavior: removed
  company entity, paid-plan, governing-law and liability placeholders; dormant vendors and
  billing rows render only when actually configured. Project saves no longer fail silently:
  the UI shows a bounded failure state, localStorage failure is detectable, and account export
  first waits for the current project to save (or stops instead of downloading a misleading
  empty file). M15 acceptance boxes and the retention GET-only doc were synchronized.
- **2026-07-13**: **M17.4 — beta account boundary + production policy.** A same-browser account
  switch could leave the previous account's in-memory plan visible even though Supabase RLS correctly
  isolated saved rows. Auth identity changes now hard-reset the flow and local draft; autosave keys
  its decision to the verified user id, with pure transition tests. Production uses OpenAI primary +
  DeepSeek only (Claude disabled), with an explicit public beta opt-in and China/training-uncertainty
  disclosure for automatic DeepSeek fallback. Retention is configured for 30 days; commercial UI
  and Polar billing remain off during beta.
- **2026-07-13**: **M17.3 — privacy-safe provider resilience.** Production Copilot 500s were
  traced to Claude returning 401 (invalid/revoked key); no-user-data probes confirmed OpenAI and
  DeepSeek remained healthy. `generateJsonMeta` now retries auth/credit/rate-limit/network/5xx and
  invalid-structured-output failures through another configured **clear-policy** provider, records
  `fallbackFrom`, logs only provider/status categories, and returns a useful 503 if every safe option
  fails. HTTP 400/content-policy rejection never fails over; at that milestone DeepSeek was not an automatic target.
  Successful fallback becomes the browser flow's new primary, and Copilot visibly names the switch.
  Picker, feedback warning, FAQ, Privacy, Terms and Subprocessors all disclose that a failed primary
  may already have received the prompt before a retry. Added dedicated failover/privacy tests.
- **2026-07-13**: **M17.2 production-schema + first-value follow-up.** The first production
  audit exposed a real deployment drift: only 2/10 expected FK cascades existed, so the app was
  correctly degrading to authoritative `projects.meta.workspace` while the four normalized M15
  tables were absent. Added an atomic production repair migration (workspace tables, owner RLS,
  cascades, service-role-only transactional deletion RPC) and replaced the three easy-to-misread
  audit result sets with one seven-row PASS/FAIL report where missing objects fail explicitly.
  Account deletion now uses the transaction RPC before removing the auth user, with a tested
  pre-migration fallback. Today adds a locally derived Plan ready → First post → First learning
  activation path, making first value visible without collecting cross-user analytics. Production
  `DEFAULT_PROVIDER` changed from DeepSeek to Claude; DeepSeek stays opt-in. Production migration +
  re-audit confirmed all user-data boundaries and found only the pre-M12 `webhook_events` ledger
  missing; a second minimal transactional migration repaired it, and the final seven-row production
  audit is all PASS. `privacy@postbeacon.app` is published and its Porkbun forwarding path passed an
  external inbound delivery test (replies use the founder mailbox address until hosted mail exists).
- **2026-07-13**: **M17.1 privacy follow-up.** An unclear-policy provider can no longer
  outrank a configured clear-policy provider through `DEFAULT_PROVIDER`; DeepSeek remains an
  explicit per-run choice (or usable when it is the only configured provider). Legal pages now
  support a monitored `NEXT_PUBLIC_PRIVACY_EMAIL` with a GitHub fallback until inbound mail is
  tested. Footer copy distinguishes PostBeacon's no-training commitment from the selected AI
  provider's separate policy. Production notes corrected: Supabase login + service role are
  enabled, with the service-role secret restricted to Production and absent from Preview.
- **2026-07-12**: **M17 — Privacy & trust foundation** (engineering + draft copy for
  LEGAL REVIEW, not legal advice; full data-flow map, per-category inventory
  (purpose/legal-basis suggestion/retention/region/deletion/subprocessors), threat
  model, and 10 open counsel questions in docs/M17-privacy-trust.md). (1) Single
  source lib/privacy.ts (inventory, subprocessor list, per-provider API-data notes,
  retentionDays) renders /privacy, /terms, /subprocessors (components/legal/
  LegalShell, marked "beta draft — under legal review", footer/sitemap-linked), the
  model-picker notes, AND the provider ordering — public claims can't drift from
  code. (2) Contextual notices: URL step ("page fetched server-side + sent to
  {model}; draft stays in this browser"), sign-in consent lines (AuthScreen +
  compact SignIn), copilot feedback-paste warning (amber for unclear-policy
  providers), footer "No auto-posting, no training on your content". (3) FAQ fixed:
  "Bring your own API key" removed (untrue — keys are server env), localStorage
  persistence stated honestly, DeepSeek listed, "profile+feedback go to the selected
  provider" stated. (4) Provider policy posture: PROVIDER_PRIVACY marks DeepSeek
  clearPolicy:false (China processing, training not clearly excluded) → never the
  code default (availableProviders orders clear-policy first; DEFAULT_PROVIDER env
  stays an explicit operator override and the UI still shows the caution).
  (5) Data rights: "Discard draft" now truly clears localStorage; GET
  /api/account/export (bearer, RLS-scoped user client — works without service role)
  downloads projects/campaigns/experiments/outcomes/tasks/entitlement as JSON; POST
  /api/account/delete (typed-phrase zod confirm) wipes all six user tables
  child→parent then auth.admin.deleteUser — FAILS CLOSED 503 without service role;
  delete-project × is confirm-gated (FKs cascade the workspace); ProjectBar "Data &
  privacy" menu (export / type-DELETE account deletion / privacy link).
  (6) Retention: /api/retention (503 without CRON_SECRET, 401 wrong bearer,
  {enabled:false} until RETENTION_DAYS set) sweeps stale projects + webhook ids;
  vercel.json daily cron; /privacy renders the same env so policy self-updates.
  (7) No cross-user training/aggregation by default — stated in Privacy+Terms with
  the future opt-in contract (separate, explicit, revocable, de-identified, minimum
  cohort). (8) Log hygiene: repo had zero console.* calls; now locked by eslint
  no-console (app/components/hooks/lib) with lib/log.ts logError/redact (emails,
  query strings, Bearer/JWT/sk- tokens, newline collapse, 300-char cap) as the only
  sink, used by the new routes. 28 new tests (257 total): schema-coverage proof that
  every table is wiped-or-documented, FK-safe delete order + abort-before-auth-user,
  export completeness incl. meta-carried memory, retention gates/cutoff/sweep,
  redaction, provider ordering + privacy-source consistency. Verified in browser:
  all 3 pages render (incl. dynamic retention copy), FAQ/footer fixed, auth-screen
  consent line, DeepSeek amber warning on feedback paste; curl: export/delete 401
  unauthenticated, retention 503 unconfigured. Known limits for counsel at that milestone included
  the contact and provider-default decisions; both were resolved on 2026-07-13. Governing law +
  liability placeholders and provider-policy summaries still need counsel review.
- **2026-07-12**: **M16 — Copilot as an auditable CMO action engine** (design contract first:
  docs/M16-copilot-actions.md; still ZERO auto-posting — no posting tool exists in the
  schema). (1) Nine structured tools (ask_clarifying_question, propose_next_actions,
  update_positioning, update_channel_priority, create_experiment, generate_variant,
  record_outcome, diagnose_outcome, stop_or_continue_channel); the model returns
  {reply, actions} and NEVER mutates state — lib/copilotActions.ts is the hard boundary
  (strict per-tool zod, unknown tools dropped, platform/experiment ids checked against real
  objects, ≤5 actions/reply; record_outcome has no metric fields so numbers can't be
  fabricated into state). (2) UI: every proposal is an ActionCard with diff (old→new),
  rationale, verified-evidence chips, plain-language impact line, Apply/Dismiss; stop /
  priority-downgrade / overwriting hand-edited fields arm a second confirmation
  (userEditedFields tracked via origin-tagged reducer patches). (3) Evidence is
  recomputed server-side: refs that don't resolve are dropped+counted; confidence
  grounded/unknown is code-derived; unknown → the model must say so and attach a
  validationExperiment. (4) Product Memory (draft v5 + meta.memory, lean by construction):
  tone, banned claims, auto-appended winning/losing angles (citing experiments),
  accepted/rejected rewrite summaries, userEditedFields — chat transcripts are never
  stored; facts/outcomes referenced from their existing sources, not duplicated.
  (5) Proactive briefing on panel open — deterministic (lib/today.buildBriefing): today's
  actions+budget, due 24h/72h collections, weekly loops + best angle, next-experiment chip;
  zero model calls, zero latency. (6) Audit log (workspace.auditLog, cap 100):
  applied/rejected/blocked per proposal with destructive flag + evidence verified/cited;
  Audit view in the panel. (7) Injection defenses: pasted text delimited «» and declared
  data, validator refuses minted verbs/fabricated ids, human confirm is the only
  state bridge. 24 new tests (schema boundary, metric smuggling, evidence re-verification,
  destructive detection, apply mapping purity, memory transitions, v5 migration, prompt
  contract). Verified live in the browser (deepseek): briefing, grounded action cards with
  evidence chips (experiment/memory/post/fact refs), destructive two-step (state provably
  unchanged until confirm), prefilled publish dialog with cancel ⇒ no experiment, audit
  entries persisted. 229 offline tests, all gates green.
- **2026-07-12**: **M15 — Launch Workspace: from one-shot report to a continuing loop**
  (PRD + state diagram + acceptance criteria written first: docs/M15-workspace.md; still
  ZERO auto-posting). (1) Intake: Diagnose step now asks goal/stage/assets (M13 questions)
  + launch date + weekly time budget (new LaunchSetup card; all skippable). (2) Post-
  generation home is **Today** — ≤3 derived action cards (why-now, est minutes, linked
  drafts, done/skip) with a weekly-budget line; the full report moved intact under
  "Full plan" (Today · Full plan · Timeline · Review nav, progressive disclosure).
  (3) Marking published opens a prefilled dialog → creates an **experiment**
  {platform, community, angle, variant, publishedAt, trackedUrl, hypothesis}. (4) 24h/72h
  check-ins surface on Today (+nav badge): impressions/replies/clicks/signups/revenue/
  qualitative paste — manual only, absent ≠ 0. (5) Saving outcomes returns the read
  IMMEDIATELY, computed in code (supported/promising/weak/no-signal + the rule that
  fired + continue/stop advice + ≤3 next actions) and offers one-click follow-up
  variant (the only LLM call in the loop, via the existing copilot rewrite) or stop.
  (6) Timeline (event projection) + Weekly Review with the **north star: weekly
  completed learning loops** (published→outcomes→verdict), channel scoreboard, ≤3
  next-week suggestions. (7) Persistence: draft v4 (workspace migration + tests),
  projects.meta.workspace (signed-in, zero SQL), and normalized campaigns/experiments/
  outcomes/tasks tables with owner-only RLS (schema.sql, additive) written through
  best-effort with feature detection (lib/workspace.ts). Engine (lib/today.ts) is pure
  and unit-tested (20 tests); full loop verified in the browser: seeded 30h-old
  experiment → Today badge + record card → outcomes → "hypothesis supported" verdict →
  publish dialog (prefilled r/selfhosted) → Timeline/Review update → v4 draft survives
  reload. 207 offline tests, all gates green.
- **2026-07-12**: **M14 — behavior-preserving engineering cleanup** (no product changes).
  Audit first (deps clean — madge: no cycles; knip + grep for dead code), then: (1)
  ResultsView (865 lines) split into `components/app/results/` per-tab modules; ResultsView
  is a ~200-line orchestrator. (2) Plan state: 16 parallel useStates → pure
  `hooks/launchFlowReducer.ts` with normalize() enforcing invariants (fresh analyze /
  rebuilt strategy drop stale downstream state; selection ⊆ strategy channels; posted marks
  pruned with their posts; step clamped to data; PROJECT_LOADED resets the demo flag — each
  of these was a reachable contradictory-state bug before). Hook API unchanged; 12 invariant
  tests. (3) Dedup + typing: shared lib/plan.ts (rank order + calendar entry, was ×3),
  lib/async.ts mapLimit (was ×2), lib/coerce.ts unknown-coercers (was any-typed ×5 files);
  unified ApiErrorBody/ApiErrorCode across routes and client; app `any` 38 → 3 (llm.ts JSON
  seam, documented). (4) Persistence versioned: DRAFT_SCHEMA_VERSION=3, migrateDraft()
  chain (v1/v2/v3) + tests; Supabase meta carries the version. (5) Tooling: ESLint CLI flat
  config replaces deprecated `next lint`, Prettier (+repo-wide format), GitHub Actions CI.
  (6) /twitter-image build warning fixed (literal `runtime` export). Deleted:
  platformCatalogForStrategist (dead since M13); 15 unused exports de-exported; Pricing.tsx
  intentionally kept (beta gating). AGENTS.md fully synced (19 platforms, M7–M11 changelog
  restored, map matches real files). 185 offline tests + lint + format + build green;
  dashboard behavior re-verified in the browser.
- **2026-07-12**: **M13 — trust layer: facts / inference / recommendations separated.** Design doc:
  `docs/M13-trust-layer.md` (written first, incl. data-migration plan — no SQL change, all new
  data rides existing jsonb + localStorage; every new type field optional so old saves render).
  (1) **Fact Ledger** (`lib/facts.ts`): every claim carries status
  observed/user-confirmed/inferred/unknown + confidence + sourceUrl + lastVerifiedAt. Enforced in
  CODE: "observed" survives only when the model's evidence quote verifies against the scraped
  page (verifyFacts); fabricated quotes demote to inferred (confidence capped), model-emitted
  "user-confirmed" demotes, claims on unknowns are discarded. Users confirm/correct/delete via
  new `FactLedger` component; corrections sync the backing profile field. Ledger is partitioned
  into ESTABLISHED/INFERRED/UNKNOWN in every downstream prompt (strategy, generate, copilot).
  (2) **≤3 clarifying questions** (code-picked, never model): stage / conversionGoal / assets
  asked only when unknown or weakly inferred; answers → user-confirmed facts + new optional
  profile fields; skipping leaves an honest unknown (prompts told not to assume).
  (3) **Explainable scoring** (`lib/scoring.ts`): model rates audienceFit/intentFit/
  nativeContentFit/founderAccess/risk (0-10 + reason + factIds); effort comes from the catalog,
  evidenceQuality is computed from cited fact statuses; the 0-100 total = fixed weighted sum in
  code (weights exported), priority derived from thresholds. StrategyView shows the full
  per-dimension breakdown. (4) **19-platform guarantee**: zod-ish validation → dedupe → one
  scoped retry for missing/invalid ids → deterministic flagged fallbacks; unknown platform ids
  never invented. bestMove/venue get provenance: "grounded" ONLY when matching a validated live
  discovery (URLs never taken from the model); otherwise labeled "inferred" in the UI.
  (5) **Partial-success generation**: per-platform failures are caught → `failures[]` +
  ResultsView panel with per-channel retry (splices into content/calendar at rank); every output
  stamped with `meta {provider, model, promptVersion, generatedAt}` (PROMPT_VERSION consts in
  analysis/scoring/generate). (6) **Golden evals**: 12 product-type fixtures
  (`tests/golden/fixtures.ts`) + offline suites (faithfulness enforcement, completeness/repair,
  dedupe, grounding, banned-phrase lint via `lintVoice` — voice.ts now exports BANNED_PHRASES as
  the single source for both prompt and linter; demo content passes) + gated live eval
  (`RUN_LIVE_EVAL=1`) writing eval-results/report.md. **Live results (2026-07-12)**: deepseek —
  12/12 analyze ok, 100% name accuracy, 9% fabricated-evidence rate (7/81 caught+demoted), 96%
  unknown-honesty, scoring first-pass 114/114 complete with 0 dupes/0 fallbacks, 92% of drafts
  banned-phrase-free; openai (gpt-4o, subset) — 100% name accuracy but **58% fabricated-evidence
  rate** (15/26, all caught by enforcement), only 37% of recs cite ledger facts (deepseek: 96%);
  claude — HTTP 401, the ANTHROPIC_API_KEY in .env.local is invalid/expired (environment issue,
  not code; production runs DEFAULT_PROVIDER=deepseek). Venue grounding was 0 in this run because
  SEARCH_API_KEY is unset locally (mechanism covered by offline tests + demo). Demo rebuilt with
  the production assembly functions (facts incl. all statuses, 8 breakdowns, computed totals,
  grounded reddit/github chips). Gates green: typecheck ✓, 168 offline tests ✓, lint ✓, build ✓;
  verified in browser (demo breakdown/ledger UIs + real deepseek analyze of example.com →
  observed-with-quote vs inferred chips, 3 questions → answer → user-confirmed + question count
  drops). Known gap: demo has 8 hand-authored recommendations, not 19 (pre-M13 posture; real runs
  always return 19).
- **2026-07-11**: **M12 — P0 security hardening** (no product changes). (1) **SSRF**: new
  `lib/urlPolicy.ts` + `lib/safeFetch.ts` shared by scrape, discovery URL checks, and Firecrawl
  input — http/https+standard ports only; localhost/private/loopback/link-local/multicast/
  CGNAT/cloud-metadata/reserved IPv4 blocked and IPv6 allowlisted to global unicast; DNS
  validated inside the socket lookup (anti-rebinding); redirects re-validated per hop (max 3);
  response size/content-type/timeout caps; discovery drops non-public URLs; StrategyView only
  links `isSafeExternalHref` URLs. (2) **Runtime validation**: `lib/validate.ts` (zod) replaces
  every `as`-cast body across analyze/strategy/generate/regenerate/copilot — bounded strings/
  arrays/history, deduped catalog-checked platformIds, provider/action allowlists, 1MB body
  cap; `lib/errors.ts` PublicError so routes never leak internal error detail and validation
  errors never echo input. (3) **Polar**: webhook fails closed (503) without
  `POLAR_WEBHOOK_SECRET`; timestamp (±300s) + HMAC verification, webhook-id idempotency
  (`webhook_events` table), event-type allowlist + `POLAR_PRODUCT_ID` match + UUID user id
  (all in testable `lib/billing.ts`); checkout success_url from `SITE_URL` allowlist, Origin
  no longer trusted. (4) **Headers**: global CSP + nosniff/DENY/referrer/permissions/HSTS in
  next.config.mjs. (5) **Tooling**: vitest (133 tests), eslint, `typecheck`/`test` scripts.
  All four gates green; SSRF rejections, schema 400s, webhook 503, 413 cap, headers, and the
  live happy path (analyze incl. real redirect chain) verified against a running dev server.
- **2026-07-02**: **M11 — editable, focused, navigable** (founder feedback: plan not individually
  editable, too much content, one giant scroll). (1) **Focused generation**: default selection is
  now the **top-4 channels by score** (`defaultSelection` in useLaunchFlow, replaces "all non-low");
  StrategyView states the contract ("content only for checked channels") + a live post estimate;
  `selected` is persisted (localStorage draft field / new `projects.meta` jsonb, which also fixes
  signed-in `launchDate` never being saved). Restore chain `p.selected ?? p.meta?.selected ??
  defaultSelection(...)` keeps all pre-M11 saves working. (2) **Tabbed dashboard**: ResultsView
  rebuilt as 4 tabs (Overview / Content / Calendar / Execute) via new `components/ui/Tabs.tsx`;
  only the active tab mounts. Content is master-detail: ranked channel list (score, priority,
  posted progress) → one channel's playbook+posts; anchor-nav + "channels, ranked" section removed
  as dead code. Print/Cmd+P force-mounts everything via `beforeprint` + `flushSync` (all tabs, all
  channels), `print:block` on the grid so the hidden sidebar doesn't squeeze the paper layout.
  (3) **Editable plan**: PositioningCard gains optional `onUpdate` (exec summary + positioning,
  results step only); per-channel angle/bestMove editable in the channel header
  (`updateRecommendation`); calendar rows edit (commit-on-Done, re-sorts by day) / delete / add
  custom step; channels removable post-generation (inline two-step confirm; prunes content,
  schedule, posted marks, selection together) and addable from the ranked list (`addChannel` via
  /api/regenerate, splices at ranked position + calendar entry; hidden in demo). New hook actions:
  updateStrategy, updateRecommendation, updateScheduleItem, removeScheduleItem, addScheduleItem,
  removeChannel, addChannel — all pure state, so autosave/export/Copilot pick edits up for free.
  Build green; verified in browser on the demo plan (tabs, master-detail, edits, add/remove
  channel + calendar cascade, beforeprint force-mount, top-4 preselect fallback for legacy saves).
- **2026-07-01**: **M10 — Contextual Launch Copilot.** A CMO assistant scoped to the CURRENT plan
  (not a generic chatbot), on the results dashboard. New `lib/copilot.ts` (`runCopilot`): compact
  plain-text plan snapshot (profile/strategy/calendar + posts tagged `[platformId #idx]`, 28k-char
  cap, type-guarded against malformed request JSON) + 7 actions (`explain-plan`, `next-steps`,
  `improve-posts`, `rewrite`, `first-replies`, `review-feedback`, `ask`) with anti-generic system
  rules ("point at concrete plan elements by name; no advice that'd fit another product; never
  invent facts — leave [fill in] placeholders"); rewrite-type actions inject platform
  guidance/persona + ANTI_AI_RULES. New `POST /api/copilot` (guardRoute → login+daily cap for free;
  maxDuration 120; per-action 400 validation). New `components/app/CopilotPanel.tsx`: floating
  "✦ Ask your CMO" → right drawer (fixed+no-print, Esc/scrim close), quick-action chips, platform
  select for Rewrite/First replies, "pasting feedback" toggle, transcript in component state ONLY
  (session-scoped by design), per-reply Copy, rewrite cards with Copy + **Apply to draft** →
  `updatePost` (old hook auto-becomes A/B variant; autosave picks it up). Mounted in `AppFlow`
  next to Paywall; 401 → existing sign-in Paywall. History = last 6 turns, sent per request.
  Also: **prompt hardening** (voice.ts banned-phrase additions incl. "Say goodbye to"/"delve"/
  "Introducing" opener; generate.ts competitor test; strategy bestMove must name the exact venue;
  analyze never fabricates on thin pages), **Copy all posts** button on Content library
  (`postsToMarkdown` in export.ts, shared `appendPosts` with toMarkdown), and "20+" → "19+"
  platform-count fix (metadata/OG/Pricing/README — catalog has 19). Build green; all 7 actions
  verified live (deepseek) incl. multi-turn history, Apply-to-draft, and 401 semantics.
- **2026-06-25**: **M9 — login gate + Google OAuth.** `/app` now requires sign-in **when Supabase is
  configured** (degrades to fully open when it isn't, so local dev + the demo still work; `?demo=1`
  always bypasses the gate). New `components/app/AuthScreen.tsx` (Continue-with-Google primary +
  magic-link fallback + "see example" escape). `SignIn.tsx` gained `loading` on `useSupabaseUser`
  (drives a no-flash gate via `onAuthStateChange`'s initial session), `signInWithGoogle()`, and a
  reusable `GoogleButton`. `app/app/page.tsx` split into `AppPage` (gate) + `AppFlow` (the tool).
  Google sign-in uses `supabase.auth.signInWithOAuth({provider:'google', redirectTo:'/app'})` — works
  with the client's existing `detectSessionInUrl`, no callback route needed. **Activation needs config
  (not code):** Supabase URL+anon keys, Google provider enabled in Supabase, a Google Cloud OAuth
  client, and the redirect URLs whitelisted. Build green; gate UI verified in browser. (Server-side
  hardening of /api/analyze+/api/strategy is still optional — generate/regenerate already gate on
  metering.)
- **2026-06-25**: **M8 — beta-launch polish (public GitHub-ready).** (1) **Demo mode**: new
  `lib/demo.ts` ships a hand-authored, anti-AI full example plan ("Cronwise"); `useLaunchFlow`
  gained `demo`/`loadDemo`, a `?demo=1` deep link, and an "or see a full example plan" entry on the
  URL step + a no-key prompt. Autosave is gated on `demo` so the example never overwrites a real
  draft. Lets anyone (incl. GitHub visitors with no API key) explore the whole dashboard for free.
  (2) **Beta feedback CTA**: `components/app/FeedbackCTA.tsx` (shown on results) + `lib/site.ts`
  (`REPO_URL`/`FEEDBACK_URL`, defaults to GitHub issues). (3) **LLM robustness**: `lib/llm.ts`
  now slices+repairs JSON and does one model **repair retry** on parse failure (fixes the
  unescaped-inner-quote crash from the bigger M7 strategy schema); added a JSON guard to prompts.
  (4) Founder-voice **README** rewrite + **LICENSE** (MIT) + landing hero/demo-link alignment.
  Build green; demo verified end-to-end in browser.
- **2026-06-24**: **M7 — AI-CMO operating system.** Upgraded from "content generator" to a full 0→1
  launch plan, distributed across the existing 3 LLM calls (no new endpoints, keeps JSON reliable):
  • **analyze** now forms a business *diagnosis* (`whatItIs`/`whyCare`/`useCase`/`confidence`).
  • **strategy** is the full CMO plan: `executiveSummary`, `positioning`+`antiPositioning`,
    `audienceSegments` (primary/secondary/early), `coldStart`+GTM `phases`, `founderChecklist`,
    `risks`, `iterationLoop`, plus ranked channels enriched with `effort`/`confidence`/`bestMove`
    (maxTokens 4000→8000). • **generate** emits a per-platform `playbook`
    (whyThisPlatform/howToPost/whatToAvoid/firstReplies/postingWindow) alongside posts.
  Anti-AI writing: new `lib/voice.ts` `ANTI_AI_RULES` + per-platform `persona` (HN restrained,
  Reddit community-member, X hook-not-hype, LinkedIn earned-not-performed, PH maker-not-PR) with a
  silent "would a native smell marketing?" self-check. UI: Stepper relabel (Analyze/Diagnose/
  Strategy/Launch plan); Diagnosis read-out on the profile step; richer StrategyView; Results is now
  a sectioned **operating dashboard** (Summary·Audience·Channels·Plan·Calendar·Content·Checklist·
  Risks·Iterate) via new `components/app/PlanSummary.tsx` + per-channel playbook panels. All new
  types optional in `lib/types.ts` (saved projects stay compatible); export.ts + autosave carry the
  new fields for free. Build green.
- **2026-06-24**: **DEPLOYED to production** — live at https://postbeacon.app (+ www) on Vercel.
  Beta posture: no Supabase / service-role / Polar configured → fully open & free, no payment UI.
- **2026-06-24**: All platform `blurb`s translated to English (they surface in the launch-calendar
  action text). App is now fully English — no CJK in `app/`, `components/`, `lib/`, `hooks/`.
- **2026-06**: MVP flow (analyze→strategy→generate) + platform universe (20+) +
  Supabase skeleton + phase-2 discovery stub.
- **2026-06**: Rebrand LaunchLoop→PostBeacon. Restructured monolithic page into
  `hooks/useLaunchFlow` + `lib/api` + `components/{ui,app,landing}`. Added design
  tokens, marketing landing page, product-grade app UI, robots.ts. Build green; UI
  verified in browser.
- **2026-06**: Added **DeepSeek** provider (OpenAI-compatible: base URL
  `api.deepseek.com`, model `deepseek-chat`) in `lib/llm.ts`. Added optional
  `DEFAULT_PROVIDER` env to pin the UI's first-selected model. Verified the full
  pipeline (analyze→strategy→generate) end-to-end against `mindmarket.app` with a
  live DeepSeek key — content + calendar generate correctly.

- **2026-06**: M1 — SPA scraping fallback. `lib/scrape.ts` refactored to a single
  `extract()` path with empty-shell detection; when a static fetch comes back blank
  (client-rendered SPA) and `SCRAPE_API_KEY` is set, it renders via new `lib/render.ts`
  (Firecrawl seam, swappable) and re-extracts. `ScrapedPage.rendered` added. Graceful
  degradation to static when unconfigured. Build green.

- **2026-06**: M2 — content + launch polish. (2a) `/api/generate` now blends the
  product's own `tone` with platform voice. (3c) Generated OG/Twitter share card via
  `next/og` (`app/opengraph-image.tsx` + re-exporting `twitter-image.tsx`), `app/icon.svg`
  favicon, real `app/sitemap.ts`. Extracted one magic-link auth impl into
  `components/app/SignIn.tsx` (+ `useSupabaseUser` hook); `ProjectBar` now consumes it and
  it's surfaced in the landing `Nav`. Build green.

- **2026-06**: M6 — monetization. Server-enforced metering: new `lib/supabase/server.ts`
  (service-role), `lib/usage.ts` (entitlements: free = 3 launches), `lib/auth.ts` (`bearer`).
  `/api/generate` now requires sign-in + checks/increments usage **server-side** (was open);
  `/api/regenerate` requires sign-in; `/api/usage` reports remaining. Polar (merchant-of-record)
  `/api/billing/checkout` + signed `/api/billing/webhook` (flips plan → pro). UI: `Paywall`
  (401 sign-in / 402 upgrade), `UsageBadge`, landing `Pricing`. All gating is no-op unless
  `SUPABASE_SERVICE_ROLE_KEY` is set, so the keyless app still runs open. New `entitlements`
  table in `supabase/schema.sql`. Build green. NOTE: confirm Polar webhook event shapes against
  live events when wiring the Polar account.
- **2026-06**: Beta gating — landing `Pricing` and the nav link are hidden (component kept;
  re-add `<Pricing />` in `app/page.tsx` to monetize). With no `SUPABASE_SERVICE_ROLE_KEY`,
  metering is off, so generation is fully open and no payment UI ever shows. Beta = everything free.
- **2026-06**: M5 — autosave & retention. New `hooks/useAutosave.ts` debounce-persists the
  flow: anonymous → a single `lib/storage.ts` localStorage draft; signed-in → **upsert** one
  `projects` row by a stable `projectId` (replaces the old insert-a-new-row Save). `useLaunchFlow`
  hydrates a draft on mount and tracks `projectId`; on sign-in the draft migrates to the account
  and the local copy clears. `ProjectBar` now shows autosave status + "Save now". (`updated_at`
  is set explicitly on upsert since the table has no trigger.) Build green.
- **2026-06**: M4 — content depth & editability. Extracted the per-platform prompt into
  `lib/generate.ts` (`generatePlatformPosts`), reused by `/api/generate` and the new
  `/api/regenerate`. Added: A/B `hookVariants` (selectable chips), inline post editing
  (`updatePost` + `<Field>`), per-channel Regenerate, full-draft long-form (medium/ph-blog/
  youtube gain `longForm`+`maxTokens`), real calendar dates from a launch-day picker
  (`lib/dates.ts`), and Markdown/JSON/Print export (`lib/export.ts` + `@media print`).
  `launchDate` is ephemeral for now (persisted in M5). Build green.
- **2026-06**: M3 — grounded discovery. New `lib/search.ts` (Tavily seam, `SEARCH_API_KEY`).
  `lib/discovery.ts` now searches the live web, has the model SELECT from REAL results
  (no invented URLs), and URL-validates; grounded hits are `validated:true`. Falls back to
  LLM-only (validated only if reachable) with no key. `DiscoveredChannel.validated` added;
  `StrategyView` shows a "✓ link checked" affordance. Build green.

## Roadmap
- **M30, built locally (`docs/M30-plan.md`).** Waiting for the owner: merge and deploy
  (PR #48, then M30.0, then M30.1–M30.3 with the landing page); one signed-in pass over
  M29.0–M30.3 (saves against Supabase, a project switch, agent tasks and daily search
  with server state, Copilot, the read-only state for newer data, a phone); the approvals
  listed in `docs/M30.4-M30.7-plans.md` (schema v15 fields, each new or changed model
  flow with one approved real request, what `/api/metrics` counts as a completed loop);
  and the current production switches for daily search, which the repository cannot
  tell (`docs/BETA-status.md`).
- M30.4: the part with no contract change is built locally (suggested answers, the
  stranger question, Announce this, the no-response reading, the refusal route; see
  `docs/M30.4-update-to-campaign.md`). The rest needs approval first: reply suggestions,
  a thread inside an invitation, "in beta" / "not live yet" availability, a
  paying-customer field, reach on an invitation's check-in, a stored kind of update,
  and the access-claim rule for the truth check.
- M30.5–M30.7 are planned, not built: customer conversations (founder-picked reply
  labels, a reply becomes a product task), the results and revenue journey (activation
  per product, a 7 or 14-day commercial follow-up that never rewrites a result), growth
  memory.
- Open in the M30 build, from its two reviews: Results offers "Open the X / Twitter
  draft" while the task is "Fix this draft"; an accepted rewrite and its Undo are tagged
  as the founder's own edit; a fully rewritten draft is still "Prepared by the agent";
  research with 0 sources reads "1 model request"; `OutcomePanel` and
  `HistoryGuardDialog` keep their own modal markup; headings under Home's `<h1>` are
  `<h3>`. From the data audit, not fixed: a signed-in edit has no local copy, two tabs on
  one project overwrite each other (needs a column), no error boundary under `/app`.
- Chinese platform universe (小红书/即刻/V2EX/掘金/B站).
- M28.0 was checked signed in on production on 2026-12-26 (retention line, save before
  leaving, Today order, history dialog and archive). Still open there: the final-window
  "not enough to judge" read, real pages through the new extractor, mobile width, and
  the save-timeout messages added afterwards (#27).
- M28.1 is built and deployed (`docs/M28.1-update-to-invitation.md`). Open: one signed-in
  production pass over check-ins, contact holds and the guest edit (desktop and mobile);
  the round and contact prompts against approved real requests; result branches and
  follow-ups for a round (M28.2); the follow-ups of #40, #41 and #42 in a browser. The
  truth check still passes "Thousands of teams use it.", present-tense "It saves you
  hours.", a negation removed from an approved sentence, and a promise added to an
  approved guarantee.
- Finish verifying M27 on production: signed-in mobile, the agent run, a weekly task
  through to verified, a contact recorded as sent. Contact drafts (measured 2026-12-14):
  the count can still be the chosen fact, an opening can add feelings the person did not
  state, and the question is not always about the person's own words.
- Owner switches that are built, deployed and waiting: Buffer OAuth app + credentials,
  Resend sender for event email, Polar billing. See `docs/BETA-status.md`.
- Next truth-gate pass (`docs/M27.3-draft-quality.md`): gate Copilot reply prose and
  present-tense promises. Re-run the live golden eval to measure prompt g6 against M22.
