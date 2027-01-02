// @vitest-environment jsdom
import { act, createElement, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChannelBlock } from "@/components/app/results/ChannelBlock";
import { DEMO_PROJECT } from "@/lib/demo";
import type { PlatformPost } from "@/lib/types";

/**
 * Campaigns' Regenerate keeps the promise the Agent page makes: a draft the
 * founder edited is not replaced without a yes, and one Undo brings the
 * earlier drafts back.
 */
type Props = ComponentProps<typeof ChannelBlock>;
const base = DEMO_PROJECT.result.content[0];
const mine: PlatformPost = { ...base.posts[0], hook: "My own opening.", body: "My body." };
const fresh: PlatformPost = { ...base.posts[0], hook: "A new opening.", body: "New body." };
const meta = (generatedAt: string) => ({
  provider: "openai" as const,
  model: "m",
  promptVersion: "g",
  generatedAt,
});

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
  vi.unstubAllGlobals();
});

async function mount(patch: Partial<Props> = {}) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const props: Props = {
    content: { ...base, posts: [mine], meta: meta("2026-12-01T10:00:00.000Z") },
    facts: DEMO_PROJECT.facts,
    profile: DEMO_PROJECT.profile,
    posted: {},
    loading: false,
    removable: false,
    onTogglePosted: vi.fn(),
    onRegenerate: vi.fn(),
    onUpdatePost: vi.fn(),
    onUpdateRec: vi.fn(),
    onRemove: vi.fn(),
    onRequestPublish: vi.fn(),
    ...patch,
  };
  const render = async (next: Partial<Props> = {}) => {
    Object.assign(props, next);
    await act(async () => root.render(createElement(ChannelBlock, props)));
  };
  await render();
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  const button = (label: string) =>
    [...container.querySelectorAll("button")].find((node) => node.textContent === label);
  const click = (label: string) => act(async () => button(label)!.click());
  /** The regenerate landing, as the reducer does it. */
  const land = (posts: PlatformPost[]) =>
    render({
      loading: false,
      content: { ...props.content, posts, meta: meta("2026-12-02T10:00:00.000Z") },
    });
  return { container, props, render, button, click, land };
}

describe("Regenerate on Campaigns", () => {
  it("a draft nobody edited is regenerated on the press, as before", async () => {
    const ui = await mount();
    await ui.click("↻ Regenerate");
    expect(ui.props.onRegenerate).toHaveBeenCalledTimes(1);
  });

  it("asks before replacing a draft the founder edited; 'Keep my drafts' spends nothing", async () => {
    const ui = await mount({ handEdited: true });
    await ui.click("↻ Regenerate");
    expect(ui.props.onRegenerate).not.toHaveBeenCalled();
    const ask = ui.container.querySelector('[aria-label="Replace your edited drafts?"]')!;
    expect(ask.textContent).toContain("You edited a draft on this channel by hand.");
    expect(ask.textContent).toContain("1 model request");
    await ui.click("Keep my drafts");
    expect(ui.props.onRegenerate).not.toHaveBeenCalled();
    await ui.click("↻ Regenerate");
    await ui.click("Replace my drafts");
    expect(ui.props.onRegenerate).toHaveBeenCalledTimes(1);
  });

  it("one Undo writes the earlier drafts back", async () => {
    const ui = await mount({ handEdited: true });
    await ui.click("↻ Regenerate");
    await ui.click("Replace my drafts");
    await ui.render({ loading: true });
    expect(ui.button("Undo")).toBeUndefined();
    await ui.land([fresh]);
    expect(ui.container.textContent).toContain("New drafts are in place.");
    await ui.click("Undo");
    expect(ui.props.onUpdatePost).toHaveBeenCalledTimes(1);
    expect(ui.props.onUpdatePost).toHaveBeenCalledWith(base.platformId, 0, mine);
    expect(ui.button("Undo")).toBeUndefined();
  });

  it("Undo is gone once a regenerated draft was changed again", async () => {
    const ui = await mount();
    await ui.click("↻ Regenerate");
    await ui.land([fresh]);
    expect(ui.button("Undo")).toBeDefined();
    await ui.render({
      content: { ...ui.props.content, posts: [{ ...fresh, body: "Edited after." }] },
    });
    expect(ui.button("Undo")).toBeUndefined();
  });

  it("a request that brought nothing offers no Undo", async () => {
    const ui = await mount();
    await ui.click("↻ Regenerate");
    await ui.render({ loading: true });
    await ui.render({ loading: false });
    expect(ui.button("Undo")).toBeUndefined();
  });
});
