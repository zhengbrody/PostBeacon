import { PLATFORMS } from "./platforms";
import { HOUR, SCHEDULED_CHECKPOINTS, checkpointDueMs } from "./checkpoints";
import { clipString } from "./coerce";
import { growthMode, type GrowthMode } from "./growth";
import {
  completedLoopVerdict,
  completedScheduledVerdict,
  effectiveExperimentVerdict,
} from "./experimentHistory";
import {
  hasObservedReach,
  reasonForModel,
  isFinalContractCheckpoint,
  outcomeSignal,
  signalLabel,
} from "./successContract";
import { deriveAngleEvidence, measuredOutcome } from "./learningEvidence";
import {
  draftExecutionKey,
  draftKeyFromPostTaskId,
  postTaskId,
  recordTaskId,
} from "./experimentIdentity";
import type {
  AngleRecord,
  Experiment,
  ExperimentVerdict,
  GenerateResult,
  MarketingStrategy,
  Outcome,
  OutcomeCheckpoint,
  SuccessContract,
  TaskRecord,
  VerdictCall,
  WorkspaceState,
} from "./types";

/**
 * The workspace engine. Everything here is a pure derivation over plan +
 * workspace state — Today cards are never stored, verdicts are rule-based and
 * explainable (same trust posture as M13 scoring: the model writes copy,
 * never judgments), and the north star is computed, not counted by hand.
 */

// ---------------------------------------------------------------------------
// Today derivation (≤3 action cards)

export const MAX_TODAY_ACTIONS = 3;
export const RECORD_MINUTES = 5;
const EFFORT_MINUTES: Record<"low" | "medium" | "high", number> = {
  low: 20,
  medium: 45,
  high: 90,
};
const CUSTOM_MINUTES = 15;

export interface TodayAction {
  id: string; // stable across renders — TaskRecord references it
  kind: "record" | "post" | "prepare" | "custom" | "review" | "research";
  title: string;
  whyNow: string;
  estMinutes: number;
  due: boolean; // false = shown as "up next"
  platformId?: string;
  experimentId?: string;
  checkpoint?: Extract<OutcomeCheckpoint, "24h" | "72h">;
  postIdx?: number;
  plannedExperimentId?: string;
}

/**
 * What is on the founder's plate, before anything is ranked: `actions` are
 * candidates. Which one is THE next move is `decideNextMove` (lib/nextMove.ts).
 */
export interface TodayView {
  actions: TodayAction[];
  mode: GrowthMode;
  loopsThisWeek: number;
  plannedMinutes: number; // sum of shown due actions
  weeklyMinutes?: number;
  activation: ActivationProgress;
}

export interface ActivationProgress {
  completed: number;
  total: number;
  loopsClosed: number;
  activated: boolean;
  milestones: { id: "plan" | "publish" | "learn"; label: string; done: boolean }[];
  nextStep: string;
}

/**
 * The one quiet line in Today's header: the first-value path while it is open,
 * then the week's completed experiments. The detail is on Progress.
 */
export function todayHeaderLine(
  view: Pick<TodayView, "mode" | "loopsThisWeek" | "activation">
): string {
  const loops = `${view.loopsThisWeek} completed ${
    view.loopsThisWeek === 1 ? "experiment" : "experiments"
  } this week`;
  return view.mode === "launch"
    ? `First-value path ${view.activation.completed}/${view.activation.total} · ${loops}`
    : loops;
}

const hasScheduledResult = (experiment: Experiment) =>
  experiment.outcomes.some(
    (outcome) => outcome.checkpoint === "24h" || outcome.checkpoint === "72h"
  );

/** A first scheduled result with a read: the first-value milestone. */
const hasFirstRead = (experiment: Experiment) =>
  Boolean(completedScheduledVerdict(experiment)) && hasScheduledResult(experiment);
/** Completed: the deciding check was read. */
const hasCompletedRead = (experiment: Experiment) =>
  Boolean(completedLoopVerdict(experiment)) && hasScheduledResult(experiment);

/** The first-value path, derived locally from the user's own workspace. No
 * cross-user event collection is needed to make the next success obvious. */
export function activationProgress(workspace: WorkspaceState): ActivationProgress {
  const published = workspace.experiments.length > 0;
  const loopsClosed = workspace.experiments.filter(hasCompletedRead).length;
  const learned = workspace.experiments.some(hasFirstRead);
  const milestones: ActivationProgress["milestones"] = [
    { id: "plan", label: "Plan ready", done: true },
    { id: "publish", label: "First post", done: published },
    { id: "learn", label: "First result", done: learned },
  ];
  const nextStep = !published
    ? "Publish one draft to start your first measured experiment."
    : !learned
      ? "Come back for the 24h check: it is your first signal."
      : loopsClosed === 0
        ? "First result recorded. The check that decides completes this experiment."
        : loopsClosed === 1
          ? "First experiment completed. Complete a second this week to make the workflow repeatable."
          : `${loopsClosed} experiments completed. Keep the weekly rhythm going.`;

  return {
    completed: milestones.filter((m) => m.done).length,
    total: milestones.length,
    loopsClosed,
    activated: learned,
    milestones,
    nextStep,
  };
}

/** Check-ins that are due and unrecorded for a live/analyzed experiment. */
export function dueCheckpoints(exp: Experiment, now: Date): ("24h" | "72h")[] {
  if (exp.status === "stopped") return [];
  const has = (cp: OutcomeCheckpoint) => exp.outcomes.some((o) => o.checkpoint === cp);
  // Once the 72h result is in, a 24h check that was never recorded is past:
  // asking for it now would ask for a number nobody can still observe.
  return SCHEDULED_CHECKPOINTS.filter(
    (cp) =>
      now.getTime() >= checkpointDueMs(exp.publishedAt, cp) &&
      !has(cp) &&
      !(cp === "24h" && has("72h"))
  );
}

/** Days since launch day (day 1 = launch day itself); null without a date. */
function planDay(launchDate: string | undefined, now: Date): number | null {
  if (!launchDate) return null;
  const base = new Date(launchDate + "T00:00:00");
  if (isNaN(base.getTime())) return null;
  return Math.floor((now.getTime() - base.getTime()) / (24 * HOUR)) + 1;
}

const hoursAgo = (iso: string, now: Date) =>
  Math.max(1, Math.round((now.getTime() - new Date(iso).getTime()) / HOUR));

interface PlanSlice {
  launchDate?: string;
  strategy: MarketingStrategy | null;
  result: GenerateResult | null;
  workspace: WorkspaceState;
}

export function deriveToday(plan: PlanSlice, now: Date): TodayView {
  const { result, strategy, workspace } = plan;
  const acted = new Set(workspace.taskLog.map((t) => t.id));
  const actions: TodayAction[] = [];

  // 1. Due check-ins first — the loop only closes when results come back.
  const records = workspace.experiments
    .flatMap((exp) =>
      dueCheckpoints(exp, now).map((cp) => ({
        exp,
        cp,
        dueAt: checkpointDueMs(exp.publishedAt, cp),
      }))
    )
    .filter(({ exp, cp }) => !acted.has(recordTaskId(exp.id, cp)))
    .sort((a, b) => a.dueAt - b.dueAt);
  for (const { exp, cp } of records) {
    actions.push({
      id: recordTaskId(exp.id, cp),
      kind: "record",
      title: `Record ${cp} results — ${exp.platformName}`,
      whyNow: `Published ${hoursAgo(exp.publishedAt, now)}h ago${
        exp.community ? ` in ${exp.community}` : ""
      }. ${
        isFinalContractCheckpoint(cp, exp.successContract?.evaluationWindow ?? "72h")
          ? `The ${cp} result is the one that decides your next move.`
          : `The ${cp} result is a first signal; the 72h check decides.`
      }`,
      estMinutes: RECORD_MINUTES,
      due: true,
      platformId: exp.platformId,
      experimentId: exp.id,
      checkpoint: cp,
    });
  }

  // 2. Posting actions from the calendar, in schedule order.
  for (const plan of workspace.plannedExperiments ?? []) {
    if (plan.status !== "planned" && plan.status !== "ready") continue;
    actions.push({
      id: `planned:${plan.id}`,
      kind: plan.status === "ready" ? "post" : "prepare",
      title: `${plan.status === "ready" ? "Publish" : "Prepare"} next experiment — ${plan.platformName}`,
      whyNow: `You confirmed this follow-up. ${plan.heldConstant}`,
      estMinutes: 20,
      due: true,
      platformId: plan.platformId,
      postIdx: plan.postIdx,
      plannedExperimentId: plan.id,
    });
  }
  const owed = actions.length;
  const day = planDay(plan.launchDate, now);
  const unavailableDrafts = new Set(
    workspace.experiments.map((experiment) =>
      draftExecutionKey(experiment.platformId, experiment.postIdx)
    )
  );
  for (const task of workspace.taskLog) {
    const draftKey = draftKeyFromPostTaskId(task.id);
    if (draftKey) unavailableDrafts.add(draftKey);
  }
  for (const plan of workspace.plannedExperiments ?? []) {
    if (plan.status === "ready" && plan.postIdx !== undefined)
      unavailableDrafts.add(draftExecutionKey(plan.platformId, plan.postIdx));
  }
  const recFor = (platformId: string) =>
    strategy?.recommendations.find((r) => r.platformId === platformId);
  const upcoming: TodayAction[] = [];

  for (const item of result?.schedule ?? []) {
    const isCustom = !PLATFORMS.some((p) => p.id === item.platformId);
    const channelContent = result?.content.find(
      (content) => content.platformId === item.platformId
    );
    const nextPostIdx = isCustom
      ? undefined
      : channelContent?.posts.findIndex(
          (_, postIdx) =>
            !unavailableDrafts.has(draftExecutionKey(item.platformId, postIdx))
        );
    if (!isCustom && (nextPostIdx === undefined || nextPostIdx < 0)) continue;
    const id = isCustom
      ? `custom:${item.day}:${clipString(item.action, 24)}`
      : postTaskId(item.platformId, nextPostIdx!);
    if (acted.has(id)) continue;
    if (
      !isCustom &&
      !result?.content.some((c) => c.platformId === item.platformId && c.posts.length)
    ) {
      continue; // nothing drafted to post
    }
    const due = day === null ? true : item.day <= day;
    const rec = recFor(item.platformId);
    const platform = PLATFORMS.find((p) => p.id === item.platformId);
    const action: TodayAction = {
      id,
      kind: isCustom ? "custom" : "post",
      title: isCustom ? item.action : `Post to ${item.platformName}`,
      whyNow: due
        ? `Day ${item.day} of your plan${day !== null ? ` (today is day ${day})` : ""}.${
            rec?.bestMove ? ` ${clipString(rec.bestMove, 140)}` : ""
          }`
        : `Coming up: day ${item.day} of your plan.`,
      estMinutes: isCustom ? CUSTOM_MINUTES : EFFORT_MINUTES[platform?.effort ?? "medium"],
      due,
      platformId: isCustom ? undefined : item.platformId,
      postIdx: isCustom ? undefined : nextPostIdx,
    };
    if (due) actions.push(action);
    else upcoming.push(action);
    if (!isCustom) {
      unavailableDrafts.add(draftExecutionKey(item.platformId, nextPostIdx!));
    }
    if (actions.length >= MAX_TODAY_ACTIONS) break;
  }

  // 3. Fill with what's next, or point at the review when all caught up.
  for (const u of upcoming) {
    if (actions.length >= MAX_TODAY_ACTIONS) break;
    actions.push(u);
  }
  if (actions.length === 0) {
    const firstExperiment = workspace.experiments.length === 0;
    actions.push({
      id: firstExperiment ? "research:first" : "review:week",
      kind: firstExperiment ? "research" : "review",
      title: firstExperiment
        ? "Prepare your first product trial"
        : "Review your experiment progress",
      whyNow: firstExperiment
        ? "No publish has been recorded. Use Growth Agent to prepare a trial, review its evidence and draft, then choose whether to publish. An empty queue is not a completed launch."
        : "No scheduled action is due right now. Review recorded results and pending experiments; a check that is still waiting is not a completed learning loop.",
      estMinutes: RECORD_MINUTES,
      due: false,
    });
  }

  // The cap is for scheduled posts. A due check and a follow-up the founder
  // confirmed are never cut off, however many there are.
  const shown = actions.slice(0, Math.max(MAX_TODAY_ACTIONS, owed));
  return {
    actions: shown,
    mode: growthMode(workspace),
    loopsThisWeek: weeklyReview({ strategy, workspace }, now).loopsThisWeek,
    plannedMinutes: shown.filter((a) => a.due).reduce((n, a) => n + a.estMinutes, 0),
    weeklyMinutes: workspace.weeklyMinutes,
    activation: activationProgress(workspace),
  };
}

// ---------------------------------------------------------------------------
// Verdicts — rule-based, explainable, computed the moment outcomes land.

const num = (v: number | undefined) => (typeof v === "number" ? v : null);

export function verdictFor(
  outcome: Outcome,
  ctx: {
    platformName: string;
    angle: string;
    goal?: string;
    successContract?: SuccessContract;
  }
): ExperimentVerdict {
  if (outcome.invalidatedReason)
    return {
      call: "no-signal",
      assessment: "invalidated",
      reason: `Experiment invalidated: ${outcome.invalidatedReason}. Recorded observations are retained, not learned as wins or losses.`,
      advice:
        "Resolve the issue and run a new comparable test. Do not blame the channel or draft from this observation.",
      decidedAt: outcome.recordedAt,
    };
  if (!measuredOutcome(outcome))
    return {
      call: "no-signal",
      assessment: "insufficient",
      reason:
        "No metrics were measured. Notes are useful, but unknown is not zero or a failed experiment.",
      advice:
        "Record a measured primary signal or mark the measurement unavailable. Keep the channel decision open.",
      decidedAt: outcome.recordedAt,
    };
  const contract = ctx.successContract;
  if (contract) {
    const value = outcomeSignal(outcome, contract.primarySignal);
    const label = signalLabel(contract);
    const target = contract.minimumResult;
    const unit = contract.primarySignal === "revenue" ? "$" : "";
    const final = isFinalContractCheckpoint(outcome.checkpoint, contract.evaluationWindow);

    if (value === undefined) {
      return {
        call: "no-signal",
        assessment: "insufficient",
        reason: `${label} was not measured, so PostBeacon cannot judge the target honestly.`,
        advice: `Check the live ${ctx.platformName} analytics and record ${label.toLowerCase()} before changing the angle.`,
        decidedAt: outcome.recordedAt,
      };
    }
    if (value >= target) {
      return {
        call: "supported",
        assessment: outcome.checkpoint === "manual" ? "early" : "target-reached",
        reason: `Target reached: ${unit}${value} ${label.toLowerCase()} against a minimum of ${unit}${target} by ${contract.evaluationWindow}.`,
        // Before the deciding check the only advice is to leave the post alone.
        advice: final
          ? `Keep this angle on ${ctx.platformName}: your target was met. Change one thing next, not the channel and the message together.`
          : `Leave the post as it is and record the ${contract.evaluationWindow} check before choosing a follow-up.`,
        decidedAt: outcome.recordedAt,
      };
    }
    if (contract.baseline !== undefined && value > contract.baseline) {
      return {
        call: "promising",
        assessment: final ? "improved" : "early",
        reason: `Directional improvement: ${unit}${value} ${label.toLowerCase()} beat the ${unit}${contract.baseline} baseline, but has not reached the ${unit}${target} target.`,
        advice: final
          ? `Keep the channel, tighten one variable, and run a second comparable test against the same baseline.`
          : `Keep the experiment live until ${contract.evaluationWindow}; do not reset a direction that is improving early.`,
        decidedAt: outcome.recordedAt,
      };
    }
    if (!final) {
      return {
        call: value > 0 ? "promising" : "no-signal",
        assessment: "early",
        reason:
          value > 0
            ? `Early progress: ${unit}${value} ${label.toLowerCase()} toward a ${unit}${target} target. The final window is ${contract.evaluationWindow}.`
            : `No ${label.toLowerCase()} yet, but the agreed final window is ${contract.evaluationWindow}.`,
        advice: `Hold the experiment steady and record the ${contract.evaluationWindow} checkpoint before making the final channel decision.`,
        decidedAt: outcome.recordedAt,
      };
    }
    if (value === 0 && !hasObservedReach(outcome, contract.primarySignal)) {
      // Zero with unknown reach is not a miss: nothing shows anyone saw it, so
      // it must not be remembered as a losing angle.
      return {
        call: "no-signal",
        assessment: "insufficient",
        reason: `Zero ${label.toLowerCase()} at ${contract.evaluationWindow}, and nothing recorded shows that anyone saw the post. That says nothing about the angle or about demand.`,
        advice: `Record what you can see on ${ctx.platformName} (views, upvotes, clicks or visits). If the reach cannot be known, send the same message to people you can reach directly before changing the angle.`,
        decidedAt: outcome.recordedAt,
      };
    }
    return {
      call: "weak",
      assessment: "target-missed",
      reason: `Target missed: ${unit}${value} ${label.toLowerCase()} against a minimum of ${unit}${target} at ${contract.evaluationWindow}.`,
      advice: `Choose another test on ${ctx.platformName} or pause this direction. One observed result does not identify the cause or disprove the whole strategy.`,
      decidedAt: outcome.recordedAt,
    };
  }

  const signups = num(outcome.signups);
  const revenue = num(outcome.revenue);
  const replies = num(outcome.replies);
  const clicks = num(outcome.clicks);
  const impressions = num(outcome.impressions);
  const goal = ctx.goal || "your conversion goal";

  let call: VerdictCall;
  let reason: string;
  let advice: string;

  if ((signups ?? 0) > 0 || (revenue ?? 0) > 0) {
    call = "supported";
    reason = `It converted: ${signups ?? 0} signup(s)${
      (revenue ?? 0) > 0 ? ` and $${revenue} revenue` : ""
    } — the hypothesis held.`;
    advice = `Keep this angle on ${ctx.platformName}. Post the follow-up variant to an adjacent community while the read is fresh.`;
  } else if ((replies ?? 0) >= 3 || (clicks ?? 0) >= 10) {
    call = "promising";
    reason = `Real engagement (${replies ?? 0} replies, ${clicks ?? 0} clicks) but no ${goal} yet.`;
    advice = `The audience bites on "${clipString(ctx.angle, 80)}" — tighten the call-to-action rather than changing the angle or channel.`;
  } else if ((impressions ?? 0) >= 200) {
    call = "weak";
    reason = `${impressions} impressions but engagement stayed near zero — reach without bite is an angle problem.`;
    advice = `Stay on ${ctx.platformName}, swap the angle: lead with a different pain or a concrete number.`;
  } else {
    call = "no-signal";
    reason =
      outcome.checkpoint === "manual"
        ? "The early evidence is still too thin to judge — this is a note, not a final read."
        : outcome.checkpoint === "24h"
          ? "Too little data to judge yet — small reach is normal at 24h."
          : "Barely any reach by 72h — this looks like a distribution problem, not a copy problem.";
    advice =
      outcome.checkpoint === "manual"
        ? "Keep the experiment live and return for the scheduled 24h check-in."
        : outcome.checkpoint === "24h"
          ? "Hold — record the 72h check-in before changing anything."
          : `Consider stopping this channel for now and moving the time to your next-ranked channel.`;
  }

  return { call, reason, advice, decidedAt: outcome.recordedAt };
}

/** Direction handed to the copilot rewrite when generating the follow-up variant. */
export function variantDirection(exp: Experiment, verdict: ExperimentVerdict): string {
  if (verdict.assessment)
    return `Observed assessment: ${verdict.assessment}. ${reasonForModel(verdict.reason)} Prepare a follow-up for "${exp.angle}" using verified facts only. Do not turn target attainment or a miss into a causal explanation, a conversion claim, or a channel-wide win/loss.`;
  return `Historical read: ${verdict.call} (${reasonForModel(verdict.reason)}). The original success rule may be unavailable. Prepare an exploratory alternative for "${exp.angle}"; do not claim this read proves conversion, failure or causality.`;
}

// ---------------------------------------------------------------------------
// Timeline & weekly review

export interface TimelineEvent {
  at: string; // ISO
  icon: string;
  text: string;
  /** A recorded 24h/72h result: where its read (and its correction) opens. */
  result?: { experimentId: string; checkpoint: OutcomeCheckpoint };
  /** Set when that result was corrected later: when the correction was made. */
  correctedAt?: string;
}

export function timelineEvents(workspace: WorkspaceState): TimelineEvent[] {
  const events: TimelineEvent[] = [];
  for (const plan of workspace.plannedExperiments ?? []) {
    const trial = plan.opportunity;
    const provenance = trial
      ? trial.mode === "product-led"
        ? `Product-led trial; no external demand evidence. Product facts: ${trial.factIds?.join(", ") || "not recorded"}; rules user-checked, not independently reviewed.`
        : trial.source
          ? `Product trial source: ${trial.source.url}; rules user-checked, not independently reviewed.`
          : "Product trial source unavailable; not reconstructed."
      : `Source execution: ${plan.sourceExperimentId}`;
    events.push({
      at: plan.createdAt,
      icon: "→",
      text: `Next experiment confirmed: ${plan.platformName} · ${plan.variable} (${plan.status}). ${provenance}`,
    });
  }
  for (const exp of workspace.experiments) {
    events.push({
      at: exp.publishedAt,
      icon: "🚀",
      text: `Published on ${exp.platformName}${exp.community ? ` · ${exp.community}` : ""} — "${clipString(exp.variant, 70)}"`,
    });
    for (const o of exp.outcomes) {
      events.push({
        at: o.recordedAt,
        icon: "📊",
        text: `${
          o.checkpoint === "manual"
            ? "Saved a note before the check"
            : `Recorded ${o.checkpoint} results`
        } for ${exp.platformName}${
          o.verdict
            ? ` → ${o.verdict.assessment?.replaceAll("-", " ") ?? o.verdict.call}`
            : ""
        }`,
        ...(o.checkpoint !== "manual"
          ? { result: { experimentId: exp.id, checkpoint: o.checkpoint } }
          : {}),
        ...(o.correction ? { correctedAt: o.correction.replacedAt } : {}),
      });
    }
    if (exp.verdict && !exp.outcomes.some((outcome) => outcome.verdict)) {
      events.push({
        at: exp.verdict.decidedAt,
        icon: "🗂",
        text: `Historical final verdict for ${exp.platformName} → ${exp.verdict.call} (checkpoint unavailable)`,
      });
    }
    if (exp.status === "stopped") {
      const verdict = effectiveExperimentVerdict(exp);
      events.push({
        at: verdict?.decidedAt ?? exp.publishedAt,
        icon: "⏹",
        text: `Stopped the ${exp.platformName} experiment`,
      });
    }
  }
  for (const t of workspace.taskLog) {
    if (t.status === "skipped") {
      events.push({ at: t.at, icon: "⏭", text: `Skipped: ${clipString(t.title, 70)}` });
    } else if (t.kind === "custom") {
      events.push({ at: t.at, icon: "✅", text: `Done: ${clipString(t.title, 70)}` });
    }
  }
  return events.sort((a, b) => (a.at < b.at ? 1 : -1));
}

export interface WeeklyReview {
  loopsThisWeek: number; // ★ the north star: completed learning loops
  loops: { experiment: Experiment; decidedAt: string }[];
  channels: {
    platformId: string;
    platformName: string;
    experiments: number;
    outcomes: number;
    bestCall?: VerdictCall;
  }[];
  bestAngle?: string;
  bestAngleEvidence?: AngleRecord["evidenceState"];
  /** Highest-ranked channel with no experiment yet. Whether testing it is the
   *  next move is `decideNextMove`'s call, not this review's. */
  unprovenChannel?: { platformId: string; platformName: string };
}

const CALL_RANK: Record<VerdictCall, number> = {
  supported: 3,
  promising: 2,
  weak: 1,
  "no-signal": 0,
};

export function weeklyReview(
  plan: Pick<PlanSlice, "strategy" | "workspace">,
  now: Date
): WeeklyReview {
  const { workspace, strategy } = plan;
  const weekAgo = now.getTime() - 7 * 24 * HOUR;

  // A learning loop is COMPLETE only after the check that decides (72h, or
  // 24h for a goal judged at 24h) produced a verdict. A 24h first signal and a
  // manual note are useful reads, but never count as a completed experiment.
  const completed = workspace.experiments.flatMap((experiment) => {
    const verdict = completedLoopVerdict(experiment);
    return verdict ? [{ experiment, verdict }] : [];
  });
  const loops = completed.map(({ experiment, verdict }) => ({
    experiment,
    decidedAt: verdict.decidedAt,
  }));
  const loopsThisWeek = loops.filter(
    (l) => new Date(l.decidedAt).getTime() >= weekAgo
  ).length;

  const byChannel = new Map<string, WeeklyReview["channels"][number]>();
  for (const e of workspace.experiments) {
    const row = byChannel.get(e.platformId) ?? {
      platformId: e.platformId,
      platformName: e.platformName,
      experiments: 0,
      outcomes: 0,
      bestCall: undefined,
    };
    row.experiments++;
    row.outcomes += e.outcomes.length;
    const verdict = completedScheduledVerdict(e);
    if (verdict && (!row.bestCall || CALL_RANK[verdict.call] > CALL_RANK[row.bestCall])) {
      row.bestCall = verdict.call;
    }
    byChannel.set(e.platformId, row);
  }

  // Review and Copilot must use the same final-window evidence as Memory.
  // A scheduled 24h read can close a loop without establishing a 72h angle win.
  const winningRead = deriveAngleEvidence(workspace)
    .filter(
      (read) => read.verdict === "winning" && read.evidenceState !== "conflicting evidence"
    )
    .sort(
      (a, b) =>
        Number(b.evidenceState === "repeated evidence") -
          Number(a.evidenceState === "repeated evidence") || b.at.localeCompare(a.at)
    )[0];
  const best = winningRead
    ? workspace.experiments.find((experiment) => experiment.id === winningRead.experimentId)
    : undefined;

  const unproven = strategy?.recommendations.find(
    (r) => !byChannel.has(r.platformId) && r.priority === "high"
  );
  const unprovenChannel = unproven
    ? { platformId: unproven.platformId, platformName: unproven.platformName }
    : undefined;

  return {
    loopsThisWeek,
    loops,
    channels: [...byChannel.values()],
    bestAngle: best?.angle,
    bestAngleEvidence: winningRead?.evidenceState,
    unprovenChannel,
  };
}
