import type { RoundController } from "@/hooks/useRound";
import { vi } from "vitest";
import type { WeeklyTaskController } from "@/hooks/useWeeklyTask";
import type { OutreachController } from "@/hooks/useOutreach";

/** A controller with no task and no request in flight, for tests of other surfaces. */
export function idleWeeklyTask(
  overrides: Partial<WeeklyTaskController> = {}
): WeeklyTaskController {
  return {
    task: undefined,
    history: [],
    context: { facts: [], contextKey: "context", demo: false },
    planning: false,
    message: "",
    canAskAgent: false,
    send: vi.fn(() => null),
    plan: vi.fn(async () => undefined),
    cancelPlanning: vi.fn(),
    dismissMessage: vi.fn(),
    ...overrides,
  };
}

/** An empty outreach list with no request in flight. */
export function idleOutreach(
  overrides: Partial<OutreachController> = {}
): OutreachController {
  return {
    contacts: [],
    summary: {
      total: 0,
      toReview: 0,
      sent: 0,
      awaiting: 0,
      replied: 0,
      paused: 0,
      stopped: 0,
    },
    suggestions: [],
    round: undefined,
    facts: [],
    profile: null,
    demo: false,
    drafting: false,
    message: "",
    canAskAgent: false,
    send: vi.fn(() => null),
    recordRoundSent: vi.fn(() => null),
    draft: vi.fn(async () => undefined),
    dismissMessage: vi.fn(),
    ...overrides,
  };
}

/** A round controller with nothing started, for page-level render tests. */
export function idleRound(): RoundController {
  return {
    now: new Date(),
    round: undefined,
    archived: [],
    tasks: [],
    facts: [],
    profile: null,
    workspace: { experiments: [], taskLog: [] },
    productUrl: "",
    invitedWith: () => 0,
    demo: false,
    drafting: false,
    message: "",
    canAskAgent: false,
    send: () => null,
    draft: async () => undefined,
    dismissMessage: () => undefined,
  };
}
