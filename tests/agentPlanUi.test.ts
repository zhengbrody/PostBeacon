// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentPlanCard } from "@/components/app/AgentPlanCard";
import { deriveAgentPlan } from "@/lib/agentPlan";
import type { SuccessContract } from "@/lib/types";

let container: HTMLDivElement;
let root: Root;
const plan = deriveAgentPlan({
  url: "https://example.com",
  hasProfile: true,
  facts: [],
  successContract: { primaryGoal: "5 signups" } as SuccessContract,
  strategy: null,
  selectedCount: 0,
  hasResult: false,
  workspace: { experiments: [], taskLog: [] },
  loading: false,
  demo: false,
  now: new Date("2026-11-27T00:00:00Z"),
});
const idle = { active: false, stopped: null, start: vi.fn(), stop: vi.fn() };
const render = (props: Partial<Parameters<typeof AgentPlanCard>[0]>) =>
  act(() =>
    root.render(
      createElement(AgentPlanCard, {
        plan,
        view: "profile",
        loading: false,
        demo: false,
        onRun: vi.fn(),
        onOpen: vi.fn(),
        agentRun: idle,
        ...props,
      })
    )
  );
const button = (label: string) =>
  [...container.querySelectorAll("button")].find((item) => item.textContent === label);

const planToggle = () =>
  container.querySelector("button[aria-controls]") as HTMLButtonElement;
const planPanel = () =>
  document.getElementById(planToggle().getAttribute("aria-controls") ?? "") as HTMLElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("AgentPlanCard", () => {
  it("offers one step or the run, and states what the run decides for you", () => {
    const start = vi.fn();
    const onRun = vi.fn();
    render({ onRun, agentRun: { ...idle, start } });
    expect(container.textContent).toContain("about 3");
    expect(container.textContent).toContain("without asking you first");
    act(() => button("Rank my channels")!.click());
    expect(onRun).toHaveBeenCalledWith("strategy");
    expect(start).not.toHaveBeenCalled();
    act(() => button("Run through to drafts")!.click());
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("is collapsed above a setup step and offers no link to the step it sits on", () => {
    render({});
    expect(planPanel().hidden).toBe(true);
    const steps = plan.steps.filter((step) => step.view && step.status !== "waiting");
    const here = steps.filter((step) => step.view === "profile").length;
    expect(here).toBeGreaterThan(0);
    expect(
      [...container.querySelectorAll("button")].filter((item) =>
        steps.some((step) => step.openLabel === item.textContent)
      )
    ).toHaveLength(steps.length - here);
    // Each link names the place it leads to.
    expect(container.textContent).not.toContain("Open this step");
  });

  it("opens as the Agent surface, keeps its run buttons and links every step that has a view", () => {
    const onOpen = vi.fn();
    render({ expanded: true, onOpen });
    expect(planPanel().hidden).toBe(false);
    expect(button("Rank my channels")).toBeDefined();
    expect(button("Run through to drafts")).toBeDefined();
    const links = [
      ...container.querySelectorAll<HTMLButtonElement>(
        'ol[aria-label="Agent plan"] button'
      ),
    ];
    expect(links).toHaveLength(
      plan.steps.filter((step) => step.view && step.status !== "waiting").length
    );
    act(() => links[0].click());
    expect(onOpen).toHaveBeenCalledTimes(1);
    // The step travels with the view, so the page can land on the step's card.
    const linked = plan.steps.filter((step) => step.view && step.status !== "waiting");
    expect(onOpen).toHaveBeenCalledWith(linked[0].view, linked[0].id);
    expect(planToggle().closest("h2")).not.toBeNull();
  });

  it("is closed below the URL field on Analyze and opens on click", () => {
    render({ view: "input" });
    expect(planPanel().hidden).toBe(true);
    expect(planToggle().textContent).toContain("Next:");
    act(() => planToggle().click());
    expect(planPanel().hidden).toBe(false);
    expect(planToggle().getAttribute("aria-expanded")).toBe("true");
  });

  it("keeps its step button quiet above Diagnose, which has its own primary button", () => {
    render({});
    expect(button("Rank my channels")!.className).not.toContain("bg-accent-600");
    render({ view: "strategy" });
    expect(button("Rank my channels")!.className).toContain("bg-accent-600");
  });

  it("offers no run in the fictional demo", () => {
    render({ demo: true });
    expect(button("Run through to drafts")).toBeUndefined();
  });

  it("replaces the buttons with a stop control while a run is active", () => {
    const stop = vi.fn();
    render({ agentRun: { ...idle, active: true, stop } });
    expect(button("Rank my channels")).toBeUndefined();
    act(() => button("Stop after this step")!.click());
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("says why a run ended", () => {
    render({ agentRun: { ...idle, stopped: "failed" } });
    expect(container.textContent).toContain("a step failed");
  });
});
