// @vitest-environment jsdom
import { idleOutreach, idleRound, idleWeeklyTask } from "./helpers/weeklyTask";
import { act, createElement, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResultsView } from "@/components/app/ResultsView";
import { OutcomePanel } from "@/components/app/results/OutcomePanel";
import { initialFlowState } from "@/hooks/launchFlowReducer";
import { DEMO_PROJECT } from "@/lib/demo";
import { afterResult } from "@/lib/nextMove";
import { defaultSuccessContract } from "@/lib/successContract";
import { verdictFor } from "@/lib/today";
import type { Experiment, GenerateResult, Outcome, WorkspaceState } from "@/lib/types";

/**
 * M30.0: every surface prints the one next-move decision, and the example's
 * walkthrough buttons do what they say. Rendered from the real ResultsView.
 */
type Props = ComponentProps<typeof ResultsView>;
const H = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * H).toISOString();
const contract = { ...defaultSuccessContract("Signups / installs"), minimumResult: 3 };
const twitter = DEMO_PROJECT.result.content.find((item) => item.platformId === "twitter")!;
/** The example with a second X draft, so "the draft on screen" is a real choice. */
const twoDrafts: GenerateResult = {
  ...DEMO_PROJECT.result,
  content: DEMO_PROJECT.result.content.map((item) =>
    item.platformId === "twitter"
      ? {
          ...item,
          posts: [
            item.posts[0],
            { ...item.posts[0], hook: "Second draft hook", hookVariants: [] },
          ],
        }
      : item
  ),
};
const outcome = (checkpoint: Outcome["checkpoint"], signups: number): Outcome => {
  const value = {
    id: `o-${checkpoint}`,
    checkpoint,
    recordedAt: ago(1),
    signups,
    impressions: 400,
  } as Outcome;
  value.verdict = verdictFor(value, {
    platformName: twitter.platformName,
    angle: "one-line setup",
    successContract: contract,
  });
  return value;
};
const experiment = (hours: number, outcomes: Outcome[] = []): Experiment => ({
  id: "e1",
  platformId: "twitter",
  platformName: twitter.platformName,
  community: "",
  angle: "one-line setup",
  variant: twitter.posts[0].hook,
  hypothesis: "",
  publishedAt: ago(hours),
  status: outcomes.length ? "analyzed" : "live",
  postIdx: 0,
  outcomes,
  successContract: contract,
});
const workspace = (experiments: Experiment[] = []): WorkspaceState => ({
  experiments,
  taskLog: [],
  successContract: contract,
});

const baseProps = (): Props => ({
  surface: "today",
  onSurface: vi.fn(),
  agentSurface: null,
  result: twoDrafts,
  strategy: DEMO_PROJECT.strategy,
  profile: DEMO_PROJECT.profile,
  facts: DEMO_PROJECT.facts,
  analysisReceipt: null,
  workspace: workspace(),
  memory: initialFlowState.memory,
  posted: {},
  launchDate: "",
  setLaunchDate: vi.fn(),
  loading: false,
  demo: true,
  onReset: vi.fn(),
  onAskCopilot: vi.fn(),
  emailRemindersAvailable: false,
  onToggleEmailReminders: vi.fn(),
  onTogglePosted: vi.fn(),
  onRegenerate: vi.fn(),
  onProposeRewrite: vi.fn(),
  onUpdatePost: vi.fn(),
  onUpdateStrategy: vi.fn(),
  onUpdateRecommendation: vi.fn(),
  onUpdateScheduleItem: vi.fn(),
  onRemoveScheduleItem: vi.fn(),
  onAddScheduleItem: vi.fn(),
  onRemoveChannel: vi.fn(),
  onAddChannel: vi.fn(),
  onRetryFailed: vi.fn(),
  onActTask: vi.fn(),
  onPublishExperiment: vi.fn(),
  onRecordOutcome: vi.fn(),
  onStopExperiment: vi.fn(),
  onGenerateVariant: vi.fn(),
  onPlanExperiment: vi.fn(),
  onPreparePlanned: vi.fn(),
  onCancelPlanned: vi.fn(),
  productUrl: DEMO_PROJECT.url,
  provider: "openai",
  onResearchOpportunities: vi.fn(),
  onClearOpportunityResearch: vi.fn(),
  onQueueOpportunity: vi.fn(),
  weeklyTask: idleWeeklyTask(),
  outreach: idleOutreach(),
  round: idleRound(),
  growthAgent: {
    runs: [],
    enabled: false,
    checking: false,
    error: "",
    busy: false,
    refresh: vi.fn(),
    start: vi.fn(),
    resume: vi.fn(),
    cancel: vi.fn(),
  },
  onReviewAgent: vi.fn(),
  projectId: "",
  onCompleteSetup: vi.fn(),
  onSaveProject: vi.fn(),
});

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
  vi.unstubAllGlobals();
});

async function mountNode(build: () => ReturnType<typeof createElement>) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const render = async () => {
    await act(async () => root.render(build()));
  };
  await render();
  unmount = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  const all = (selector: string) => [...container.querySelectorAll(selector)];
  const shown = (node: Element) => !node.closest("[hidden]");
  const visibleText = () => {
    const copy = container.cloneNode(true) as HTMLElement;
    copy.querySelectorAll("[hidden]").forEach((node) => node.remove());
    copy.querySelectorAll("details:not([open])").forEach((node) => {
      [...node.children]
        .filter((child) => child.tagName !== "SUMMARY")
        .forEach((child) => child.remove());
    });
    return copy.textContent ?? "";
  };
  const buttons = (label: string) =>
    all("button").filter(
      (item) => shown(item) && item.textContent?.startsWith(label)
    ) as HTMLButtonElement[];
  const button = (label: string) => {
    const node = buttons(label)[0];
    if (!node) throw new Error(`Missing button ${label}`);
    return node;
  };
  const click = async (label: string) => {
    await act(async () => button(label).click());
    // Focus and scroll run on the next frame.
    await act(async () => new Promise((resolve) => setTimeout(resolve, 40)));
  };
  return { container, render, all, shown, visibleText, buttons, button, click };
}

async function mount(patch: Partial<Props> = {}) {
  const props = { ...baseProps(), ...patch };
  const ui = await mountNode(() => createElement(ResultsView, props));
  return {
    ...ui,
    props,
    set: async (next: Partial<Props>) => {
      Object.assign(props, next);
      await ui.render();
    },
  };
}

describe("the example walkthrough", () => {
  it("'Show me the draft' lands on the draft itself, with no notice above it", async () => {
    const ui = await mount();
    await ui.click("Show me the draft");
    const draft = ui.container.querySelector('[role="group"][aria-label^="Draft for"]');
    expect(draft).not.toBeNull();
    expect(document.activeElement).toBe(draft);
    expect(ui.visibleText()).not.toContain("Example draft ready");
  });

  it("the simulated publish records the draft on screen, dated so the 24h check is open", async () => {
    const ui = await mount();
    await ui.click("Show me the draft");
    const versions = ui.container.querySelectorAll<HTMLButtonElement>(
      '[aria-label="Versions"] button[aria-pressed]'
    );
    await act(async () => versions[1].click());
    await ui.click("Try recording a post");
    await ui.click("Simulate publish");
    const publish = vi.mocked(ui.props.onPublishExperiment);
    expect(publish).toHaveBeenCalledTimes(1);
    const [recorded, taskId] = publish.mock.calls[0];
    expect(recorded.postIdx).toBe(1);
    expect(recorded.variant).toBe("Second draft hook");
    expect(recorded.snapshot?.draft.hook).toBe("Second draft hook");
    expect(taskId).toBe("post:twitter:1");
    const hours = (Date.now() - new Date(recorded.publishedAt).getTime()) / H;
    expect(hours).toBeGreaterThan(24.9);
    expect(hours).toBeLessThan(25.1);
  });

  it("the example result is called simulated, and is a 24h check that is open", async () => {
    const ui = await mount({ workspace: workspace([experiment(25)]) });
    await ui.click("Add the example result");
    const record = vi.mocked(ui.props.onRecordOutcome);
    expect(record).toHaveBeenCalledTimes(1);
    expect(record.mock.calls[0][1].checkpoint).toBe("24h");
    expect(record.mock.calls[0][1].qualitativeFeedback).toContain("Simulated 24h result");
    expect(ui.visibleText()).toContain("Simulated 24h result recorded");
  });

  it("'Show the follow-up choices' opens the choices on Results and focuses them", async () => {
    const ui = await mount({ workspace: workspace([experiment(25, [outcome("24h", 5)])]) });
    await ui.set({ surface: "results" });
    // Before the deciding check the choices are optional and closed.
    expect(ui.buttons("Same place, new opening")).toEqual([]);
    await ui.set({ surface: "today" });
    await ui.click("Show the follow-up choices");
    expect(ui.props.onSurface).toHaveBeenCalledWith("results");
    await ui.set({ surface: "results" });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 40)));
    expect(ui.buttons("Same place, new opening")).toHaveLength(1);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Follow-up choices");
  });
});

describe("one next move on every surface (X posted 30h ago, 24h target reached)", () => {
  const stateA = () => workspace([experiment(30, [outcome("24h", 5)])]);

  it("Home says wait, with a note as the optional action and no second post", async () => {
    const ui = await mount({ workspace: stateA() });
    const text = ui.visibleText();
    expect(ui.container.querySelector('h3[id="home-task"]')?.textContent).toBe(
      "Waiting for results on X / Twitter"
    );
    expect(text).toContain("Leave the post as it is: the 72h check opens in");
    expect(text).toContain(
      "The 24h check is a first signal; the 72h check is the one that decides what to do next."
    );
    expect(ui.buttons("I already posted this")).toEqual([]);
    // The one optional action while waiting is on the card, not in a list.
    expect(ui.buttons("Add a note before the 72h check")).toHaveLength(1);
    await ui.click("Add a note before the 72h check");
    expect(ui.visibleText()).toContain("Note before the check — X / Twitter");
    expect(ui.visibleText()).toContain("A note is not a result");
  });

  it("Results says the same, in plain words, under its old id too", async () => {
    const ui = await mount({ workspace: stateA(), surface: "review" });
    const text = ui.visibleText();
    expect(text).toContain("What next");
    expect(text).toContain("Wait for the 72h check on X / Twitter");
    expect(text).toContain("24h first signal: target reached");
    expect(text).not.toContain("Recommended next post");
    for (const word of [
      "legacy",
      "Legacy",
      "early memory",
      "unavailable",
      "invalid",
      "exploratory",
      "strongest checkpoint",
    ])
      expect(text).not.toContain(word);
  });

  it("Results opens another channel's draft on Home instead of the publish dialog", async () => {
    const ui = await mount({ workspace: stateA(), surface: "results", demo: false });
    const row = ui
      .all('ul[aria-label="Other things you can do"] li')
      .find((item) => item.textContent?.includes("Post to Hacker News"))!;
    expect(row.textContent).toContain("You could do this now");
    const open = row.querySelector("button")!;
    expect(open.textContent).toBe("Open the Hacker News draft");
    await act(async () => open.click());
    expect(ui.props.onSurface).toHaveBeenCalledWith("today");
    expect(ui.props.onPublishExperiment).not.toHaveBeenCalled();
    expect(ui.props.onAddChannel).not.toHaveBeenCalled();
    expect(ui.buttons("Record this post")).toEqual([]);
  });

  it("a channel with no draft is labelled as one model request before it is started", async () => {
    const onlyX: GenerateResult = {
      ...twoDrafts,
      content: twoDrafts.content.filter((item) => item.platformId === "twitter"),
      schedule: twoDrafts.schedule.filter((item) => item.platformId === "twitter"),
    };
    const ui = await mount({
      workspace: stateA(),
      surface: "review",
      demo: false,
      result: onlyX,
    });
    const write = ui.buttons("Write a ");
    expect(write).toHaveLength(1);
    expect(write[0].textContent).toContain("· 1 model request");
    expect(ui.props.onAddChannel).not.toHaveBeenCalled();
    await act(async () => write[0].click());
    expect(ui.props.onAddChannel).toHaveBeenCalledTimes(1);
  });
});

describe("an earlier experiment's due check", () => {
  it("stays on Home when a newer post exists", async () => {
    const earlier = experiment(80, [outcome("24h", 1)]);
    const newer = { ...experiment(1), id: "e2", postIdx: 1, variant: "Second draft hook" };
    const ui = await mount({ workspace: workspace([earlier, newer]) });
    expect(ui.container.querySelector('h3[id="home-task"]')?.textContent).toBe(
      "Add your 72h results"
    );
    expect(ui.visibleText()).toContain("X / Twitter · 72h check is open");
    await ui.click("Add 72h results");
    expect(ui.visibleText()).toContain("72h result — X / Twitter");
  });
});

describe("a check that is already recorded", () => {
  it("opens on its read: there is no second form to save", async () => {
    const recorded = experiment(30, [outcome("24h", 5)]);
    const onSave = vi.fn();
    const ui = await mountNode(() =>
      createElement(OutcomePanel, {
        experiment: recorded,
        checkpoint: "24h",
        strategy: DEMO_PROJECT.strategy,
        loading: false,
        onSave,
        onGenerateVariant: vi.fn(),
        onStop: vi.fn(),
        onClose: vi.fn(),
        step: afterResult(recorded, workspace([recorded]), new Date()),
        mode: "inline",
      })
    );
    const text = ui.visibleText();
    expect(text).toContain("24h first signal — what it says");
    expect(text).toContain("target reached");
    expect(text).toContain("Next: Wait for the 72h check on X / Twitter");
    expect(text).not.toContain("Keep this angle");
    expect(ui.all('input[type="number"]')).toEqual([]);
    expect(ui.buttons("Save")).toEqual([]);
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe("a draft the truth check blocks", () => {
  it("is 'fix this draft' on Today, with no way to record it as posted", async () => {
    const blocked: GenerateResult = {
      ...DEMO_PROJECT.result,
      content: DEMO_PROJECT.result.content.map((item) =>
        item.platformId === "twitter"
          ? {
              ...item,
              posts: [
                {
                  ...item.posts[0],
                  hookVariants: [],
                  body: "Already trusted by 10k users. Guaranteed results.",
                },
              ],
            }
          : item
      ),
    };
    const ui = await mount({ result: blocked });
    expect(ui.visibleText()).toContain("Fix this draft before you post it");
    expect(ui.visibleText()).not.toContain("Truth check passed");
    const publish = ui.buttons("I already posted this");
    expect(publish.length).toBeGreaterThan(0);
    for (const item of publish) expect(item.disabled).toBe(true);
    expect(ui.button("Copy draft").disabled).toBe(true);
  });
});

describe("the explanation under 'Why this move'", () => {
  it("is built only while it is open", async () => {
    const ui = await mount();
    expect(ui.container.textContent).not.toContain("Share kit");
    await ui.click("Why this move");
    expect(ui.container.textContent).toContain("Share kit");
    await ui.click("Why this move");
    expect(ui.container.textContent).not.toContain("Share kit");
  });
});

describe("a project saved by a newer build (read-only)", () => {
  it("shows the next move but records, edits and spends nothing", async () => {
    const ui = await mount({ demo: false, readOnly: true });
    expect(ui.container.querySelector('h3[id="home-task"]')?.textContent).toBe(
      "Your next post is ready"
    );
    await ui.click("I already posted this");
    // The publish dialog does not open at all.
    expect(ui.buttons("Record this post")).toEqual([]);
    expect(ui.container.querySelector('[role="dialog"]')).toBeNull();
    expect(ui.props.onPublishExperiment).not.toHaveBeenCalled();
    expect(ui.visibleText()).toContain(
      "Nothing was changed. This project is read-only here"
    );
    await ui.click("Improve");
    await ui.click("Rewrite this draft");
    expect(ui.props.onRegenerate).not.toHaveBeenCalled();
    expect(ui.props.onAskCopilot).not.toHaveBeenCalled();
  });

  it("a recorded result cannot be corrected there", async () => {
    const ui = await mount({
      demo: false,
      readOnly: true,
      surface: "timeline",
      workspace: workspace([experiment(30, [outcome("24h", 5)])]),
    });
    await act(async () => ui.buttons("Open this result")[0].click());
    await ui.set({ surface: "today" });
    await ui.click("Correct this result");
    await ui.click("Save the correction");
    expect(ui.props.onRecordOutcome).not.toHaveBeenCalled();
    expect(ui.visibleText()).toContain("Nothing was changed.");
  });

  it("is an ordinary workspace without the flag", async () => {
    const ui = await mount({ demo: false });
    await ui.click("I already posted this");
    await ui.click("Record this post");
    expect(ui.props.onPublishExperiment).toHaveBeenCalledTimes(1);
    expect(ui.visibleText()).not.toContain("read-only");
  });
});

describe("correcting a recorded check", () => {
  const setInput = async (input: HTMLInputElement, value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        input,
        value
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };

  it("reopens the form with the saved values and saves as an explicit correction", async () => {
    const recorded = experiment(30, [outcome("24h", 5)]);
    const onSave = vi.fn();
    const ui = await mountNode(() =>
      createElement(OutcomePanel, {
        experiment: recorded,
        checkpoint: "24h",
        strategy: DEMO_PROJECT.strategy,
        loading: false,
        onSave,
        onGenerateVariant: vi.fn(),
        onStop: vi.fn(),
        onClose: vi.fn(),
        mode: "inline",
      })
    );
    await ui.click("Correct this result");
    expect(ui.visibleText()).toContain("Correct the 24h first signal — X / Twitter");
    expect(ui.visibleText()).toContain("Saving replaces that entry");
    const numbers = ui.all('input[type="number"]') as HTMLInputElement[];
    // The saved values are there to edit; nothing else is invented.
    expect(
      numbers
        .map((input) => input.value)
        .filter(Boolean)
        .sort()
    ).toEqual(["400", "5"]);
    await setInput(
      numbers.find((input) => input.value === "5")!,
      "2"
    );
    await ui.click("Save the correction");
    expect(onSave).toHaveBeenCalledTimes(1);
    const [saved, correcting] = onSave.mock.calls[0];
    expect(correcting).toBe(true);
    expect(saved.checkpoint).toBe("24h");
    expect(saved.signups).toBe(2);
    expect(saved.impressions).toBe(400);
    expect(saved.id).not.toBe(recorded.outcomes[0].id);
  });

  it("can be abandoned without saving anything", async () => {
    const recorded = experiment(30, [outcome("24h", 5)]);
    const onSave = vi.fn();
    const ui = await mountNode(() =>
      createElement(OutcomePanel, {
        experiment: recorded,
        checkpoint: "24h",
        strategy: DEMO_PROJECT.strategy,
        loading: false,
        onSave,
        onGenerateVariant: vi.fn(),
        onStop: vi.fn(),
        onClose: vi.fn(),
        mode: "inline",
      })
    );
    await ui.click("Correct this result");
    await ui.click("Keep the saved result");
    expect(ui.visibleText()).toContain("24h first signal — what it says");
    expect(onSave).not.toHaveBeenCalled();
  });

  it("a first entry is not a correction, and a note never offers one", async () => {
    const fresh = experiment(30);
    const onSave = vi.fn();
    const ui = await mountNode(() =>
      createElement(OutcomePanel, {
        experiment: fresh,
        checkpoint: "24h",
        strategy: DEMO_PROJECT.strategy,
        loading: false,
        onSave,
        onGenerateVariant: vi.fn(),
        onStop: vi.fn(),
        onClose: vi.fn(),
        mode: "inline",
      })
    );
    expect(ui.buttons("Correct this result")).toEqual([]);
    await ui.click("I observed zero replies");
    await ui.click("Save results");
    expect(onSave.mock.calls[0][1]).toBe(false);
  });

  it("shows that a result was corrected, with the first entry under a closed detail", async () => {
    const corrected = outcome("24h", 2);
    corrected.correction = {
      replacedAt: ago(1),
      previousRecordedAt: ago(5),
      previousCall: "supported",
      count: 1,
    };
    const ui = await mountNode(() =>
      createElement(OutcomePanel, {
        experiment: experiment(30, [corrected]),
        checkpoint: "24h",
        strategy: DEMO_PROJECT.strategy,
        loading: false,
        onSave: vi.fn(),
        onGenerateVariant: vi.fn(),
        onStop: vi.fn(),
        onClose: vi.fn(),
        mode: "inline",
      })
    );
    expect(ui.visibleText()).toContain("Corrected ");
    expect(ui.visibleText()).not.toContain("First entered");
    const detail = ui.container.querySelector("details")!;
    expect(detail.textContent).toContain("when it read “it converted”");
    expect(detail.textContent).toContain("Corrected once");
  });

  it("is reachable from Progress for any recorded check, and goes through the correction path", async () => {
    const earlier = experiment(100, [outcome("24h", 1), outcome("72h", 4)]);
    const newer = { ...experiment(1), id: "e2", postIdx: 1, variant: "Second draft hook" };
    const ui = await mount({ workspace: workspace([earlier, newer]), surface: "plan" });
    await ui.set({ surface: "timeline" });
    const open = ui.buttons("Open this result");
    expect(open).toHaveLength(2);
    await act(async () => open[open.length - 1].click());
    expect(ui.props.onSurface).toHaveBeenCalledWith("today");
    await ui.set({ surface: "today" });
    expect(ui.visibleText()).toContain("what it says");
    // Opened on its read: no form, and nothing is recorded by opening it.
    expect(ui.all('input[type="number"]')).toEqual([]);
    await ui.click("Correct this result");
    const numbers = ui.all('input[type="number"]') as HTMLInputElement[];
    await setInput(
      numbers.find((input) => input.value !== "")!,
      "9"
    );
    await ui.click("Save the correction");
    expect(ui.props.onRecordOutcome).toHaveBeenCalledTimes(1);
    expect(vi.mocked(ui.props.onRecordOutcome).mock.calls[0][0]).toBe("e1");
  });

  it("the example cannot add a second result for a recorded check", async () => {
    // The walkthrough's own record button is the only other writer; with the
    // 24h result in, it has moved on to the next step.
    const ui = await mount({ workspace: workspace([experiment(25, [outcome("24h", 5)])]) });
    expect(ui.buttons("Add the example result")).toEqual([]);
    expect(ui.props.onRecordOutcome).not.toHaveBeenCalled();
  });
});

describe("an agent task whose worker stopped", () => {
  it("is not shown as working on the trial-kit row", async () => {
    const run: Props["growthAgent"]["runs"][number] = {
      id: "r1",
      projectId: "p1",
      status: "running",
      phase: "sources",
      provider: "openai",
      interrupted: true,
      canResume: false,
      modelAttempted: false,
      sourceCount: 1,
      checkedSources: 0,
      updatedAt: ago(1),
      createdAt: ago(2),
      input: {
        mode: "product-led",
        sources: [],
        brief: { audience: "a", task: "t", feedback: "f" },
      } as never,
    };
    const ui = await mount({
      surface: "agent",
      demo: false,
      projectId: "p1",
      growthAgent: { ...baseProps().growthAgent, enabled: true, runs: [run] },
    });
    const row = ui
      .all('section[aria-labelledby="agent-tools"] button')
      .map((node) => node.textContent ?? "")
      .find((text) => text.startsWith("Trial invitation"));
    expect(row).toContain("Last task stopped");
    expect(row).not.toContain("Working");
  });
});

// ---------------------------------------------------------------------------
// The review's fix round (M30.0).
const EXPLAINER =
  "The 24h check is a first signal; the 72h check is the one that decides what to do next.";
const count = (text: string, needle: string) => text.split(needle).length - 1;

describe("every other move on Today can be opened", () => {
  it("a post that is not the card's own has an 'Open the … draft' button, not only Skip", async () => {
    const ui = await mount({
      demo: false,
      workspace: workspace([experiment(30, [outcome("24h", 5)])]),
    });
    await ui.click("Other things you can do");
    const rows = ui.all("h4").filter((heading) => heading.closest(".border-t"));
    const posts = rows.filter((heading) => heading.textContent?.startsWith("Post to"));
    expect(posts.length).toBeGreaterThan(0);
    for (const heading of rows) {
      const labels = [...heading.closest(".border-t")!.querySelectorAll("button")].map(
        (item) => item.textContent
      );
      expect(labels.filter((label) => label !== "Skip").length, heading.textContent!).toBe(
        1
      );
    }
    const open = ui.button("Open the X / Twitter draft");
    await act(async () => open.click());
    await act(async () => new Promise((resolve) => setTimeout(resolve, 40)));
    // It opens the draft on Home; nothing is recorded as posted from the list.
    expect(ui.visibleText()).toContain("Opened by you");
    expect(ui.props.onPublishExperiment).not.toHaveBeenCalled();
    const draft = ui.container.querySelector('[role="group"][aria-label^="Draft for"]');
    expect(document.activeElement).toBe(draft);
  });
});

describe("Today's card is the decision's primary, whatever is open on it", () => {
  it("after the 24h result the heading is the wait, not 'Record results and get the read'", async () => {
    const ui = await mount({ demo: false, workspace: workspace([experiment(25)]) });
    const heading = () => ui.container.querySelector('h3[id="home-task"]')?.textContent;
    expect(heading()).toBe("Add your 24h results");
    await ui.click("Add 24h results");
    expect(heading()).toBe("Add your 24h results");
    // The founder saves; the page hands back the workspace with the result.
    await ui.set({ workspace: workspace([experiment(25, [outcome("24h", 5)])]) });
    expect(heading()).toBe("Waiting for results on X / Twitter");
    expect(ui.visibleText()).not.toContain("Record results and get the read");
  });
});

describe("what the two checks mean is said once per screen", () => {
  const recorded = () => workspace([experiment(25, [outcome("24h", 5)])]);

  // `review` and `timeline` are the ids Results had before M30.1.
  it.each(["today", "results", "review", "timeline"] as const)("%s", async (surface) => {
    const ui = await mount({ demo: false, workspace: recorded(), surface });
    expect(count(ui.container.textContent ?? "", EXPLAINER)).toBe(1);
  });

  it("Today with the recorded result open, and with a check due", async () => {
    const ui = await mount({ demo: false, workspace: recorded(), surface: "results" });
    await act(async () => ui.buttons("Open this result")[0].click());
    await ui.set({ surface: "today" });
    expect(ui.visibleText()).toContain("Correct this result");
    expect(count(ui.container.textContent ?? "", EXPLAINER)).toBe(1);
    const due = await mount({ demo: false, workspace: workspace([experiment(25)]) });
    await due.click("Add 24h results");
    expect(count(due.container.textContent ?? "", EXPLAINER)).toBe(1);
  });

  it("the waiting copy never calls the 24h check the one that decides", async () => {
    const ui = await mount({ demo: false, workspace: workspace([experiment(25)]) });
    const text = ui.container.textContent ?? "";
    expect(text).not.toContain("signal window is the read that decides");
    // Said once, by the surface; the task's own reason does not repeat it.
    expect(count(text, EXPLAINER)).toBe(1);
    expect(text).not.toContain("the 72h check decides.");
  });
});

describe("'completed this week' waits for the deciding check", () => {
  it("is 0 after only the 24h read, and the rule is said once, on Results", async () => {
    const state = workspace([experiment(25, [outcome("24h", 5)])]);
    const ui = await mount({ demo: false, workspace: state, surface: "results" });
    const text = ui.container.textContent ?? "";
    expect(text).toContain("0 posts with a deciding result this week.");
    expect(
      count(text, "A post counts once its deciding check (72h unless your goal says 24h)")
    ).toBe(1);
    // The 24h result is on the record all the same.
    expect(text).toContain("Recorded 24h results for X / Twitter: target reached");
  });

  it("is 1 once the 72h result is in", async () => {
    const state = workspace([experiment(80, [outcome("24h", 5), outcome("72h", 5)])]);
    const ui = await mount({ demo: false, workspace: state, surface: "results" });
    expect(ui.container.textContent).toContain("1 post with a deciding result this week.");
  });
});

describe("'Show the follow-up choices' in a tab that paints no frames", () => {
  it("still opens, scrolls to and focuses the choices", async () => {
    vi.stubGlobal("requestAnimationFrame", () => 0);
    vi.stubGlobal("cancelAnimationFrame", () => undefined);
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    const ui = await mount({ workspace: workspace([experiment(25, [outcome("24h", 5)])]) });
    await ui.click("Show the follow-up choices");
    await ui.set({ surface: "results" });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 40)));
    expect(ui.buttons("Same place, new opening")).toHaveLength(1);
    const focused = document.activeElement as HTMLElement;
    expect(focused.getAttribute("aria-label")).toBe("Follow-up choices");
    expect(scrolled.mock.contexts).toContain(focused);
  });
});

describe("a check that becomes due while the tab stays open", () => {
  it("becomes the next move on the minute, with no request", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    try {
      // Posted 23h 59m 30s ago: the 24h check opens in 30 seconds.
      const state = workspace([
        {
          ...experiment(0),
          publishedAt: new Date(Date.now() - 24 * H + 30_000).toISOString(),
        },
      ]);
      const ui = await mount({ demo: false, workspace: state });
      const heading = () => ui.container.querySelector('h3[id="home-task"]')?.textContent;
      expect(heading()).toBe("Waiting for results on X / Twitter");
      expect(ui.visibleText()).toContain("24h check opens in 1m");
      await act(async () => void vi.advanceTimersByTime(61_000));
      expect(heading()).toBe("Add your 24h results");
      expect(fetched).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("a read-only project: tools and the publish dialog", () => {
  it("Agent tools are off, and tool commands are refused", async () => {
    const ui = await mount({
      demo: false,
      readOnly: true,
      surface: "agent",
      projectId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      ownerId: "owner",
    });
    expect(ui.visibleText()).toContain(
      "Agent tools are off while this project is read-only"
    );
    // No tool row is mounted, so no card can read or start server work.
    expect(ui.all('[aria-labelledby="agent-tools"] button')).toEqual([]);
  });
});
