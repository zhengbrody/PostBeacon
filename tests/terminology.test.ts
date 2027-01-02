import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * M30 review: the founder reads "post", "result" and "Copilot". These are the
 * survivors the review found, pinned so they do not come back.
 */
const root = resolve(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const files = (dir: string): string[] =>
  readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? files(join(dir, entry.name))
      : /\.tsx?$/.test(entry.name)
        ? [join(dir, entry.name)]
        : []
  );

describe("founder-facing wording", () => {
  it.each([
    "Give your next experiment a clear goal",
    "Is this experiment usable?",
    "Ask your CMO",
  ])("'%s' is gone from every component", (phrase) => {
    expect(files("components").filter((path) => read(path).includes(phrase))).toEqual([]);
  });

  it("the landing page never says experiment or verdict", () => {
    const hits = files("components/landing").filter((path) =>
      /\b(experiments?|verdicts?)\b/i.test(read(path))
    );
    expect(hits).toEqual([]);
  });

  it("the replacements are the words the app uses", () => {
    expect(read("components/app/agent/AgentSetupCard.tsx")).toContain(
      "Give your next post a clear goal"
    );
    expect(read("components/app/results/OutcomePanel.tsx")).toContain(
      "Can this result be used?"
    );
    expect(read("components/app/CopilotPanel.tsx")).toContain("Ask Copilot");
  });
});
