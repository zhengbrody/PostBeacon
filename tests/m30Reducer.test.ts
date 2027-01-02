// M30.0 — data and reliability: the reducer's own guarantees, each one a defect
// the audit executed (docs/M30.0-correctness.md).
import { describe, expect, it } from "vitest";
import {
  EXAMPLE_PROJECT_ID,
  flowReducer,
  initialFlowState,
  type FlowAction,
  type FlowState,
} from "@/hooks/launchFlowReducer";
import { DEMO_PROJECT } from "@/lib/demo";
import { auditDraftSafety } from "@/lib/contentSafety";
import { effectiveExperimentVerdict, outcomeVerdict } from "@/lib/experimentHistory";
import type { Experiment, Outcome, PlatformPost, ProductProfile } from "@/lib/types";

const SAVED_ID = "33333333-3333-4333-8333-333333333333";
const realProfile: ProductProfile = {
  name: "My Real Product",
  tagline: "t",
  valueProp: "v",
  audience: "a",
  differentiators: [],
  features: [],
  tone: "",
  category: "tool",
  conversionGoal: "Start a trial",
};
const analyzed: FlowAction = {
  type: "ANALYZED",
  profile: realProfile,
  facts: [],
  questions: [],
};
const run = (state: FlowState, ...actions: FlowAction[]) =>
  actions.reduce(flowReducer, state);
const example = () =>
  flowReducer(initialFlowState, {
    type: "PROJECT_LOADED",
    project: DEMO_PROJECT,
    demo: true,
  });
/** The example's plan as a saved project with nothing published yet. */
const savedProject = () =>
  flowReducer(initialFlowState, {
    type: "PROJECT_LOADED",
    project: {
      ...DEMO_PROJECT,
      id: SAVED_ID,
      posted: {},
      workspace: { experiments: [], taskLog: [] },
    },
    demo: false,
  });
const experimentFor = (state: FlowState, id: string, postIdx = 0): Experiment => {
  const channel = state.result!.content[0];
  return {
    id,
    platformId: channel.platformId,
    platformName: channel.platformName,
    community: "",
    angle: "a",
    variant: channel.posts[postIdx]?.hook ?? "",
    hypothesis: "h",
    publishedAt: "2027-01-01T00:00:00.000Z",
    status: "live",
    postIdx,
    outcomes: [],
  };
};
const fresh = (label: string): PlatformPost => ({
  hook: `${label} hook`,
  body: `${label} body`,
  imageSuggestion: "",
  bestTime: "",
  caveats: "",
});

describe("the example never becomes a project (P1-1)", () => {
  it("holds the example's id only while the example is open", () => {
    expect(DEMO_PROJECT.id).toBe(EXAMPLE_PROJECT_ID);
    expect(example().projectId).toBe(EXAMPLE_PROJECT_ID);
  });

  it("analysing a real URL from inside the example starts from nothing", () => {
    const opened = example();
    const inExample = run(
      opened,
      { type: "EXPERIMENT_CREATED", experiment: experimentFor(opened, "demo-e1") },
      { type: "LAUNCH_DATE_SET", date: "2027-02-01" },
      { type: "MEMORY_BANNED_ADDED", claim: "example-only banned claim" },
      { type: "MEMORY_TONE_SET", tone: "example tone" },
      { type: "WEEKLY_MINUTES_SET", minutes: 90 }
    );
    expect(inExample.workspace.experiments).toHaveLength(1);
    const next = run(
      inExample,
      { type: "URL_SET", url: "https://my-real-product.example" },
      analyzed
    );
    expect(next.demo).toBe(false);
    expect(next.projectId).toBe("");
    expect(next.url).toBe("https://my-real-product.example");
    expect(next.profile?.name).toBe("My Real Product");
    expect(next.launchDate).toBe("");
    expect(next.posted).toEqual({});
    expect(next.memory).toEqual(initialFlowState.memory);
    expect(next.workspace.experiments).toEqual([]);
    expect(next.workspace.archivedExperiments).toBeUndefined();
    expect(next.workspace.weeklyMinutes).toBeUndefined();
    expect(next.workspace.weeklyTaskHistory).toBeUndefined();
    expect(next.workspace.auditLog).toEqual([]);
    expect(next.workspace.rounds).toBeUndefined();
    expect(next.workspace.outreach).toBeUndefined();
    expect(next.workspace.weeklyTask).toBeUndefined();
    expect(next.workspace.plannedExperiments ?? []).toEqual([]);
    const text = JSON.stringify(next);
    expect(text).not.toContain("Cronwise");
    expect(text).not.toContain('"example":true');
  });

  it("an example blob loaded as a real project does not keep the example's id", () => {
    const loaded = flowReducer(initialFlowState, {
      type: "PROJECT_LOADED",
      project: DEMO_PROJECT,
      demo: false,
    });
    expect(loaded.projectId).toBe("");
  });

  it("a genuine re-analysis of a saved project still keeps its id and its records", () => {
    const withRecords = run(savedProject(), {
      type: "EXPERIMENT_CREATED",
      experiment: experimentFor(savedProject(), "e1"),
    });
    expect(withRecords.workspace.experiments).toHaveLength(1);
    const next = run(withRecords, analyzed);
    expect(next.projectId).toBe(SAVED_ID);
    expect(next.workspace.experiments).toEqual([]);
    expect(next.workspace.archivedExperiments?.map((e) => e.id)).toEqual(["e1"]);
  });
});

describe("the Truth Gate is part of recording a publish (P2-2)", () => {
  const blocked =
    "Already trusted by 10k users. Guaranteed to double your signups. [Name] said it is great.";

  it("refuses a draft that fails the gate, and records nothing", () => {
    const start = savedProject();
    const channel = start.result!.content[0];
    const edited = run(start, {
      type: "POST_PATCHED",
      platformId: channel.platformId,
      idx: 0,
      patch: { body: blocked },
    });
    expect(
      auditDraftSafety(
        edited.result!.content[0].posts[0],
        edited.facts,
        edited.profile!,
        channel.platformId
      ).ready
    ).toBe(false);
    const after = run(edited, {
      type: "EXPERIMENT_CREATED",
      experiment: experimentFor(edited, "x1"),
      taskId: "post:x:0",
    });
    expect(after).toBe(edited);
    expect(after.workspace.experiments).toEqual([]);
    expect(after.posted).toEqual({});
    expect(after.workspace.taskLog).toEqual([]);
  });

  it("records every example draft that passes the gate, exactly as before", () => {
    const start = savedProject();
    for (const channel of start.result!.content) {
      const ready = auditDraftSafety(
        channel.posts[0],
        start.facts,
        start.profile!,
        channel.platformId
      ).ready;
      const after = run(start, {
        type: "EXPERIMENT_CREATED",
        experiment: {
          ...experimentFor(start, `e-${channel.platformId}`),
          platformId: channel.platformId,
          platformName: channel.platformName,
        },
      });
      expect(ready).toBe(true);
      expect(after.workspace.experiments).toHaveLength(1);
    }
  });

  it("repairing the draft makes the same publish go through", () => {
    const start = savedProject();
    const channel = start.result!.content[0];
    const original = channel.posts[0].body;
    const repaired = run(
      start,
      {
        type: "POST_PATCHED",
        platformId: channel.platformId,
        idx: 0,
        patch: { body: blocked },
      },
      {
        type: "POST_PATCHED",
        platformId: channel.platformId,
        idx: 0,
        patch: { body: original },
      },
      { type: "EXPERIMENT_CREATED", experiment: experimentFor(start, "x2") }
    );
    expect(repaired.workspace.experiments.map((e) => e.id)).toEqual(["x2"]);
  });
});

describe("a regenerated channel (P2-4)", () => {
  const publishFirst = () => {
    const start = savedProject();
    return run(start, {
      type: "EXPERIMENT_CREATED",
      experiment: experimentFor(start, "e1"),
    });
  };

  it("publish → regenerate → publish again gives a second experiment", () => {
    const published = publishFirst();
    const channel = published.result!.content[0];
    const postedDraft = channel.posts[0];
    const frozen = published.workspace.experiments[0].snapshot;
    const regenerated = run(published, {
      type: "CHANNEL_CONTENT_REPLACED",
      channel: { platformId: channel.platformId, posts: [fresh("New A"), fresh("New B")] },
    });
    const posts = regenerated.result!.content[0].posts;
    // The published draft is a record: same place, same words.
    expect(posts[0]).toBe(postedDraft);
    expect(posts.slice(1).map((p) => p.hook)).toEqual(["New A hook", "New B hook"]);
    expect(regenerated.posted).toEqual({ [`${channel.platformId}-0`]: true });
    // History is untouched.
    expect(regenerated.workspace.experiments[0]).toBe(published.workspace.experiments[0]);
    expect(regenerated.workspace.experiments[0].snapshot).toBe(frozen);

    const again = run(regenerated, {
      type: "EXPERIMENT_CREATED",
      experiment: experimentFor(regenerated, "e2", 1),
    });
    expect(again.workspace.experiments.map((e) => [e.id, e.postIdx])).toEqual([
      ["e1", 0],
      ["e2", 1],
    ]);
    expect(again.workspace.experiments[1].snapshot?.draft.hook).toBe("New A hook");
    expect(again.workspace.experiments[0].snapshot).toBe(frozen);
  });

  it("no new draft is ever marked posted, and a hand mark goes with its draft", () => {
    const start = savedProject();
    const channel = start.result!.content[0];
    const marked = run(
      start,
      { type: "POSTED_TOGGLED", id: `${channel.platformId}-0` },
      {
        type: "POST_PATCHED",
        platformId: channel.platformId,
        idx: 0,
        patch: { hook: "hand edit" },
      }
    );
    expect(marked.memory.userEditedFields).toContain(`post:${channel.platformId}#0`);
    const regenerated = run(marked, {
      type: "CHANNEL_CONTENT_REPLACED",
      channel: { platformId: channel.platformId, posts: [fresh("New A")] },
    });
    expect(regenerated.result!.content[0].posts.map((p) => p.hook)).toEqual(["New A hook"]);
    expect(regenerated.posted).toEqual({});
    expect(regenerated.memory.userEditedFields).not.toContain(
      `post:${channel.platformId}#0`
    );
  });

  it("keeps a published draft in place when it is not the first one", () => {
    const start = savedProject();
    const channel = start.result!.content[0];
    const withVariant = run(start, {
      type: "VARIANT_ADDED",
      platformId: channel.platformId,
      post: { ...channel.posts[0], hook: "Variant that got published" },
      note: "variant",
    });
    const variantIdx = withVariant.result!.content[0].posts.length - 1;
    const published = run(withVariant, {
      type: "EXPERIMENT_CREATED",
      experiment: experimentFor(withVariant, "e1", variantIdx),
    });
    expect(published.workspace.experiments).toHaveLength(1);
    const regenerated = run(published, {
      type: "CHANNEL_CONTENT_REPLACED",
      channel: { platformId: channel.platformId, posts: [fresh("New A")] },
    });
    const posts = regenerated.result!.content[0].posts;
    expect(posts[variantIdx].hook).toBe("Variant that got published");
    expect(posts[0].hook).toBe("New A hook");
    expect(posts).toHaveLength(variantIdx + 1);
    expect(regenerated.posted).toEqual({ [`${channel.platformId}-${variantIdx}`]: true });
  });

  it("never grows a channel past twelve drafts", () => {
    const published = publishFirst();
    const channel = published.result!.content[0];
    const regenerated = run(published, {
      type: "CHANNEL_CONTENT_REPLACED",
      channel: {
        platformId: channel.platformId,
        posts: Array.from({ length: 30 }, (_, i) => fresh(`N${i}`)),
      },
    });
    expect(regenerated.result!.content[0].posts).toHaveLength(12);
  });
});

describe("one read per scheduled checkpoint (P2 h)", () => {
  const outcome = (id: string, checkpoint: Outcome["checkpoint"], signups?: number) =>
    ({
      id,
      checkpoint,
      recordedAt: `2027-01-0${id.length}T00:00:00.000Z`,
      impressions: 500,
      signups,
    }) satisfies Outcome;
  const published = () => {
    const start = savedProject();
    const withContract = run(start, {
      type: "SUCCESS_CONTRACT_SET",
      contract: {
        primaryGoal: "Signups",
        primarySignal: "signups",
        minimumResult: 3,
        evaluationWindow: "72h",
      },
    });
    return run(withContract, {
      type: "EXPERIMENT_CREATED",
      experiment: experimentFor(withContract, "e1"),
    });
  };
  const record = (state: FlowState, item: Outcome) =>
    run(state, { type: "OUTCOME_RECORDED", experimentId: "e1", outcome: item });

  it("a second 24h entry replaces the first and says so", () => {
    const first = record(published(), outcome("a", "24h", 9));
    const firstRead = first.workspace.experiments[0].outcomes[0];
    const second = record(first, outcome("bb", "24h", 0));
    const experiment = second.workspace.experiments[0];
    expect(experiment.outcomes).toHaveLength(1);
    // The entry keeps its id and the time it was first recorded and decided:
    // the mirror row is written over, and an old check is not a new one.
    expect(experiment.outcomes[0].id).toBe("a");
    expect(experiment.outcomes[0].recordedAt).toBe(firstRead.recordedAt);
    expect(experiment.outcomes[0].verdict!.decidedAt).toBe(firstRead.verdict!.decidedAt);
    expect(experiment.outcomes[0].correction).toEqual({
      replacedAt: outcome("bb", "24h").recordedAt,
      previousRecordedAt: firstRead.recordedAt,
      previousCall: firstRead.verdict!.call,
      count: 1,
    });
    // The verdict shown is the one the surviving entry owns.
    expect(effectiveExperimentVerdict(experiment)).toBe(experiment.outcomes[0].verdict);
    expect(experiment.verdict).toBe(experiment.outcomes[0].verdict);
  });

  it("a third entry keeps the original time and counts the corrections", () => {
    const first = record(published(), outcome("a", "24h", 9));
    const third = record(record(first, outcome("bb", "24h", 0)), outcome("ccc", "24h", 4));
    const [only] = third.workspace.experiments[0].outcomes;
    expect(third.workspace.experiments[0].outcomes).toHaveLength(1);
    expect(only.correction?.count).toBe(2);
    expect(only.correction?.previousRecordedAt).toBe(outcome("a", "24h").recordedAt);
  });

  it("correcting 24h after 72h leaves the 72h read as the current one", () => {
    const both = record(
      record(published(), outcome("a", "24h", 0)),
      outcome("bb", "72h", 9)
    );
    const finalRead = outcomeVerdict(both.workspace.experiments[0], "72h")!.verdict;
    const corrected = record(both, outcome("ccc", "24h", 1));
    const experiment = corrected.workspace.experiments[0];
    expect(experiment.outcomes.map((o) => o.checkpoint)).toEqual(["24h", "72h"]);
    expect(outcomeVerdict(experiment, "72h")!.verdict).toBe(finalRead);
    expect(effectiveExperimentVerdict(experiment)).toBe(finalRead);
    expect(experiment.verdict).toBe(finalRead);
    expect(outcomeVerdict(experiment, "24h")!.outcome.id).toBe("a");
    expect(outcomeVerdict(experiment, "24h")!.outcome.correction?.count).toBe(1);
  });

  it("24h and 72h stay separate reads; early notes are all kept", () => {
    const state = record(
      record(
        record(record(published(), outcome("a", "manual", 1)), outcome("bb", "manual", 2)),
        outcome("ccc", "24h", 0)
      ),
      outcome("dddd", "72h", 9)
    );
    const experiment = state.workspace.experiments[0];
    expect(experiment.outcomes.map((o) => o.id)).toEqual(["a", "bb", "ccc", "dddd"]);
    expect(experiment.outcomes.every((o) => !o.correction)).toBe(true);
  });

  it("the same entry dispatched twice is one entry and no correction", () => {
    const once = record(published(), outcome("a", "24h", 9));
    const twice = record(once, outcome("a", "24h", 9));
    expect(twice.workspace.experiments[0].outcomes).toHaveLength(1);
    expect(twice.workspace.experiments[0].outcomes[0].correction).toBeUndefined();
  });

  it("a correction survives a reload", () => {
    const corrected = record(
      record(published(), outcome("a", "24h", 9)),
      outcome("bb", "24h", 0)
    );
    const reloaded = flowReducer(initialFlowState, {
      type: "PROJECT_LOADED",
      project: JSON.parse(
        JSON.stringify({
          id: SAVED_ID,
          url: corrected.url,
          profile: corrected.profile,
          strategy: corrected.strategy,
          result: corrected.result,
          posted: corrected.posted,
          meta: { facts: corrected.facts, workspace: corrected.workspace },
        })
      ),
      demo: false,
    });
    expect(reloaded.workspace.experiments[0].outcomes[0].correction).toEqual(
      corrected.workspace.experiments[0].outcomes[0].correction
    );
  });
});
