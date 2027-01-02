# M30 — from a marketing guide to a growth agent: the programme

Written 2027-01-01 against the local branch `m30/integration` at `78d9768`, and brought
up to date with the M30.4 increment and its review (code at `6d799f8`). Nothing in
M30 is merged to `main`, pushed as a pull request or deployed. Production still serves
`main` at `72c4fdc` (M29.1).

How to read the markers in this page:

- **[measured]** read off a real browser or a timer, with the place it was measured.
- **[executed]** a test, probe or script was run and the result is quoted.
- **[code]** read from the code on this branch, not run.
- **[historical]** taken from an earlier dated document and not re-checked now.
- **[assumption]** a judgement, or something nobody has checked.

Stage documents hold the detail: `M29.2-shorter-setup.md`, `M30.0-correctness.md`,
`M30.1-home.md`, `M30.2-workbench.md`, `M30.3-agent-centre.md`, `M30-landing.md`,
`M30.4-update-to-campaign.md` (the part of M30.4 built without a contract change). The
rest of the later stages is planned in `M30.4-M30.7-plans.md`.

## 1. The goal, in the owner's terms

AI coding tools let one person finish a product. After that the same person still does
not know who it is for, where to show it, how to describe what they just built, why a
post got no answer, why visitors do not sign up, and whether to change the product or
keep promoting it.

> Claude Code helps you build your product. PostBeacon helps you find customers for it.

The founder does not come to read marketing advice. They come for help doing one real
promotion, hearing from real people, and deciding what to build next. The loop the
product is meant to close:

find a customer problem → pick one opportunity → decide what to build or promote → a
build brief → the founder builds and verifies → say what changed → prepare one campaign
→ the founder reviews and approves → post or contact by hand → collect what came back →
measure who tried it → see whether anyone would pay → learn → one next move.

Success is not the number of drafts, platforms, reports, model requests or ticked steps.
It is whether the founder:

- completed one real promotion;
- found one relevant place or person;
- had one useful customer conversation;
- got someone to try the product;
- heard whether anyone would pay;
- came back for the next update.

Three limits hold for every stage. PostBeacon cannot promise customers or income.
Nothing is posted or sent without the founder. No result is shown that the founder did
not enter.

The sentence the owner wants a founder to be able to say: "I finished building my
product. PostBeacon already knows what I should do next, has prepared the work for me,
and helps me learn from real customers."

## 2. Capability inventory

One label per capability, from the seven the brief allows. "Verified" means a dated
document records a check in a real browser or on production of the behaviour as it is
now. Work that M30 rebuilt and that was only exercised in jsdom tests, or only measured
for position on the example project, is "implemented, not fully verified". Nothing M30
built has been checked signed in.

The starting point was the audit of `main` at `72c4fdc` (42 rows). The last column says
what M29.2 to M30.3 changed.

| #   | Capability                                           | Label on this branch               | What changed since `72c4fdc`, and the evidence                                                                                                                                                                                                                                                |
| --- | ---------------------------------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Read the product URL, build the profile and facts    | implemented, not fully verified    | Not verified on this branch: the cited pass predates the parse5 extractor of 2026-12-25, and real pages through it are listed as not verified. Engine unchanged. Production pass 2026-12-08 [historical]. The Diagnose page around it was rebuilt in M29.2 and measured in a browser on the example [measured] |
| 2   | Confirm, correct or delete a fact                    | implemented, not fully verified    | Same controls, now inside a closed row on Diagnose (M29.2) [code]. The row was not exercised signed in                                                                                                                                                                                        |
| 3   | Goal and success definition                          | implemented, not fully verified    | A new paying-customers goal is first read by replies, not "Revenue ≥ $1 within 72h" (M30.0) [executed, `tests/successContract.test.ts`]. Stored contracts are read as stored. Not seen in a browser                                                                                           |
| 4   | Rank every channel, recommend one                    | implemented, not fully verified    | Unchanged. The agent run was never verified on production [historical]                                                                                                                                                                                                                        |
| 5   | Write drafts and a schedule                          | implemented, not fully verified    | Unchanged engine. A regeneration now keeps a published draft in place (M30.0) [executed, `tests/m30Reducer.test.ts`]                                                                                                                                                                          |
| 6   | Draft workbench                                      | implemented, not fully verified    | Rebuilt in M30.2: draft first, Save and Cancel, one-level Undo, whole versions with Compare, rewrite as a proposal [executed, `tests/workbenchUi.test.ts`]. Button positions measured on the example at six sizes [measured]; editing, Undo and Compare were not exercised in a real browser |
| 7   | Truth check on every draft                           | implemented, not fully verified    | Not verified on this branch: `lib/contentSafety.ts` changed in M30.0 (+209/-30) and was checked by tests only. Known and open: an access claim such as "It is free to try." passes when the price is unknown (`M30.4-update-to-campaign.md`). The gate itself was verified in earlier milestones [historical]. M30.0 made it a reducer rule, bounded its cost and let honest disclaimers pass [executed]; those three changes are tests only |
| 8   | Open the platform, or X's composer                   | implemented, not fully verified    | Was "exists but hard to find" (inside "More"). Now the primary button, "Review & open X", at 599 px on a 1280×720 screen [measured]. A real tab opening on X was not checked                                                                                                                  |
| 9   | Record a manual publish                              | implemented, not fully verified    | One path: "Did you publish it?" → the record dialog, 74 words at 1280×720 [measured]. Confirm creates one experiment whose snapshot is the saved text [executed, `tests/publishDialogUi.test.ts`]                                                                                             |
| 10  | Enter 24h and 72h results                            | implemented, not fully verified    | One result per check; "Correct this result" replaces in place and keeps id and time (M30.0) [executed]. Not seen in a browser; the mirror table write is unverified                                                                                                                           |
| 11  | The result, in plain words                           | implemented, not fully verified    | `lib/resultLabels.ts`; one sentence for what 24h and 72h mean, once per screen (M30.0, M30.1) [executed]                                                                                                                                                                                      |
| 12  | Choose and queue a follow-up                         | implemented, not fully verified    | Closed and marked optional until the deciding check (M30.0) [executed, `tests/decisionUi.test.ts`]                                                                                                                                                                                            |
| 13  | Product task with a build brief                      | implemented, not fully verified    | Unchanged. A proposal waiting for review now counts on Home and in the Agent inbox [executed]. "Through to verified" is still unchecked on production [historical]                                                                                                                            |
| 14  | Update → invitation (a round)                        | implemented, not fully verified    | Was the second of three tool rows below the fold. Home now has one field, "What changed since your last update?", that hands the sentence to the form (M30.1) [executed, `tests/homeUi.test.ts`]. The machine is unchanged                                                                    |
| 15  | Invitation check-ins at 24h and 72h                  | implemented, not fully verified    | A due check-in is now a tier-2 move and counts on the Home badge (M30.0) [executed]                                                                                                                                                                                                           |
| 16  | A verified product task announced as an invitation   | implemented, not fully verified    | M30.4: a verified task shows "Announce this"; the form opens through `originTaskId` with the founder's verification summary as a suggestion they must confirm, and no availability answer chosen [executed, `tests/updateFormUi.test.ts`, `tests/roundPrefill.test.ts`]. The round machine is unchanged apart from one exported check [code, `lib/round.ts`]. Not seen in a browser |
| 17  | People to contact                                    | implemented, not fully verified    | Unchanged. Contact replies are their own line in the week's figures, never added to post replies (M30.1) [executed, `tests/home.test.ts`]                                                                                                                                                     |
| 18  | Trial invitation from a source (was "trial kit")     | exists but hard to find            | Renamed. Still a row under "Agent tools" on the Agent surface; the command box can route to it [code, `lib/agentIntent.ts`]                                                                                                                                                                   |
| 19  | Persistent agent tasks                               | implemented, not fully verified    | A stopped task is no longer shown as working; it is a tier-1 move (M30.0) [executed]. No real server task was run for M30                                                                                                                                                                     |
| 20  | Daily search of approved public sources              | implemented, not fully verified    | The audit labelled it "switched off" from `BETA-status.md`. The dated records say otherwise; see `BETA-status.md` "Daily search". Current production values were not read [historical]                                                                                                       |
| 21  | Scheduled posting through Buffer                     | deployed but switched off          | Unchanged [historical]                                                                                                                                                                                                                                                                        |
| 22  | Reminder email                                       | deployed but switched off          | Unchanged [historical]                                                                                                                                                                                                                                                                        |
| 23  | Billing and pricing                                  | deployed but switched off          | Unchanged [historical]                                                                                                                                                                                                                                                                        |
| 24  | Copilot proposals                                    | implemented, not fully verified    | Its briefing prints the page's one decision; its request body is an allowlist (M30.0) [executed, `tests/copilotBriefing.test.ts`, `tests/m30CopilotBound.test.ts`]. No real request was made                                                                                                  |
| 25  | Run the agent steps in a row                         | implemented, not fully verified    | Bound to one account, workspace and example flag, so it cannot follow the founder into another project (M30.0) [executed, `tests/agentRunHook.test.ts`]                                                                                                                                       |
| 26  | The nine-step agent plan as the Agent page           | should merge or retire             | Done: the derivation stays (`lib/agentPlan.ts`) and is shown closed under "How the agent works"; the page opens on the command centre (M30.3) [executed, `tests/agentCenterUi.test.ts`]                                                                                                       |
| 27  | Progress as its own destination                      | should merge or retire             | Done: merged into Results (M30.1). The old surface ids still open Results [executed, `tests/appNav.test.ts`]                                                                                                                                                                                  |
| 28  | Review and its own recommendation                    | should merge or retire             | Done: merged into Results; its recommendation card is gone and "What next" prints the one decision (M30.0, M30.1) [executed]                                                                                                                                                                  |
| 29  | Launch / Growth badge and first-value line           | should merge or retire             | Done: removed from Home; "Getting started" is on Results (M30.1) [code]                                                                                                                                                                                                                       |
| 30  | The full plan report                                 | exists but hard to find            | On purpose: behind "Strategy and all drafts" on Campaigns, which now opens on the posts themselves (M30.1 review fix) [executed, `tests/campaigns.test.ts`]                                                                                                                                   |
| 31  | Share kit (three screenshot jobs)                    | exists but hard to find            | Still inside the closed "Why this move"; now built only while open [executed]                                                                                                                                                                                                                 |
| 32  | Plan export                                          | exists but hard to find            | Unchanged place (inside the report) [code]                                                                                                                                                                                                                                                    |
| 33  | Account export and deletion                          | implemented, not fully verified    | Unchanged [historical]                                                                                                                                                                                                                                                                        |
| 34  | History archive on re-analysis                       | implemented, not fully verified    | Not verified on this branch: `lib/historyGuard.ts` changed in M30 (+66) and the new path was not tried in a browser. Unchanged archive, verified on production 2026-12-26 [historical]. New and untested in a browser: analysing another site inside a saved project asks first (M30.0) [executed] |
| 35  | Save, switch project, reopen after reload            | implemented, not fully verified    | Verified on production before M30 [historical]. M30.0 changed four rules (the example never becomes a project, deleting the open project closes it, newer-schema data is read-only, a paid answer is discarded only when its own inputs changed) [executed]; none was run against Supabase    |
| 36  | Signed-out preview                                   | implemented, not fully verified    | Not verified on this branch: the preview engine is unchanged, but `AuthScreen.tsx`, the screen it is shown on, had its headline and labels changed in M30 and was not re-checked. Last accepted on production 2026-07-25 [historical]. The landing page links to it |
| 37  | Example project walkthrough                          | implemented, not fully verified    | Was "partial" with three defects. All three fixed (M30.0) [executed, `tests/decisionUi.test.ts`]; the example was used for the orchestrator's browser measurements [measured], the walkthrough buttons themselves were not re-run there                                                       |
| 38  | Growth memory                                        | partial                            | Unchanged: tone, banned claims, angle records and rewrite feedback, visible only in Copilot [code]. Planned as M30.7                                                                                                                                                                          |
| 39  | Reply handling                                       | partial                            | Unchanged: one founder note per contact and Copilot's pasted-feedback action [code]. Planned as M30.5                                                                                                                                                                                         |
| 40  | "What should we work on?" in plain words             | partial                            | Was "not implemented". A fixed English keyword table routes to one existing place and never starts a request (M30.3) [executed, `tests/agentIntent.test.ts`]. Understanding free text is not implemented and needs a new model flow                                                           |
| 41  | Funnel: activation, trials, paying customers         | not implemented                    | Home and Results show four founder-entered figures; "Paying customers" is always "Not recorded" because no record holds a count [code, `lib/home.ts`]. Planned as M30.6                                                                                                                       |
| 42  | Automatic sending, looking people up, unapproved posting | not implemented                | On purpose. `tests/agentPermissions.test.ts` checks that no Copilot tool and no route exists for them [executed]                                                                                                                                                                              |
| 43  | Agent command centre (new in M30.3)                  | implemented, not fully verified    | Objective, approvals, in progress, activity, all projections of existing state (`lib/agentInbox.ts`) [executed]. Not seen signed in, so no real task, authorization or provider appears in any check                                                                                          |
| 44  | Home: one task, the week, agent activity (new, M30.1) | implemented, not fully verified   | First-screen positions measured on the example [measured]; every state except "draft ready" is jsdom only                                                                                                                                                                                     |
| 45  | One next-move decision (new, M30.0)                  | implemented, not fully verified    | `decideNextMove` in `lib/nextMove.ts`; 60,000 generated states held exactly one primary in the reviewer's grid [executed, `review-m300.md`]                                                                                                                                                   |

Counted by label: implemented and verified 0; implemented, not fully verified 29;
deployed but switched off 3; partial 3; exists but hard to find 4; not implemented 2;
should merge or retire 4 (all four done on this branch).

## 3. The problems the owner reported, reproduced

Each was reproduced on `main` at `72c4fdc` before anything changed. Positions are
document coordinates in a real browser on the example project (`/app?demo=1`).

| Brief | Problem and what was measured | Root cause | Fix on the branch | State |
| --- | --- | --- | --- | --- |
| 4.1 | The first action is below the first screen. Copy / Edit / "I published it" at 765 px on 1280×720, 781 px on 1024×768, 1333–1408 px on a phone; 260 words and 14 controls above the first button [measured, `audit-repro.md`] | The card's order was explanation → lifecycle bar → opening chips → draft → meta → status → actions, and nothing was pinned | M30.2: draft, status line, action row; the primary button floats above the bottom bar below `sm`. M30.1: the header is the name, the goal and one field | "Review & open X" at 599 px (1280×720), 599 px (1440×900), 621 px (1024×768), 730 px (768×1024); floating above the bar at 390×844 and 375×812 [measured, orchestrator]. Only the draft-ready state was measured |
| 4.2 | The Agent page is a checklist: 9 steps, 8 "Open this step", 240 words [measured] | `lib/agentPlan.ts` projects the setup pipeline (owner, status, a view to open); it has no notion of an artefact or a pending decision | M30.3: `lib/agentInbox.ts` projects objective, approvals, in progress and activity from existing records; every item has its own verbs; the plan is closed under "How the agent works" | jsdom only. Not seen in a browser beyond the orchestrator's pass; not seen signed in |
| 4.3 | The publish dialog: 217 words, 1033 px tall in a 646 px box on desktop, 1266 px in a 729 px box on a phone; the confirm button off screen; the page showed through it [measured] | The experiment contract was printed and then offered again as fields; `Card` is translucent; 0 fields had to be touched | M30.2: a `Dialog` primitive (opaque, focus kept inside, footer fixed); the default view is platform, draft preview, optional link, times, confirm; the rest under "Advanced details" | 74 words and 532 px at 1280×720; 95 words with the confirm button inside the screen at 375×812 [measured, orchestrator] |
| 4.4 | Four answers at once: "Keep this angle on X", "Post to X / Twitter", "Recommended next experiment: Test Hacker News", "Early read captured" [measured and executed, state A] | Six places ranked for themselves (`deriveToday`, `weeklyReview`, `nextActionsAfter`, ReviewTab, the agent plan, `buildBriefing`) | M30.0: `decideNextMove` returns one primary, labelled alternatives and later; every surface prints it | Home, the Agent inbox, Results "What next" and the Copilot briefing agreed in the reviewer's 12 states and held one primary in a 60,000-state grid [executed] |
| 4.5.1 | Version B selected, the walkthrough publishes version A [measured] | `requestPublish(platformId, 0)` with a literal 0; the selection was local to the workbench | The workbench reports its selection; the dialog is keyed to it | [executed, `tests/decisionUi.test.ts`] |
| 4.5.2 | "Show me the draft" moved nothing and pushed the action row down 80 px [measured] | It set a notice above the card | It scrolls to and focuses the draft; no notice above it | [executed]; the scroll itself was not watched in a browser |
| 4.5.3 | "Show the next experiment" only closed the guide [measured] | `setSurface("review")` and close | "Show the follow-up choices" opens Results, opens the choices and focuses them (on a timer, so a hidden pane is not skipped) | [executed] |
| 4.5.4 | "Nothing has been posted" beside "1 experiment recorded as posted by you" [measured] | The sentence depended only on `hasResult` | The drafts line says how many posts were recorded | [executed, `tests/nextMove.test.ts`] |
| 4.5.5 | Right after a publish, Today offered the same channel again [measured] | `deriveToday` walked the calendar and ignored a live, unjudged experiment | Tier 5 of the decision: wait for the deciding check; a post on that channel is held | [executed]. The review then found that one Skip on a due check removed the wait (P1); fixed with a 384-state grid test |
| 4.5.6 | Internal words at a reached target: "legacy, early, unavailable or invalid evidence", raw enum values [measured] | One fallback string listed every reason; enums were printed | `lib/resultLabels.ts`; what a result did to angle memory is under a closed "Details" | [executed]; `tests/terminology.test.ts` pins the survivors the review found |
| 4.5.7 | 24h and 72h were not told apart; the example stamped a "24h" result a minute after its publish; a 24h read counted as a completed experiment [measured] | Two words for one thing, and `completedScheduledVerdict` counted the first scheduled read | One sentence, once per screen; the example's post is dated 25 hours back and says so; "completed" in the UI means the deciding check has a read | [executed]. `/api/metrics` and the cookieless event still count the first scheduled read; see §5 |
| 4.5 | Does example data reach real storage? | Not reproduced: no write anywhere [measured] | The audit found the reverse: analysing an own URL from inside the example kept `projectId: "demo"` (P1). Fixed in the reducer and in `useAutosave` | [executed]; no real upsert was attempted |
| 4.6 | Two gate speed tests timed out once | Test design: one wall-clock sample with a tight bound; reproduced only under CPU contention (14 of 300 repeats over the bound with 28 busy processes) [measured]. Separately, two real quadratic paths at about 50k characters | The tests assert growth between n and 4n (fastest of five), limit 8; each claim reads a bounded tail | 99k characters of one scarcity claim: 979 ms → 25 ms; 57k of one metric claim: 330 ms → 51 ms; 0 report differences on 40,000 generated drafts and on the reviewer's 30,000 [executed]. No limit was raised and no test removed |

Found by the audits beyond the owner's list, and fixed in M30.0 [executed unless
marked]: an agent run followed the founder into another project and could start a paid
generation there (P1); the truth check before a publish was a UI rule only; deleting the
open project let the next autosave write it back; regenerating a channel replaced the
draft under a published experiment; analysing another site inside a saved project
replaced the product without asking; the Copilot request body was a denylist; data
written by a newer build was stamped back as v14; two results for one check were both
kept; honest disclaimers for a regulated product were blocked; a paying-customers goal
defaulted to "Revenue ≥ $1 within 72h".

Not fixed, by decision [code]: a signed-in edit has no local copy; two tabs on one
project overwrite each other (needs a column on `projects`); there is no error boundary
under `/app`.

## 4. The staged plan and where each stage stands

| Stage | What it is | Status on 2027-01-01 | Evidence and limits |
| --- | --- | --- | --- |
| M29.2 | Setup is one short page with one button | Built, reviewed, PR #48 open; not merged, not deployed | Diagnose 3236 → 1267 px, 90 → 30 controls, 5 → 1 filled buttons at 1024×768 on the example [measured, `M29.2-shorter-setup.md`] |
| M30.0 | Correctness before redesign | Built locally, reviewed (SHIP AFTER FIXES), all findings fixed | 2627 offline tests after the fix round [historical, stage doc]. Nothing signed in, nothing against Supabase |
| M30.1 | Home and four destinations | Built locally, reviewed (SHIP AFTER FIXES, no P0 or P1), ten P2 fixed | Positions measured on the example in the draft-ready state only |
| M30.2 | The move card as a workbench | Built locally, reviewed with M30.1 | Dialog and button positions measured; editing, Undo, Compare, a real rewrite and the soft keyboard were not |
| M30.3 | Agent command centre | Built locally, reviewed with M30.1 | jsdom only; no real task or authorization |
| Landing | One promise the first click can test | Built locally, reviewed with M30.1 | Not opened in a browser by its builder; no measurement of the page itself is recorded |
| M30.4 | New update → campaign | Wired without a contract change, built locally, reviewed (SHIP AFTER FIXES, one P1), findings fixed: suggested answers, the stranger question, Announce this, the no-response reading, the refusal route, the MindMarket acceptance walk. The rest needs approval | `M30.4-update-to-campaign.md`; `M30.4-M30.7-plans.md` §1. In a browser: the start and silence stages only, local and signed out. In the walk, brief §17 steps 2, 5, 10 and 12 are simulated or absent |
| M30.5 | Customer conversations | Planned, not started | `M30.4-M30.7-plans.md` §2. Needs owner approval for new stored private data |
| M30.6 | Results and revenue journey | Planned; one part shipped early (the paying-customers default, in M30.0) | `M30.4-M30.7-plans.md` §3 |
| M30.7 | Growth memory | Planned, not started | `M30.4-M30.7-plans.md` §4 |

Gates on `m30/integration` with the M30.4 increment and its review fixes (code at
`6d799f8`) [executed, 2027-01-01]: typecheck, lint, format check and build clean;
`npm test` twice, 3103 passed and 3 skipped, in 163 files with 2 more skipped, the same
both times. The dependency audit was last run by the third review on `694fc77` (0
vulnerabilities) [historical].

A correction to the stage documents: M30's one-vocabulary commit (`e43cc3c`) changed
user-facing strings, "Daily research" to "Daily search", in
`app/api/agent-missions/route.ts`, `app/api/agent-missions/tick/route.ts` and
`lib/agentMissionServer.ts`. No behaviour, status code or contract changed. Where
`M30.0-correctness.md` and `M30.2-workbench.md` say "no route change", that is true of
behaviour and of their own stage, not of every string in a route file across M30.

## 5. Decisions that wait for the owner

1. **Merge and deploy.** Nothing here is on `main`. The order that keeps each step
   reviewable is PR #48 (M29.2), then M30.0, then M30.1 to M30.3 with the landing page.
2. **A signed-in pass before or right after a deploy.** Every M29.0 to M30.3 change is
   unverified signed in; the list is in `BETA-status.md`.
3. **What "a completed loop" means in the operator's numbers.** The UI counts an
   experiment when its deciding check has a read. `/api/metrics`
   (`lib/productMetrics.ts`) and the cookieless "loop completed" event in
   `hooks/useLaunchFlow.ts` still count the first scheduled read with a usable verdict
   [code]. Changing them breaks the measured series at the change date; leaving them
   means the operator's count can be higher than what a founder sees.
4. **Schema v15 and every new stored field** in M30.4 to M30.7, each listed with its
   type in `M30.4-M30.7-plans.md`.
5. **Every new or changed model flow**, each needing one approved real request to
   accept: reading a pasted reply, understanding free text in the command box, a thread
   inside an invitation, feeding memory into Copilot, and the six "Improve" actions
   M30.2 did not build.
6. **The current production switches for daily search**, which this repository cannot
   tell (see `BETA-status.md`).

## 6. What is not verified, in one place

- Anything signed in: projects, saves, agent tasks, daily search, Copilot, the read-only
  state for newer data.
- Anything against Supabase: the re-minted project id on a real upsert, a delete racing
  a save, a correction written to the outcomes mirror.
- Any real model request. None was made while building, testing or reviewing M30.
- Real devices, iOS safe areas, the soft keyboard under the floating button.
- In a browser, beyond the orchestrator's pass on the example (first-screen positions,
  the record dialog, overflow, console, network): editing and Undo, Compare, the
  correction form, the read-only banner, the other-site dialog, the Agent surface's
  routing line, Campaigns, Results.
- The two reviews used no browser. Their findings are from executed probes and reading.
