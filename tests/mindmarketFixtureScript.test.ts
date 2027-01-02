// The dev-only script: what it prints is a coherent draft at the moment it is made.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { flowReducer, initialFlowState } from "@/hooks/launchFlowReducer";
import { deriveWeekFigures } from "@/lib/home";
import { decideNextMove } from "@/lib/nextMove";
import { DRAFT_SCHEMA_VERSION, migrateDraft } from "@/lib/storage";

const SCRIPT = fileURLToPath(new URL("../scripts/mindmarket-fixture.mjs", import.meta.url));
const run = (...args: string[]) =>
  execFileSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
/** The draft inside the printed snippet. */
function printed(...args: string[]) {
  const snippet = run(...args);
  const call = /localStorage\.setItem\("postbeacon:draft", (".*")\);\n/.exec(snippet);
  if (!call) throw new Error("No draft in the snippet");
  const draft = migrateDraft(JSON.parse(JSON.parse(call[1]) as string))!;
  const state = flowReducer(initialFlowState, {
    type: "PROJECT_LOADED",
    project: draft,
    demo: false,
  });
  const now = new Date();
  return {
    snippet,
    draft,
    state,
    week: deriveWeekFigures(state.workspace, now),
    move: decideNextMove(
      {
        launchDate: state.launchDate,
        strategy: state.strategy,
        result: state.result,
        workspace: state.workspace,
        profile: state.profile,
        facts: state.facts,
        memory: state.memory,
        productUrl: state.url,
      },
      now
    ),
  };
}

describe("scripts/mindmarket-fixture.mjs", () => {
  it("stamps every time from the moment it runs: nothing is in the future or undated", () => {
    for (const name of ["start", "posted", "after-72h", "second-loop", "silence"]) {
      const { snippet, draft } = printed(name);
      expect(snippet).not.toMatch(/@-?\d+h/);
      expect(draft.schemaVersion).toBe(DRAFT_SCHEMA_VERSION);
      const times = snippet.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g) ?? [];
      expect(times.length).toBeGreaterThan(0);
      for (const time of times) expect(Date.parse(time)).toBeLessThanOrEqual(Date.now());
    }
  });

  it("each stage reads as its own point in the week when loaded now", () => {
    expect(printed("start").week.published).toBe(0);
    const posted = printed("posted");
    expect(posted.week.published).toBe(2);
    expect(posted.move.waitingOn).toBeDefined();
    expect(printed("after-72h").week).toMatchObject({
      published: 2,
      replies: { value: 2 },
      trials: { value: 1 },
    });
    expect(printed("silence").week).toMatchObject({ published: 1, replies: { value: 0 } });
    expect(printed("silence").move.primary.kind).toBe("decide-after-result");
  });

  it("--hours moves the clock on: a day after posting, a check is due", () => {
    expect(printed("posted", "--hours", "25").move.primary.kind).toBe("record-result");
  });

  it("the snippet refuses any host but a local one, and keeps an earlier draft", () => {
    const snippet = run("start");
    expect(snippet).toContain("FICTIONAL TEST DATA");
    expect(snippet).toContain("The MindMarket fixture is for a local dev server only.");
    expect(snippet).toContain("postbeacon:draft:before-mindmarket");
    expect(snippet).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon/);
  });
});
