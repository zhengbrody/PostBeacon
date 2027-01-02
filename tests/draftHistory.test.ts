import { describe, expect, it } from "vitest";
import {
  draftText,
  overwrittenDrafts,
  replacementLabel,
  undoPlan,
  type DraftReplacement,
} from "@/lib/draftHistory";
import { asksIfPublished, handoffStageLabel, nextHandoffStage } from "@/lib/publishHandoff";
import type { HandoffEvent, HandoffStage } from "@/lib/publishHandoff";
import { DEMO_PROJECT } from "@/lib/demo";

const [first] = DEMO_PROJECT.result.content[0].posts;
const other = { ...first, hook: "Another opening", body: "Another body", hookVariants: [] };

describe("one undo of the most recent replacement", () => {
  it("puts the earlier text back at its own place and shows that version", () => {
    const replacement: DraftReplacement = {
      cause: "edit",
      postIdx: 1,
      before: [{ idx: 1, text: draftText(first) }],
    };
    expect(undoPlan(replacement)).toEqual({
      select: 1,
      patches: [
        {
          idx: 1,
          patch: {
            hook: first.hook,
            body: first.body,
            hookVariants: first.hookVariants ?? [],
          },
        },
      ],
    });
  });

  it("a new version is undone by going back, without touching any text", () => {
    expect(undoPlan({ cause: "new-version", postIdx: 0, before: [] })).toEqual({
      select: 0,
      patches: [],
    });
  });

  it("a version switch that closed an unsaved edit reopens that edit", () => {
    const unsaved = { hook: "Half-typed", body: "Unsaved body" };
    expect(undoPlan({ cause: "discarded-edit", postIdx: 2, before: [], unsaved })).toEqual({
      select: 2,
      patches: [],
      reopenEdit: unsaved,
    });
  });

  it("a rewrite lists only the drafts whose text it overwrote", () => {
    const overwritten = overwrittenDrafts([first, other], [other, other, first]);
    expect(overwritten).toEqual([{ idx: 0, text: draftText(first) }]);
    expect(overwrittenDrafts([first], [first, other])).toEqual([]);
    // The copy does not share the variants array with the plan's draft.
    expect(overwritten[0].text.hookVariants).not.toBe(first.hookVariants);
  });

  it("names every cause", () => {
    for (const cause of [
      "edit",
      "opening",
      "rewrite",
      "new-version",
      "discarded-edit",
    ] as const)
      expect(replacementLabel({ cause, postIdx: 0, before: [] })).toMatch(/\.$/);
  });
});

describe("manual handoff stages", () => {
  const stages: HandoffStage[] = ["prepared", "copied", "opened"];
  const events: HandoffEvent[] = ["copied", "opened", "not-yet", "draft-changed"];

  it("copying or opening never reaches a published stage, in any order", () => {
    let frontier = new Set<string>(["prepared"]);
    for (let depth = 0; depth < 6; depth += 1)
      frontier = new Set(
        [...frontier].flatMap((stage) =>
          events.map((event) => nextHandoffStage(stage as HandoffStage, event))
        )
      );
    expect([...frontier].sort()).toEqual([...stages].sort());
    for (const stage of stages)
      expect(handoffStageLabel(stage, "X")).not.toMatch(/\bpublished on\b|posted ✓/i);
  });

  it("asks only after a copy or an open, and says nothing was recorded", () => {
    expect(asksIfPublished("prepared")).toBe(false);
    expect(nextHandoffStage("prepared", "copied")).toBe("copied");
    expect(nextHandoffStage("copied", "opened")).toBe("opened");
    // A copy after opening does not take the founder back a step.
    expect(nextHandoffStage("opened", "copied")).toBe("opened");
    for (const stage of ["copied", "opened"] as const) {
      expect(asksIfPublished(stage)).toBe(true);
      expect(handoffStageLabel(stage, "X")).toContain("Nothing is recorded as published");
    }
  });

  it("'Not yet' and any change of the draft start over", () => {
    for (const stage of stages) {
      expect(nextHandoffStage(stage, "not-yet")).toBe("prepared");
      expect(nextHandoffStage(stage, "draft-changed")).toBe("prepared");
    }
  });
});
