// @vitest-environment jsdom
import { act, createElement, useReducer } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OutreachCard } from "@/components/app/results/OutreachCard";
import {
  flowReducer,
  initialFlowState,
  type FlowAction,
  type FlowState,
} from "@/hooks/launchFlowReducer";
import { useOutreach } from "@/hooks/useOutreach";
import { api } from "@/lib/api";
import { DEMO_PROJECT } from "@/lib/demo";
import type { OutreachContact, Round } from "@/lib/types";

vi.mock("@/lib/api", () => ({ api: { outreach: vi.fn() } }));
const outreachApi = vi.mocked(api.outreach);

let container: HTMLDivElement;
let root: Root;
let latest: FlowState;
let send: (action: FlowAction) => void;
let controller: ReturnType<typeof useOutreach>;
const clipboard = { writeText: vi.fn(async (_text: string) => undefined) };

function Harness({ base, owner }: { base: FlowState; owner: string | null }) {
  const [state, dispatch] = useReducer(flowReducer, base);
  latest = state;
  send = dispatch;
  controller = useOutreach(state, dispatch, owner, true);
  return createElement(OutreachCard, { controller });
}
const project = (demo: boolean, outreach?: OutreachContact[], rounds?: Round[]) =>
  flowReducer(initialFlowState, {
    type: "PROJECT_LOADED",
    project: {
      ...DEMO_PROJECT,
      id: "project-a",
      ...(outreach || rounds
        ? { workspace: { experiments: [], taskLog: [], outreach, rounds } }
        : {}),
    },
    demo,
  });
const confirmedRound: Round = {
  id: "round-1",
  revision: 2,
  status: "confirmed",
  change: "Exports now include the weekly review",
  availability: "public",
  audience: "Founders who export their plan",
  tryAction: "Export a plan",
  question: "Was anything missing?",
  invitation: { directMessage: "Exports changed.", source: "founder", factIds: [] },
  createdAt: "2026-12-27T09:00:00.000Z",
  updatedAt: "2026-12-27T09:00:00.000Z",
  confirmedAt: "2026-12-27T09:00:00.000Z",
};
const tick = (label: string) =>
  act(async () => {
    const found = Array.from(container.querySelectorAll("label")).find((l) =>
      l.textContent?.includes(label)
    );
    if (!found) throw new Error(`No checkbox "${label}"`);
    (found.querySelector('input[type="checkbox"]') as HTMLInputElement).click();
  });
async function mount(base: FlowState, owner: string | null = null) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(Harness, { base, owner })));
}
const text = () => container.textContent ?? "";
const button = (label: string) => {
  const found = Array.from(container.querySelectorAll("button")).find((b) =>
    b.textContent?.includes(label)
  );
  if (!found) throw new Error(`No button "${label}" in: ${text().slice(0, 500)}`);
  return found;
};
const click = (label: string) => act(async () => button(label).click());
async function type(label: string, value: string) {
  const labelEl = Array.from(container.querySelectorAll("label")).find((l) =>
    l.textContent?.includes(label)
  );
  if (!labelEl) throw new Error(`No field "${label}"`);
  const field = document.getElementById(labelEl.htmlFor) as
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
async function addPerson() {
  await type("Who (your own label)", "Founder in a forum thread");
  await type("Public link", "https://forum.example/thread/1");
  await type("What they said they need", "Cannot tell which channel to try first");
  await click("Add to list");
}
const contacts = () => latest.workspace.outreach ?? [];

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  Object.defineProperty(navigator, "clipboard", { value: clipboard, configurable: true });
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("outreach card", () => {
  it("lets a signed-out founder write, copy, record as sent and record a reply with no model call", async () => {
    await mount(project(false));
    expect(text()).toContain("PostBeacon sends nothing and looks nobody up");
    await addPerson();
    expect(contacts()).toHaveLength(1);
    expect(button("Draft 1 message").disabled).toBe(true);
    expect(text()).toContain("write each message yourself");

    await type(
      "Your message",
      "You said picking a channel is hard. I built a tool. Try it?"
    );
    await click("Save message");
    expect(contacts()[0]).toMatchObject({ status: "drafted", messageSource: "founder" });

    await click("Copy message");
    expect(clipboard.writeText).toHaveBeenCalledWith(contacts()[0].message);
    expect(text()).toContain("Copied. Nothing was sent.");

    // Recording as sent needs the founder's own confirmation.
    expect(button("Record as sent").disabled).toBe(true);
    await act(async () =>
      (container.querySelector('input[type="checkbox"]') as HTMLInputElement).click()
    );
    await click("Record as sent");
    expect(contacts()[0].status).toBe("sent");
    expect(container.querySelector("textarea#outreach-" + contacts()[0].id)).toBeNull();

    await type("What did they reply?", "They tried it and asked about pricing");
    await click("Record reply");
    expect(contacts()[0]).toMatchObject({ status: "replied" });
    expect(text()).toContain("What came back (your note)");
    expect(outreachApi).not.toHaveBeenCalled();
  });

  it("drafts the batch with one request that carries the need but not who or where", async () => {
    outreachApi.mockResolvedValue({
      drafts: [
        { alias: "c1", message: "You said channels are hard. I built this.", factIds: [] },
      ],
      meta: { provider: "openai", model: "m" },
    });
    await mount(project(false), "owner-1");
    await addPerson();
    await click("Draft 1 message");
    expect(outreachApi).toHaveBeenCalledTimes(1);
    const [body, owner] = outreachApi.mock.calls[0];
    expect(owner).toBe("owner-1");
    expect(body.people).toEqual([
      { alias: "c1", need: "Cannot tell which channel to try first" },
    ]);
    expect(JSON.stringify(body.people)).not.toContain("forum.example");
    expect(contacts()[0]).toMatchObject({ status: "drafted", messageSource: "agent" });
    expect(text()).toContain("drafted by the agent, edit freely");
  });

  it("shows why a message cannot be sent and offers no copy or sent button", async () => {
    await mount(project(false));
    await addPerson();
    await type("Your message", "In one experiment, activity picked up in just 72 hours.");
    await click("Save message");
    expect(text()).toContain("Fix before sending");
    expect(() => button("Copy message")).toThrow();
    expect(() => button("Record as sent")).toThrow();
  });

  it("shows an implied promise as a hint and still offers copy and sent", async () => {
    await mount(project(false));
    await addPerson();
    await type(
      "Your message",
      "You said picking a channel is hard. I built a tool to help with this. Try it?"
    );
    await click("Save message");
    expect(text()).toContain('Worth a look, your call: "to help with this"');
    expect(text()).not.toContain("Fix before sending");
    expect(button("Copy message")).toBeTruthy();
    expect(button("Record as sent")).toBeTruthy();
  });

  it("blocks a promised outcome, and marks agent drafts that end alike without blocking them", async () => {
    const ending = "Would you try it once and tell me what was unclear?";
    outreachApi.mockResolvedValue({
      drafts: [
        { alias: "c1", message: `You said channels are hard. ${ending}`, factIds: [] },
        { alias: "c2", message: `You said posts take hours. ${ending}`, factIds: [] },
        { alias: "c3", message: "You lost a post. It will fix that.", factIds: [] },
      ],
      meta: { provider: "openai", model: "m" },
    });
    await mount(project(false), "owner-1");
    for (const n of [1, 2, 3]) {
      await type("Who (your own label)", `Founder ${n}`);
      await type("What they said they need", `Cannot tell which channel to try, ${n}`);
      await click("Add to list");
    }
    await click("Draft 3 messages");
    const rows = Array.from(container.querySelectorAll("li.rounded-lg")).map(
      (row) => row.textContent ?? ""
    );
    expect(rows).toHaveLength(3);
    for (const row of rows.slice(0, 2)) {
      expect(row).toContain("Another message on your list ends with almost the same");
      expect(row).toContain("Copy message");
    }
    // The hints stay a real list inside the note, not a list whose role was replaced.
    expect(container.querySelector('[role="note"] > ul > li')).not.toBeNull();
    expect(container.querySelector('ul[role="note"]')).toBeNull();
    expect(rows[2]).toContain("Fix before sending: Remove the promise");
    expect(rows[2]).not.toContain("Copy message");
  });

  it("keeps the list unchanged and says so when drafting fails", async () => {
    outreachApi.mockRejectedValue(new Error("Daily limit reached."));
    await mount(project(false), "owner-1");
    await addPerson();
    await click("Draft 1 message");
    expect(text()).toContain("Daily limit reached.");
    expect(contacts()[0].status).toBe("new");
  });

  it("does not apply a draft that arrives after the founder wrote their own message", async () => {
    let release: (value: Awaited<ReturnType<typeof api.outreach>>) => void = () => {};
    outreachApi.mockReturnValue(new Promise((resolve) => (release = resolve)));
    await mount(project(false), "owner-1");
    await addPerson();
    await click("Draft 1 message");
    expect(text()).toContain("Drafting…");
    await type("Your message", "My own words for this person, thanks.");
    await click("Save message");
    await act(async () =>
      release({
        drafts: [{ alias: "c1", message: "Agent text", factIds: [] }],
        meta: { provider: "openai", model: "m" } as never,
      })
    );
    expect(contacts()[0].message).toBe("My own words for this person, thanks.");
    expect(text()).toContain("0 of 1 drafted");
  });

  it("uses a coded fictional message in the demo and never calls the route", async () => {
    await mount(project(true), "owner-1");
    await addPerson();
    expect(contacts()[0].example).toBe(true);
    await click("Draft 1 message");
    expect(contacts()[0].message).toContain("Fictional example");
    expect(outreachApi).not.toHaveBeenCalled();
    expect(text()).toContain("Fictional");
  });

  it("drops fictional contacts when a real project loads, and unsent drafts on re-analysis", () => {
    const at = "2026-11-28T10:00:00.000Z";
    const contact = (id: string, extra: Partial<OutreachContact>): OutreachContact => ({
      id,
      revision: 0,
      label: "Someone",
      need: "Needs a clearer first step",
      origin: "founder",
      status: "new",
      createdAt: at,
      updatedAt: at,
      ...extra,
    });
    const loaded = project(false, [
      contact("demo", { example: true }),
      contact("draft", {}),
      contact("sent", { status: "sent", message: "hello there", sentAt: at }),
    ]);
    expect(loaded.workspace.outreach?.map((c) => c.id)).toEqual(["draft", "sent"]);
    const again = flowReducer(loaded, {
      type: "ANALYZED",
      profile: DEMO_PROJECT.profile!,
      facts: DEMO_PROJECT.facts,
      questions: [],
    });
    expect(again.workspace.outreach?.map((c) => c.id)).toEqual(["sent"]);
  });

  it("offers the invited report only beside a confirmed invitation, records it and undoes it", async () => {
    await mount(project(false));
    await addPerson();
    expect(() => button("I invited them with this update")).toThrow();
    await act(async () => root.unmount());
    container.remove();

    await mount(project(false, undefined, [{ ...confirmedRound, status: "draft" }]));
    await addPerson();
    expect(() => button("I invited them with this update")).toThrow();
    await act(async () => root.unmount());
    container.remove();

    await mount(project(false, undefined, [confirmedRound]));
    await addPerson();
    expect(text()).toContain(
      "Your confirmed update: “Exports now include the weekly review”"
    );
    expect(text()).toContain(
      "This notes the person only. It does not record the update itself as posted or sent"
    );
    await click("I invited them with this update");
    expect(contacts()[0].invitedRound).toMatchObject({
      roundId: "round-1",
      change: "Exports now include the weekly review",
    });
    expect(contacts()[0].status).toBe("new");
    expect(text()).toContain(
      `You recorded inviting them on ${new Date(contacts()[0].invitedRound!.at).toLocaleDateString()} with`
    );
    expect(text()).toContain("PostBeacon sent nothing.");
    expect(() => button("I invited them with this update")).toThrow();
    await click("Undo");
    expect(contacts()[0].invitedRound).toBeUndefined();
    expect(button("I invited them with this update")).toBeTruthy();
    expect(outreachApi).not.toHaveBeenCalled();
  });

  it("pauses a contact: quiet row, left out of the draft request, resumed with nothing lost", async () => {
    outreachApi.mockResolvedValue({
      drafts: [{ alias: "c1", message: "You said posts take hours.", factIds: [] }],
      meta: { provider: "openai", model: "m" },
    });
    await mount(project(false, undefined, [confirmedRound]), "owner-1");
    await addPerson();
    await type("Who (your own label)", "Second founder");
    await type("What they said they need", "Spends hours writing launch posts");
    await click("Add to list");
    expect(button("Draft 2 messages")).toBeTruthy();

    await click("Not now");
    expect(contacts()[0].pausedAt).toBeTruthy();
    const row = container.querySelector("ol > li")!;
    expect(row.textContent).toContain("Paused");
    expect(row.textContent).toContain("They stay on the list");
    expect(row.textContent).not.toContain("deleted");
    expect(row.querySelector("textarea")).toBeNull();
    expect(row.textContent).not.toContain("I invited them with this update");
    expect(text()).toContain("1 paused");

    await click("Draft 1 message");
    expect(outreachApi.mock.calls[0][0].people).toEqual([
      { alias: "c1", need: "Spends hours writing launch posts" },
    ]);
    expect(contacts()[0].message).toBeUndefined();
    expect(contacts()[1].status).toBe("drafted");

    await click("Resume");
    expect(contacts()[0].pausedAt).toBeUndefined();
    expect(container.querySelector("ol > li textarea")).not.toBeNull();
  });

  it("marks don't contact again only after an explicit yes, discards the agent draft and undoes with a yes", async () => {
    outreachApi.mockResolvedValue({
      drafts: [{ alias: "c1", message: "You said channels are hard.", factIds: [] }],
      meta: { provider: "openai", model: "m" },
    });
    await mount(project(false, undefined, [confirmedRound]), "owner-1");
    await addPerson();
    await click("Draft 1 message");
    expect(contacts()[0].messageSource).toBe("agent");

    const stop = () =>
      Array.from(container.querySelectorAll("button")).find(
        (b) => b.textContent === "Don't contact again"
      )!;
    expect(stop().disabled).toBe(true);
    await tick("Yes, don");
    await act(async () => stop().click());
    expect(contacts()).toHaveLength(1);
    expect(contacts()[0].doNotContactAt).toBeTruthy();
    expect(contacts()[0].message).toBeUndefined();

    const row = container.querySelector("ol > li")!;
    expect(row.textContent).toContain("Don't contact again");
    expect(row.textContent).toContain("They stay on the list, marked.");
    expect(row.textContent).not.toContain("so you do not add them again");
    expect(row.querySelector("textarea")).toBeNull();
    for (const gone of ["Record as sent", "I invited them", "Remove", "Copy message"])
      expect(row.textContent).not.toContain(gone);
    // Nobody is left to draft for, so no request is offered.
    expect(() => button("Draft 1 message")).toThrow();
    expect(text()).toContain("1 not to contact again");
    expect(outreachApi).toHaveBeenCalledTimes(1);

    expect(button("Allow contact again").disabled).toBe(true);
    await tick("Yes, I may contact this person again");
    await click("Allow contact again");
    expect(contacts()[0].doNotContactAt).toBeUndefined();
    expect(button("Draft 1 message")).toBeTruthy();
  });

  it("refuses a draft that was requested before a re-analysis and arrives after it", async () => {
    let resolve!: (value: Awaited<ReturnType<typeof api.outreach>>) => void;
    outreachApi.mockReturnValue(new Promise((done) => (resolve = done)));
    await mount(project(false, undefined, [confirmedRound]), "owner-1");
    await addPerson();
    await click("I invited them with this update");
    await click("Draft 1 message");
    expect(outreachApi).toHaveBeenCalledTimes(1);

    await act(async () =>
      send({ type: "ANALYZED", profile: DEMO_PROJECT.profile, facts: [], questions: [] })
    );
    // An invited person stays on the list through the new analysis.
    expect(contacts()).toHaveLength(1);
    const before = contacts()[0];

    await act(async () =>
      resolve({
        drafts: [{ alias: "c1", message: "Words about the old facts.", factIds: [] }],
        meta: { provider: "openai", model: "m" },
      })
    );
    expect(contacts()[0]).toEqual(before);
    expect(contacts()[0].message).toBeUndefined();
  });
  it("offers the update's own sent record beside an invited contact, behind its own tick", async () => {
    await mount(project(false, undefined, [confirmedRound]));
    await addPerson();
    const offer = "I sent this update's message myself: record the update as sent";
    // Not before the person is recorded as invited.
    expect(text()).not.toContain(offer);
    expect(text()).toContain("you are asked about that separately, right after");

    await click("I invited them with this update");
    // Marking the person invited records nothing about the update itself.
    expect(latest.workspace.rounds![0].handoff).toBeUndefined();
    expect(latest.workspace.rounds![0].revision).toBe(confirmedRound.revision);
    expect(text()).toContain(offer);
    expect(text()).toContain("24-hour and 72-hour check-ins have not started");
    expect(button("Record the update as sent").disabled).toBe(true);

    await tick(offer);
    await click("Record the update as sent");
    const round = latest.workspace.rounds![0];
    expect(Number.isNaN(Date.parse(round.handoff?.sentAt ?? ""))).toBe(false);
    expect(round.handoff?.postedAt).toBeUndefined();
    expect(round.revision).toBe(confirmedRound.revision + 1);
    // The contact's own state is untouched: invited, not "sent".
    expect(contacts()[0].status).toBe("new");
    expect(contacts()[0].sentAt).toBeUndefined();
    expect(text()).not.toContain(offer);
    expect(text()).toContain("The update itself is recorded as sent.");
    expect(outreachApi).not.toHaveBeenCalled();
  });

  it("never offers the sent record when the update already has one, and says which", async () => {
    const posted: Round = {
      ...confirmedRound,
      invitation: { ...confirmedRound.invitation!, publicPost: "Exports changed." },
      handoff: { postedAt: "2026-12-27T10:00:00.000Z", postedText: "Exports changed." },
    };
    await mount(project(false, undefined, [posted]));
    await addPerson();
    expect(text()).toContain(
      "This notes the person only. The update itself is already recorded as posted."
    );
    expect(text()).not.toContain("It does not record the update itself");
    await click("I invited them with this update");
    expect(text()).not.toContain("record the update as sent");
    expect(text()).toContain("The update itself is recorded as posted.");
    expect(latest.workspace.rounds![0].handoff).toEqual(posted.handoff);
  });

  it("shows the round's own refusal when its message does not pass the truth check", async () => {
    const unsafe: Round = {
      ...confirmedRound,
      invitation: {
        directMessage: "In one experiment, activity picked up in just 72 hours.",
        source: "founder",
        factIds: [],
      },
    };
    await mount(project(false, undefined, [unsafe]));
    await addPerson();
    await click("I invited them with this update");
    await tick("record the update as sent");
    await click("Record the update as sent");
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(
      /^Fix this first: /
    );
    expect(latest.workspace.rounds![0].handoff).toBeUndefined();
  });

  it("does not offer the sent record on a paused or don't-contact-again contact", async () => {
    await mount(project(false, undefined, [confirmedRound]));
    await addPerson();
    await click("I invited them with this update");
    await click("Not now");
    expect(text()).toContain("You recorded inviting them on");
    expect(text()).not.toContain("record the update as sent");
  });

  it("refuses an obvious re-add of a don't-contact-again person and says how to undo it", async () => {
    await mount(project(false));
    await addPerson();
    await tick("Yes, don");
    await act(async () =>
      Array.from(container.querySelectorAll("button"))
        .find((b) => b.textContent === "Don't contact again")!
        .click()
    );
    await type("Who (your own label)", "Someone else");
    await type("Public link", "http://www.forum.example/thread/1/?utm_source=x#top");
    await type("What they said they need", "Cannot tell which channel to try first");
    await click("Add to list");
    expect(contacts()).toHaveLength(1);
    expect(text()).toContain(
      'You marked "Founder in a forum thread" as don\'t contact again, and this is the same link.'
    );
    expect(text()).toContain('tick "Yes, I may contact this person again"');
  });

  it("gives every button, tick and disclosure on the card a 44 px hit area below sm", async () => {
    await mount(project(false, undefined, [confirmedRound]));
    await addPerson();
    await type("Your message", "You said picking a channel is hard. Try it?");
    await click("Save message");
    await click("I invited them with this update");
    const controls = Array.from(container.querySelectorAll("button, label:has(input)"));
    expect(controls.length).toBeGreaterThan(8);
    for (const control of controls)
      expect(`${control.textContent}: ${control.className}`).toContain("max-sm:min-h-11");
    for (const summary of Array.from(container.querySelectorAll("summary")))
      expect(summary.className).toContain("max-sm:py-3.5");
    expect(text()).toContain(
      "The same person under a different link or name is not recognised"
    );
  });

  it("clears the tick when the update's wording changes, so a yes never covers new words", async () => {
    await mount(project(false, undefined, [confirmedRound]));
    await addPerson();
    await click("I invited them with this update");
    await tick("record the update as sent");
    expect(button("Record the update as sent").disabled).toBe(false);

    const bound = () => {
      const round = latest.workspace.rounds![0];
      return { roundId: round.id, revision: round.revision, at: new Date().toISOString() };
    };
    const roundCommand = (command: Record<string, unknown>) =>
      act(async () =>
        send({
          type: "ROUND_COMMAND",
          projectId: latest.projectId,
          command: { ...command, ...bound() },
        } as FlowAction)
      );
    await roundCommand({ type: "reopen" });
    await roundCommand({
      type: "edit-invitation",
      field: "directMessage",
      text: "Exports changed again, with other words.",
    });
    await roundCommand({ type: "confirm", confirmed: true });
    expect(latest.workspace.rounds![0].status).toBe("confirmed");
    expect(latest.workspace.rounds![0].invitation?.directMessage).toContain("other words");

    const box = Array.from(container.querySelectorAll("label"))
      .find((l) => l.textContent?.includes("record the update as sent"))!
      .querySelector("input") as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(button("Record the update as sent").disabled).toBe(true);
    await click("Record the update as sent");
    expect(latest.workspace.rounds![0].handoff?.sentAt).toBeUndefined();
  });

  it("records the update from the controller only with a yes, for a person invited with this update and not on hold", async () => {
    const older: Round = {
      ...confirmedRound,
      id: "round-0",
      status: "archived",
      archivedAt: "2026-12-27T09:30:00.000Z",
    } as Round;
    await mount(project(false, undefined, [older, confirmedRound]));
    await addPerson();
    const id = contacts()[0].id;
    const record = async (contactId: string, confirmed: boolean) => {
      let said: string | null = null;
      await act(async () => {
        said = controller.recordRoundSent(contactId, confirmed);
      });
      return said;
    };
    const sentAt = () =>
      latest.workspace.rounds!.find((r) => r.id === "round-1")!.handoff?.sentAt;

    // Not invited at all, and nobody by that id.
    expect(await record(id, true)).toBe(
      "Record this person as invited with this update first."
    );
    expect(await record("nobody", true)).toBe(
      "Record this person as invited with this update first."
    );

    // Invited with an earlier update is not invited with this one.
    await act(async () =>
      send({
        type: "PROJECT_LOADED",
        project: {
          ...DEMO_PROJECT,
          id: "project-a",
          workspace: {
            experiments: [],
            taskLog: [],
            rounds: [older, confirmedRound],
            outreach: [
              {
                ...contacts()[0],
                invitedRound: {
                  roundId: "round-0",
                  change: "Earlier",
                  at: older.createdAt,
                },
              },
            ],
          },
        },
        demo: false,
      } as FlowAction)
    );
    expect(contacts()[0].invitedRound?.roundId).toBe("round-0");
    expect(text()).not.toContain("record the update as sent");
    expect(await record(id, true)).toBe(
      "Record this person as invited with this update first."
    );

    await click("I invited them with this update");
    // Without the yes the round machine refuses, in its own words.
    expect(await record(id, false)).toBe(
      "Confirm that you sent it yourself. PostBeacon sends nothing."
    );
    expect(sentAt()).toBeUndefined();

    await click("Not now");
    expect(await record(id, true)).toContain("paused or marked don't contact again");
    expect(sentAt()).toBeUndefined();
    await click("Resume");

    expect(await record(id, true)).toBeNull();
    expect(sentAt()).toBeTruthy();
    expect(await record(id, true)).toBe("This is already recorded as sent.");
  });

  it("makes the card's text inputs 44 px tall below sm", async () => {
    await mount(project(false));
    for (const input of Array.from(
      container.querySelectorAll("input:not([type=checkbox])")
    ))
      expect(input.className).toContain("max-sm:min-h-11");
  });
});
