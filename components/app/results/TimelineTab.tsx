"use client";

import { useState } from "react";
import { Card } from "@/components/ui/Card";
import { ExecutionProgress } from "./ExecutionProgress";
import { timelineEvents } from "@/lib/today";
import { experimentLifecycle } from "@/lib/execution";
import type { Experiment, OutcomeCheckpoint, WorkspaceState } from "@/lib/types";

/** History rows shown before "Show all". */
const RECENT = 6;

const when = (iso: string) =>
  new Date(iso).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

/**
 * What happened, on Results: the live post's status once, then everything
 * recorded, newest first. A projection, not new storage.
 */
export function TimelineTab({
  workspace,
  activeExperiment,
  explainer,
  onOpenResult,
}: {
  workspace: WorkspaceState;
  activeExperiment?: Experiment;
  /** What the two checks mean, when nothing else on the screen says it. */
  explainer?: string;
  /** Opens a recorded 24h/72h result on its read, where it can be corrected. */
  onOpenResult?: (experimentId: string, checkpoint: OutcomeCheckpoint) => void;
}) {
  const [all, setAll] = useState(false);
  const events = timelineEvents(workspace);
  const shown = all ? events : events.slice(0, RECENT);
  const archived = workspace.archivedExperiments ?? [];
  const archive = archived.length > 0 && (
    <Card className="p-5 sm:p-6">
      <h2 className="text-base font-semibold text-neutral-100">Earlier plans</h2>
      <p className="mt-1 text-sm text-neutral-400">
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
      <section className="space-y-6">
        <Card className="p-5 text-[15px] text-neutral-300 sm:p-6">
          Nothing recorded yet. Post your first draft from Home and record it: the history
          starts there.
        </Card>
        {archive}
      </section>
    );
  }
  const lifecycle = activeExperiment
    ? experimentLifecycle(activeExperiment, new Date())
    : undefined;
  return (
    <section className="space-y-6">
      {activeExperiment && lifecycle && (
        <Card className="p-5 sm:p-6">
          <p className="text-sm text-neutral-300">
            {activeExperiment.status === "stopped" ? "Stopped" : "Posted by you"} ·{" "}
            {activeExperiment.platformName}
          </p>
          <h2 className="mt-1 text-base font-semibold text-neutral-100">
            {lifecycle.headline}
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-neutral-400">
            {lifecycle.detail}
            {!lifecycle.complete && explainer ? ` ${explainer}` : ""}
          </p>
          <div className="mt-4">
            <ExecutionProgress steps={lifecycle.steps} />
          </div>
        </Card>
      )}

      <Card className="p-5 sm:p-6">
        <h2 className="mb-4 text-base font-semibold text-neutral-100">History</h2>
        <ol className="relative space-y-3 border-l border-line pl-5">
          {shown.map((e, i) => (
            <li key={i} className="relative">
              <span className="absolute -left-[1.42rem] top-2 h-2 w-2 rounded-full bg-accent-500" />
              <div className="break-words text-[15px] text-neutral-200">{e.text}</div>
              <div className="text-[13px] text-neutral-400">
                {when(e.at)}
                {e.correctedAt && ` · corrected ${when(e.correctedAt)}`}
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
        {events.length > RECENT && (
          <button
            type="button"
            aria-expanded={all}
            onClick={() => setAll((current) => !current)}
            className="mt-4 inline-flex items-center text-sm font-medium text-accent-300 hover:text-accent-200 max-sm:min-h-11"
          >
            {all ? "Show fewer" : `Show all ${events.length}`}
          </button>
        )}
      </Card>
      {archive}
    </section>
  );
}
