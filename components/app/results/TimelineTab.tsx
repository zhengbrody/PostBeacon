import { Card } from "@/components/ui/Card";
import { ExecutionProgress } from "./ExecutionProgress";
import { timelineEvents } from "@/lib/today";
import { checkpointExplainer, experimentLifecycle } from "@/lib/execution";
import type { Experiment, OutcomeCheckpoint, WorkspaceState } from "@/lib/types";

/** Everything that happened, newest first — a projection, not new storage. */
export function TimelineTab({
  workspace,
  activeExperiment,
  onOpenResult,
}: {
  workspace: WorkspaceState;
  activeExperiment?: Experiment;
  /** Opens a recorded 24h/72h result on its read, where it can be corrected. */
  onOpenResult?: (experimentId: string, checkpoint: OutcomeCheckpoint) => void;
}) {
  const events = timelineEvents(workspace);
  const archived = workspace.archivedExperiments ?? [];
  const archive = archived.length > 0 && (
    <Card className="p-6">
      <h2 className="text-lg font-semibold">Earlier plans</h2>
      <p className="mt-1 text-xs text-neutral-400">
        Published before this plan was rebuilt. Kept as they were recorded and included in
        your export; they do not guide the next step.
      </p>
      <ul className="mt-3 space-y-2 text-sm text-neutral-200">
        {archived.map((e) => (
          <li key={e.id}>
            {e.platformName}
            {e.community ? ` · ${e.community}` : ""} · published{" "}
            {new Date(e.publishedAt).toLocaleDateString([], {
              year: "numeric",
              month: "short",
              day: "numeric",
            })}{" "}
            · {e.outcomes.length === 1 ? "1 result" : `${e.outcomes.length} results`}{" "}
            recorded
          </li>
        ))}
      </ul>
    </Card>
  );
  if (events.length === 0) {
    return (
      <section className="space-y-4">
        <Card className="p-6 text-sm text-neutral-500">
          Nothing yet — publish your first planned post from Today and the timeline starts
          itself.
        </Card>
        {archive}
      </section>
    );
  }
  const lifecycle = activeExperiment
    ? experimentLifecycle(activeExperiment, new Date())
    : undefined;
  return (
    <section className="space-y-4">
      {activeExperiment && lifecycle && (
        <Card className="border-accent-800/70 bg-accent-950/20 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-accent-300">
                Current experiment · {activeExperiment.platformName}
              </div>
              <h2 className="mt-1 text-lg font-semibold">{lifecycle.headline}</h2>
              <p className="mt-1 text-xs text-neutral-400">
                {lifecycle.detail}
                {lifecycle.complete
                  ? ""
                  : ` ${checkpointExplainer(activeExperiment.successContract?.evaluationWindow)}`}
              </p>
            </div>
            <span className="rounded-full bg-surface-2 px-2.5 py-1 text-[11px] text-neutral-400">
              {activeExperiment.status}
            </span>
          </div>
          <div className="mt-4">
            <ExecutionProgress steps={lifecycle.steps} />
          </div>
        </Card>
      )}

      <Card className="p-6">
        <h2 className="mb-4 text-lg font-semibold">What changed</h2>
        <ol className="relative space-y-3 border-l border-line pl-5">
          {events.map((e, i) => (
            <li key={i} className="relative">
              <span className="absolute -left-[1.42rem] top-1.5 h-2 w-2 rounded-full bg-accent-500" />
              <div className="text-sm text-neutral-200">
                <span className="mr-1.5">{e.icon}</span>
                {e.text}
              </div>
              <div className="text-xs text-neutral-500">
                {new Date(e.at).toLocaleString([], {
                  month: "short",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
                {e.correctedAt &&
                  ` · corrected ${new Date(e.correctedAt).toLocaleString([], {
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}`}
                {e.result && onOpenResult && (
                  <>
                    {" · "}
                    <button
                      type="button"
                      className="underline underline-offset-2 hover:text-neutral-200 max-sm:min-h-11"
                      onClick={() =>
                        onOpenResult(e.result!.experimentId, e.result!.checkpoint)
                      }
                    >
                      Open this result
                    </button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ol>
      </Card>
      {archive}
    </section>
  );
}
