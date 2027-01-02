# Beta status — what the agent does, and what waits for the owner

Updated 2027-01-01. One page for "what can a founder do on postbeacon.app today".

Production serves `main` at `72c4fdc` (M29.1). Everything built after that is in its own
section, "Built locally, not deployed", and is not part of what a founder can use today.

## Live in production

| Capability | State | How the founder uses it |
| --- | --- | --- |
| Read the product, build a fact ledger | live | Paste a URL |
| Rank every channel, recommend one | live | Marketing agent → Rank my channels |
| Write drafts and a schedule | live | Marketing agent → Run through to drafts |
| Truth check on every draft | live | Blocks copy and handoff until fixed |
| Publish | manual | Copy or open the composer, then record it |
| Measure at 24h and 72h | live | Enter the numbers you see |
| One product task per week | live | Today → This week's task |
| People to contact | live | Add a person, agent drafts, you send |
| One update becomes one invitation | live | Today → Your tools → Update to invitation; you post and send |
| 24h and 72h check-ins for an invitation | live | Record what you saw, "Nothing yet" or "I didn't check"; no verdict |
| Contact marked invited, paused or don't contact again | live | People to contact; your own report, nothing is sent |
| Edit and copy the signed-out preview draft | live | Signed-out preview; the edit stays in the browser |
| Agent plan with every step in one place | live | Agent, in the navigation (its own surface since M29.0) |

## Built and deployed, switched off

These are in the code and the production database. They stay off until the owner does
the steps listed. None of them can be turned on from this repository.

| Capability | Switch | What only the owner can do |
| --- | --- | --- |
| Scheduled posting to X and LinkedIn through Buffer | `BUFFER_PUBLISHING_ENABLED` | Register a Buffer OAuth app; set `BUFFER_CLIENT_ID`, `BUFFER_CLIENT_SECRET`, `BUFFER_REDIRECT_URI`, `BUFFER_TOKEN_ENCRYPTION_KEY` in Vercel; connect a real account; approve one exact test post. See `M26.C5-approved-buffer-scheduling.md` |
| Reminder emails | `NEXT_PUBLIC_EMAIL_REMINDERS_ENABLED` | Configure Resend and a verified sender |
| Billing | Polar variables | Configure Polar; pricing is hidden during beta |

The current value of each production switch was not read for this page: the Vercel CLI
on the build machine is signed out.

## Daily search: recorded as switched on, never run end to end

Until 2027-01-01 this page listed daily public-source research under "switched off" and
asked the owner to confirm two flags. `CLAUDE.md` said two different things: a changelog
entry that the search key was absent, and a production section listing the key and both
flags as present. The M30 audit found the disagreement. What the repository's dated
records say, in order:

| When | Record | Where |
| --- | --- | --- |
| 2026-10-26, morning | `AGENT_RUNS_ENABLED` and `AGENT_MISSIONS_ENABLED` enabled in production after both migrations and their audits passed; `SEARCH_API_KEY` absent, so daily search reported itself unavailable | `M26.C3-daily-research-pilot.md`, "Authorized production Beta rollout" |
| 2026-10-26, afternoon (2026-10-27 UTC; `AGENTS.md` dates it 2026-10-27) | The owner saved `SEARCH_API_KEY` as a Production secret and the app was redeployed. One authorized task ran: one search, five results, two candidates, both source reads failed, **no model request**, no invitation. The test authorization was paused | same document, "Search configuration and bounded acceptance" |
| 2026-11-30 | The three variable **names** were read in the production project | `CLAUDE.md`, "Deploy (Vercel)" |

What the code requires (read on this branch): daily search can run only when both flags
are the string `true` and both `SEARCH_API_KEY` and `OPENAI_API_KEY` are set
(`agentMissionsEnabled`, `lib/agentMissionServer.ts`); the daily tick is in `vercel.json`
at 12:00 UTC and needs `CRON_SECRET`; a founder must still authorize exact queries and
hosts, with both consents and a 30-day expiry.

So the earlier row was wrong by these records: the switches are recorded as on, not off.
What is **not established**, and cannot be from this repository: the current values (only
names were read, on 2026-11-30, and nothing was read for this page); whether any founder
has an active authorization; and whether a run has ever gone from a search through a
verified source to a model request. That last path, a naturally scheduled run, a real
expiry and two-account isolation have no record of having been exercised. Treat daily
search as available to a signed-in founder and unproven, and confirm the values in Vercel
before relying on either reading.

## Built locally, not deployed (M29.2, M30.0–M30.3, part of M30.4)

None of this is on production. M29.2 is an open pull request (#48). M30.0 to M30.3, the
new landing page and the part of M30.4 that needs no contract change exist only as local
commits on the branch `m30/integration` (code at `6d799f8`): not pushed, not merged, not deployed. No SQL, environment variable or
dependency changed, the draft schema is still v14, and no model request was made while
building, testing or reviewing it. Programme and status: `M30-plan.md`.

| Built | What a founder would see after a deploy | Checked how |
| --- | --- | --- |
| M29.2 setup | Diagnose is one short page with one button; the agent plan is closed on Analyze | Real browser, example project, 1024×768 and 375×812: 3236 → 1267 px, 90 → 30 controls. See `M29.2-shorter-setup.md` |
| M30.0 one decision | Home, Results, the Agent page, the Copilot briefing and the badge name the same next move; after a post the move is "wait for the check", not "post again" | Tests and two reviews' executed probes. See `M30.0-correctness.md` |
| M30.0 data rules | The example never becomes a project; an agent run stays in its project; deleting the open project closes it; another site in a saved project asks first; data from a newer build is read-only; one result per check with an explicit correction | Tests only. Nothing against Supabase |
| M30.0 truth check | A rule of the reducer, not only of the page; honest disclaimers for a regulated product pass; cost is linear in the text (979 ms → 25 ms on 99k characters of one claim) | Tests; old and new gate compared on 40,000 generated drafts, 0 differences |
| M30.0 goal default | A new paying-customers goal is first read by replies, not "Revenue ≥ $1 within 72h"; stored goals unchanged | Tests only |
| M30.1 Home and navigation | Four destinations: Home, Agent, Campaigns, Results (Product is a link). Home: the product, one field for a new update, one task, the week's four figures, agent activity | Real browser, example project, draft-ready state, six sizes: the primary button at 599 px (1280×720 and 1440×900), 621 px (1024×768), 730 px (768×1024), floating above the bottom bar at 390×844 and 375×812; no horizontal overflow; no console error. Every other state: tests only |
| M30.2 workbench | Draft first; Save and Cancel; one Undo; whole versions with Compare; a rewrite arrives as a proposal; "Did you publish it?" after a copy or an open; a short record dialog | Dialog measured: 74 words and 532 px at 1280×720 (was 217 words, 1033 px); 95 words with the confirm button inside the screen at 375×812. Editing, Undo, Compare and a real rewrite: tests only |
| M30.3 Agent | A box for "what should we work on", the current objective, what needs approval, what is in progress, recent activity; the nine steps closed under "How the agent works" | Tests only |
| M30.4 update form | "Announce an update" starts from what is known: the founder's sentence, a verified task's summary, the last invitation or the profile, each marked "Suggested — edit or confirm". "Can a stranger open this today?" replaces the availability choice. A verified task has "Announce this" | Tests; in a browser (local, signed out, fictional fixture): the form opening from "New update" with a suggested audience and the stranger question. "Announce this" not seen in a browser. See `M30.4-update-to-campaign.md` |
| M30.4 no-response reading | Under a result nobody answered: what cannot be ruled out, one smallest thing to do, never a verdict on the product. An observed zero with unknown reach is no longer headed "not measured" | Tests (4,536 enumerated states) and a third review; in a browser: the silence stage on Home |
| M30.4 refusals in the Agent box | "Send DMs to everyone who liked my post" and the like are answered with "PostBeacon doesn't do that", one sentence of why, and the nearest thing it does | Tests only |
| Landing page | "You built it. Now get people to try it.", the six real steps, what PostBeacon does not do | Tests only; not measured in a browser by its builder |

The example project made only `/api/providers` and `/api/usage` requests during the
browser pass.

Not verified for any row above: anything signed in; anything against Supabase; any real
model request; a real device; the agent tools, daily search and scheduled posting with
server state; the read-only state on a real newer-schema project.

Not built, and waiting for the owner's approval (M30.4): reply suggestions, a thread
inside an invitation, "in beta" and "not live yet" availability, a paying-customer
field, reach on an invitation's check-in, a stored kind of update, and a rule for access
claims in the truth check ("It is free to try." passes today when the price is unknown).

Known and open in this build, from the three independent reviews: Results offers "Open the
X / Twitter draft" while the task is "Fix this draft"; an accepted rewrite and its Undo
are tagged as the founder's own edit; a fully rewritten draft is still "Prepared by the
agent"; research with 0 sources reads "1 model request · Waits for your decision"; the
result form and the history dialog keep their own modal markup; a signed-in edit has no
local copy and two tabs on one project overwrite each other. The operator's
`/api/metrics` report still counts an experiment at its first scheduled result while the
interface counts it at the deciding one.

## Not built, on purpose

- **Automatic messages to people.** The agent drafts; the founder sends. Automated
  unsolicited messages break the rules of the target communities and risk the founder's
  accounts.
- **Searching for people or contact details.**
- **Posting without an exact approval.** Buffer scheduling freezes the copy, account and
  time and needs a separate approval each time.
- **Deploying the founder's own product.** PostBeacon markets a product that is already
  running.

## Verified on production (2026-12-08)

One signed-in pass on postbeacon.app (revision `ab16cc7`, desktop Chrome, the owner's
account, a new test project for postbeacon.app itself). Three real gpt-4o requests.

| Step | Result |
| --- | --- |
| Analyze | 200; 8 verified, 1 inferred, 2 unknown; project saved to the account |
| Weekly task proposal | `/api/weekly-task` 200; one task with facts, scope, acceptance scenarios, non-goals and unknowns; "It did not read your repository" shown |
| Contact draft | `/api/outreach` 200; one short message, no promise, no placeholder; "Record as sent" stays locked until the founder ticks the box |
| Reload | The proposal, the person and the draft all came back from the account |

Found in that pass:

- **Fixed (PR #11):** reopening the project marked the
  waiting proposal "Your product facts or goal changed" and locked Confirm, although
  nothing had changed. Loading replaced a goal the page had only suggested with a
  founder-confirmed fact stamped at load time. A reload now leaves that fact as saved.
- The primary goal was the page's own button label, "Launch app →", shown as the
  selected growth goal and sent on as the success signal. Fixed in M27.4.
- The first load of `/app` showed only a spinner for more than 15 seconds; a second
  load took about 6. Seen once. Cause found and fixed in M27.4.
- After a reload the app opens on an empty Analyze step; the founder has to click the
  saved project to get back to it. Fixed in M27.4.
- On a 1400 x 950 window the Product URL field sits below the nine-step plan, off screen.
  Fixed in M27.4.
- The contact draft opens with "I see your Reddit post was removed", which claims the
  founder saw something they were only told. Prompt changed in M27.4; effect unmeasured.

## Re-checked on production (2026-12-12)

After M27.4 (`9962674`), two more real gpt-4o requests: the same page now gives Primary
goal: Unknown and asks the founder, and the same contact need now gives a draft that
opens with what the person said. A reload reopens the open project with no write. What
the contact draft still gets wrong is in `M27.4-first-run-fixes.md`.

## Checked on production (2026-12-26): update to invitation

One signed-in pass with one approved real gpt-4o request on the owner's test project.
The card opened, `POST /api/round` returned 200 once, and the draft, the confirmed
state and "Copied, not recorded as posted" each survived a reload. A 293-character
post was kept whole and refused until shortened by hand. Nothing was posted.

Found: the change was marked Public and the one-to-one message said "It's not public
yet." Fixed in PR #32 (deployed 2026-12-27, `b67a65e`), which has not been run against
a real request. The wording mostly repeated the founder's own sentences. See
`M28.1-update-to-invitation.md`.

## Still not verified on production

- M29.0 and M29.1 (deployed with `main`): anything signed in. The header row beside the
  sidebar, the Copilot button above the bottom bar, a project switch, Copilot from
  "More", a real save before the jump to Agent, a real print dialog, the iOS safe area.
- Mobile width while signed in (the desktop browser used could not be narrowed to 375 px).
- The agent run (Rank my channels / Run through to drafts), confirming a weekly task
  through to verified, and recording a contact message as sent.
- Two-account isolation, export and deletion on a dedicated test account.
- M28.0, after the signed-in pass of 2026-12-26 (retention line, save before leaving,
  Today order, history dialog and archive all confirmed): the final-window "not enough
  to judge" read, the re-analysis path of the history dialog, the export of archived
  experiments, and any real page through the parse5 extractor. See
  `M28.0-protect-and-focus.md`.
- M28.1, after the signed-in pass of 2026-12-27 (contact invited / paused / don't
  contact again, the round's sent record, the refused negative number, an early note,
  all surviving a reload): PR #32 and the changed contact prompt against a real request;
  `Open X` when the browser allows the tab and `I posted it myself`; a due 72h check-in;
  the edited guest draft on the real preview route; signed-in mobile width. The pass of
  2026-12-29 confirmed a due 24h check-in closed as not checked, the re-add refusals of
  #40, the four truth-check issues of #42 and the 44 px round controls of #41 at 375 px
  (example project); still open from those: recording the update as sent from a
  contact's row and the Markdown export of a round. See `M28.1-update-to-invitation.md`.

The fixes for the five findings above are in `M27.4-first-run-fixes.md`, with what that
milestone itself leaves unmeasured.
