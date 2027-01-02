// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DiagnoseActions } from "@/components/app/DiagnoseStep";
import { LaunchSetup } from "@/components/app/LaunchSetup";
import { strategyBlocker } from "@/lib/setupSummary";
import type { SuccessContract } from "@/lib/types";

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const button = (label: string) =>
  [...container.querySelectorAll("button")].find((item) =>
    (item.textContent ?? "").includes(label)
  ) as HTMLButtonElement;
const isPrimary = (item: Element) => item.className.includes("bg-accent-600 text-white");
const primaries = () => [...container.querySelectorAll("button")].filter(isPrimary);

const contract: SuccessContract = {
  primaryGoal: "Paying customers",
  primarySignal: "revenue",
  minimumResult: 1,
  evaluationWindow: "72h",
};
const setup = (props: Partial<Parameters<typeof LaunchSetup>[0]> = {}) => {
  const handlers = {
    setLaunchDate: vi.fn(),
    setWeeklyMinutes: vi.fn(),
    setSuccessContract: vi.fn(),
    setPublisherVoice: vi.fn(),
  };
  act(() =>
    root.render(
      createElement(LaunchSetup, {
        launchDate: "",
        successContract: contract,
        ...handlers,
        ...props,
      })
    )
  );
  return handlers;
};
const morePanel = () =>
  document.getElementById(
    button("More settings").getAttribute("aria-controls") ?? ""
  ) as HTMLElement;

describe("Diagnose: the one action", () => {
  const actions = (conversionGoal: string | undefined, loading = false) => {
    const onBuildStrategy = vi.fn();
    const onStartOver = vi.fn();
    act(() =>
      root.render(
        createElement(DiagnoseActions, {
          blocker: strategyBlocker({ conversionGoal }),
          goal: conversionGoal,
          loading,
          onStartOver,
          onBuildStrategy,
        })
      )
    );
    return { onBuildStrategy, onStartOver };
  };

  it("says beside the button why it cannot proceed when the goal is missing", () => {
    const { onBuildStrategy } = actions(undefined);
    expect(button("Build focused strategy").disabled).toBe(true);
    expect(container.querySelector('[role="status"]')?.textContent).toMatch(
      /Choose a primary goal/
    );
    act(() => button("Build focused strategy").click());
    expect(onBuildStrategy).not.toHaveBeenCalled();
  });

  it("builds with a goal, keeps Start over quiet and is the only primary", () => {
    const { onBuildStrategy, onStartOver } = actions("Paying customers");
    expect(container.textContent).toContain("optimize for Paying customers");
    expect(container.querySelector('[role="status"]')).toBeNull();
    expect(primaries().map((item) => item.textContent)).toEqual([
      "Build focused strategy →",
    ]);
    act(() => button("Build focused strategy").click());
    expect(onBuildStrategy).toHaveBeenCalledTimes(1);
    act(() => button("Start over").click());
    expect(onStartOver).toHaveBeenCalledTimes(1);
  });

  it("waits while a request is running", () => {
    actions("Paying customers", true);
    expect(button("Build focused strategy").disabled).toBe(true);
  });
});

describe("Diagnose: the goal", () => {
  it("shows the required fields and keeps the optional ones in a closed row", () => {
    setup();
    expect(container.textContent).toContain("Revenue ($) ≥ $1 by 72h");
    for (const label of ["Primary signal", "Minimum result", "Decide after"]) {
      const field = [...container.querySelectorAll("label, div")].find(
        (item) => item.firstChild?.textContent === label
      );
      expect(field && !morePanel().contains(field)).toBe(true);
    }
    expect(morePanel().hidden).toBe(true);
    for (const text of ["Comparable baseline", "Launch date", "Weekly time", "voice"])
      expect(morePanel().textContent).toContain(text);
    expect(button("More settings").textContent).toContain(
      "No baseline · Relative days · No weekly budget · Brand voice"
    );
  });

  it("marks a selected choice without the primary fill", () => {
    setup({ weeklyMinutes: 300, publisherVoice: "founder" });
    const selected = [...container.querySelectorAll('button[aria-pressed="true"]')];
    expect(selected.map((item) => item.textContent)).toEqual(
      expect.arrayContaining(["✓Paying customers", "✓72h", "✓5 h/week"])
    );
    expect(selected).toHaveLength(4);
    expect(primaries()).toHaveLength(0);
  });

  it("changes the goal, the window and the optional settings through the same setters", () => {
    const handlers = setup({ weeklyMinutes: 300 });
    act(() => button("Waitlist signups").click());
    expect(handlers.setSuccessContract).toHaveBeenLastCalledWith(
      expect.objectContaining({ primaryGoal: "Waitlist signups" })
    );
    act(() => button("24h").click());
    expect(handlers.setSuccessContract).toHaveBeenLastCalledWith({
      ...contract,
      evaluationWindow: "24h",
    });
    act(() => button("More settings").click());
    expect(morePanel().hidden).toBe(false);
    act(() => button("10 h/week").click());
    expect(handlers.setWeeklyMinutes).toHaveBeenLastCalledWith(600);
    act(() => button("✓5 h/week").click());
    expect(handlers.setWeeklyMinutes).toHaveBeenLastCalledWith(undefined);
    act(() => button("Founder voice").click());
    expect(handlers.setPublisherVoice).toHaveBeenLastCalledWith("founder");
  });

  it("without a goal offers the choices and the recommendation, and no rule fields", () => {
    const handlers = setup({ successContract: undefined, stage: "pre-launch" });
    expect(container.querySelector("select")).toBeNull();
    expect(morePanel().textContent).not.toContain("Comparable baseline");
    act(() => button("Use recommended: Waitlist signups").click());
    expect(handlers.setSuccessContract).toHaveBeenCalledWith(
      expect.objectContaining({ primaryGoal: "Waitlist signups" })
    );
  });
});
