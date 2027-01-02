import { Card } from "@/components/ui/Card";
import type { TodayView } from "@/lib/today";

/**
 * The week at a glance on Progress: the first-value path, the week's numbers
 * and how reminders reach the founder. Today's header carries one line of it.
 */
export function ProgressSummary({
  view,
  emailRemindersAvailable,
  emailRemindersEnabled,
  onToggleEmailReminders,
}: {
  view: TodayView;
  emailRemindersAvailable: boolean;
  emailRemindersEnabled: boolean;
  onToggleEmailReminders: (enabled: boolean) => void;
}) {
  return (
    <Card className="space-y-4 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-sm font-semibold text-neutral-100">This week</h2>
        <p className="text-xs text-neutral-400">
          {view.loopsThisWeek} completed{" "}
          {view.loopsThisWeek === 1 ? "experiment" : "experiments"} this week ·{" "}
          {view.plannedMinutes
            ? `~${view.plannedMinutes} min due now`
            : "No scheduled work due now"}
          {view.weeklyMinutes ? ` · ${view.weeklyMinutes} min/week budget` : ""}
        </p>
      </div>

      {view.mode === "launch" && (
        <div className="sm:flex sm:items-center sm:gap-6">
          <div className="flex items-center justify-between gap-3 sm:contents">
            <div className="sm:min-w-0 sm:flex-1">
              <h3 className="text-xs font-semibold text-neutral-300">First-value path</h3>
              <p className="mt-1 text-xs text-neutral-400">{view.activation.nextStep}</p>
            </div>
            <span className="shrink-0 text-sm font-semibold text-accent-300 sm:order-last">
              {view.activation.completed}/{view.activation.total}
            </span>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-1.5 sm:mt-0 sm:flex-1">
            {view.activation.milestones.map((milestone) => (
              <div key={milestone.id}>
                <div
                  className={`h-1.5 rounded-full ${
                    milestone.done ? "bg-accent-400" : "bg-surface-2"
                  }`}
                />
                <div
                  className={`mt-1 text-xs ${
                    milestone.done ? "text-neutral-300" : "text-neutral-500"
                  }`}
                >
                  {milestone.label}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3 text-xs text-neutral-400">
        <span>In-app reminders are on for 24h, 72h and weekly review events.</span>
        {emailRemindersAvailable ? (
          <label className="inline-flex cursor-pointer items-center gap-2 text-neutral-300 max-sm:min-h-11">
            <input
              type="checkbox"
              checked={emailRemindersEnabled}
              onChange={(event) => onToggleEmailReminders(event.target.checked)}
              className="accent-accent-500"
            />
            Email me only when an action is due
          </label>
        ) : (
          <span className="text-neutral-500">Email delivery is not connected yet.</span>
        )}
      </div>
    </Card>
  );
}
