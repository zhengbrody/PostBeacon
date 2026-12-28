// @vitest-environment jsdom
import { act, createElement, useReducer } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RoundCard } from "@/components/app/results/RoundCard";
import { flowReducer, initialFlowState, type FlowState } from "@/hooks/launchFlowReducer";
import { useRound } from "@/hooks/useRound";
import { api } from "@/lib/api";
import { DEMO_PROJECT } from "@/lib/demo";
import { activeRound } from "@/lib/round";
import { roundStatus } from "@/lib/toolStatus";

vi.mock("@/lib/api", () => ({ api: { round: vi.fn() } }));
const roundApi = vi.mocked(api.round);

let container: HTMLDivElement;
let root: Root;
let latest: FlowState;
const clipboard = { writeText: vi.fn(async (_text: string) => undefined) };
/** What `window.open` hands back when the browser allows the tab. */
const newTab = () => ({
  opener: window as Window | null,
  document: document.implementation.createHTMLDocument("tab"),
  location: { href: "" },
});
let tab: ReturnType<typeof newTab>;
const opened = vi.fn((): unknown => tab);
/** Where the opened tab was sent, and how. */
const followed = () => {
  const link = tab.document.querySelector("a");
  return link ? { href: link.href, rel: link.rel } : null;
};

function Harness({ base, owner }: { base: FlowState; owner: string | null }) {
  const [state, dispatch] = useReducer(flowReducer, base);
  latest = state;
  return createElement(RoundCard, { controller: useRound(state, dispatch, owner, true) });
}
const project = (demo: boolean) =>
  flowReducer(initialFlowState, {
    type: "PROJECT_LOADED",
    project: { ...DEMO_PROJECT, id: "project-a" },
    demo,
  });
async function mount(base: FlowState, owner: string | null = null) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(Harness, { base, owner })));
}
const text = () => container.textContent ?? "";
const button = (label: string) => {
  const all = Array.from(container.querySelectorAll("button"));
  const found =
    all.find((b) => b.textContent?.trim() === label) ??
    all.find((b) => b.textContent?.includes(label));
  if (!found) throw new Error(`No button "${label}" in: ${text().slice(0, 600)}`);
  return found;
};
const click = (label: string) => act(async () => button(label).click());
const labelled = (label: string) => {
  const el = Array.from(container.querySelectorAll("label")).find((l) =>
    l.textContent?.includes(label)
  );
  if (!el) throw new Error(`No field "${label}"`);
  return el;
};
async function type(label: string, value: string) {
  const field = document.getElementById(labelled(label).htmlFor) as
    HTMLInputElement | HTMLTextAreaElement;
  const proto =
    field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const tick = (label: string) =>
  act(async () => labelled(label).querySelector("input")!.click());
const round = () => activeRound(latest.workspace.rounds);

async function answer(availability = "Public") {
  await type("What changed", "The dashboard now shows which cron job failed last night.");
  await tick(availability);
  await type("Who should try it", "People who run nightly cron jobs");
  await type("The one thing to try", "Open the dashboard and check last night's runs");
  await type("The one question", "Was the failed run easy to find?");
  await click("Start invitation");
}
const POST =
  "The dashboard now shows which cron job failed last night. Was it easy to find?";
const DM = "The dashboard now shows which job failed. Was the failed run easy to find?";

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  tab = newTab();
  Object.defineProperty(navigator, "clipboard", { value: clipboard, configurable: true });
  vi.stubGlobal("open", opened);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const HOUR = 3_600_000;
/** Lets the card's clock pass without a click, as it does on a page left open. */
const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));

describe("round card", () => {
  it("takes a signed-out founder from five answers to a recorded post with no model call", async () => {
    await mount(project(false));
    expect(text()).toContain("PostBeacon posts nothing, sends nothing and looks nobody up");
    expect(roundStatus(latest.workspace.rounds, new Date()).text).toBe("Not started");
    await answer();
    expect(round()).toMatchObject({ status: "draft", availability: "public" });
    expect(text()).toContain("Sign in to have the agent draft it");
    expect(button("Draft the invitation").disabled).toBe(true);
    expect(roundStatus(latest.workspace.rounds, new Date())).toEqual({
      text: "Wording not written yet",
      attention: true,
    });

    // Saving one piece keeps what is being typed in another.
    await type("Public post (X)", POST);
    await type("One-to-one message", DM);
    await act(async () =>
      Array.from(container.querySelectorAll("button"))
        .filter((b) => b.textContent?.trim() === "Save")[1]
        .click()
    );
    expect(round()!.invitation).toMatchObject({ directMessage: DM });
    expect(text()).toContain("Save your edits first.");
    expect((document.getElementById("round-publicPost") as HTMLTextAreaElement).value).toBe(
      POST
    );
    await click("Save");
    expect(round()!.invitation).toMatchObject({ source: "founder", publicPost: POST });

    expect(button("Confirm invitation").disabled).toBe(true);
    await tick("I read every word");
    await click("Confirm invitation");
    expect(round()!.status).toBe("confirmed");
    expect(text()).toContain("Not copied yet");

    await click("Copy");
    expect(clipboard.writeText).toHaveBeenCalledWith(POST);
    expect(text()).toContain("Copied. Nothing was posted or sent.");
    expect(text()).toContain("Copied, not recorded as posted");
    await click("Open X");
    // An empty tab, cut off from this page, then sent on without a referrer.
    expect(opened).toHaveBeenCalledWith("", "_blank");
    expect(tab.opener).toBeNull();
    expect(followed()).toEqual({ href: "https://x.com/compose/post", rel: "noreferrer" });
    expect(text()).toContain("X opened in a new tab.");
    expect(text()).toContain("X opened, not recorded as posted");
    expect(round()!.handoff!.postedAt).toBeUndefined();

    expect(button("Record as posted").disabled).toBe(true);
    await tick("I posted it myself");
    await type("Link to your post", "javascript:alert(1)");
    await click("Record as posted");
    expect(text()).toContain("Use a full link starting with https://");
    await type("Link to your post", "https://x.com/me/status/1");
    await click("Record as posted");
    expect(round()!.handoff).toMatchObject({
      postedText: POST,
      postUrl: "https://x.com/me/status/1",
    });
    expect(text()).toContain("You recorded it as posted");
    expect(text()).not.toContain("Reopen to edit");
    expect(roundApi).not.toHaveBeenCalled();

    await click("Archive and start another");
    expect(round()).toBeUndefined();
    expect(text()).toContain("Earlier invitations (1)");
    expect(text()).toContain("Start invitation");
  });

  it("opens the 24h and 72h check-ins of a one-to-one round and keeps empty as unknown", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(new Date("2026-12-27T10:00:00.000Z"));
    const status = () => roundStatus(latest.workspace.rounds, new Date());
    await mount(project(false));
    await answer("I checked it myself");
    await type("One-to-one message", DM);
    await click("Save");
    await tick("I read every word");
    await click("Confirm invitation");
    expect(text()).toContain("check-ins open here 24 and 72 hours later");
    expect(text()).not.toContain("What happened after you handed it over");

    expect(button("Record as sent").disabled).toBe(true);
    await tick("I sent it myself");
    await click("Record as sent");
    expect(round()!.handoff).toEqual({ sentAt: "2026-12-27T10:00:00.000Z" });
    expect(text()).toContain("You recorded it as sent");
    expect(text()).not.toContain("Reopen to edit");
    expect(text()).toContain("24h check-in · opens in 1d");
    expect(text()).toContain("72h check-in · opens in 3d");
    expect(status()).toEqual({
      text: "Sent by you · 24h check-in in 1d",
      attention: false,
    });

    // Before 24h an entry is an early note; text that is no number is not zero.
    await wait(2 * HOUR);
    expect(text()).toContain("does not count as the 24h check-in, which opens in 22h");
    expect(vi.getTimerCount()).toBe(1);
    await type("Replies", "-5");
    await click("Save early note");
    expect(text()).toContain("Use a whole number such as 0, 12 or 1,200");
    expect(text()).toContain("Nothing was saved.");
    expect(round()!.checkIns).toBeUndefined();
    await type("Replies", "1e3");
    await click("Save early note");
    expect(text()).toContain("Nothing was saved.");
    expect(round()!.checkIns).toBeUndefined();
    await type("Replies", "1");
    await click("Save early note");
    expect(round()!.checkIns).toEqual([
      { checkpoint: "early", recordedAt: "2026-12-27T12:00:00.000Z", replies: 1 },
    ]);
    expect(text()).toContain("Early note · Replies: 1 · Tried it: not entered");

    // The check-in opens with the clock. Nothing was clicked, and what was
    // being typed when it opened is still there.
    await wait(22 * HOUR - 60_000);
    expect(text()).toContain("24h check-in · opens in 1m");
    await type("Note (optional)", "Half a thought");
    await wait(60_000);
    expect(text()).toContain("24h check-in · due now");
    expect(text()).toContain("24h check-in: what did you see?");
    const noteField = () =>
      document.getElementById(labelled("Note (optional)").htmlFor) as HTMLTextAreaElement;
    expect(noteField().value).toBe("Half a thought");
    await type("Note (optional)", "");
    expect(status()).toEqual({ text: "24h check-in due", attention: true });
    await click("Save check-in");
    expect(text()).toContain('Enter what you saw, or choose "Nothing yet"');
    await click("Nothing yet");
    expect(round()!.checkIns![1]).toEqual({
      checkpoint: "24h",
      recordedAt: "2026-12-28T10:00:00.000Z",
      replies: 0,
      tried: 0,
    });
    expect(text()).toContain("24h check-in · Replies: 0 · Tried it: 0");
    expect(text()).not.toContain("what did you see?");

    // Archiving does not close the 72h check-in.
    await click("Archive and start another");
    await wait(48 * HOUR);
    // An archived invitation is named quietly, and nothing is left to wait for.
    expect(status()).toEqual({
      text: "No open invitation · 72h check-in open on an earlier one",
      attention: false,
    });
    expect(vi.getTimerCount()).toBe(0);
    expect(text()).toContain("72h check-in: what did you see?");
    await type("People who tried it", "2");
    await type("Note (optional)", "Both asked for an export button");
    await click("Save check-in");
    expect(latest.workspace.rounds![0].checkIns![2]).toEqual({
      checkpoint: "72h",
      recordedAt: "2026-12-30T10:00:00.000Z",
      tried: 2,
      note: "Both asked for an export button",
    });
    expect(text()).toContain(
      "72h check-in · Replies: not entered · Tried it: 2 · Note: Both asked for an export button"
    );
    expect(status()).toEqual({ text: "No open invitation", attention: false });
    expect(text()).not.toMatch(/verdict|worked|next step/i);
    expect(roundApi).not.toHaveBeenCalled();
  });

  it("closes a check-in the founder did not look at without recording a zero", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(new Date("2026-12-27T10:00:00.000Z"));
    await mount(project(false));
    await answer("I checked it myself");
    await type("One-to-one message", DM);
    await click("Save");
    await tick("I read every word");
    await click("Confirm invitation");
    await tick("I sent it myself");
    await click("Record as sent");
    // An early note is something seen, so it has no such exit.
    expect(text()).not.toContain("I didn't check");
    await wait(24 * HOUR);
    // A shortcut never replaces what was typed.
    await type("Replies", "4");
    expect(button("Nothing yet").disabled).toBe(true);
    expect(button("I didn't check").disabled).toBe(true);
    expect(text()).toContain("You typed a number, so save it as the check-in");
    await act(async () => button("Nothing yet").click());
    await act(async () => button("I didn't check").click());
    expect(round()!.checkIns).toBeUndefined();
    await type("Replies", "");
    await type("Note (optional)", "Someone wrote back");
    expect(button("Nothing yet").disabled).toBe(false);
    expect(button("I didn't check").disabled).toBe(true);
    expect(text()).toContain('You typed a note, so "I didn\'t check" is off');
    await type("Note (optional)", "");
    expect(button("I didn't check").disabled).toBe(false);
    await click("I didn't check");
    expect(round()!.checkIns).toEqual([
      { checkpoint: "24h", recordedAt: "2026-12-28T10:00:00.000Z", notChecked: true },
    ]);
    expect(text()).toContain("24h check-in · Not checked");
    expect(text()).not.toContain("Replies: 0");
    expect(roundStatus(latest.workspace.rounds, new Date()).text).toBe(
      "24h not checked · 72h check-in in 2d"
    );
  });

  /** A confirmed public round, typed by hand. */
  async function confirmedPublic() {
    await mount(project(false));
    await answer();
    await type("Public post (X)", POST);
    await type("One-to-one message", DM);
    await act(async () =>
      Array.from(container.querySelectorAll("button"))
        .filter((b) => b.textContent?.trim() === "Save")[1]
        .click()
    );
    await click("Save");
    await tick("I read every word");
    await click("Confirm invitation");
  }

  it("does not record Open X when the browser blocked the new tab", async () => {
    await confirmedPublic();
    opened.mockReturnValueOnce(null);
    await click("Open X");
    expect(round()!.handoff?.openedAt).toBeUndefined();
    expect(text()).toContain("Your browser blocked the new tab.");
    expect(text()).toContain("Nothing was recorded as opened or posted.");
    expect(text()).toContain("Not copied yet");
    expect(text()).not.toContain("X opened");
    // A browser that throws instead of returning nothing is read the same way.
    opened.mockImplementationOnce(() => {
      throw new Error("blocked");
    });
    await click("Open X");
    expect(round()!.handoff?.openedAt).toBeUndefined();
    // Once the tab opens, the record is made and the warning goes.
    await click("Open X");
    expect(round()!.handoff?.openedAt).toBeDefined();
    expect(text()).not.toContain("Your browser blocked the new tab.");
    expect(text()).toContain("X opened, not recorded as posted");
  });

  it("submits each form from its own button and from Enter, and from nothing else", async () => {
    /** The button Enter presses in a text field: the form's first submit button. */
    const enterButton = (form: HTMLFormElement) =>
      Array.from(form.querySelectorAll("button")).filter((b) => b.type === "submit");
    const forms = () => Array.from(container.querySelectorAll("form"));
    const outsideForms = () =>
      Array.from(container.querySelectorAll("button")).filter((b) => !b.closest("form"));

    // Start invitation: one form, one submit button, and Enter reaches it.
    await mount(project(false));
    expect(forms()).toHaveLength(1);
    expect(enterButton(forms()[0]).map((b) => b.textContent)).toEqual(["Start invitation"]);
    await type("What changed", "The dashboard now shows which cron job failed last night.");
    await type("Who should try it", "People who run nightly cron jobs");
    await type("The one thing to try", "Open the dashboard and check last night's runs");
    await type("The one question", "Was the failed run easy to find?");
    await act(async () => forms()[0].requestSubmit(enterButton(forms()[0])[0]));
    expect(round()).toMatchObject({ status: "draft", revision: 0 });

    // Change these answers: the same form, with its own submit button.
    expect(enterButton(forms()[0]).map((b) => b.textContent)).toEqual(["Save answers"]);
    await type("Who should try it", "People who run cron jobs at night");
    await act(async () => forms()[0].requestSubmit(enterButton(forms()[0])[0]));
    expect(round()).toMatchObject({
      revision: 1,
      audience: "People who run cron jobs at night",
    });
    // Every button outside a form is a plain button.
    expect(outsideForms().every((b) => b.type === "button")).toBe(true);

    // The check-in form: "Save" submits; the shortcuts beside it never do.
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(new Date("2026-12-27T10:00:00.000Z"));
    await type("One-to-one message", DM);
    await click("Save");
    await tick("I read every word");
    await click("Confirm invitation");
    await tick("I sent it myself");
    await click("Record as sent");
    await wait(24 * HOUR);
    const checkIn = forms().at(-1)!;
    expect(enterButton(checkIn).map((b) => b.textContent)).toEqual(["Save check-in"]);
    const submitted = vi.fn();
    checkIn.addEventListener("submit", submitted);
    await type("Note (optional)", "One reply so far");
    await click("I didn't check");
    expect(submitted).not.toHaveBeenCalled();
    await type("Replies", "1");
    await act(async () => checkIn.requestSubmit(enterButton(checkIn)[0]));
    expect(submitted).toHaveBeenCalledTimes(1);
    expect(round()!.checkIns).toEqual([
      {
        checkpoint: "24h",
        recordedAt: "2026-12-28T10:00:00.000Z",
        replies: 1,
        note: "One reply so far",
      },
    ]);
  });

  it("gives every button, field and checkbox of the card a 44 px target on a phone", async () => {
    const TOUCH = "max-sm:min-h-11";
    const untouched = () =>
      [
        ...Array.from(container.querySelectorAll("button, input:not([type]), textarea")),
        ...Array.from(
          container.querySelectorAll("input[type=checkbox], input[type=radio]")
        ).map((box) => box.closest("label")!),
        ...Array.from(container.querySelectorAll("#round a")),
      ]
        .filter((el) => !el.classList.contains(TOUCH))
        .map((el) => el.textContent || el.id);
    await mount(project(false));
    expect(untouched()).toEqual([]);
    await answer();
    expect(untouched()).toEqual([]);
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(new Date("2026-12-27T10:00:00.000Z"));
    await type("Public post (X)", POST);
    await type("One-to-one message", DM);
    await act(async () =>
      Array.from(container.querySelectorAll("button"))
        .filter((b) => b.textContent?.trim() === "Save")[1]
        .click()
    );
    await click("Save");
    await tick("I read every word");
    await click("Confirm invitation");
    expect(untouched()).toEqual([]);
    await tick("I sent it myself");
    await click("Record as sent");
    await wait(24 * HOUR);
    expect(text()).toContain("24h check-in: what did you see?");
    expect(untouched()).toEqual([]);
    await tick("I posted it myself");
    await type("Link to your post", "https://x.com/me/status/1");
    await click("Record as posted");
    expect(container.querySelector("#round a")!.textContent).toBe("Open your post");
    expect(untouched()).toEqual([]);
  });

  it("lets an early note restart the count when the handoff is dated years ahead", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(new Date("2026-12-27T09:00:00.000Z"));
    await mount(project(false));
    await answer("I checked it myself");
    await type("One-to-one message", DM);
    await click("Save");
    await tick("I read every word");
    await click("Confirm invitation");
    // The device clock jumps three years ahead before the handoff is recorded.
    vi.setSystemTime(new Date("2029-12-27T10:00:00.000Z"));
    await tick("I sent it myself");
    await click("Record as sent");
    expect(text()).not.toContain("more than 30 days ahead");

    // The same round once the clock is right again.
    vi.setSystemTime(new Date("2026-12-27T10:00:00.000Z"));
    await wait(30_000);
    expect(text()).toContain("recorded with a date more than 30 days ahead of this device");
    await type("Note (optional)", "Sent it this morning");
    await click("Save early note");
    expect(round()!.handoff).toEqual({ sentAt: "2026-12-27T10:00:30.000Z" });
    expect(text()).not.toContain("more than 30 days ahead");
    expect(text()).toContain("24h check-in · opens in 1d");
    await wait(24 * HOUR);
    expect(text()).toContain("24h check-in: what did you see?");
  });

  it("offers no public post for a change that is not public", async () => {
    await mount(project(false));
    await answer("I checked it myself");
    expect(text()).toContain("One-to-one message");
    expect(text()).not.toContain("Public post (X)");
  });

  it("shows the refusal when an answer is missing", async () => {
    await mount(project(false));
    await click("Start invitation");
    expect(text()).toContain("Say what changed, in a sentence.");
    expect(round()).toBeUndefined();
  });

  it("blocks confirmation on an invented result and names it", async () => {
    await mount(project(false));
    await answer();
    await type(
      "One-to-one message",
      "10k users switched to this dashboard last week. You?"
    );
    await click("Save");
    expect(text()).toContain("Fix before confirming:");
    expect(button("Confirm invitation").disabled).toBe(true);
  });

  it("uses exactly one request when signed in and sends no contact or goal", async () => {
    roundApi.mockResolvedValue({
      invitation: { publicPost: POST, directMessage: DM, factIds: [] },
      meta: { provider: "openai", model: "test" },
    });
    await mount(project(false), "owner");
    await answer();
    expect(text()).toContain("Uses 1 model request.");
    await click("Draft the invitation");
    expect(roundApi).toHaveBeenCalledTimes(1);
    const [body, owner] = roundApi.mock.calls[0];
    expect(owner).toBe("owner");
    expect(Object.keys(body).sort()).toEqual(
      ["bannedClaims", "facts", "productUrl", "profile", "provider", "round"].sort()
    );
    expect(round()!.invitation).toMatchObject({ source: "agent", directMessage: DM });
    expect(text()).toContain("drafted by the agent, edit freely");
    expect(roundStatus(latest.workspace.rounds, new Date()).text).toBe(
      "Waiting for your review"
    );
  });

  it("expires the read-every-word yes when the wording is replaced", async () => {
    roundApi.mockResolvedValue({
      invitation: { directMessage: DM, factIds: [] },
      meta: { provider: "openai", model: "test" },
    });
    await mount(project(false), "owner");
    await answer();
    await click("Draft the invitation");
    await tick("I read every word");
    expect(button("Confirm invitation").disabled).toBe(false);
    roundApi.mockResolvedValue({
      invitation: { directMessage: `${DM} Really?`, factIds: [] },
      meta: { provider: "openai", model: "test" },
    });
    await click("Draft again");
    expect(round()!.invitation!.directMessage).toContain("Really?");
    expect(button("Confirm invitation").disabled).toBe(true);
  });

  it("never replaces unsaved typing with a new draft", async () => {
    roundApi.mockResolvedValue({
      invitation: { directMessage: DM, factIds: [] },
      meta: { provider: "openai", model: "test" },
    });
    await mount(project(false), "owner");
    await answer();
    await click("Draft the invitation");
    await type("One-to-one message", "My own half-written words");
    expect(button("Draft again").disabled).toBe(true);
    expect(text()).toContain("a new draft replaces the wording");
    expect(roundApi).toHaveBeenCalledTimes(1);
  });

  it("asks again before a second change of answers discards new wording", async () => {
    await mount(project(false));
    await answer();
    await type("One-to-one message", DM);
    await click("Save");
    await tick("Discard the wording already written");
    await click("Save answers");
    expect(round()!.invitation).toBeUndefined();
    await type("One-to-one message", DM);
    await click("Save");
    await click("Save answers");
    expect(round()!.invitation).toMatchObject({ directMessage: DM });
    expect(text()).toContain("discards the wording already written");
  });

  it("keeps the round unchanged and says so when drafting fails", async () => {
    roundApi.mockRejectedValue(new Error("Drafting failed. Your invitation is unchanged."));
    await mount(project(false), "owner");
    await answer();
    await click("Draft the invitation");
    expect(text()).toContain("Your invitation is unchanged.");
    expect(round()!.invitation).toBeUndefined();
  });

  it("writes fictional wording in the example without calling a model", async () => {
    await mount(project(true));
    await answer();
    expect(text()).toContain("Fictional example: no model is called.");
    await click("Draft the invitation");
    expect(roundApi).not.toHaveBeenCalled();
    expect(round()!.invitation!.directMessage).toContain("Fictional example.");
  });
});
