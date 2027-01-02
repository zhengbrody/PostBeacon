// @vitest-environment jsdom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ToolDisclosure } from "@/components/app/results/ToolDisclosure";
import type { ToolStatus } from "@/lib/toolStatus";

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

// createElement takes children as arguments; the row requires them as a prop.
const Row = ToolDisclosure as (
  props: Omit<Parameters<typeof ToolDisclosure>[0], "children"> & { children?: ReactNode }
) => ReactNode;

const render = (status: ToolStatus, openSignal = 0, autoOpen?: boolean) =>
  act(() =>
    root.render(
      createElement(
        Row,
        { title: "People to contact", status, openSignal, autoOpen },
        createElement("input", { "aria-label": "inside" })
      )
    )
  );
const button = () => host.querySelector("button") as HTMLButtonElement;
const panel = () => document.getElementById(button().getAttribute("aria-controls") ?? "");

describe("ToolDisclosure", () => {
  it("starts closed, says its status in words, and keeps its content mounted", () => {
    render({ text: "No one added", attention: false });
    expect(button().getAttribute("aria-expanded")).toBe("false");
    expect(button().textContent).toContain("People to contact");
    expect(button().textContent).toContain("No one added");
    expect(panel()?.hidden).toBe(true);
    expect(host.querySelector('[aria-label="inside"]')).not.toBeNull();
  });

  it("opens on click and keeps what was typed when closed again", () => {
    render({ text: "No one added", attention: false });
    act(() => button().click());
    expect(button().getAttribute("aria-expanded")).toBe("true");
    expect(panel()?.hidden).toBe(false);
    const input = host.querySelector("input") as HTMLInputElement;
    input.value = "kept";
    act(() => button().click());
    expect(panel()?.hidden).toBe(true);
    expect((host.querySelector("input") as HTMLInputElement).value).toBe("kept");
  });

  it("opens by itself when something starts waiting, and when asked from outside", () => {
    render({ text: "No one added", attention: false });
    render({ text: "1 not sent yet", attention: true });
    expect(button().getAttribute("aria-expanded")).toBe("true");
    act(() => button().click());
    expect(button().getAttribute("aria-expanded")).toBe("false");
    render({ text: "1 not sent yet", attention: true }, 1);
    expect(button().getAttribute("aria-expanded")).toBe("true");
  });

  it("a row that already has something waiting starts open", () => {
    render({ text: "Proposal waiting for your review", attention: true });
    expect(panel()?.hidden).toBe(false);
  });

  it("with autoOpen off stays closed while something waits, and says so in its status", () => {
    render({ text: "Proposal waiting for your review", attention: true }, 0, false);
    expect(panel()?.hidden).toBe(true);
    expect(button().textContent).toContain("Proposal waiting for your review");
    render({ text: "In progress", attention: true }, 0, false);
    expect(panel()?.hidden).toBe(true);
    act(() => button().click());
    expect(panel()?.hidden).toBe(false);
  });
});
