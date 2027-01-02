// @vitest-environment jsdom
import { act, createElement, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InlinePostWorkbench } from "@/components/app/results/InlinePostWorkbench";
import { DEMO_PROJECT } from "@/lib/demo";

afterEach(() => vi.unstubAllGlobals());

async function mount(body: string) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const base = DEMO_PROJECT.result.content[0];
  const props: ComponentProps<typeof InlinePostWorkbench> = {
    content: { ...base, posts: [{ ...base.posts[0], hook: "Meet Cronwise", body }] },
    facts: DEMO_PROJECT.facts,
    profile: { ...DEMO_PROJECT.profile, publisherVoice: "brand" },
    posted: {},
    loading: false,
    onUpdatePost: vi.fn(),
    onProposeRewrite: vi.fn(),
    onPublish: vi.fn(),
    onAskCopilot: vi.fn(),
    onOpenCampaigns: vi.fn(),
  };
  const render = async (nextBody: string) => {
    props.content = {
      ...props.content,
      posts: [{ ...props.content.posts[0], body: nextBody }],
    };
    await act(async () => root.render(createElement(InlinePostWorkbench, props)));
  };
  await render(body);
  return {
    hint: () => container.querySelector('[role="note"]')?.textContent ?? "",
    copy: () => {
      const found = [...container.querySelectorAll("button")].find(
        (node) => node.textContent === "Copy draft"
      );
      if (!found) throw new Error("No Copy draft button");
      return found;
    },
    render,
    close: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

describe("workbench voice hint", () => {
  it("lists the exact phrases, never blocks Copy and follows the founder's edits", async () => {
    const view = await mount(
      "Check a sample job Seamlessly. It leverages cron and syncs seamlessly."
    );
    try {
      expect(view.hint()).toContain("Sounds like marketing copy");
      expect(view.hint()).toContain("“Seamlessly”, “leverages”");
      expect(view.hint().match(/seamlessly/gi)).toHaveLength(1);
      expect(view.hint()).toContain("does not block copying or publishing");
      expect(view.copy().disabled).toBe(false);

      await view.render("Check a sample job. It unlocks nothing new.");
      expect(view.hint()).toContain("“unlocks”");
      expect(view.hint()).not.toContain("leverages");

      await view.render("Check a sample job and review its status.");
      expect(view.hint()).toBe("");
      expect(view.copy().disabled).toBe(false);
    } finally {
      await view.close();
    }
  });
});
