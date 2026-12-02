import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_PROJECT } from "@/lib/demo";
import { GENERATE_PROMPT_VERSION, generatePlatformPosts } from "@/lib/generate";
import { generateJsonMeta } from "@/lib/llm";
import { PLATFORMS } from "@/lib/platforms";
import { ANTI_AI_RULES, BANNED_PHRASES, VOICE_FINAL_CHECK, lintVoice } from "@/lib/voice";

vi.mock("@/lib/llm", () => ({ generateJsonMeta: vi.fn() }));
const llm = vi.mocked(generateJsonMeta);

const matches = (text: string) => lintVoice(text).map((hit) => hit.match);

describe("lintVoice inflections and variants", () => {
  it.each([
    ["It leverages your data.", "leverages", "leverage"],
    ["Leveraging AI for teams.", "Leveraging", "leverage"],
    ["We leveraged the API.", "leveraged", "leverage"],
    ["Syncs seamlessly.", "seamlessly", "seamlessly"],
    ["A SEAMLESS handoff.", "SEAMLESS", "seamless"],
    ["It unlocks growth.", "unlocks", "unlock"],
    ["Unlocking new revenue.", "Unlocking", "unlock"],
    ["Growth, unlocked.", "unlocked", "unlock"],
    ["A real game changer.", "game changer", "game-changer"],
    ["Two game-changers.", "game-changers", "game-changer"],
    ["A game-changing release.", "game-changing", "game changing"],
    ["It streamlines reviews.", "streamlines", "streamline"],
    ["Streamlining ops.", "Streamlining", "streamline"],
    ["Empowering founders.", "Empowering", "empower"],
    ["Supercharged search.", "Supercharged", "supercharge"],
    ["Set up effortlessly.", "effortlessly", "effortless"],
    ["It boasts 40 integrations.", "boasts", "boast"],
    ["We delved into logs.", "delved", "delve"],
    ["It elevates your brand.", "elevates", "elevate"],
    ["Cutting edge tooling.", "Cutting edge", "cutting-edge"],
    ["It revolutionizes billing.", "revolutionizes", "revolutionize"],
    ["I’m proud to share this.", "I’m proud to", "i'm proud to"],
    ["Thrilled to announce v2.", "Thrilled to announce", "thrilled to announce"],
  ])("%s", (text, match, phrase) => {
    expect(lintVoice(text)).toEqual([expect.objectContaining({ match, phrase })]);
  });

  it("reports the exact text, its offset and an excerpt for every occurrence", () => {
    const text = "Sync is Seamless. Then it leverages cron, seamlessly.";
    const hits = lintVoice(text);
    expect(hits.map((hit) => hit.match)).toEqual(["Seamless", "leverages", "seamlessly"]);
    for (const hit of hits) {
      expect(text.slice(hit.index, hit.index + hit.match.length)).toBe(hit.match);
      expect(hit.excerpt).toContain(hit.match);
    }
  });

  it("reports one hit per span when two list entries cover it", () => {
    expect(lintVoice("It works seamlessly.")).toHaveLength(1);
  });

  it("locates rhythm patterns too", () => {
    const text = "  Introducing Acme. Not only fast but also cheap.";
    const hits = lintVoice(text);
    expect(hits.map((hit) => hit.match)).toEqual(["Introducing", "Not only fast but also"]);
    expect(text.slice(hits[0].index, hits[0].index + 11)).toBe("Introducing");
  });
});

describe("lintVoice boundaries and literal uses", () => {
  it.each([
    "Cleverage is the company name.",
    "The cleveraged build passed.",
    "Unlockable themes ship in v2.",
    "The Unlocker add-on is free.",
    "Robustness tests run nightly.",
    "Take the elevator to floor 3.",
    "Elevation data comes from SRTM.",
    "A powerfulness score? No.",
    "It ran at 110x zoom and 10xy.",
    "Seamlessness is not a word we use.",
    "Our empowerment report is public.",
    "Reboasted? Not a word either.",
    "The streamliner train left at 9.",
    "A game with changers in it.",
  ])("does not flag: %s", (text) => {
    expect(matches(text)).toEqual([]);
  });

  it.each([
    "Unlock your phone, then open the app.",
    "Press the button to unlock the front door.",
    "Unlocking a bootloader voids the warranty.",
    "Positions are capped at 3x leverage.",
    "The leverage ratio is shown per account.",
    "Run it once to elevate privileges.",
    "We fit a robust regression to the logs.",
    "A leveraged buyout model in a spreadsheet.",
    "Alerts on elevated error rates.",
    "A Revolutionary War history app.",
  ])("treats a literal sense as fine: %s", (text) => {
    expect(matches(text)).toEqual([]);
  });

  it("still flags the marketing sense of the same words", () => {
    expect(matches("Unlock your potential.")).toEqual(["Unlock"]);
    expect(matches("Leverage your phone data.")).toEqual(["Leverage"]);
    expect(matches("A robust platform.")).toEqual(["robust"]);
    expect(matches("Elevate your workflow.")).toEqual(["Elevate"]);
    expect(matches("Leveraged for growth.")).toEqual(["Leveraged"]);
    expect(matches("A revolutionary way to monitor cron.")).toEqual(["revolutionary"]);
  });
});

describe("the demo plan and the prompt share the linter's list", () => {
  it("demo drafts stay clean under the stricter matcher", () => {
    for (const c of DEMO_PROJECT.result.content) {
      for (const post of c.posts) {
        const text = [post.hook, ...(post.hookVariants ?? []), post.body].join("\n");
        expect(lintVoice(text), `${c.platformId} post`).toEqual([]);
      }
    }
  });

  it("names every banned phrase in both the rules and the final check", () => {
    for (const phrase of BANNED_PHRASES) {
      expect(ANTI_AI_RULES).toContain(`"${phrase}"`);
      expect(VOICE_FINAL_CHECK).toContain(`"${phrase}"`);
    }
  });
});

describe("generate prompt", () => {
  beforeEach(() => {
    llm.mockReset();
    llm.mockResolvedValue({
      data: { posts: [], playbook: {} },
      meta: { provider: "openai", model: "test" },
    });
  });

  it("restates the banned list as the last instruction, after the output format", async () => {
    const result = await generatePlatformPosts(DEMO_PROJECT.profile, PLATFORMS[0]);
    const { system, user } = llm.mock.calls[0][0];
    expect(system).toContain(ANTI_AI_RULES);
    expect(user.endsWith(VOICE_FINAL_CHECK)).toBe(true);
    expect(user.indexOf("Return JSON exactly")).toBeLessThan(
      user.indexOf(VOICE_FINAL_CHECK)
    );
    expect(result.meta.promptVersion).toBe(GENERATE_PROMPT_VERSION);
    expect(GENERATE_PROMPT_VERSION).toBe("g6");
  });
});
