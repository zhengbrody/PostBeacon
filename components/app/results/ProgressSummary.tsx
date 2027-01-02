import { Card } from "@/components/ui/Card";
import { figureText, type WeekFigures } from "@/lib/home";
import type { TodayView } from "@/lib/today";

/** Said once wherever the week's numbers show. */
export const WEEK_SOURCE_NOTE =
  "Only what you recorded yourself, from the last 7 days. PostBeacon measures nothing on its own.";

/**
 * The week in four numbers, on Home and on Results. Every number is the
 * founder's own entry; one that was never entered reads "Not recorded".
 */
export function WeekTiles({ figures }: { figures: WeekFigures }) {
  const missing = (count: number) =>
    count > 0 ? `${count} more without an entry` : undefined;
  const tiles: { label: string; value: string; notes: (string | undefined)[] }[] = [
    {
      label: "Published",
      value: String(figures.published),
      notes: ["Recorded by you as posted or sent"],
    },
    {
      label: "Replies",
      value: figureText(figures.replies),
      notes: [
        "From your posts and updates",
        missing(figures.replies.missing),
        // Not added in: the same reply may be in an update's check-in too.
        figures.contactReplies > 0
          ? `Contacts you marked as replied: ${figures.contactReplies} (not added in)`
          : undefined,
      ],
    },
    {
      label: "Product trials",
      value: figureText(figures.trials),
      notes: [
        missing(figures.trials.missing),
        figures.signups !== null
          ? `Signups you recorded on posts: ${figures.signups}`
          : undefined,
      ],
    },
    {
      label: "Paying customers",
      value: figureText(figures.payingCustomers),
      notes: [
        figures.revenue !== null ? `Revenue you reported: $${figures.revenue}` : undefined,
      ],
    },
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
      {tiles.map((tile) => (
        <div key={tile.label} className="min-w-0">
          <dt className="text-[13px] text-neutral-400">{tile.label}</dt>
          <dd
            className={
              tile.value === "Not recorded"
                ? "mt-0.5 text-[15px] text-neutral-300"
                : "mt-0.5 text-xl font-semibold text-neutral-50"
            }
          >
            {tile.value}
          </dd>
          {tile.notes.map(
            (note) =>
              note && (
                <dd key={note} className="mt-0.5 break-words text-[13px] text-neutral-400">
                  {note}
                </dd>
              )
          )}
        </div>
      ))}
    </dl>
  );
}

/**
 * The top of Results: the week's numbers, how many posts got their deciding
 * result, the first steps while they are open, and how reminders arrive.
 */
export function ProgressSummary({
  view,
  figures,
  emailRemindersAvailable,
  emailRemindersEnabled,
  onToggleEmailReminders,
}: {
  view: TodayView;
  figures: WeekFigures;
  emailRemindersAvailable: boolean;
  emailRemindersEnabled: boolean;
  onToggleEmailReminders: (enabled: boolean) => void;
}) {
  return (
    <Card className="space-y-4 p-5 sm:p-6">
      <div>
        <h2 className="text-xl font-semibold text-neutral-50">This week</h2>
        <p className="mt-1 text-[13px] text-neutral-400">{WEEK_SOURCE_NOTE}</p>
      </div>
      <WeekTiles figures={figures} />
      <p className="text-sm text-neutral-300">
        {view.loopsThisWeek} {view.loopsThisWeek === 1 ? "post" : "posts"} with a deciding
        result this week.{" "}
        <span className="text-neutral-400">
          A post counts once its deciding check (72h unless your goal says 24h) is recorded.
        </span>
      </p>

      {view.mode === "launch" && (
        <p className="text-sm text-neutral-300">
          Getting started:{" "}
          {view.activation.milestones.map((milestone, index) => (
            <span key={milestone.id}>
              {index > 0 && " · "}
              <span className={milestone.done ? "text-emerald-300" : "text-neutral-400"}>
                {milestone.label} {milestone.done ? "✓" : "—"}
              </span>
            </span>
          ))}
          . <span className="text-neutral-400">{view.activation.nextStep}</span>
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3 text-[13px] text-neutral-400">
        <span>In this app you are reminded when a 24h or 72h check opens.</span>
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
          <span>Email delivery is not connected yet.</span>
        )}
      </div>
    </Card>
  );
}
