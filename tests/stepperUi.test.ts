// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Stepper } from "@/components/app/Stepper";
import { shortCalendarDate } from "@/lib/dates";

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

describe("Stepper", () => {
  it("marks done steps with a tick and a spoken word, not with the primary fill", () => {
    act(() => root.render(createElement(Stepper, { step: "strategy" })));
    const labels = [...container.querySelectorAll("button")].map(
      (item) => item.textContent
    );
    expect(labels).toEqual([
      "✓done: 1Analyze",
      "✓done: 2Diagnose",
      "3Strategy",
      "4Workspace",
    ]);
    expect(container.querySelectorAll(".sr-only")).toHaveLength(2);
    expect(container.querySelector('[aria-current="step"]')?.textContent).toBe("3Strategy");
    for (const item of container.querySelectorAll("button"))
      expect(item.className).not.toContain("bg-accent-600");
  });
});

describe("shortCalendarDate", () => {
  it("reads the same in every time zone and returns unreadable input as typed", () => {
    expect(shortCalendarDate("2027-02-01")).toBe("Feb 1, 2027");
    expect(shortCalendarDate("2026-12-31")).toBe("Dec 31, 2026");
    expect(shortCalendarDate("soon")).toBe("soon");
  });
});
