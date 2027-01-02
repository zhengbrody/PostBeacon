# M30 — landing page: one promise a visitor can test in the first click

Presentation and copy only. No reducer, route, SQL, env or dependency change, and no
model request. The guest preview (quota, provider acknowledgement, privacy notice,
one-hour browser handoff — `docs/M23-first-value.md`) is untouched: the landing page
links to it and does not reimplement any part of it.

## The two options

### Option A — "You built it" (shipped)

- Audience line: For independent founders who build with AI coding tools
- Headline: **You built it. Now get people to try it.**
- Sub-line: PostBeacon turns a product update into a post or a message you send
  yourself, then helps you learn from what comes back.
- Primary button: Try with my product → `/app` (the signed-out preview when it is
  configured, otherwise sign-in)
- Secondary button: See how it works → `/app?demo=1` (the example project)

### Option B — "Your latest update" (not shipped)

- Audience line: For independent founders shipping every week
- Headline: **Turn your latest product update into your next customer conversation.**
- Sub-line: Tell PostBeacon what changed. It drafts one invitation for the people most
  likely to care, you send it, and what they say shapes what you build next.
- Primary button: Start with my latest update
- Secondary button: See an example

## The pick: A, and why

1. **The promise has to match the first click.** A signed-out visitor can get one
   suggestion and one checked draft from a URL today (`/api/preview`). The update →
   invitation path needs sign-in and an analysed product first, so B's primary button
   would open a sign-in wall.
2. **"Customer conversation" says more than the product does.** Today a conversation is
   a contact list the founder fills in and a reply the founder records by hand. "Get
   people to try it" is what the product can help with now.
3. **A names the reader's situation in five words.** B needs the reader to already
   think in "updates" and "conversations".
4. B's idea is still on the page, as the "Already shipped something this week?" block
   and its FAQ entry, with the sign-in boundary stated.

Revisit B when a signed-out visitor can start from an update. A test pins that the page
does not carry B's phrase, so the two cannot ship together by accident.

## What the page is now

`app/page.tsx`: Nav → Hero → How it works → What PostBeacon does not do → Questions →
Footer.

- **One source for the promise.** `components/landing/copy.ts` holds the headline,
  audience line, sub-line and both buttons; the hero, `app/layout.tsx` metadata
  (title, description, Open Graph, Twitter) and the share card's text and alt read it.
- **The workflow as it exists**, six steps in one column: paste your product URL → one
  concrete suggestion → an editable, truth-checked draft → post it yourself → record
  what happened → the next step. Five steps show the wording of the matching control in
  the app ("Product URL", "Best first test", "Truth check passed", "Did you publish
  it?", "Add 24h results"). Since the integration these are the constants the app
  itself renders (`lib/appLabels.ts`), and `tests/appLabels.test.ts` ties the two. When the guest preview is configured the section says the first
  three steps work before sign-in, within a visitor limit; otherwise it does not.
- **What PostBeacon does not do** (`Boundaries.tsx`, new): nothing is posted
  automatically; no promise of customers or income; results are what you record; the
  page is fetched server-side and its text sent to the selected model, followed by
  `providerFallbackNotice()` from `lib/privacy.ts` and a link to the Privacy page.
- **FAQ.** Changed: the platform answer (no surface name, so it survives the navigation
  rename, and it now carries the catalog count), "Who is it for?" (same audience as the
  hero). Added: "Will it get me customers?" — no. The model, data-location and
  posting answers still come from `lib/privacy.ts` helpers and are unchanged.
- **Removed:** `PlatformShowcase.tsx` (the platform grid is one FAQ sentence), the
  hero's gradient headline and dotted background, the share card's two gradients.
- **Type and layout.** Body copy 16 px; sentence-case headings; the nav button is an
  outline, so the hero's and the footer's "Try with my product" are the only filled
  buttons; every link, button and FAQ question is at least 44 px tall; a single
  `max-w-3xl` column with no fixed widths; the FAQ icon's transition is off under
  `prefers-reduced-motion`.

## What was NOT claimed

- No testimonial, customer logo, user count, revenue figure or price. The only numbers
  on the page are the platform catalog size (read from `lib/platforms.ts`), 24 and 72
  hours, the step numbers and the year.
- No promise of users, customers or income, and no claim that anything runs or posts on
  its own. With Buffer scheduling disclosed the wording switches to "nothing is posted
  without your approval", as before.
- No timing claim ("in the first minute" from the audit was cut: the preview's latency
  was not measured for this pass).
- No third-party tool names or logos in the audience line.
- No screenshot. The steps quote control wording; the example project behind "See how
  it works" is the product itself.
- "Free during the beta." is stated once, in the hero. Pricing stays hidden.

## Tests

`tests/landingUi.test.ts` (15): the headline and sub-line, the two buttons and their
destinations, metadata and share-card alt equal to the page's promise, step order, both
states of the preview and Buffer switches, the four honesty lines, no invented proof or
figures, the voice lint over the whole page, one filled button per screen, 44 px
targets, no gradient classes, sentence-case headings. The short-path assertions in
`tests/guestDraftEditUi.test.ts` and `tests/privacy.test.ts` pass unchanged.

## Not verified

- Nothing was opened in a browser: no 375 px overflow measurement, no rendered target
  sizes, no look at the share card image. The tests check classes and markup only.
- On a phone the page was not measured: the labels the page quotes are now constants
  shared with /app (`lib/appLabels.ts`, `tests/appLabels.test.ts`), and the unused
  `.text-gradient` and `.bg-grid` rules were removed from `app/globals.css` during
  integration, but neither change was looked at in a browser.
