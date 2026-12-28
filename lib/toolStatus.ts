import { formatCountdown } from "./execution";
import { outreachSummary } from "./outreach";
import { activeRound, roundCheckInStates, roundHandoffLabel } from "./round";
import type { OpportunityResearch, OutreachContact, Round, WeeklyTask } from "./types";

/**
 * One line a founder reads on a collapsed tool row. `attention` means the tool
 * has something waiting for them, so its row opens by itself: a pending state
 * is never hidden behind a closed row.
 */
export interface ToolStatus {
  text: string;
  attention: boolean;
}

/** Shown until a tool that reads its own state from the server reports it. */
export const CHECKING_STATUS: ToolStatus = { text: "Checking…", attention: false };

const idle = (text: string): ToolStatus => ({ text, attention: false });
const waiting = (text: string): ToolStatus => ({ text, attention: true });

export function weeklyTaskStatus(task: WeeklyTask | undefined): ToolStatus {
  switch (task?.status) {
    case "proposed":
      return waiting("Proposal waiting for your review");
    case "building":
      return waiting("In progress");
    case "verifying":
      return waiting("Waiting for your check");
    case "verified":
      return idle("Verified by you");
    case "planning":
      return idle("Not confirmed yet");
    default:
      return idle("Not started");
  }
}

export function roundStatus(rounds: Round[] | undefined, now: Date): ToolStatus {
  // A due check-in is the one thing here with a clock, so it leads, also when
  // the invitation it belongs to is already archived.
  for (const item of [...(rounds ?? [])].reverse()) {
    const due = roundCheckInStates(item, now).find((entry) => entry.state === "due");
    if (due) return waiting(`${due.checkpoint} check-in due`);
  }
  const round = activeRound(rounds);
  if (!round) return idle(rounds?.length ? "No open invitation" : "Not started");
  if (round.status === "draft")
    return waiting(
      round.invitation ? "Waiting for your review" : "Wording not written yet"
    );
  const checkIns = roundCheckInStates(round, now);
  // A public post that is not recorded as posted still waits for the founder.
  const attention = Boolean(round.invitation?.publicPost) && !round.handoff?.postedAt;
  if (checkIns.length) {
    const next = checkIns.find((entry) => entry.state === "not-due");
    if (!next) return { text: "Both check-ins recorded", attention };
    const before =
      next.checkpoint === "72h"
        ? "24h check-in recorded"
        : round.handoff?.postedAt
          ? "Posted by you"
          : "Sent by you";
    return {
      text: `${before} · ${next.checkpoint} check-in in ${formatCountdown(next.msLeft)}`,
      attention,
    };
  }
  if (!round.invitation?.publicPost) return idle("Confirmed, one-to-one only");
  return { text: roundHandoffLabel(round), attention };
}

export function outreachStatus(contacts: OutreachContact[] | undefined): ToolStatus {
  const summary = outreachSummary(contacts);
  if (!summary.total) return idle("No one added");
  const parts = [
    summary.toReview ? `${summary.toReview} not sent yet` : "",
    summary.awaiting ? `${summary.awaiting} sent, no reply recorded` : "",
    summary.replied ? `${summary.replied} replied` : "",
  ].filter(Boolean);
  return {
    text: parts.join(" · ") || `${summary.total} on the list`,
    attention: summary.toReview > 0 || summary.awaiting > 0,
  };
}

export function trialKitStatus(input: {
  research: OpportunityResearch | undefined;
  agent: {
    checking: boolean;
    busy: boolean;
    error: string;
    activeRuns: number;
    readyRuns: number;
    failedRuns: number;
  };
  readyPlans: number;
}): ToolStatus {
  if (input.agent.error) return waiting("Needs attention");
  if (input.agent.busy || input.agent.activeRuns > 0) return waiting("Working");
  if (input.research || input.agent.readyRuns > 0) return waiting("Ready for your review");
  // A stopped task is never shown as "not started": the founder must see it.
  if (input.agent.failedRuns > 0) return waiting("Last task stopped");
  if (input.readyPlans > 0) return waiting(`${input.readyPlans} queued for Today`);
  if (input.agent.checking) return idle("Checking…");
  return idle("Not started");
}
