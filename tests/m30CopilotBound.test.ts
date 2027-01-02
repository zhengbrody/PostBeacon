// M30.0 P2-8 — what leaves the browser for Copilot is an allowlist.
import { describe, expect, it } from "vitest";
import { boundedCopilotRequest } from "@/lib/api";
import { copilotBodySchema } from "@/lib/validate";
import { DEMO_PROJECT } from "@/lib/demo";
import type { CopilotRequest, Experiment, WorkspaceState } from "@/lib/types";

const experiment = (id: string): Experiment => ({
  id,
  platformId: "twitter",
  platformName: "X",
  community: "",
  angle: "angle",
  variant: "hook",
  hypothesis: "h",
  trackedUrl: "https://x.com/me/status/1",
  publishedAt: "2027-01-01T00:00:00.000Z",
  status: "analyzed",
  postIdx: 0,
  outcomes: [
    {
      id: `${id}-o`,
      checkpoint: "24h",
      recordedAt: "2027-01-02T00:00:00.000Z",
      impressions: 500,
      replies: 0,
      signups: 3,
      unavailableMetrics: ["clicks"],
      qualitativeFeedback: "two people asked about pricing",
      verdict: { call: "supported", reason: "r", advice: "a", decidedAt: "d" },
      correction: {
        replacedAt: "2027-01-02T01:00:00.000Z",
        previousRecordedAt: "2027-01-02T00:00:00.000Z",
        count: 1,
      },
    },
  ],
});

const PRIVATE = "PRIVATE-MARKER";
const workspace = {
  weeklyMinutes: 90,
  reminderPreferences: { email: true, timezone: `${PRIVATE}/zone`, updatedAt: "" },
  successContract: {
    primaryGoal: "Signups",
    primarySignal: "signups",
    minimumResult: 3,
    evaluationWindow: "72h",
  },
  experiments: [experiment("e1")],
  archivedExperiments: [{ ...experiment("old"), angle: `${PRIVATE} archived` }],
  plannedExperiments: [],
  taskLog: [
    { id: "t", kind: "custom", title: PRIVATE, status: "done", estMinutes: 0, at: "" },
  ],
  auditLog: [{ id: "a", summary: PRIVATE }],
  weeklyTask: { id: "w", title: PRIVATE },
  weeklyTaskHistory: [{ id: "w0", title: PRIVATE }],
  outreach: [{ id: "c", label: `${PRIVATE} Ana`, link: `https://x.com/${PRIVATE}` }],
  rounds: [{ id: "r", inputs: { change: PRIVATE } }],
  opportunityResearch: { id: "o", contextKey: PRIVATE },
  // Fields no version of this build knows: they must stay in the browser.
  m30Campaigns: [{ id: "c1", note: PRIVATE }],
  m30Conversations: [{ who: "Ana", text: `${PRIVATE} reply` }],
} as unknown as WorkspaceState;

const request = (extra: object = {}): CopilotRequest =>
  ({
    provider: "openai",
    profile: DEMO_PROJECT.profile,
    strategy: DEMO_PROJECT.strategy,
    result: DEMO_PROJECT.result,
    facts: DEMO_PROJECT.facts,
    workspace,
    memory: { bannedClaims: [], angles: [], rewriteFeedback: [], userEditedFields: [] },
    launchDate: "2027-02-01",
    action: "ask",
    question: "What next?",
    ...extra,
  }) as CopilotRequest;

describe("the Copilot request body", () => {
  const wire = JSON.parse(JSON.stringify(boundedCopilotRequest(request())));

  it("carries only the listed workspace fields", () => {
    expect(Object.keys(wire.workspace).sort()).toEqual(
      ["experiments", "plannedExperiments", "successContract", "taskLog"].sort()
    );
    expect(wire.workspace.taskLog).toEqual([]);
  });

  it("never carries contacts, invitations, the weekly task, earlier plans or an unknown field", () => {
    const text = JSON.stringify(wire);
    expect(text).not.toContain(PRIVATE);
    for (const key of [
      "m30Campaigns",
      "m30Conversations",
      "outreach",
      "rounds",
      "weeklyTask",
      "weeklyTaskHistory",
      "archivedExperiments",
      "auditLog",
      "opportunityResearch",
      "reminderPreferences",
      "correction",
    ])
      expect(text).not.toContain(`"${key}"`);
  });

  it("drops an unknown field on an experiment, an outcome or the request itself", () => {
    const grown = request({ m30TopLevel: PRIVATE });
    grown.workspace = {
      ...workspace,
      experiments: [
        {
          ...experiment("e1"),
          m30Conversation: PRIVATE,
          outcomes: [{ ...experiment("e1").outcomes[0], m30Lead: PRIVATE }],
        } as unknown as Experiment,
      ],
    };
    expect(JSON.stringify(boundedCopilotRequest(grown))).not.toContain(PRIVATE);
  });

  it("gives the server exactly what its schema read before", () => {
    // The old bound sent more; the schema dropped it. What is parsed is equal.
    const before = copilotBodySchema.parse(
      JSON.parse(
        JSON.stringify({
          ...request(),
          workspace: { ...workspace, taskLog: [], auditLog: [] },
        })
      )
    );
    const after = copilotBodySchema.parse(wire);
    expect(after).toEqual(before);
    expect(after.workspace?.experiments[0].outcomes[0].signups).toBe(3);
    expect(after.workspace?.experiments[0].outcomes[0].replies).toBe(0);
  });

  it("still bounds history: the last 30 experiments and 6 outcomes each", () => {
    const many = request();
    many.workspace = {
      ...workspace,
      experiments: Array.from({ length: 40 }, (_, i) => ({
        ...experiment(`e${i}`),
        outcomes: Array.from({ length: 9 }, (_, j) => ({
          ...experiment("x").outcomes[0],
          id: `o${j}`,
        })),
      })),
    };
    const bounded = boundedCopilotRequest(many);
    expect(bounded.workspace?.experiments).toHaveLength(30);
    expect(bounded.workspace?.experiments[0].id).toBe("e10");
    expect(bounded.workspace?.experiments[0].outcomes.map((o) => o.id)).toEqual([
      "o3",
      "o4",
      "o5",
      "o6",
      "o7",
      "o8",
    ]);
  });

  it("keeps a request without a workspace as it is", () => {
    expect(
      boundedCopilotRequest(request({ workspace: undefined })).workspace
    ).toBeUndefined();
  });
});
