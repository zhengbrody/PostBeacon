"use client";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

export type DemoGuideStep = "prepare" | "publish" | "measure" | "learn";

const STEPS: Array<{
  id: DemoGuideStep;
  label: string;
  title: string;
  body: string;
  action: string;
}> = [
  {
    id: "prepare",
    label: "Prepare",
    title: "Start with one evidence-backed move",
    body: "See why this channel was chosen, which verified facts support the draft, and what signal the experiment is meant to test.",
    action: "Show me the draft",
  },
  {
    id: "publish",
    label: "Publish",
    title: "Review before anything goes live",
    body: "Pick a variant, edit the copy, and confirm a manual publish of the draft on screen. PostBeacon never posts or claims success on your behalf.",
    action: "Try the publish step",
  },
  {
    id: "measure",
    label: "Measure",
    title: "Record an honest result",
    body: "Add a simulated 24h result. In your own project this check opens a day after you post; missing numbers stay empty, and a real zero is a valid result.",
    action: "Record the example result",
  },
  {
    id: "learn",
    label: "Learn",
    title: "See what changes next",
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
 * The example project's one strip of chrome: the fictional-example notice and a
 * controlled walkthrough. The parent owns all ephemeral navigation and durable
 * workspace state, so the guide can never drift from the actual
 * Prepare → Publish → Measure → Learn lifecycle.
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
    <Button type="button" size="sm" variant="outline" touch onClick={onTryOwn}>
      Try your own URL →
    </Button>
  );

  if (!open) {
    return (
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-md border border-accent-700/50 bg-accent-600/10 px-4 py-2 text-xs text-accent-200">
        <span>
          <span className="font-semibold">Fictional example · never saved.</span> It makes
          no model calls and never posts anything.
        </span>
        {tryOwn}
      </div>
    );
  }

  return (
    <Card
      className="no-print border-accent-500/40 bg-accent-600/5 px-4 py-2"
      role="region"
      aria-label="Example walkthrough"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-56" aria-live="polite">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-accent-300">
            Example · Step {activeIndex + 1} of {STEPS.length} · {active.label}
          </p>
          <h2 className="mt-0.5 text-sm font-semibold text-neutral-100">{active.title}</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            touch
            onClick={() => onPrimaryAction(active.id)}
            disabled={busy}
          >
            {busy ? "Updating example…" : `${active.action} →`}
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
      <p className="mt-1 text-xs leading-snug text-neutral-400">
        {active.body}{" "}
        <span className="text-neutral-500">
          Fictional example: never saved, no model calls, nothing posted.
        </span>
      </p>
    </Card>
  );
}
