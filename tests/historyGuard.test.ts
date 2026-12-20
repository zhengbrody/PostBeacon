import { describe, expect, it } from "vitest";
import {
  ARCHIVED_EXPERIMENT_LIMIT,
  archiveExperiments,
  historyAtRisk,
  historyGuardCopy,
} from "@/lib/historyGuard";
import { boundedCopilotRequest } from "@/lib/api";
import type { CopilotRequest, Experiment, WorkspaceState } from "@/lib/types";

const experiment = (id: string, outcomes = 0): Experiment => ({
  id,
  platformId: "reddit",
  platformName: "Reddit",
  community: "",
  angle: "",
  variant: "",
  hypothesis: "",
  publishedAt: "2026-12-01T00:00:00.000Z",
  status: "live",
  postIdx: 0,
  outcomes: Array.from({ length: outcomes }, (_, i) => ({
    id: `${id}-${i}`,
    checkpoint: i === 0 ? ("24h" as const) : ("72h" as const),
    recordedAt: "2026-12-02T00:00:00.000Z",
  })),
});
const workspace = (
  experiments: Experiment[],
  archivedExperiments?: Experiment[]
): WorkspaceState => ({ experiments, taskLog: [], archivedExperiments });

describe("history guard", () => {
  it("never sends archived experiments with a Copilot request", () => {
    const bounded = boundedCopilotRequest({
      action: "ask",
      workspace: workspace([experiment("live")], [experiment("old", 2)]),
    } as CopilotRequest);
    expect(bounded.workspace?.experiments.map((e) => e.id)).toEqual(["live"]);
    expect(bounded.workspace?.archivedExperiments).toBeUndefined();
    expect(JSON.stringify(bounded)).not.toContain("old");
  });

  it("asks nothing when nothing was published", () => {
    expect(historyAtRisk(workspace([]))).toBeNull();
    expect(historyAtRisk(workspace([], [experiment("old")]))).toBeNull();
  });

  it("counts the experiments and recorded results a new plan would set aside", () => {
    expect(historyAtRisk(workspace([experiment("a", 2), experiment("b")]))).toEqual({
      experiments: 2,
      results: 2,
    });
  });

  it("names the exact counts and defaults to keeping the history", () => {
    const copy = historyGuardCopy("strategy", { experiments: 2, results: 1 });
    expect(copy.body).toContain("2 published experiments and 1 recorded result.");
    expect(copy.keep).toBe("Keep my history");
    expect(copy.proceed).toBe("Archive and rebuild");
    const single = historyGuardCopy("analysis", { experiments: 1, results: 0 });
    expect(single.body).toContain("This plan has 1 published experiment.");
    expect(single.proceed).toBe("Archive and analyze again");
  });

  it("appends to the archive and drops only the oldest beyond the limit", () => {
    expect(archiveExperiments(workspace([]))).toBeUndefined();
    const old = Array.from({ length: ARCHIVED_EXPERIMENT_LIMIT }, (_, i) =>
      experiment(`old-${i}`)
    );
    const archived = archiveExperiments(workspace([experiment("new")], old));
    expect(archived).toHaveLength(ARCHIVED_EXPERIMENT_LIMIT);
    expect(archived?.[0].id).toBe("old-1");
    expect(archived?.at(-1)?.id).toBe("new");
  });
});
