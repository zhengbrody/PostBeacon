// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Button, TOUCH_TARGET } from "@/components/ui/Button";

let container: HTMLDivElement;
let root: Root;
const submitted = vi.fn((event: Event) => event.preventDefault());

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  submitted.mockClear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      createElement(
        "form",
        { onSubmit: submitted },
        createElement("input", { name: "field" }),
        createElement(Button, { variant: "outline" }, "Secondary"),
        createElement(Button, { type: "submit", touch: true }, "Save")
      )
    )
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});
const button = (label: string) =>
  Array.from(container.querySelectorAll("button")).find((b) => b.textContent === label)!;

describe("ui Button inside a form", () => {
  it("does not submit the form unless it says type=submit", async () => {
    expect(button("Secondary").getAttribute("type")).toBe("button");
    await act(async () => button("Secondary").click());
    expect(submitted).not.toHaveBeenCalled();
    await act(async () => button("Save").click());
    expect(submitted).toHaveBeenCalledTimes(1);
  });

  it("leaves Enter to the one submit button, whatever comes before it", () => {
    // Enter in a text field presses the form's first submit button.
    const submitters = Array.from(container.querySelectorAll("button")).filter(
      (b) => b.type === "submit"
    );
    expect(submitters.map((b) => b.textContent)).toEqual(["Save"]);
  });

  it("adds the phone touch target only when asked", () => {
    expect(button("Save").classList.contains(TOUCH_TARGET)).toBe(true);
    expect(button("Secondary").classList.contains(TOUCH_TARGET)).toBe(false);
  });
});
