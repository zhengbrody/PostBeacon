import { Button } from "@/components/ui/Button";
import { checkWhen, experimentLifecycle, watchFor } from "@/lib/execution";
import { normalizeTrackedUrl } from "@/lib/trackedUrl";
import type { Experiment } from "@/lib/types";

/**
 * The move card once the founder has recorded the post: where it went, when
 * the first check comes and what to look for until then. It never offers the
 * same draft for posting again.
 */
export function PublishedPostCard({
  experiment,
  now,
  early,
}: {
  experiment: Experiment;
  now: Date;
  /** The one way to add what the founder already sees, before the check opens. */
  early?: { label: string; onOpen: () => void };
}) {
  const lifecycle = experimentLifecycle(experiment, now);
  const href = normalizeTrackedUrl(experiment.trackedUrl);
  const first = lifecycle.nextCheckpoint !== "72h";
  return (
    <div className="mt-4 space-y-4" role="group" aria-label="Published post">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-base font-semibold text-neutral-50">
            <span aria-hidden className="text-emerald-400">
              ✓
            </span>
            Published on {experiment.platformName}
          </p>
          <p className="mt-1 text-sm text-neutral-300">
            {lifecycle.complete
              ? lifecycle.headline
              : lifecycle.due
                ? `Your ${first ? "24h" : "72h"} check is open.`
                : lifecycle.dueAt
                  ? `The ${first ? "24h" : "72h"} check opens ${checkWhen(lifecycle.dueAt, now)}. You enter what you see; nothing is measured for you.`
                  : lifecycle.headline}
          </p>
        </div>
        {href && (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center text-sm font-medium text-accent-300 hover:text-accent-200 hover:underline max-sm:min-h-11"
          >
            View post ↗
          </a>
        )}
      </div>

      {!lifecycle.complete && (
        <div>
          <h5 className="text-sm font-medium text-neutral-200">What to watch for</h5>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-neutral-300">
            {watchFor(experiment).map((line) => (
              <li key={line} className="break-words">
                {line}
              </li>
            ))}
          </ul>
        </div>
      )}

      {early && !lifecycle.complete && !lifecycle.due && (
        <Button size="sm" variant="outline" touch onClick={early.onOpen}>
          {early.label}
        </Button>
      )}
    </div>
  );
}
