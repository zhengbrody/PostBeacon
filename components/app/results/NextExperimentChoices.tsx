"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";
import { checkpointExplainer } from "@/lib/execution";
import type { AfterResult } from "@/lib/nextMove";
import { checkpointLabel, memorySentence, verdictLabel } from "@/lib/resultLabels";
import { isFinalContractCheckpoint } from "@/lib/successContract";
import type {
  AngleRecord,
  Experiment,
  MarketingStrategy,
  PlannedExperiment,
} from "@/lib/types";

/** What a chosen follow-up changes, in the founder's words. */
const CHANGE_LABELS: Record<PlannedExperiment["variable"], string> = {
  hook: "new opening",
  cta: "new call to action",
  venue: "different place",
  angle: "different message",
  exploratory: "a first try, nothing to compare with yet",
};

/**
 * What the latest result says and the founder's choice of follow-up. Explicit
 * confirmation creates work, never a publication or an invented result. Which
 * option is advised, and whether it is time to choose at all, come from the
 * one next-move decision (`step`); this card ranks nothing itself.
 */
export function NextExperimentChoices({
  experiment,
  strategy,
  queue,
  loading,
  onPlan,
  onStop,
  evidenceState,
  step,
  openSignal = 0,
  explain = false,
}: {
  experiment: Experiment;
  strategy: MarketingStrategy | null;
  queue: PlannedExperiment[];
  loading: boolean;
  onPlan: (plan: PlannedExperiment) => void;
  onStop: () => void;
  evidenceState?: AngleRecord["evidenceState"];
  /** Where this experiment stands: waiting for its deciding check, or ready. */
  step?: AfterResult;
  /** Say what the two checks mean here. One place per screen says it. */
  explain?: boolean;
  /** Bump to open the choices, bring them into view and focus them. */
  openSignal?: number;
}) {
  const [choice, setChoice] = useState<"hook" | "venue" | "stop">();
  const [early, setEarly] = useState(false);
  const choicesRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (openSignal <= 0) return;
    setEarly(true);
    // After the row has opened and the page has settled its own scroll. A
    // timer, not an animation frame: a frame never comes in a hidden tab.
    const timer = setTimeout(() => {
      choicesRef.current?.scrollIntoView?.({ behavior: "instant", block: "center" });
      choicesRef.current?.focus({ preventScroll: true });
    }, 0);
    return () => clearTimeout(timer);
  }, [openSignal]);
  const [platformId, setPlatformId] = useState(experiment.platformId);
  const [venue, setVenue] = useState("");
  const queued = queue.some(
    (item) =>
      item.sourceExperimentId === experiment.id &&
      item.status !== "cancelled" &&
      item.status !== "published"
  );
  const platform = strategy?.recommendations.find((item) => item.platformId === platformId);
  function confirm() {
    if (choice === "stop") {
      onStop();
      setChoice(undefined);
      return;
    }
    if (!choice || queued) return;
    const snapshot = experiment.snapshot;
    onPlan({
      id: crypto.randomUUID(),
      templateId: `follow-up:${choice}`,
      sourceExperimentId: experiment.id,
      sourceOutcomeId: experiment.outcomes.at(-1)?.id,
      platformId: choice === "hook" ? experiment.platformId : platformId,
      platformName:
        choice === "hook"
          ? experiment.platformName
          : (platform?.platformName ?? experiment.platformName),
      venue: choice === "hook" ? experiment.community : venue.trim(),
      angle: experiment.angle,
      variable: snapshot ? choice : "exploratory",
      heldConstant: !snapshot
        ? "The original post's text was not kept, so this is a fresh test, not a comparison."
        : choice === "hook"
          ? "Keep the text, the message and the place the same; change only the opening."
          : "Keep the message and change the place. If the format has to change too, the two results cannot be compared directly.",
      successContract: experiment.successContract,
      status: "planned",
      createdAt: new Date().toISOString(),
    });
    setChoice(undefined);
  }
  const latest = experiment.outcomes.at(-1);
  const window = experiment.successContract?.evaluationWindow ?? "72h";
  const waiting = step?.stage === "wait" && !queued;
  const advised = step?.stage === "decide" ? step.recommended : undefined;
  const choices = (
    <div
      ref={choicesRef}
      tabIndex={-1}
      role="group"
      aria-label="Follow-up choices"
      className="rounded-lg outline-none focus-visible:ring-1 focus-visible:ring-accent-500"
    >
      <h3 className="text-base font-semibold text-neutral-100">
        {waiting ? "Choose a follow-up early" : "What do you want to try next?"}
      </h3>
      <p className="mt-1 text-sm text-neutral-400">
        {waiting
          ? `Optional. The ${step?.checkpoint ?? window} check has not been read yet, so a choice made now is made on a first signal.`
          : "One result can be luck. Change one thing, or stop."}
      </p>
      {queued ? (
        <p className="mt-3 text-sm text-emerald-300" role="status">
          Your next post is saved under “Up next”. Continue from Home.
        </p>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            size="sm"
            variant={advised === "hook" ? "primary" : "outline"}
            className="min-h-11"
            disabled={loading}
            onClick={() => setChoice("hook")}
          >
            Same place, new opening{advised === "hook" ? " · recommended" : ""}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="min-h-11"
            disabled={loading}
            onClick={() => setChoice("venue")}
          >
            Same message, different place
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="min-h-11"
            disabled={loading}
            onClick={() => setChoice("stop")}
          >
            Stop following this post
          </Button>
        </div>
      )}
      {choice && !queued && (
        <div className="mt-3 space-y-3 border-t border-line pt-3">
          {choice === "venue" && (
            <>
              <label className="block text-sm text-neutral-300">
                Channel
                <select
                  className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface-2 px-2"
                  value={platformId}
                  onChange={(event) => setPlatformId(event.target.value)}
                >
                  {strategy?.recommendations.map((item) => (
                    <option key={item.platformId} value={item.platformId}>
                      {item.platformName}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm text-neutral-300">
                Where exactly · check its current rules yourself
                <input
                  maxLength={200}
                  value={venue}
                  onChange={(event) => setVenue(event.target.value)}
                  placeholder="e.g. a named community or audience"
                  className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface-2 px-2"
                />
              </label>
            </>
          )}
          <p className="text-sm text-neutral-400">
            {choice === "stop"
              ? "Stops the checks for this post. The post, your history and your other posts are not changed."
              : "Saves your choice under “Up next”. Writing its draft is a separate step, and you post it yourself."}
          </p>
          <div className="flex gap-2">
            <Button
              disabled={
                loading ||
                (choice === "venue" &&
                  (!venue.trim() ||
                    (platformId === experiment.platformId &&
                      venue.trim() === experiment.community)))
              }
              onClick={confirm}
            >
              {choice === "stop" ? "Stop following" : "Choose this"}
            </Button>
            <Button variant="ghost" onClick={() => setChoice(undefined)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  );
  return (
    <div className="mt-5 rounded-xl border border-line bg-surface-2/40 p-4 sm:p-5">
      <div
        className="mb-4 border-b border-line pb-3 text-sm text-neutral-400"
        role="status"
      >
        <p className="text-[13px] text-neutral-400">What you learned</p>
        <p className="text-[15px] font-semibold text-neutral-100">
          {latest
            ? `${checkpointLabel(latest.checkpoint, window)}: ${
                latest.verdict ? verdictLabel(latest.verdict) : "saved"
              }`
            : "No result recorded yet"}
        </p>
        {explain && <p className="mt-1">{checkpointExplainer(window)}</p>}
        <p className="mt-1">
          {queued
            ? "You chose your next post; it is under “Up next”."
            : (step?.title ?? "The next step is your choice.")}
        </p>
        <details className="mt-1">
          <summary className="min-h-11 cursor-pointer py-1 text-[13px] text-neutral-400 sm:min-h-0">
            Details
          </summary>
          <p className="mt-1">
            {memorySentence({
              evidenceState,
              verdict: latest?.verdict,
              deciding: latest
                ? isFinalContractCheckpoint(latest.checkpoint, window)
                : false,
              window,
              comparable: Boolean(experiment.snapshot),
            })}
          </p>
          <p className="mt-1">Your plan changes only when you choose.</p>
        </details>
      </div>
      {waiting ? (
        <Disclosure
          label="Choose a follow-up early (optional)"
          open={early}
          onOpenChange={setEarly}
        >
          <div className="p-3">{choices}</div>
        </Disclosure>
      ) : (
        choices
      )}
    </div>
  );
}

export function PlannedExperimentQueue({
  queue,
  loading,
  demo = false,
  onPrepare,
  onOpen,
  onCancel,
}: {
  queue: PlannedExperiment[];
  loading: boolean;
  demo?: boolean;
  onPrepare: (id: string) => void;
  onOpen: (plan: PlannedExperiment) => void;
  onCancel: (id: string) => void;
}) {
  const active = queue.filter(
    (item) => item.status === "planned" || item.status === "ready"
  );
  if (!active.length) return null;
  return (
    <section aria-labelledby="up-next">
      <h3 id="up-next" className="text-base font-semibold text-neutral-100">
        Up next · {active.length}
      </h3>
      <p className="mt-1 text-sm text-neutral-400">
        {demo ? "Example list, never saved." : "Saved with this project."} Nothing is posted
        automatically.
      </p>
      <ul className="mt-3 divide-y divide-line">
        {active.map((item) => (
          <li key={item.id} className="py-3">
            <div className="text-[15px] font-medium text-neutral-100">
              {item.platformName} · {CHANGE_LABELS[item.variable]}
            </div>
            <p className="mt-1 break-words text-sm text-neutral-400">
              {item.venue || "Place not chosen yet"} · {item.angle}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                className="min-h-11"
                disabled={loading}
                onClick={() =>
                  item.status === "ready" ? onOpen(item) : onPrepare(item.id)
                }
              >
                {item.status === "ready"
                  ? "Review the draft"
                  : "Prepare my post · 1 model request"}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="min-h-11"
                disabled={loading}
                onClick={() => onCancel(item.id)}
              >
                Cancel
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
