# Beta status — what the agent does, and what waits for the owner

Updated 2026-12-27. One page for "what can a founder do on postbeacon.app today".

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
| One update becomes one invitation | live | Today → More tools → Update to invitation; you post and send |
| 24h and 72h check-ins for an invitation | live | Record what you saw, "Nothing yet" or "I didn't check"; no verdict |
| Contact marked invited, paused or don't contact again | live | People to contact; your own report, nothing is sent |
| Edit and copy the signed-out preview draft | live | Signed-out preview; the edit stays in the browser |
| Agent plan with every step in one place | live | Top of `/app` |

## Built and deployed, switched off

These are in the code and the production database. They stay off until the owner does
the steps listed. None of them can be turned on from this repository.

| Capability | Switch | What only the owner can do |
| --- | --- | --- |
| Scheduled posting to X and LinkedIn through Buffer | `BUFFER_PUBLISHING_ENABLED` | Register a Buffer OAuth app; set `BUFFER_CLIENT_ID`, `BUFFER_CLIENT_SECRET`, `BUFFER_REDIRECT_URI`, `BUFFER_TOKEN_ENCRYPTION_KEY` in Vercel; connect a real account; approve one exact test post. See `M26.C5-approved-buffer-scheduling.md` |
| Daily public-source research | `AGENT_RUNS_ENABLED`, `AGENT_MISSIONS_ENABLED` | Confirm both flags in Vercel; approve the paid search and model use. See `M26.C3-daily-research-pilot.md` |
| Reminder emails | `NEXT_PUBLIC_EMAIL_REMINDERS_ENABLED` | Configure Resend and a verified sender |
| Billing | Polar variables | Configure Polar; pricing is hidden during beta |

The current value of each production switch was not read for this page: the Vercel CLI
on the build machine is signed out.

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
