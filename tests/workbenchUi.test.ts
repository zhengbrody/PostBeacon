// @vitest-environment jsdom
import { act, createElement, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InlinePostWorkbench } from "@/components/app/results/InlinePostWorkbench";
import { PublishedPostCard } from "@/components/app/results/PublishedPostCard";
import { checkWhen, watchFor } from "@/lib/execution";
import { DEMO_PROJECT } from "@/lib/demo";
import { defaultSuccessContract } from "@/lib/successContract";
import type { Experiment, PlatformPost } from "@/lib/types";

/**
 * M30.2: the move card is a place to work. The draft and its actions come
 * first; an edit is saved or cancelled; a replacement can be undone once;
 * copying or opening asks and records nothing.
 */
type Props = ComponentProps<typeof InlinePostWorkbench>;
const base = DEMO_PROJECT.result.content[0];
const A: PlatformPost = {
  ...base.posts[0],
  hook: "I lost a backup in March.",
  hookVariants: ["Backups fail silently."],
  body: "Check a sample job and review its status.",
};
const B: PlatformPost = {
  ...A,
  hook: "How do you notice a dead cron job?",
  hookVariants: [],
  body: "Review one sample job.",
};
const BLOCKED = "Trusted by 90000 users. Try [insert URL].";
const FRESH = { ...A, hook: "Cron jobs fail silently.", body: "Review a job." };

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
  vi.unstubAllGlobals();
});

/** What the page answers a rewrite request with; the test settles it by hand. */
type Rewrite = PlatformPost[] | null | undefined;

async function mount(patch: Partial<Props> = {}) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const props: Props = {
    content: { ...base, platformId: "twitter", platformName: "X / Twitter", posts: [A, B] },
    facts: DEMO_PROJECT.facts,
    profile: { ...DEMO_PROJECT.profile, publisherVoice: "founder" },
    posted: {},
    loading: false,
    onUpdatePost: vi.fn(),
    onProposeRewrite: vi.fn(),
    onPublish: vi.fn(),
    onAskCopilot: vi.fn(),
    onOpenCampaigns: vi.fn(),
    ...patch,
  };
  const render = async (next: Partial<Props> = {}) => {
    Object.assign(props, next);
    await act(async () => root.render(createElement(InlinePostWorkbench, props)));
  };
  await render();
  let settle: (posts: Rewrite) => void = () => undefined;
  vi.mocked(props.onProposeRewrite).mockImplementation(
    () => new Promise<Rewrite>((resolve) => (settle = resolve))
  );
  const answer = async (posts: Rewrite) => {
    await act(async () => settle(posts));
  };
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  const shown = (node: Element) => !node.closest("[hidden]");
  const buttons = (label: string) =>
    [...container.querySelectorAll("button")].filter(
      (node) => node.textContent === label && shown(node)
    );
  const button = (label: string) => {
    const [node] = buttons(label);
    if (!node) throw new Error(`Missing button ${label}`);
    return node;
  };
  const click = (label: string) => act(async () => button(label).click());
  const type = async (index: number, value: string) => {
    const area = container.querySelectorAll("textarea")[index];
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
        area,
        value
      );
      area.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const text = () => {
    const copy = container.cloneNode(true) as HTMLElement;
    copy.querySelectorAll("[hidden]").forEach((node) => node.remove());
    return copy.textContent ?? "";
  };
  /** Applies what the workbench asked the plan to change, as the reducer would. */
  const applyUpdates = async () => {
    const posts = [...props.content.posts];
    for (const [, idx, patch] of vi.mocked(props.onUpdatePost).mock.calls)
      posts[idx] = { ...posts[idx], ...patch };
    vi.mocked(props.onUpdatePost).mockClear();
    await render({ content: { ...props.content, posts } });
  };
  return {
    container,
    props,
    render,
    buttons,
    button,
    click,
    type,
    text,
    applyUpdates,
    answer,
  };
}

describe("card order", () => {
  it("the draft, then its actions, then versions, improve, the progress bar and why", async () => {
    const ui = await mount();
    const order = [
      ui.container.querySelector('[aria-label^="Draft for"]')!,
      ui.button("Review & open X ↗"),
      ui.button("I already posted this"),
      ui.container.querySelector('[aria-label="Versions"]')!,
      ui.button("Improve⌄"),
      ui.container.querySelector('ol[aria-label="Progress of this post"]')!,
      ui.button("Why this move⌄"),
    ];
    for (let index = 1; index < order.length; index += 1)
      expect(
        order[index - 1].compareDocumentPosition(order[index]) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    // Nothing but the version line and the counter sits above the draft text.
    const draft = order[0];
    expect(draft.textContent?.startsWith("Version A — First-person story")).toBe(true);
    expect(ui.container.firstElementChild?.firstElementChild).toBe(draft);
  });

  it("below sm the primary action is the floating one, and not while editing", async () => {
    const ui = await mount();
    const floating = () => ui.container.querySelectorAll('[class*="max-sm:fixed"]');
    expect(floating()).toHaveLength(1);
    expect(floating()[0].textContent).toBe("Review & open X ↗");
    await ui.click("Edit draft");
    expect(floating()).toHaveLength(0);
  });
});

describe("editing in place", () => {
  it("a click on the text opens the editor; Cancel changes nothing", async () => {
    const ui = await mount();
    await act(async () =>
      (ui.container.querySelector('[title="Click to edit"]') as HTMLElement).click()
    );
    expect(ui.container.querySelectorAll("textarea")).toHaveLength(2);
    await ui.type(1, "Something else entirely.");
    await ui.click("Cancel");
    expect(ui.props.onUpdatePost).not.toHaveBeenCalled();
    expect(ui.text()).toContain(A.body);
    expect(ui.text()).toContain("Edit cancelled");
  });

  it("the counter and the truth check follow each keystroke; Save writes once", async () => {
    const ui = await mount();
    await ui.click("Edit draft");
    expect(ui.text()).toContain(`${`${A.hook}\n\n${A.body}`.length}/280 chars`);
    await ui.type(1, BLOCKED);
    expect(ui.text()).toContain(`${`${A.hook}\n\n${BLOCKED}`.length}/280 chars`);
    expect(ui.container.querySelector('[role="alert"]')?.textContent).toContain("Fix");
    expect(ui.text()).not.toContain("Truth check passed");
    expect(ui.props.onUpdatePost).not.toHaveBeenCalled();
    await ui.type(1, "a".repeat(300));
    expect(ui.text()).toContain("too long to post");
    await ui.type(1, "Check one sample job.");
    expect(ui.text()).toContain("Truth check passed");
    await ui.click("Save");
    expect(ui.props.onUpdatePost).toHaveBeenCalledTimes(1);
    expect(ui.props.onUpdatePost).toHaveBeenCalledWith("twitter", 0, {
      hook: A.hook,
      body: "Check one sample job.",
    });
  });

  it("Undo puts the text from before the edit back", async () => {
    const ui = await mount();
    await ui.click("Edit draft");
    await ui.type(1, "Check one sample job.");
    await ui.click("Save");
    await ui.applyUpdates();
    expect(ui.text()).toContain("Edit saved.");
    await ui.click("Undo");
    expect(ui.props.onUpdatePost).toHaveBeenCalledWith("twitter", 0, {
      hook: A.hook,
      body: A.body,
      hookVariants: A.hookVariants,
    });
    expect(ui.buttons("Undo")).toHaveLength(0);
  });

  it("Undo is gone once another project's draft is on screen, and writes nothing there", async () => {
    const ui = await mount();
    await ui.click("Edit draft");
    await ui.type(1, "Review a sample job today.");
    await ui.click("Save");
    await ui.applyUpdates();
    expect(ui.buttons("Undo")).toHaveLength(1);
    // The page now shows a different project's draft in the same place.
    const other = { ...A, hook: "Project B opening.", body: "Project B body." };
    await ui.render({ content: { ...ui.props.content, posts: [other, B] } });
    expect(ui.buttons("Undo")).toHaveLength(0);
    expect(ui.text()).not.toContain("Edit saved.");
    expect(ui.props.onUpdatePost).not.toHaveBeenCalled();
    // It does not come back when the earlier text does.
    await ui.render({
      content: {
        ...ui.props.content,
        posts: [{ ...A, body: "Review a sample job today." }, B],
      },
    });
    expect(ui.buttons("Undo")).toHaveLength(0);
  });

  it("Undo is gone after a later change to the same draft, so that change is not lost", async () => {
    const ui = await mount();
    await ui.click("Edit draft");
    await ui.type(1, "Review a sample job today.");
    await ui.click("Save");
    await ui.applyUpdates();
    expect(ui.buttons("Undo")).toHaveLength(1);
    // A proposal applied from Copilot changes the draft in place.
    await ui.render({
      content: {
        ...ui.props.content,
        posts: [{ ...A, body: "Review a sample job in one minute." }, B],
      },
    });
    expect(ui.buttons("Undo")).toHaveLength(0);
    expect(ui.text()).toContain("Review a sample job in one minute.");
  });

  it("a saved edit that fails the truth check locks every way out and offers the fix", async () => {
    const ui = await mount();
    await ui.click("Edit draft");
    await ui.type(1, BLOCKED);
    await ui.click("Save");
    await ui.applyUpdates();
    expect(ui.button("Copy draft").disabled).toBe(true);
    expect(ui.button("I already posted this").disabled).toBe(true);
    expect(ui.button("Open X / Twitter").disabled).toBe(true);
    expect(ui.buttons("Review & open X ↗")).toHaveLength(0);
    expect(ui.button("Repair issues with Copilot →")).toBeTruthy();
    expect(ui.text()).toContain("1 model request");
    await ui.click("Fix this draft");
    expect(ui.container.querySelectorAll("textarea")).toHaveLength(2);
    expect(ui.props.onPublish).not.toHaveBeenCalled();
  });
});

describe("versions", () => {
  it("are whole drafts named by how they open; the selected one is what is recorded", async () => {
    const onSelectDraft = vi.fn();
    const ui = await mount({ onSelectDraft });
    const names = [
      ...ui.container.querySelectorAll('[aria-label="Versions"] button[aria-pressed]'),
    ].map((node) => node.textContent);
    expect(names).toEqual([
      "Version A — First-person story",
      "Version B — Direct question",
    ]);
    await ui.click("Version B — Direct question");
    expect(ui.text()).toContain(B.body);
    expect(onSelectDraft).toHaveBeenLastCalledWith("twitter", 1);
    await ui.click("I already posted this");
    expect(ui.props.onPublish).toHaveBeenCalledWith("twitter", 1);
  });

  it("Compare shows both in full and one line on what changed", async () => {
    const ui = await mount();
    await ui.click("Compare");
    const text = ui.text();
    expect(text).toContain("Version A (selected)");
    expect(text).toContain(B.hook);
    expect(text).toContain(B.body);
    expect(text).toContain(
      "What changed: Opening changed from a first-person story to a direct question."
    );
    expect(text).not.toMatch(/score|probab|viral|\d+%/i);
    await ui.click("Use Version B");
    expect(ui.button("Version B — Direct question").getAttribute("aria-pressed")).toBe(
      "true"
    );
  });

  it("switching away from an unsaved edit closes it, and one Undo reopens it", async () => {
    const ui = await mount();
    await ui.click("Edit draft");
    await ui.type(1, "Half-typed thought");
    await ui.click("Version B — Direct question");
    expect(ui.container.querySelectorAll("textarea")).toHaveLength(0);
    expect(ui.props.onUpdatePost).not.toHaveBeenCalled();
    await ui.click("Reopen my edit");
    expect(ui.container.querySelectorAll("textarea")[1].value).toBe("Half-typed thought");
    expect(ui.button("Version A — First-person story").getAttribute("aria-pressed")).toBe(
      "true"
    );
  });

  it("a posted version cannot be selected again", async () => {
    const ui = await mount({ posted: { "twitter-0": true } });
    expect(ui.button("Version A — First-person story · posted").disabled).toBe(true);
    expect(ui.text()).toContain(B.body);
  });

  it("a version accepted from Copilot is selected, compared and can be left again", async () => {
    const ui = await mount();
    const C = { ...A, hook: "3 backups failed before anyone noticed", body: "Review it." };
    await ui.render({ content: { ...ui.props.content, posts: [A, B, C] } });
    expect(ui.text()).toContain("A new version was added and selected.");
    expect(ui.text()).toContain("Opening changed from a first-person story to a number.");
    await ui.click("Undo");
    expect(ui.button("Version A — First-person story").getAttribute("aria-pressed")).toBe(
      "true"
    );
    expect(ui.props.onUpdatePost).not.toHaveBeenCalled();
  });
});

describe("improve", () => {
  it("lists the three existing actions with their cost and no new model flow", async () => {
    const ui = await mount();
    await ui.click("Improve⌄");
    const panel = ui.button("Rewrite this draft").closest("ul")!;
    expect([...panel.querySelectorAll("li")].map((item) => item.textContent)).toEqual([
      "Make it sound more natural1 model request",
      "Change the opening1 model request",
      "Rewrite this draft1 model request",
    ]);
    for (const label of ["shorter", "Add a question", "Adapt for", "Explain why"])
      expect(ui.text()).not.toContain(label);
    // The Copilot ones only open Copilot with the request written.
    await ui.click("Make it sound more natural");
    expect(ui.props.onAskCopilot).toHaveBeenCalledWith(
      "Remove AI tells from draft 1 without changing any factual claim.",
      0
    );
    expect(ui.props.onProposeRewrite).not.toHaveBeenCalled();
    expect(ui.props.onUpdatePost).not.toHaveBeenCalled();
  });

  it("two presses of Rewrite spend one request, and the answer replaces nothing", async () => {
    const ui = await mount();
    await ui.click("Improve⌄");
    const rewrite = ui.button("Rewrite this draft");
    await act(async () => {
      rewrite.click();
      rewrite.click();
    });
    expect(ui.button("Rewriting…").disabled).toBe(true);
    await act(async () => ui.button("Rewriting…").click());
    expect(ui.props.onProposeRewrite).toHaveBeenCalledTimes(1);

    await ui.answer([FRESH, B]);
    const proposed = ui.container.querySelector('[aria-label="Proposed rewrite"]')!;
    expect(proposed.textContent).toContain("Nothing is replaced until you choose it.");
    expect(proposed.textContent).toContain(
      "Opening changed from a first-person story to a direct problem statement."
    );
    // Both texts are on screen, and the plan still holds the founder's own.
    expect(proposed.textContent).toContain(A.body);
    expect(proposed.textContent).toContain(FRESH.body);
    expect(ui.props.onUpdatePost).not.toHaveBeenCalled();
    const draft = ui.container.querySelector('[aria-label^="Draft for"]')!;
    expect(draft.textContent).toContain(A.hook);
  });

  it("'Use this version' writes the rewrite, and one Undo brings the draft back", async () => {
    const ui = await mount();
    await ui.click("Improve⌄");
    await ui.click("Rewrite this draft");
    await ui.answer([FRESH, B]);
    await ui.click("Use this version");
    expect(ui.props.onUpdatePost).toHaveBeenCalledTimes(1);
    expect(ui.props.onUpdatePost).toHaveBeenCalledWith("twitter", 0, {
      hook: FRESH.hook,
      body: FRESH.body,
    });
    // The page hands the changed plan back: the proposal is gone, Undo is offered.
    await ui.render({ content: { ...ui.props.content, posts: [{ ...A, ...FRESH }, B] } });
    expect(ui.container.querySelector('[aria-label="Proposed rewrite"]')).toBeNull();
    expect(ui.text()).toContain("You are using the rewrite.");
    await ui.click("Undo");
    expect(ui.props.onUpdatePost).toHaveBeenLastCalledWith("twitter", 0, {
      hook: A.hook,
      body: A.body,
      hookVariants: A.hookVariants,
    });
    expect(ui.props.onProposeRewrite).toHaveBeenCalledTimes(1);
  });

  it("'Keep mine' discards the rewrite and writes nothing", async () => {
    const ui = await mount();
    await ui.click("Improve⌄");
    await ui.click("Rewrite this draft");
    await ui.answer([FRESH, B]);
    await ui.click("Keep mine");
    expect(ui.container.querySelector('[aria-label="Proposed rewrite"]')).toBeNull();
    expect(ui.text()).toContain("Kept yours. The rewrite was discarded.");
    expect(ui.props.onUpdatePost).not.toHaveBeenCalled();
    expect(ui.text()).not.toContain("Undo");
  });

  it("the truth check reads the rewrite before it can be chosen", async () => {
    const ui = await mount();
    await ui.click("Improve⌄");
    await ui.click("Rewrite this draft");
    await ui.answer([{ ...A, hook: "A new way.", body: BLOCKED }, B]);
    const proposed = ui.container.querySelector('[aria-label="Proposed rewrite"]')!;
    expect(proposed.querySelector('[role="alert"]')).not.toBeNull();
    expect(proposed.textContent).toContain("The rewrite does not pass the truth check.");
    // The founder's own draft is still the one that can be copied.
    expect(ui.button("Copy draft").disabled).toBe(false);
    expect(ui.props.onUpdatePost).not.toHaveBeenCalled();
  });

  it("a rewrite for a draft that changed meanwhile is dropped", async () => {
    const ui = await mount();
    await ui.click("Improve⌄");
    await ui.click("Rewrite this draft");
    await ui.render({
      content: { ...ui.props.content, posts: [{ ...A, body: "Edited elsewhere." }, B] },
    });
    await ui.answer([FRESH, B]);
    expect(ui.container.querySelector('[aria-label="Proposed rewrite"]')).toBeNull();
    expect(ui.props.onUpdatePost).not.toHaveBeenCalled();
  });

  it("a rewrite that brings nothing keeps the draft and offers Retry", async () => {
    const ui = await mount();
    await ui.click("Improve⌄");
    await ui.click("Rewrite this draft");
    await ui.answer([]);
    expect(ui.text()).toContain("No new draft arrived. Your draft is unchanged.");
    expect(ui.text()).toContain(A.body);
    expect(ui.props.onUpdatePost).not.toHaveBeenCalled();
    await ui.click("Retry");
    expect(ui.props.onProposeRewrite).toHaveBeenCalledTimes(2);
    // The same text back is not a new draft either.
    await ui.answer([A, B]);
    expect(ui.text()).toContain("No new draft arrived. Your draft is unchanged.");
  });

  it("a rewrite the page refuses (the example) leaves the button ready", async () => {
    const ui = await mount();
    await ui.click("Improve⌄");
    await ui.click("Rewrite this draft");
    await ui.answer(null);
    expect(ui.button("Rewrite this draft").disabled).toBe(false);
    expect(ui.text()).not.toContain("No new draft arrived");
    expect(ui.container.querySelector('[aria-label="Proposed rewrite"]')).toBeNull();
  });

  it("an opening already written is swapped without a request, and undone", async () => {
    const ui = await mount();
    await ui.click("Improve⌄");
    expect(ui.text()).toContain("Backups fail silently.");
    await ui.click("Use this opening");
    expect(ui.props.onUpdatePost).toHaveBeenCalledWith("twitter", 0, {
      hook: "Backups fail silently.",
      hookVariants: [A.hook],
    });
    expect(ui.props.onAskCopilot).not.toHaveBeenCalled();
    await ui.applyUpdates();
    expect(ui.text()).toContain("Opening changed.");
    await ui.click("Undo");
    expect(ui.props.onUpdatePost).toHaveBeenCalledWith(
      "twitter",
      0,
      expect.objectContaining({ hook: A.hook, hookVariants: A.hookVariants })
    );
  });
});

describe("copying is not publishing", () => {
  it("asks after a copy, offers the platform, and records only on the founder's yes", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const ui = await mount({
      content: { ...base, platformId: "reddit", platformName: "Reddit", posts: [A] },
    });
    try {
      // Off X the primary is Copy, with the platform beside it.
      expect(ui.button("Copy draft").className).toContain("bg-accent-600");
      expect(ui.button("Open Reddit ↗")).toBeTruthy();
      await ui.click("Copy draft");
      expect(writeText).toHaveBeenCalledWith(`${A.hook}\n\n${A.body}`);
      expect(ui.text()).toContain("Did you publish it?");
      expect(ui.text()).toContain("Draft copied. Nothing is recorded as published.");
      await ui.click("Open Reddit ↗");
      expect(open).toHaveBeenCalledWith(
        "https://www.reddit.com/submit",
        "_blank",
        "noopener,noreferrer"
      );
      expect(ui.text()).toContain("Reddit opened. Nothing is recorded as published.");
      expect(ui.props.onPublish).not.toHaveBeenCalled();
      expect(ui.props.onUpdatePost).not.toHaveBeenCalled();
      await ui.click("Not yet");
      expect(ui.text()).not.toContain("Did you publish it?");
      expect(ui.props.onPublish).not.toHaveBeenCalled();
      await ui.click("Copy draft");
      await ui.click("Yes, record this post");
      expect(ui.props.onPublish).toHaveBeenCalledTimes(1);
      expect(ui.props.onPublish).toHaveBeenCalledWith("reddit", 0);
    } finally {
      open.mockRestore();
    }
  });

  it("after the platform was opened, Copy is still there to paste from", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const opened = vi.spyOn(window, "open").mockReturnValue(null);
    const ui = await mount();
    await ui.click("Review & open X ↗");
    expect(opened).toHaveBeenCalledTimes(1);
    expect(ui.text()).toContain("Did you publish it?");
    await ui.click("Copy draft");
    expect(writeText).toHaveBeenCalledWith(`${A.hook}\n\n${A.body}`);
    expect(ui.props.onPublish).not.toHaveBeenCalled();
    opened.mockRestore();
  });

  it("a changed draft is a new handoff: the question goes away", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const ui = await mount();
    await ui.click("Copy draft");
    expect(ui.text()).toContain("Did you publish it?");
    await ui.render({
      content: { ...ui.props.content, posts: [{ ...A, body: "Review it once." }, B] },
    });
    expect(ui.text()).not.toContain("Did you publish it?");
  });

  it("a failed copy says so and asks nothing", async () => {
    vi.stubGlobal("navigator", { clipboard: undefined });
    const ui = await mount();
    await ui.click("Copy draft");
    expect(ui.text()).toContain("Copy failed");
    expect(ui.text()).not.toContain("Did you publish it?");
  });
});

describe("after the founder recorded the post", () => {
  const now = new Date(2027, 0, 4, 10, 0);
  const experiment = (patch: Partial<Experiment> = {}): Experiment => ({
    id: "e1",
    platformId: "twitter",
    platformName: "X / Twitter",
    community: "",
    angle: "one-line setup",
    variant: A.hook,
    hypothesis: "",
    publishedAt: new Date(2027, 0, 4, 9, 30).toISOString(),
    status: "live",
    postIdx: 0,
    outcomes: [],
    successContract: defaultSuccessContract("Signups / installs"),
    snapshot: {
      audience: "solo developers who run cron jobs",
      publisherVoice: "brand",
      facts: [],
      draft: A,
      variable: "exploratory",
      heldConstant: "",
    },
    ...patch,
  });
  const show = async (value: Experiment, at = now) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const onOpen = vi.fn();
    await act(async () =>
      root.render(
        createElement(PublishedPostCard, {
          experiment: value,
          now: at,
          early: { label: "Add a note before the 24h check", onOpen },
        })
      )
    );
    cleanup = async () => {
      await act(async () => root.unmount());
      container.remove();
    };
    return { container, onOpen };
  };

  it("says where, when the first check comes and what to watch for; no second publish", async () => {
    const ui = await show(experiment());
    const text = ui.container.textContent ?? "";
    expect(text).toContain("Published on X / Twitter");
    expect(text).toContain("The 24h check opens tomorrow at");
    // PostBeacon measures nothing: the card does not say it will check anything.
    expect(text).toContain("You enter what you see; nothing is measured for you.");
    expect(text).not.toMatch(/we.ll check/i);
    expect(text).toContain("What to watch for");
    expect(text).toContain("Replies from solo developers who run cron jobs");
    expect(text).toContain("Signups / installs: the number your goal is read by");
    expect(text).toContain("Questions about how it works");
    expect(text).not.toMatch(/publish(ed)? it|Copy draft|post it again/i);
    expect(ui.container.querySelector("a")).toBeNull();
    const buttons = [...ui.container.querySelectorAll("button")];
    expect(buttons.map((node) => node.textContent)).toEqual([
      "Add a note before the 24h check",
    ]);
    await act(async () => buttons[0].click());
    expect(ui.onOpen).toHaveBeenCalledTimes(1);
  });

  it("links the post only through the safe tracked-URL rule", async () => {
    const safe = await show(experiment({ trackedUrl: "https://x.com/me/status/1" }));
    const link = safe.container.querySelector("a")!;
    expect(link.textContent).toBe("View post ↗");
    expect(link.getAttribute("href")).toBe("https://x.com/me/status/1");
    expect(link.getAttribute("rel")).toBe("noreferrer");
    await cleanup?.();
    const unsafe = await show(experiment({ trackedUrl: "javascript:alert(1)" }));
    expect(unsafe.container.querySelector("a")).toBeNull();
  });

  it("a due check is named as ready, with no early-result button", async () => {
    const ui = await show(experiment(), new Date(2027, 0, 5, 10, 0));
    expect(ui.container.textContent).toContain("Your 24h check is open.");
    expect(ui.container.querySelectorAll("button")).toHaveLength(0);
  });

  it("the watch list and the check time are fixed rules", () => {
    expect(
      watchFor(experiment({ snapshot: undefined, successContract: undefined }))
    ).toEqual([
      "Replies from the people you wrote it for",
      "Anything you can count: replies, clicks, signups",
      "Questions about how it works",
    ]);
    const at = (day: number, hour: number) => new Date(2027, 0, day, hour, 5).toISOString();
    expect(checkWhen(at(4, 14), now)).toMatch(/^today at /);
    expect(checkWhen(at(5, 9), now)).toMatch(/^tomorrow at /);
    expect(checkWhen(at(7, 9), now)).toMatch(/^on .+ at /);
  });
});
