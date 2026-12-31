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

/**
 * M29.1 where each tool row lives, derived once. Today keeps the three tools a
 * founder works by hand; the three the agent works sit on the Agent surface.
 * `ResultsView` renders both lists from here and keeps no list of its own.
 */
export type ToolId =
  | "weekly-task"
  | "round"
  | "outreach"
  | "trial-kit"
  | "daily-research"
  | "scheduled-publishing";

export type ToolSurface = "today" | "agent";

/** What a tool needs before its row can exist. */
type ToolNeed = "profile" | "goal" | "saved-goal";

const TOOLS: ReadonlyArray<{
  id: ToolId;
  title: string;
  surface: ToolSurface;
  needs: ToolNeed;
}> = [
  { id: "weekly-task", title: "This week's task", surface: "today", needs: "profile" },
  { id: "round", title: "Update to invitation", surface: "today", needs: "profile" },
  { id: "outreach", title: "People to contact", surface: "today", needs: "goal" },
  { id: "trial-kit", title: "Product trial kit", surface: "agent", needs: "saved-goal" },
  { id: "daily-research", title: "Daily research", surface: "agent", needs: "saved-goal" },
  {
    id: "scheduled-publishing",
    title: "Scheduled publishing",
    surface: "agent",
    needs: "saved-goal",
  },
];

export interface ToolAvailability {
  hasProfile: boolean;
  /** A success definition exists. */
  hasGoal: boolean;
  hasProductUrl: boolean;
  /** The example, or a project that has an id. */
  saved: boolean;
}

export interface ToolRow {
  id: ToolId;
  title: string;
}

/** A row on Today that leads to a tool on the Agent surface. */
export interface ToolPointer {
  /** The Agent row to open; absent when the agent tools are not set up yet. */
  id?: ToolId;
  title: string;
  status: ToolStatus;
}

export interface ToolPlacement {
  today: ToolRow[];
  agent: ToolRow[];
  /**
   * Why the Agent surface has no tool rows: the plan lacks a profile, goal or
   * product URL ("needs-setup"), or the project has no id yet ("needs-save").
   */
  agentTools: "ready" | "needs-setup" | "needs-save";
  /**
   * Agent rows whose status needs the founder, and missing agent setup. They
   * stay visible on Today as one-line links, so moving a tool never hides
   * something that is waiting.
   */
  pointers: ToolPointer[];
}

export function placeTools(
  availability: ToolAvailability,
  statuses: Partial<Record<ToolId, ToolStatus>> = {}
): ToolPlacement {
  const { hasProfile, hasGoal, hasProductUrl, saved } = availability;
  const complete = hasProfile && hasGoal && hasProductUrl;
  const met: Record<ToolNeed, boolean> = {
    profile: hasProfile,
    goal: hasProfile && hasGoal,
    "saved-goal": complete && saved,
  };
  const rows = (surface: ToolSurface): ToolRow[] =>
    TOOLS.filter((tool) => tool.surface === surface && met[tool.needs]).map(
      ({ id, title }) => ({ id, title })
    );
  const agent = rows("agent");
  const agentTools = !complete ? "needs-setup" : saved ? "ready" : "needs-save";
  const pointers: ToolPointer[] =
    agentTools === "ready"
      ? agent.flatMap((row) => {
          const status = statuses[row.id];
          return status?.attention ? [{ ...row, status }] : [];
        })
      : [
          {
            title: "Agent tools",
            status: waiting(
              agentTools === "needs-setup" ? "Setup needed" : "Save the project first"
            ),
          },
        ];
  return { today: rows("today"), agent, agentTools, pointers };
}
