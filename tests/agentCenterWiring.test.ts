// @vitest-environment jsdom
import { idleOutreach, idleRound, idleWeeklyTask } from "./helpers/weeklyTask";
import { act, createElement, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResultsView } from "@/components/app/ResultsView";
import { initialFlowState } from "@/hooks/launchFlowReducer";
import { DEMO_PROJECT } from "@/lib/demo";
import { defaultSuccessContract } from "@/lib/successContract";
import type { WeeklyTask } from "@/lib/types";

/**
 * M30.3: the Agent centre inside the real workspace. The surface shows the
 * centre with the nine-step plan demoted, and the box's route lands on the
 * real card with the founder's sentence in it.
 */
type Props = ComponentProps<typeof ResultsView>;

const baseProps = (): Props =>
  ({
    surface: "agent",
    onSurface: vi.fn(),
    agentSurface: createElement("p", { "data-plan": "" }, "The nine steps"),
    result: DEMO_PROJECT.result,
    strategy: DEMO_PROJECT.strategy,
    profile: DEMO_PROJECT.profile,
    facts: DEMO_PROJECT.facts,
    analysisReceipt: DEMO_PROJECT.analysisReceipt,
    workspace: {
      experiments: [],
      taskLog: [],
      successContract: defaultSuccessContract("Signups / installs"),
    },
    memory: initialFlowState.memory,
    posted: {},
    launchDate: "",
    loading: false,
    demo: true,
    onAskCopilot: vi.fn(),
    emailRemindersAvailable: false,
    onActTask: vi.fn(),
    onCancelPlanned: vi.fn(),
    onClearOpportunityResearch: vi.fn(),
    productUrl: DEMO_PROJECT.url,
    provider: "openai",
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
  }) as unknown as Props;

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
  vi.unstubAllGlobals();
});

async function mount(patch: Partial<Props> = {}) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Element.prototype.scrollIntoView = vi.fn();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const props = { ...baseProps(), ...patch };
  const render = async (next: Partial<Props> = {}) => {
    Object.assign(props, next);
    await act(async () => root.render(createElement(ResultsView, props)));
  };
  await render();
  unmount = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  const click = async (label: string) => {
    const node = [...container.querySelectorAll("button")].find(
      (item) => item.textContent === label
    );
    if (!node) throw new Error(`Missing button ${label}`);
    await act(async () => node.click());
  };
  /** The centre itself: the example's walkthrough strip above it is not part of it. */
  const centre = () =>
    container.querySelector<HTMLElement>('[aria-label="Agent command centre"]')!;
  return { container, centre, props, render, click };
}

describe("the Agent surface in the workspace", () => {
  it("shows the centre first and keeps the nine-step plan under How the agent works", async () => {
    const ui = await mount();
    const headings = [...ui.centre().querySelectorAll("h2")]
      .filter((item) => !item.closest("[hidden]"))
      .map((item) => item.textContent);
    expect(headings).toEqual([
      "What should we work on?",
      "Current objective",
      "Needs your approval (1)",
      "In progress",
      "Recent activity",
    ]);
    const plan = ui.container.querySelector("[data-plan]")!;
    expect(plan.closest("[hidden]")).not.toBeNull();
    expect(ui.container.textContent).toContain("Everything on this page is example data");
    expect(ui.container.textContent).toContain(
      "Nothing is running. The agent works only when you start something."
    );
    // The example's own records, each labelled fictional; no request is claimed.
    expect(ui.container.textContent).toContain("Read your product");
    expect(ui.container.textContent).toContain("No model request");
    expect(ui.container.textContent).not.toMatch(/\d model request/);
    // The switches show what their own cards reported.
    expect(ui.container.textContent).toContain(
      "Scheduled posting (Buffer): Fictional example"
    );
  });

  it("opens the first item's draft on the first surface with its one filled button", async () => {
    const ui = await mount();
    const filled = [...ui.centre().querySelectorAll("button")].filter(
      (item) => item.className.includes("bg-accent-600") && !item.closest("[hidden]")
    );
    expect(filled.map((item) => item.textContent)).toEqual(["Review draft"]);
    await ui.click("Review draft");
    expect(ui.props.onSurface).toHaveBeenCalledWith("today");
  });

  it("lands the founder's sentence in the invitation form, without a model request", async () => {
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    const ui = await mount();
    const input = ui.container.querySelector<HTMLInputElement>('input[type="text"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        input,
        "I just shipped CSV export"
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await ui.click("Show where this goes");
    expect(ui.container.textContent).toContain(
      "This will open Announce an update with your text as “What changed”. Nothing is posted: you post and send it yourself. Nothing is sent to a model."
    );
    expect(ui.props.onSurface).not.toHaveBeenCalled();
    await ui.click("Open Announce an update");
    expect(ui.props.onSurface).toHaveBeenCalledWith("today");
    await ui.render({ surface: "today" });
    const row = ui.container.querySelector('[aria-label="Announce an update"]')!;
    expect(row.querySelector("button")?.getAttribute("aria-expanded")).toBe("true");
    expect(row.querySelector<HTMLTextAreaElement>("#round-new-change")?.value).toBe(
      "I just shipped CSV export"
    );
    expect(fetched).not.toHaveBeenCalled();
  });

  it("'I just added CSV export, post this for me' shows the update flow under the box and posts nothing", async () => {
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    const ui = await mount();
    const sentence = "I just added CSV export, post this for me";
    const input = ui.container.querySelector<HTMLInputElement>('input[type="text"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        input,
        sentence
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await ui.click("Show where this goes");
    // The decision is the element right after the form that holds the box.
    const status = input.closest("form")!.nextElementSibling!;
    expect(status.getAttribute("role")).toBe("status");
    expect(status.textContent).toContain(
      "This will open Announce an update with your text as “What changed”."
    );
    expect(status.textContent).toContain(
      "Nothing is posted: you post and send it yourself."
    );
    expect(status.textContent).toContain("Nothing is sent to a model.");
    expect(ui.props.onSurface).not.toHaveBeenCalled();
    await ui.click("Open Announce an update");
    await ui.render({ surface: "today" });
    expect(
      ui.container.querySelector<HTMLTextAreaElement>("#round-new-change")?.value
    ).toBe(sentence);
    expect(fetched).not.toHaveBeenCalled();
    expect(ui.props.onPublishExperiment).not.toHaveBeenCalled();
  });

  it("lands 'people visit but don't sign up' in the product task as the pain", async () => {
    const ui = await mount();
    await ui.click("People visit but don't sign up");
    await ui.click("Open the product task");
    await ui.render({ surface: "today" });
    const row = ui.container.querySelector('[aria-label="Product task"]')!;
    expect(row.querySelector("button")?.getAttribute("aria-expanded")).toBe("true");
    // The chip alone carries no sentence: the field stays the founder's to fill.
    expect(row.querySelector("textarea")?.value).toBe("");
  });

  it("a sentence that became a task is not brought back when that task is abandoned", async () => {
    const ui = await mount();
    const input = ui.container.querySelector<HTMLInputElement>('input[type="text"]')!;
    const sentence = "People visit the page but don't sign up";
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        input,
        sentence
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await ui.click("Show where this goes");
    await ui.click("Open the product task");
    await ui.render({ surface: "today" });
    const pain = () =>
      ui.container.querySelector<HTMLTextAreaElement>(
        '[aria-label="Product task"] textarea'
      )?.value;
    expect(pain()).toBe(sentence);

    // The founder started a task from it, then abandoned the task: the card is
    // mounted again with no task, and it starts empty.
    const task: WeeklyTask = {
      id: "t1",
      revision: 1,
      status: "planning",
      intake: { pain: sentence, successSignal: "3 signups", hoursAvailable: 4 },
      progress: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await ui.render({ weeklyTask: idleWeeklyTask({ task }) });
    await ui.render({ weeklyTask: idleWeeklyTask() });
    expect(pain()).toBe("");
  });
});
