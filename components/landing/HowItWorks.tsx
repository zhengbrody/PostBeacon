import {
  BEST_FIRST_TEST_LABEL,
  PRODUCT_URL_LABEL,
  PUBLISH_QUESTION,
  TRUTH_CHECK_PASSED_LABEL,
  addResultsLabel,
} from "@/lib/appLabels";
import { bufferPublishingDisclosed, guestPreviewConfigured } from "@/lib/privacy";

/**
 * `label` is the wording of the control or line the step shows in the app,
 * read from the constants the app itself renders (`lib/appLabels.ts`).
 */
export const STEPS: { title: string; body: string; label?: string }[] = [
  {
    title: "Paste your product URL",
    body: "PostBeacon reads the page and separates what it says from what is only inferred or still unknown.",
    label: PRODUCT_URL_LABEL,
  },
  {
    title: "Get one concrete suggestion",
    body: "One place to post, why it fits your product and the angle to take. The full ranking is there if you want it.",
    label: BEST_FIRST_TEST_LABEL,
  },
  {
    title: "Edit a truth-checked draft",
    body: "The draft is checked against what your page says. Change anything; a claim the page does not support is flagged until you fix it.",
    label: TRUTH_CHECK_PASSED_LABEL,
  },
  {
    title: "Post it yourself",
    body: "Copy the draft, post it from your own account, then say that you did. PostBeacon never posts for you.",
    label: PUBLISH_QUESTION,
  },
  {
    title: "Record what happened",
    body: "After 24 and 72 hours, enter what you saw: replies, clicks, signups. A field you leave empty is not counted as zero.",
    label: addResultsLabel("24h"),
  },
  {
    title: "Get the next step",
    body: "PostBeacon reads your numbers with a rule it shows you, then suggests what to test next.",
  },
];

const APPROVED_SCHEDULE_BODY =
  "Copy the draft and post it from your own account, or separately approve its exact text, Buffer account and schedule. Then say that it went out.";

export function HowItWorks() {
  return (
    <section id="how" className="mx-auto max-w-3xl px-5 py-16">
      <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
        From your product link to the next step
      </h2>
      <p className="mt-3 text-base leading-relaxed text-neutral-400">
        {guestPreviewConfigured()
          ? "The first three steps work before you sign in, within a visitor limit. The rest needs an account, so what you record is kept."
          : "One loop you can finish and repeat. It needs an account, so what you record is kept."}
      </p>
      <ol className="mt-8 space-y-3">
        {STEPS.map((s, i) => (
          <li
            key={s.title}
            className="flex gap-4 rounded-xl border border-line bg-surface/60 p-5"
          >
            <span
              aria-hidden
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-600/20 font-mono text-accent-300"
            >
              {i + 1}
            </span>
            <div className="min-w-0">
              <h3 className="font-semibold">{s.title}</h3>
              <p className="mt-1.5 text-base leading-relaxed text-neutral-400">
                {s.label === PUBLISH_QUESTION && bufferPublishingDisclosed()
                  ? APPROVED_SCHEDULE_BODY
                  : s.body}
              </p>
              {s.label && (
                <p className="mt-2 text-sm text-neutral-500">
                  In the app:{" "}
                  <span className="rounded border border-line px-1.5 py-0.5 text-neutral-300">
                    {s.label}
                  </span>
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>
      <div className="mt-8 rounded-xl border border-line bg-surface/60 p-5 sm:p-6">
        <h3 className="font-semibold">Already shipped something this week?</h3>
        <p className="mt-1.5 text-base leading-relaxed text-neutral-400">
          There is a shorter path once you are signed in and PostBeacon has read your
          product page. Say what you shipped, who should try it and what you want to hear
          back. You get one invitation to check and edit: a post when the change is public,
          and a message for someone you already know. You post and send it yourself.
          PostBeacon sends nothing and contacts nobody.
        </p>
      </div>
    </section>
  );
}
