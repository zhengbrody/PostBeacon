"use client";

import { Button } from "@/components/ui/Button";

export type DemoGuideStep = "prepare" | "publish" | "measure" | "learn";

const STEPS: Array<{
  id: DemoGuideStep;
  title: string;
  body: string;
  action: string;
}> = [
  {
    id: "prepare",
    title: "Start with the draft",
    body: "One channel was chosen for this product and one post is written from its confirmed facts.",
    action: "Show me the draft",
  },
  {
    id: "publish",
    title: "Post it yourself, then record it",
    body: "Pick a version, edit it, and record the draft on screen as posted. PostBeacon never posts for you and never claims a result.",
    action: "Try recording a post",
  },
  {
    id: "measure",
    title: "Add an honest result",
    body: "In your own project this check opens a day after you post. A number you leave empty stays empty, and a real zero is a valid result.",
    action: "Add the example result",
  },
  {
    id: "learn",
    title: "See what to do next",
    body: "The 24h result is a first signal; the 72h check is the one that decides. See what the result says and the follow-ups you could choose.",
    action: "Show the follow-up choices",
  },
];

export interface DemoGuideProps {
  /** Projected from the existing demo/workspace state; this component stores nothing. */
  currentStep: DemoGuideStep;
  /** False once the walkthrough was skipped or finished: only the notice remains. */
  open: boolean;
  /** Runs the real demo action or navigation for the current workspace step. */
  onPrimaryAction: (step: DemoGuideStep) => void;
  onSkip: () => void;
  /** Leaves the example for the founder's own URL. */
  onTryOwn: () => void;
  busy?: boolean;
}

/**
 * The example project's one strip: the fictional-example notice and a
 * controlled walkthrough, kept to one line of chrome so it never pushes the
 * task out of the first screen. What a step shows is behind "About this
 * step". The parent owns all navigation and workspace state, so the guide
 * cannot drift from what the page really does.
 */
export function DemoGuide({
  currentStep,
  open,
  onPrimaryAction,
  onSkip,
  onTryOwn,
  busy = false,
}: DemoGuideProps) {
  const activeIndex = STEPS.findIndex((step) => step.id === currentStep);
  const active = STEPS[activeIndex] ?? STEPS[0];
  const tryOwn = (
    <Button type="button" size="sm" variant="ghost" touch onClick={onTryOwn}>
      Try your own URL
    </Button>
  );

  if (!open) {
    return (
      <div className="no-print flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border border-line px-3 py-1.5 text-[13px] text-neutral-300">
        <span>
          <span className="font-semibold text-neutral-100">
            Fictional example · never saved.
          </span>{" "}
          It makes no model calls and never posts anything.
        </span>
        {tryOwn}
      </div>
    );
  }

  return (
    <div
      className="no-print rounded-lg border border-line px-3 py-1.5"
      role="region"
      aria-label="Example walkthrough"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p
          className="min-w-0 flex-1 basis-56 text-[13px] text-neutral-300"
          aria-live="polite"
        >
          <span className="font-semibold text-neutral-100">
            Fictional example · never saved.
          </span>{" "}
          Step {activeIndex + 1} of {STEPS.length}: {active.title}
        </p>
        <div className="flex flex-wrap items-center gap-1">
          <Button
            type="button"
            size="sm"
            variant="outline"
            touch
            onClick={() => onPrimaryAction(active.id)}
            disabled={busy}
          >
            {busy ? "Updating example…" : active.action}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            touch
            onClick={onSkip}
            disabled={busy}
            aria-label="Skip walkthrough"
          >
            Skip
          </Button>
          {tryOwn}
        </div>
      </div>
      <details className="text-[13px] text-neutral-400">
        <summary className="cursor-pointer py-0.5 max-sm:flex max-sm:min-h-11 max-sm:items-center">
          About this step
        </summary>
        <p className="pb-1 leading-snug">
          {active.body} No model calls are made and nothing is posted.
        </p>
      </details>
    </div>
  );
}
