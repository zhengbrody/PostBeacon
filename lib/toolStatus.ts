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
  const round = activeRound(rounds);
  if (!round) {
    if (!rounds?.length) return idle("Not started");
    // An archived invitation never asks for attention. Its open check-in is
    // only named, so recording it stays the founder's choice.
    const due = [...rounds]
      .reverse()
      .flatMap((item) => roundCheckInStates(item, now))
      .find((entry) => entry.state === "due");
    return idle(
      due
        ? `No open invitation · ${due.checkpoint} check-in open on an earlier one`
        : "No open invitation"
    );
  }
  if (round.status === "draft")
    return waiting(
      round.invitation ? "Waiting for your review" : "Wording not written yet"
    );
  const checkIns = roundCheckInStates(round, now);
  // A public post that is not recorded as posted still waits for the founder.
  const attention = Boolean(round.invitation?.publicPost) && !round.handoff?.postedAt;
  if (checkIns.length) {
    const due = checkIns.find((entry) => entry.state === "due");
    if (due) return waiting(`${due.checkpoint} check-in due`);
    const next = checkIns.find((entry) => entry.state === "not-due");
    // "Not checked" is said as such: it is neither a record nor a zero.
    const skipped = checkIns.filter((entry) => entry.entry?.notChecked).length;
    if (!next)
      return {
        text:
          skipped === 0
            ? "Both check-ins recorded"
            : skipped === 1
              ? "Check-ins closed · 1 not checked"
              : "Check-ins closed · neither checked",
        attention,
      };
    const before =
      next.checkpoint === "72h"
        ? skipped
          ? "24h not checked"
          : "24h check-in recorded"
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
