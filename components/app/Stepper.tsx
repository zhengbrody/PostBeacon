import type { Step } from "@/hooks/useLaunchFlow";

const STEPS: { id: Step; label: string }[] = [
  { id: "input", label: "Analyze" },
  { id: "profile", label: "Diagnose" },
  { id: "strategy", label: "Strategy" },
  { id: "results", label: "Workspace" },
];

export function Stepper({
  step,
  enabled = [],
  onNavigate,
}: {
  step: Step;
  enabled?: Step[]; // steps the user has data for and may jump back to
  onNavigate?: (s: Step) => void;
}) {
  const idx = STEPS.findIndex((s) => s.id === step);
  return (
    <ol className="mb-8 flex flex-wrap items-center gap-2 text-xs">
      {STEPS.map((s, i) => {
        const canGo = !!onNavigate && s.id !== step && enabled.includes(s.id);
        const current = i === idx;
        const done = i < idx;
        return (
          <li key={s.id} className="flex items-center gap-2">
            {/* The current step is marked by its border and a done step by a
                tick, not by the solid accent fill that belongs to the page's
                one primary button. */}
            <button
              type="button"
              disabled={!canGo}
              aria-current={current ? "step" : undefined}
              onClick={() => canGo && onNavigate!(s.id)}
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1 transition-colors max-sm:min-h-11 ${
                current
                  ? "border-accent-500 bg-surface-2 text-neutral-50"
                  : done
                    ? "border-line bg-surface-2 text-neutral-200"
                    : "border-transparent bg-surface-2 text-neutral-400"
              } ${canGo ? "cursor-pointer hover:border-accent-500" : "cursor-default"}`}
            >
              {done && (
                <>
                  <span aria-hidden className="text-emerald-300">
                    ✓
                  </span>
                  <span className="sr-only">done: </span>
                </>
              )}
              <span className="font-mono">{i + 1}</span>
              {s.label}
            </button>
            {i < STEPS.length - 1 && <span className="text-neutral-700">→</span>}
          </li>
        );
      })}
    </ol>
  );
}
