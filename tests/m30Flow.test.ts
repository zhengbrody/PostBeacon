// @vitest-environment jsdom
// M30.0 — a paid answer is applied unless the request stopped belonging here.
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INPUTS_CHANGED_MESSAGE, useLaunchFlow } from "@/hooks/useLaunchFlow";
import { DEMO_PROJECT } from "@/lib/demo";
import type { GenerateResult, PlatformPost } from "@/lib/types";
import { deferred, mountHook } from "./helpers/reactHook";

const requests = vi.hoisted(() => ({
  analyze: vi.fn(),
  generate: vi.fn(),
  regenerate: vi.fn(),
  strategy: vi.fn(),
  providers: vi.fn(),
  agentRuns: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api: requests }));
vi.mock("@/lib/storage", () => ({ loadDraft: () => null, clearDraft: vi.fn() }));
vi.mock("@/lib/productAnalytics", () => ({
  PRODUCT_EVENTS: {},
  trackProductEvent: vi.fn(),
}));

const SAVED_ID = "33333333-3333-4333-8333-333333333333";
const saved = {
  ...DEMO_PROJECT,
  id: SAVED_ID,
  posted: {},
  workspace: { experiments: [], taskLog: [] },
};
const strategyOnly = { ...saved, result: null };
const post = (hook: string): PlatformPost => ({
  hook,
  body: "b",
  imageSuggestion: "",
  bestTime: "",
  caveats: "",
});
const generated: GenerateResult = {
  ...DEMO_PROJECT.result!,
  content: DEMO_PROJECT.result!.content.slice(0, 1),
};

type Flow = ReturnType<typeof useLaunchFlow>;
let hook: Awaited<ReturnType<typeof mountHook<undefined, Flow>>>;
const open = async (project: object) => {
  hook = await mountHook(() => useLaunchFlow("A"), undefined);
  await act(async () => hook.current.loadProject(project));
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  requests.providers.mockResolvedValue({ providers: ["openai"] });
  requests.agentRuns.mockResolvedValue({ runs: [], enabled: false });
});
afterEach(async () => {
  await hook.unmount();
  vi.unstubAllGlobals();
});

describe("an unrelated change while a request runs", () => {
  it("still applies the generated plan", async () => {
    const gate = deferred<GenerateResult>();
    requests.generate.mockReturnValue(gate.promise);
    await open(strategyOnly);
    expect(hook.current.result).toBeNull();
    let pending!: Promise<boolean>;
    await act(async () => {
      pending = hook.current.generate();
    });
    // Each of these used to make the finished answer "stale".
    await act(async () => hook.current.setWeeklyMinutes(90));
    await act(async () => hook.current.addBannedClaim("never say this"));
    await act(async () => hook.current.setLaunchDate("2027-02-01"));
    await act(async () => hook.current.setProjectId(SAVED_ID));
    await act(async () => hook.current.setTone("dry"));
    await act(async () => {
      gate.resolve(generated);
      await pending;
    });
    expect(await pending).toBe(true);
    expect(hook.current.result?.content).toHaveLength(1);
    expect(hook.current.error).toBe("");
    expect(hook.current.loading).toBe(false);
    expect(hook.current.workspace.weeklyMinutes).toBe(90);
  });

  it("still applies a regenerated channel after an edit to another channel", async () => {
    const gate = deferred<{ posts: PlatformPost[] }>();
    requests.regenerate.mockReturnValue(gate.promise);
    await open(saved);
    const [first, second] = hook.current.result!.content;
    let pending!: Promise<boolean>;
    await act(async () => {
      pending = hook.current.regeneratePost(first.platformId);
    });
    await act(async () =>
      hook.current.updatePost(second.platformId, 0, { hook: "typed meanwhile" })
    );
    await act(async () => {
      gate.resolve({ posts: [post("regenerated")] });
      await pending;
    });
    expect(await pending).toBe(true);
    expect(hook.current.result!.content[0].posts[0].hook).toBe("regenerated");
    expect(hook.current.result!.content[1].posts[0].hook).toBe("typed meanwhile");
  });
});

describe("a change to what the request was computed from", () => {
  it("discards the generated plan and says why", async () => {
    const gate = deferred<GenerateResult>();
    requests.generate.mockReturnValue(gate.promise);
    await open(strategyOnly);
    let pending!: Promise<boolean>;
    await act(async () => {
      pending = hook.current.generate();
    });
    await act(async () =>
      hook.current.setProfile({ ...hook.current.profile!, audience: "someone else" })
    );
    await act(async () => {
      gate.resolve(generated);
      await pending;
    });
    expect(await pending).toBe(false);
    expect(hook.current.result).toBeNull();
    expect(hook.current.error).toBe(INPUTS_CHANGED_MESSAGE);
    expect(hook.current.loading).toBe(false);
  });

  it("keeps a hand edit to the very drafts a regenerate would replace", async () => {
    const gate = deferred<{ posts: PlatformPost[] }>();
    requests.regenerate.mockReturnValue(gate.promise);
    await open(saved);
    const [first] = hook.current.result!.content;
    let pending!: Promise<boolean>;
    await act(async () => {
      pending = hook.current.regeneratePost(first.platformId);
    });
    await act(async () =>
      hook.current.updatePost(first.platformId, 0, { hook: "my own words" })
    );
    await act(async () => {
      gate.resolve({ posts: [post("regenerated")] });
      await pending;
    });
    expect(hook.current.result!.content[0].posts[0].hook).toBe("my own words");
    expect(hook.current.error).toBe(INPUTS_CHANGED_MESSAGE);
  });

  it("stays silent when the founder left the project instead", async () => {
    const gate = deferred<GenerateResult>();
    requests.generate.mockReturnValue(gate.promise);
    await open(strategyOnly);
    let pending!: Promise<boolean>;
    await act(async () => {
      pending = hook.current.generate();
    });
    await act(async () => hook.current.loadProject({ ...strategyOnly, id: "other" }));
    await act(async () => {
      gate.resolve(generated);
      await pending;
    });
    expect(await pending).toBe(false);
    expect(hook.current.result).toBeNull();
    expect(hook.current.error).toBe("");
    expect(requests.generate.mock.calls[0][5].aborted).toBe(true);
  });
});

describe("the workspace a run or request belongs to", () => {
  it("changes on every way of leaving, and not when a new project gets its id", async () => {
    await open(saved);
    const seen = [hook.current.workspaceEpoch];
    const step = async (change: () => void) => {
      await act(async () => change());
      seen.push(hook.current.workspaceEpoch);
    };
    await step(() => hook.current.setProjectId("44444444-4444-4444-8444-444444444444"));
    expect(seen[1]).toBe(seen[0]);
    await step(() => hook.current.updatePost("x", 0, { hook: "edit" }));
    expect(seen[2]).toBe(seen[0]);
    await step(() => hook.current.loadProject(strategyOnly));
    await step(() => hook.current.loadDemo());
    await step(() => hook.current.reset());
    await step(() => hook.current.resetAccountBoundary());
    expect(new Set(seen.slice(2)).size).toBe(5);
  });

  it("analysing a real URL inside the example leaves nothing of the example", async () => {
    requests.analyze.mockResolvedValue({
      profile: { ...DEMO_PROJECT.profile, name: "Mine" },
      facts: [],
      questions: [],
      meta: { provider: "openai", model: "test" },
    });
    hook = await mountHook(() => useLaunchFlow("A"), undefined);
    await act(async () => hook.current.loadDemo());
    expect(hook.current.projectId).toBe("demo");
    await act(async () => hook.current.setUrl("https://mine.example"));
    await act(async () => {
      await hook.current.analyze();
    });
    expect(hook.current.demo).toBe(false);
    expect(hook.current.projectId).toBe("");
    expect(hook.current.profile?.name).toBe("Mine");
    expect(hook.current.result).toBeNull();
  });
});

describe("which plan step a running request belongs to", () => {
  it("names the drafts step only while its own request runs", async () => {
    const gate = deferred<GenerateResult>();
    requests.generate.mockReturnValue(gate.promise);
    await open(strategyOnly);
    expect(hook.current.loadingStep).toBeNull();
    let pending!: Promise<boolean>;
    await act(async () => {
      pending = hook.current.generate();
    });
    expect(hook.current.loading).toBe(true);
    expect(hook.current.loadingStep).toBe("generate");
    await act(async () => {
      gate.resolve(generated);
      await pending;
    });
    expect(hook.current.loadingStep).toBeNull();
  });

  it("names no step for a request that is not a plan step", async () => {
    const gate = deferred<{ posts: PlatformPost[] }>();
    requests.regenerate.mockReturnValue(gate.promise);
    await open(saved);
    let pending!: Promise<boolean>;
    await act(async () => {
      pending = hook.current.regeneratePost(hook.current.result!.content[0].platformId);
    });
    expect(hook.current.loading).toBe(true);
    expect(hook.current.loadingStep).toBeNull();
    await act(async () => {
      gate.resolve({ posts: [post("regenerated")] });
      await pending;
    });
  });

  it("names no step after the workspace is left mid-request", async () => {
    requests.generate.mockReturnValue(deferred<GenerateResult>().promise);
    await open(strategyOnly);
    await act(async () => {
      void hook.current.generate();
    });
    expect(hook.current.loadingStep).toBe("generate");
    await act(async () => hook.current.reset());
    expect(hook.current.loading).toBe(false);
    expect(hook.current.loadingStep).toBeNull();
  });
});

describe("a project saved by a newer build spends nothing", () => {
  const newer = { ...saved, meta: { schemaVersion: 999 } };

  it("no plan step, regeneration or tool command sends a request", async () => {
    await open(strategyOnly);
    expect(hook.current.readOnly).toBe(false);
    await open(newer);
    expect(hook.current.readOnly).toBe(true);
    await act(async () => {
      expect(await hook.current.generate()).toBe(false);
      await hook.current.buildStrategy();
      await hook.current.analyze();
      await hook.current.regeneratePost(hook.current.result!.content[0].platformId);
    });
    for (const request of [
      requests.generate,
      requests.strategy,
      requests.analyze,
      requests.regenerate,
    ])
      expect(request).not.toHaveBeenCalled();
    expect(hook.current.loading).toBe(false);
    expect(hook.current.error).toContain("saved by a newer version of PostBeacon");
    // Every command of the tool controllers is the refusal; their state stays readable.
    const { weeklyTask, outreach, round, growthAgent } = hook.current;
    for (const controller of [weeklyTask, outreach, round, growthAgent]) {
      const commands = Object.values(controller).filter(
        (value) => typeof value === "function"
      );
      expect(commands.length).toBeGreaterThan(0);
      expect(new Set(commands).size).toBe(1);
    }
    expect(Array.isArray(growthAgent.runs)).toBe(true);
  });
});
