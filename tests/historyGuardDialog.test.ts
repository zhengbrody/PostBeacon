// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HistoryGuardDialog } from "@/components/app/HistoryGuardDialog";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function mount(onKeep = vi.fn(), onProceed = vi.fn()) {
  act(() =>
    root.render(
      createElement(HistoryGuardDialog, {
        action: "strategy",
        risk: { experiments: 2, results: 3 },
        onKeep,
        onProceed,
      })
    )
  );
  const button = (label: string) =>
    Array.from(host.querySelectorAll("button")).find((b) => b.textContent === label);
  return { onKeep, onProceed, button };
}
const press = (key: string) =>
  act(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })
    );
  });

describe("HistoryGuardDialog", () => {
  it("states what is at stake and starts on the safe choice", () => {
    const { button } = mount();
    const dialog = host.querySelector('[role="alertdialog"]');
    expect(dialog?.getAttribute("aria-modal")).toBe("true");
    expect(dialog?.textContent).toContain("2 published experiments and 3 recorded results");
    expect(document.activeElement).toBe(button("Keep my history"));
  });

  it("Esc keeps the history; Tab stays inside the two controls", () => {
    const { onKeep, onProceed, button } = mount();
    press("Tab");
    expect(document.activeElement).toBe(button("Archive and rebuild"));
    press("Tab");
    expect(document.activeElement).toBe(button("Keep my history"));
    press("Escape");
    expect(onKeep).toHaveBeenCalledTimes(1);
    expect(onProceed).not.toHaveBeenCalled();
  });

  it("only the explicit second button proceeds", () => {
    const { onKeep, onProceed, button } = mount();
    act(() => button("Archive and rebuild")?.click());
    expect(onProceed).toHaveBeenCalledTimes(1);
    expect(onKeep).not.toHaveBeenCalled();
  });
});
