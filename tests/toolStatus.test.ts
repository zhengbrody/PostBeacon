import { describe, expect, it } from "vitest";
import {
  outreachStatus,
  placeTools,
  trialKitStatus,
  weeklyTaskStatus,
  type ToolAvailability,
} from "@/lib/toolStatus";
import type { OpportunityResearch, OutreachContact, WeeklyTask } from "@/lib/types";

const contact = (id: string, status: OutreachContact["status"]): OutreachContact => ({
  id,
  revision: 1,
  label: "someone",
  need: "a need",
  origin: "founder",
  status,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
});
const quiet = {
  checking: false,
  busy: false,
  error: "",
  activeRuns: 0,
  readyRuns: 0,
  failedRuns: 0,
};

describe("tool row status", () => {
  it("a weekly task that waits for the founder opens its row", () => {
    expect(weeklyTaskStatus(undefined)).toEqual({ text: "Not started", attention: false });
    for (const status of ["proposed", "building", "verifying"] as const)
      expect(weeklyTaskStatus({ status } as WeeklyTask).attention).toBe(true);
    expect(weeklyTaskStatus({ status: "verified" } as WeeklyTask)).toEqual({
      text: "Verified by you",
      attention: false,
    });
  });

  it("drafted or unanswered contacts are never hidden behind a closed row", () => {
    expect(outreachStatus(undefined)).toEqual({ text: "No one added", attention: false });
    expect(outreachStatus([contact("a", "drafted"), contact("b", "new")])).toEqual({
      text: "2 not sent yet",
      attention: true,
    });
    expect(outreachStatus([contact("a", "sent"), contact("b", "replied")])).toEqual({
      text: "1 sent, no reply recorded · 1 replied",
      attention: true,
    });
    expect(outreachStatus([contact("a", "replied"), contact("b", "no-reply")])).toEqual({
      text: "1 replied",
      attention: false,
    });
  });

  it("a finished or running trial kit asks for attention; an idle one does not", () => {
    const status = (agent = quiet, research?: OpportunityResearch, readyPlans = 0) =>
      trialKitStatus({ research, agent, readyPlans });
    expect(status()).toEqual({ text: "Not started", attention: false });
    expect(status({ ...quiet, checking: true }).attention).toBe(false);
    expect(status({ ...quiet, activeRuns: 1 })).toEqual({
      text: "Working",
      attention: true,
    });
    expect(status({ ...quiet, readyRuns: 1 }).text).toBe("Ready for your review");
    expect(status(quiet, {} as OpportunityResearch).attention).toBe(true);
    expect(status({ ...quiet, error: "x" }).text).toBe("Needs attention");
    expect(status({ ...quiet, failedRuns: 1 })).toEqual({
      text: "Last task stopped",
      attention: true,
    });
    expect(status(quiet, undefined, 2)).toEqual({
      text: "2 queued for Today",
      attention: true,
    });
  });
});

describe("where each tool row lives (M29.1)", () => {
  const all: ToolAvailability = {
    hasProfile: true,
    hasGoal: true,
    hasProductUrl: true,
    saved: true,
  };
  const ids = (rows: { id: string }[]) => rows.map((row) => row.id);

  it("Today keeps the founder's three tools; the agent's three are on Agent", () => {
    const placed = placeTools(all);
    expect(placed.today.map((row) => row.title)).toEqual([
      "This week's task",
      "Update to invitation",
      "People to contact",
    ]);
    expect(placed.agent.map((row) => row.title)).toEqual([
      "Product trial kit",
      "Daily research",
      "Scheduled publishing",
    ]);
    expect(placed.agentTools).toBe("ready");
    expect(placed.pointers).toEqual([]);
    // One list: no tool is on both surfaces, none is lost.
    expect(new Set([...ids(placed.today), ...ids(placed.agent)]).size).toBe(6);
  });

  it("an Agent tool that needs the founder stays visible on Today as a pointer", () => {
    const waiting = { text: "Ready for your review", attention: true };
    const placed = placeTools(all, {
      "trial-kit": waiting,
      "daily-research": { text: "Not authorized", attention: false },
      // A Today tool is already on Today: it needs no pointer.
      round: { text: "24h check-in due", attention: true },
    });
    expect(placed.pointers).toEqual([
      { id: "trial-kit", title: "Product trial kit", status: waiting },
    ]);
    expect(ids(placed.today)).toContain("round");
  });

  it("rows exist only when what they need exists, and missing agent setup is said on Today", () => {
    const noGoal = placeTools({ ...all, hasGoal: false });
    expect(ids(noGoal.today)).toEqual(["weekly-task", "round"]);
    expect(noGoal.agent).toEqual([]);
    expect(noGoal.agentTools).toBe("needs-setup");
    expect(noGoal.pointers).toEqual([
      { title: "Agent tools", status: { text: "Setup needed", attention: true } },
    ]);

    const unsaved = placeTools({ ...all, saved: false });
    expect(ids(unsaved.today)).toEqual(["weekly-task", "round", "outreach"]);
    expect(unsaved.agent).toEqual([]);
    expect(unsaved.agentTools).toBe("needs-save");
    expect(unsaved.pointers[0].status.text).toBe("Save the project first");

    expect(placeTools({ ...all, hasProductUrl: false }).agentTools).toBe("needs-setup");
    const nothing = placeTools({ ...all, hasProfile: false });
    expect(nothing.today).toEqual([]);
    expect(nothing.agent).toEqual([]);
  });
});
