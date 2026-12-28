import { describe, expect, it } from "vitest";
import { HOUR, checkpointDueMs } from "@/lib/checkpoints";
import { experimentLifecycle } from "@/lib/execution";
import { dueCheckpoints } from "@/lib/today";
import type { Experiment, Outcome } from "@/lib/types";

const T0 = Date.parse("2026-12-27T10:00:00.000Z");
const at = (hours: number, ms = 0) => new Date(T0 + hours * HOUR + ms);
const outcome = (checkpoint: Outcome["checkpoint"]): Outcome => ({
  id: `o-${checkpoint}`,
  checkpoint,
  recordedAt: at(24).toISOString(),
  replies: 1,
});
const experiment = (outcomes: Outcome[] = []): Experiment => ({
  id: "e1",
  platformId: "reddit",
  platformName: "Reddit",
  community: "r/test",
  angle: "angle",
  variant: "hook",
  hypothesis: "replies",
  publishedAt: at(0).toISOString(),
  status: "live",
  postIdx: 0,
  outcomes,
});

describe("the shared 24h/72h rule", () => {
  it("opens a check-in exactly 24 and 72 hours after the start", () => {
    expect(checkpointDueMs(at(0).toISOString(), "24h")).toBe(T0 + 24 * HOUR);
    expect(checkpointDueMs(at(0).toISOString(), "72h")).toBe(T0 + 72 * HOUR);
  });

  it("makes an experiment's check-in due on the hour, not a millisecond before", () => {
    expect(dueCheckpoints(experiment(), at(24, -1))).toEqual([]);
    expect(dueCheckpoints(experiment(), at(24))).toEqual(["24h"]);
    expect(dueCheckpoints(experiment(), at(72, -1))).toEqual(["24h"]);
    expect(dueCheckpoints(experiment(), at(72))).toEqual(["24h", "72h"]);
    expect(dueCheckpoints(experiment([outcome("24h")]), at(72))).toEqual(["72h"]);
  });

  it("turns an experiment's lifecycle to due on the same boundary", () => {
    const before = experimentLifecycle(experiment(), at(24, -1));
    expect(before).toMatchObject({ due: false, nextCheckpoint: "24h", countdown: "1m" });
    const onTime = experimentLifecycle(experiment(), at(24));
    expect(onTime).toMatchObject({
      due: true,
      nextCheckpoint: "24h",
      dueAt: at(24).toISOString(),
      countdown: "due now",
    });
    const second = experiment([outcome("24h")]);
    expect(experimentLifecycle(second, at(72, -1)).due).toBe(false);
    expect(experimentLifecycle(second, at(72))).toMatchObject({
      due: true,
      nextCheckpoint: "72h",
      dueAt: at(72).toISOString(),
    });
  });
});
