"use client";

import { Card } from "@/components/ui/Card";
import { Disclosure } from "@/components/ui/Disclosure";
import { PRIMARY_GOALS, recommendedPrimaryGoal } from "@/lib/growth";
import {
  defaultSuccessContract,
  payingGoalNote,
  OUTCOME_METRICS,
  SIGNAL_LABELS,
  successContractSummary,
} from "@/lib/successContract";
import { moreSettingsSummary, WEEKLY_BUDGETS } from "@/lib/setupSummary";
import type { OutcomeMetric, SuccessContract } from "@/lib/types";

/**
 * The goal, on Diagnose. What the strategy cannot be built without stays in
 * view: the primary goal, its signal, the minimum result and the decision
 * window. Baseline, launch date, weekly time and publisher voice are optional
 * and sit in one closed row that states their current values.
 */

// A selected choice is marked by its border and a tick, never by the solid
// accent fill that belongs to the page's one primary button.
const CHOICE = "min-h-11 border text-sm transition-colors";
const CHOICE_ON = "border-accent-500 bg-surface-2 text-neutral-50";
const CHOICE_OFF = "border-line bg-surface-2 text-neutral-300 hover:border-neutral-600";
const INPUT =
  "mt-1.5 min-h-11 w-full rounded-md border border-line bg-surface-2 px-3 text-sm text-neutral-100 outline-none focus:border-accent-500";

function Choice({
  selected,
  onClick,
  className,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  className: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`${CHOICE} ${selected ? CHOICE_ON : CHOICE_OFF} ${className}`}
    >
      {selected && (
        <span aria-hidden className="mr-1.5 text-accent-300">
          ✓
        </span>
      )}
      {children}
    </button>
  );
}

const VOICES = [
  {
    id: "brand",
    label: "Brand voice · safe default",
    detail: "Product/team language. No personal stories or credentials.",
  },
  {
    id: "founder",
    label: "Founder voice",
    detail: "First person is allowed, but only with confirmed facts.",
  },
] as const;

export function LaunchSetup({
  launchDate,
  setLaunchDate,
  weeklyMinutes,
  setWeeklyMinutes,
  successContract,
  stage,
  setSuccessContract,
  publisherVoice,
  setPublisherVoice,
}: {
  launchDate: string;
  setLaunchDate: (v: string) => void;
  weeklyMinutes?: number;
  setWeeklyMinutes: (m?: number) => void;
  successContract?: SuccessContract;
  stage?: string;
  setSuccessContract: (contract: SuccessContract) => void;
  publisherVoice?: "brand" | "founder";
  setPublisherVoice: (voice: "brand" | "founder") => void;
}) {
  const recommended = recommendedPrimaryGoal(stage);
  const primaryGoal = successContract?.primaryGoal;
  const customGoal =
    primaryGoal && !(PRIMARY_GOALS as readonly string[]).includes(primaryGoal);
  const step = successContract?.primarySignal === "revenue" ? "0.01" : "1";

  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-base font-semibold text-neutral-100">
          Goal <span className="text-xs font-normal text-neutral-500">· required</span>
        </h2>
        {successContract && (
          <p className="text-xs text-neutral-300">
            {successContractSummary(successContract)}
          </p>
        )}
      </div>
      <p className="mt-1 text-xs text-neutral-400">
        Every channel and experiment is judged against this one outcome.
        {successContract && " The rule is copied onto each experiment when you publish."}
      </p>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {PRIMARY_GOALS.map((goal) => (
          <Choice
            key={goal}
            selected={primaryGoal === goal}
            onClick={() => setSuccessContract(defaultSuccessContract(goal))}
            className="rounded-full px-3 py-1.5"
          >
            {goal}
          </Choice>
        ))}
        {customGoal && (
          <span
            className={`inline-flex min-h-11 items-center rounded-full border px-3 py-1.5 text-sm ${CHOICE_ON}`}
          >
            <span aria-hidden className="mr-1.5 text-accent-300">
              ✓
            </span>
            {primaryGoal}
          </span>
        )}
      </div>
      {successContract && payingGoalNote(successContract) && (
        <p className="mt-2 text-xs text-neutral-400">{payingGoalNote(successContract)}</p>
      )}
      {!primaryGoal && (
        <button
          type="button"
          className="mt-3 min-h-11 rounded-lg border border-line px-3 py-2 text-left text-sm text-neutral-200 hover:border-accent-500"
          onClick={() => setSuccessContract(defaultSuccessContract(recommended))}
        >
          Use recommended: {recommended}
        </button>
      )}

      {successContract && (
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <label className="text-xs text-neutral-400">
            Primary signal
            <select
              value={successContract.primarySignal}
              onChange={(event) =>
                setSuccessContract({
                  ...successContract,
                  primarySignal: event.target.value as OutcomeMetric,
                  baseline: undefined,
                  customSignalLabel:
                    event.target.value === "custom" ? "My signal" : undefined,
                })
              }
              className={INPUT}
            >
              {OUTCOME_METRICS.map((metric) => (
                <option key={metric} value={metric}>
                  {SIGNAL_LABELS[metric]}
                </option>
              ))}
            </select>
          </label>
          {successContract.primarySignal === "custom" && (
            <label className="text-xs text-neutral-400">
              Name the observable signal
              <input
                maxLength={80}
                value={successContract.customSignalLabel ?? ""}
                onChange={(event) =>
                  setSuccessContract({
                    ...successContract,
                    customSignalLabel: event.target.value,
                  })
                }
                className={INPUT}
                placeholder="e.g. Completed demo tasks"
              />
            </label>
          )}
          <label className="text-xs text-neutral-400">
            Minimum result
            <input
              type="number"
              min="0.01"
              step={step}
              value={successContract.minimumResult}
              onChange={(event) => {
                const minimumResult = Number(event.target.value);
                if (Number.isFinite(minimumResult) && minimumResult > 0) {
                  setSuccessContract({ ...successContract, minimumResult });
                }
              }}
              className={INPUT}
            />
          </label>
          <div className="text-xs text-neutral-400">
            Decide after
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              {(["24h", "72h"] as const).map((window) => (
                <Choice
                  key={window}
                  selected={successContract.evaluationWindow === window}
                  onClick={() =>
                    setSuccessContract({ ...successContract, evaluationWindow: window })
                  }
                  className="rounded-md"
                >
                  {window}
                </Choice>
              ))}
            </div>
          </div>
        </div>
      )}

      <Disclosure
        className="mt-4"
        label={
          <span className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <span className="font-medium text-neutral-200">More settings</span>
            <span className="text-xs text-neutral-500">
              {moreSettingsSummary({
                successContract,
                launchDate,
                weeklyMinutes,
                publisherVoice,
              })}
            </span>
          </span>
        }
      >
        <div className="space-y-5 p-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {successContract && (
              <label className="block text-xs text-neutral-400">
                Comparable baseline · optional
                <input
                  type="number"
                  min="0"
                  step={step}
                  value={successContract.baseline ?? ""}
                  placeholder="Not known"
                  onChange={(event) => {
                    const raw = event.target.value;
                    const baseline = raw === "" ? undefined : Number(raw);
                    if (
                      baseline === undefined ||
                      (Number.isFinite(baseline) && baseline >= 0)
                    ) {
                      setSuccessContract({ ...successContract, baseline });
                    }
                  }}
                  className={INPUT}
                />
                <span className="mt-1 block text-xs text-neutral-500">
                  The result of a genuinely comparable earlier test. Leave it blank when you
                  have none; PostBeacon will not invent improvement.
                </span>
              </label>
            )}
            <label className="block text-xs text-neutral-400">
              Launch date · optional
              <input
                type="date"
                value={launchDate}
                onChange={(e) => setLaunchDate(e.target.value)}
                className={INPUT}
              />
              <span className="mt-1 block text-xs text-neutral-500">
                Day 1 of the calendar. Leave empty to plan in relative days.
              </span>
            </label>
          </div>

          <div className="text-xs text-neutral-400">
            Weekly time · optional
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {WEEKLY_BUDGETS.map((budget) => (
                <Choice
                  key={budget.minutes}
                  selected={weeklyMinutes === budget.minutes}
                  onClick={() =>
                    setWeeklyMinutes(
                      weeklyMinutes === budget.minutes ? undefined : budget.minutes
                    )
                  }
                  className="rounded-full px-3 py-1.5"
                >
                  {budget.label}
                </Choice>
              ))}
            </div>
            <span className="mt-1 block text-xs text-neutral-500">
              Today&apos;s action list budgets itself against this.
            </span>
          </div>

          <div className="text-xs text-neutral-400">
            Publishing voice
            <span className="mt-1 block text-xs text-neutral-500">
              Who the drafts may speak as. It never invents a biography to make a post sound
              personal.
            </span>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {VOICES.map((voice) => (
                <Choice
                  key={voice.id}
                  selected={(publisherVoice ?? "brand") === voice.id}
                  onClick={() => setPublisherVoice(voice.id)}
                  className="rounded-lg p-3 text-left"
                >
                  <span className="font-medium text-neutral-100">{voice.label}</span>
                  <span className="mt-1 block text-xs text-neutral-500">
                    {voice.detail}
                  </span>
                </Choice>
              ))}
            </div>
          </div>
        </div>
      </Disclosure>
    </Card>
  );
}
