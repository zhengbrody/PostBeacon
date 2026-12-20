import { outreachSummary } from "./outreach";
import type { OpportunityResearch, OutreachContact, WeeklyTask } from "./types";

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
