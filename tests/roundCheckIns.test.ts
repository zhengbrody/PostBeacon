import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { boundedCopilotRequest } from "@/lib/api";
import { DEMO_PROJECT } from "@/lib/demo";
import { toJson, toMarkdown } from "@/lib/export";
import { DRAFT_SCHEMA_VERSION, migrateDraft } from "@/lib/storage";
import { safeProductEventProperties } from "@/lib/productAnalytics";
import {
  HANDOFF_IMPLAUSIBLE_MS,
  ROUND_LIMITS,
  applyRoundCommand,
  normalizeRounds,
  parseCheckInCount,
  roundCheckInStates,
  roundCheckInSummary,
  roundClockAhead,
  roundHandedOverAt,
  type RoundCommand,
  type RoundContext,
} from "@/lib/round";
import { roundStatus } from "@/lib/toolStatus";
import { resetWorkspaceTableCache, syncWorkspaceTables } from "@/lib/workspace";
import { flowReducer, initialFlowState } from "@/hooks/launchFlowReducer";
import type { CopilotRequest, Round, WorkspaceState } from "@/lib/types";

const HOUR = 3_600_000;
const T0 = Date.parse("2026-12-27T10:00:00.000Z");
const iso = (hours: number, ms = 0) => new Date(T0 + hours * HOUR + ms).toISOString();
const context: RoundContext = {
  facts: DEMO_PROJECT.facts,
  profile: DEMO_PROJECT.profile,
  contextKey: "ctx-1",
};
type Space = Pick<WorkspaceState, "rounds">;
const head = (space: Space): Round => space.rounds!.at(-1)!;
type Step = RoundCommand extends infer C
  ? C extends { roundId: string }
    ? Omit<C, "roundId" | "revision" | "at">
    : never
  : never;
const send = (space: Space, step: Step, at: string) =>
  applyRoundCommand(
    space,
    {
      ...step,
      roundId: head(space).id,
      revision: head(space).revision,
      at,
    } as RoundCommand,
    context
  );
const ok = (space: Space, step: Step, at: string): Space => {
  const result = send(space, step, at);
  if (!result.ok) throw new Error(result.refusal);
  return result.next;
};
const refusal = (space: Space, step: Step, at: string) => {
  const result = send(space, step, at);
  return result.ok ? "" : result.refusal;
};

/** A time stamped by a device whose clock ran three years ahead. */
const YEARS = "2029-12-27T10:00:00.000Z";
const POST = "The dashboard now shows which cron job failed last night. Open it and check.";
const DM =
  "You said your nightly job failed without a word. Does this view show you the run?";
const NOTE = "Two people asked where the retry button is";

/** A confirmed round, public or not, with nothing handed over yet. */
function confirmed(availability: "public" | "self-checked" = "public"): Space {
  const started = applyRoundCommand(
    {},
    {
      type: "start",
      id: "r1",
      at: iso(-2),
      change: "The dashboard now shows which cron job failed last night.",
      availability,
      audience: "People who run nightly cron jobs",
      tryAction: "Open the dashboard and check last night's runs",
      question: "Was the failed run easy to find?",
    },
    context
  );
  if (!started.ok) throw new Error(started.refusal);
  const written = ok(
    started.next,
    { type: "edit-invitation", field: "directMessage", text: DM },
    iso(-2)
  );
  const withPost =
    availability === "public"
      ? ok(written, { type: "edit-invitation", field: "publicPost", text: POST }, iso(-2))
      : written;
  return ok(withPost, { type: "confirm", confirmed: true }, iso(-1));
}
/** Handed over at T0: posted when public, otherwise sent. */
const handedOver = (availability: "public" | "self-checked" = "public") =>
  ok(
    confirmed(availability),
    availability === "public"
      ? { type: "mark-posted", confirmed: true }
      : { type: "mark-sent", confirmed: true },
    iso(0)
  );
const states = (space: Space, at: string) =>
  roundCheckInStates(head(space), new Date(at)).map((item) => item.state);

describe("round check-ins: recording that it was sent", () => {
  it("needs an explicit yes and a confirmed invitation", () => {
    const space = confirmed("self-checked");
    expect(refusal(space, { type: "mark-sent", confirmed: false }, iso(0))).toMatch(
      /sent it yourself\. PostBeacon sends nothing/
    );
    expect(head(space).handoff?.sentAt).toBeUndefined();
    const sent = ok(space, { type: "mark-sent", confirmed: true }, iso(0));
    expect(head(sent).handoff).toEqual({ sentAt: iso(0) });
    expect(refusal(sent, { type: "mark-sent", confirmed: true }, iso(1))).toMatch(
      /already recorded as sent/
    );
    const draft = ok(space, { type: "reopen" }, iso(0));
    expect(refusal(draft, { type: "mark-sent", confirmed: true }, iso(0))).toMatch(
      /Confirm the invitation/
    );
  });

  it("is refused without an analysed product, like recording a post", () => {
    const space = confirmed("self-checked");
    const result = applyRoundCommand(
      space,
      {
        type: "mark-sent",
        confirmed: true,
        roundId: "r1",
        revision: head(space).revision,
        at: iso(0),
      },
      { ...context, profile: null }
    );
    expect(result).toEqual({
      ok: false,
      refusal: expect.stringMatching(/Analyze your product first/),
    });
  });

  it("keeps a sent round as it was sent: reopening is refused", () => {
    const sent = handedOver("self-checked");
    expect(refusal(sent, { type: "reopen" }, iso(1))).toMatch(/recorded as sent/);
    expect(refusal(handedOver("public"), { type: "reopen" }, iso(1))).toMatch(
      /recorded as posted/
    );
  });

  it("counts from the first handoff the founder recorded, and a later one never moves it", () => {
    const sent = ok(confirmed("public"), { type: "mark-sent", confirmed: true }, iso(0));
    const both = ok(sent, { type: "mark-posted", confirmed: true }, iso(30));
    expect(roundHandedOverAt(head(both))).toBe(iso(0));
    expect(roundHandedOverAt(head(confirmed()))).toBeUndefined();
  });
});

describe("round check-ins: due states", () => {
  it("has no clock before the founder recorded a handoff", () => {
    const space = ok(confirmed(), { type: "mark-copied" }, iso(0));
    expect(roundCheckInStates(head(space), new Date(iso(100)))).toEqual([]);
    expect(
      refusal(space, { type: "record-check-in", checkpoint: "24h", replies: 1 }, iso(100))
    ).toMatch(/posted or sent it first/);
  });

  it.each(["public", "self-checked"] as const)(
    "opens each check-in exactly at 24h and 72h for a %s round",
    (availability) => {
      const space = handedOver(availability);
      expect(states(space, iso(24, -1))).toEqual(["not-due", "not-due"]);
      expect(states(space, iso(24))).toEqual(["due", "not-due"]);
      expect(states(space, iso(72, -1))).toEqual(["due", "not-due"]);
      expect(states(space, iso(72))).toEqual(["due", "due"]);
      const [first, second] = roundCheckInStates(head(space), new Date(iso(23)));
      expect(first).toMatchObject({ checkpoint: "24h", dueAt: iso(24), msLeft: HOUR });
      expect(second).toMatchObject({
        checkpoint: "72h",
        dueAt: iso(72),
        msLeft: 49 * HOUR,
      });
      expect(roundCheckInStates(head(space), new Date(iso(90)))[0].msLeft).toBe(0);
    }
  );

  it("refuses a check-in one millisecond early and accepts it on the hour", () => {
    const space = handedOver();
    const entry = { type: "record-check-in", checkpoint: "24h", replies: 2 } as const;
    expect(refusal(space, entry, iso(24, -1))).toMatch(/24h check-in is not open yet/);
    const at24 = ok(space, entry, iso(24));
    expect(head(at24).checkIns).toEqual([
      { checkpoint: "24h", recordedAt: iso(24), replies: 2 },
    ]);
    expect(states(at24, iso(25))).toEqual(["recorded", "not-due"]);
    const final = { type: "record-check-in", checkpoint: "72h", tried: 1 } as const;
    expect(refusal(at24, final, iso(72, -1))).toMatch(/72h check-in is not open yet/);
    const at72 = ok(at24, final, iso(72));
    expect(states(at72, iso(73))).toEqual(["recorded", "recorded"]);
  });
});

describe("round check-ins: what the founder enters", () => {
  it("keeps an empty number unknown and never turns it into zero", () => {
    const space = ok(
      handedOver(),
      { type: "record-check-in", checkpoint: "24h", replies: 3, note: `  ${NOTE}  ` },
      iso(25)
    );
    const [entry] = head(space).checkIns!;
    expect(entry).toEqual({
      checkpoint: "24h",
      recordedAt: iso(25),
      replies: 3,
      note: NOTE,
    });
    expect("tried" in entry).toBe(false);
    expect(roundCheckInSummary(entry)).toBe(
      `Replies: 3 · Tried it: not entered · Note: ${NOTE}`
    );
  });

  it("records an observed zero only when the founder says so", () => {
    const space = handedOver();
    expect(
      refusal(space, { type: "record-check-in", checkpoint: "24h", note: "  " }, iso(25))
    ).toMatch(/Enter what you saw, or choose "Nothing yet"/);
    const nothing = ok(
      space,
      { type: "record-check-in", checkpoint: "24h", replies: 0, tried: 0 },
      iso(25)
    );
    expect(head(nothing).checkIns![0]).toMatchObject({ replies: 0, tried: 0 });
    expect(roundCheckInSummary(head(nothing).checkIns![0])).toBe(
      "Replies: 0 · Tried it: 0"
    );
  });

  it.each([-1, 2.5, Number.NaN, Number.POSITIVE_INFINITY, ROUND_LIMITS.checkInCount + 1])(
    "refuses %s as a count instead of storing something else",
    (value) => {
      const space = handedOver();
      expect(
        refusal(
          space,
          { type: "record-check-in", checkpoint: "24h", replies: value },
          iso(25)
        )
      ).toMatch(/whole numbers/);
    }
  );

  it("labels an entry before 24h as early and does not count it as the check-in", () => {
    const space = ok(
      handedOver(),
      { type: "record-check-in", checkpoint: "early", replies: 1 },
      iso(3)
    );
    expect(head(space).checkIns).toEqual([
      { checkpoint: "early", recordedAt: iso(3), replies: 1 },
    ]);
    expect(states(space, iso(23))).toEqual(["not-due", "not-due"]);
    expect(states(space, iso(24))).toEqual(["due", "not-due"]);
    // Once the 24h check-in is open an entry belongs there, not under "early".
    expect(
      refusal(space, { type: "record-check-in", checkpoint: "early", replies: 1 }, iso(24))
    ).toMatch(/24h check-in is open now/);
    const last = ok(
      space,
      { type: "record-check-in", checkpoint: "early", note: "one more" },
      iso(24, -1)
    );
    expect(head(last).checkIns).toHaveLength(2);
  });

  it("keeps at most a few early notes", () => {
    let space = handedOver();
    for (let index = 0; index < ROUND_LIMITS.earlyNotes; index += 1)
      space = ok(
        space,
        { type: "record-check-in", checkpoint: "early", replies: index },
        iso(1)
      );
    expect(
      refusal(space, { type: "record-check-in", checkpoint: "early", replies: 9 }, iso(2))
    ).toMatch(/next entry is the 24h check-in/);
  });

  it("never rewrites a recorded check-in", () => {
    const first = ok(
      handedOver(),
      { type: "record-check-in", checkpoint: "24h", replies: 2 },
      iso(25)
    );
    expect(
      refusal(first, { type: "record-check-in", checkpoint: "24h", replies: 9 }, iso(26))
    ).toMatch(/already recorded\. It is kept as you entered it/);
    expect(refusal(first, { type: "reopen" }, iso(26))).not.toBe("");
    const archived = ok(first, { type: "archive" }, iso(27));
    expect(head(archived).checkIns).toEqual(head(first).checkIns);
    // The 72h check-in of an archived invitation can still be recorded; nothing else can.
    expect(refusal(archived, { type: "mark-copied" }, iso(80))).toMatch(/archived/);
    const closed = ok(
      archived,
      { type: "record-check-in", checkpoint: "72h", replies: 4, tried: 1 },
      iso(80)
    );
    expect(head(closed)).toMatchObject({ status: "archived", archivedAt: iso(27) });
    expect(head(closed).checkIns).toEqual([
      ...head(first).checkIns!,
      { checkpoint: "72h", recordedAt: iso(80), replies: 4, tried: 1 },
    ]);
  });

  it("refuses an entry made against an older revision", () => {
    const space = handedOver();
    const stale = applyRoundCommand(
      space,
      {
        type: "record-check-in",
        checkpoint: "24h",
        replies: 1,
        roundId: "r1",
        revision: head(space).revision - 1,
        at: iso(25),
      },
      context
    );
    expect(stale).toMatchObject({ ok: false });
  });

  it("survives re-analysis through the reducer", () => {
    const space = ok(
      handedOver(),
      { type: "record-check-in", checkpoint: "24h", replies: 2 },
      iso(25)
    );
    const loaded = {
      ...initialFlowState,
      projectId: "p1",
      profile: DEMO_PROJECT.profile,
      facts: DEMO_PROJECT.facts,
      workspace: { ...initialFlowState.workspace, rounds: space.rounds },
    };
    const rebuilt = flowReducer(loaded, {
      type: "STRATEGY_BUILT",
      strategy: DEMO_PROJECT.strategy,
    });
    expect(rebuilt.workspace.rounds).toEqual(space.rounds);
    const recorded = flowReducer(loaded, {
      type: "ROUND_COMMAND",
      projectId: "p1",
      command: {
        type: "record-check-in",
        checkpoint: "72h",
        tried: 1,
        roundId: "r1",
        revision: head(space).revision,
        at: iso(72),
      },
    });
    expect(recorded.workspace.rounds![0].checkIns).toHaveLength(2);
  });
});

describe("round check-ins: persisted data", () => {
  const recorded = () => {
    const early = ok(
      handedOver("self-checked"),
      { type: "record-check-in", checkpoint: "early", note: NOTE },
      iso(2)
    );
    const day = ok(
      early,
      { type: "record-check-in", checkpoint: "24h", replies: 2 },
      iso(24)
    );
    return ok(
      day,
      { type: "record-check-in", checkpoint: "72h", replies: 0, tried: 0 },
      iso(73)
    );
  };
  const reload = (rounds: unknown) => normalizeRounds(JSON.parse(JSON.stringify(rounds)));

  it("round-trips what the machine produced", () => {
    expect(reload(recorded().rounds)).toEqual(recorded().rounds);
    expect(reload(confirmed().rounds)[0]).not.toHaveProperty("checkIns");
  });

  it("drops invalid numbers instead of reading them as zero", () => {
    const raw = JSON.parse(JSON.stringify(recorded().rounds));
    raw[0].checkIns = [
      { checkpoint: "24h", recordedAt: iso(24), replies: "7", tried: -3, note: NOTE },
      { checkpoint: "72h", recordedAt: iso(72), replies: null, tried: 1.5 },
    ];
    const [round] = normalizeRounds(raw);
    // The 72h entry held nothing valid, so it is not a record at all.
    expect(round.checkIns).toEqual([
      { checkpoint: "24h", recordedAt: iso(24), note: NOTE },
    ]);
  });

  it("drops entries the machine could not have recorded", () => {
    const raw = JSON.parse(JSON.stringify(recorded().rounds));
    raw[0].checkIns = [
      { checkpoint: "24h", recordedAt: iso(24, -1), replies: 1 }, // before it opened
      { checkpoint: "24h", recordedAt: iso(30), replies: 2 },
      { checkpoint: "24h", recordedAt: iso(31), replies: 3 }, // a second 24h
      { checkpoint: "early", recordedAt: iso(40), replies: 4 }, // early after 24h
      { checkpoint: "week", recordedAt: iso(80), replies: 5 },
      { checkpoint: "72h", recordedAt: "nope", replies: 6 },
      "junk",
    ];
    expect(normalizeRounds(raw)[0].checkIns).toEqual([
      { checkpoint: "24h", recordedAt: iso(30), replies: 2 },
    ]);
    raw[0].checkIns = { checkpoint: "24h" };
    expect(normalizeRounds(raw)[0]).not.toHaveProperty("checkIns");
  });

  it("keeps no check-in and no sent record on a round that was never handed over", () => {
    const raw = JSON.parse(JSON.stringify(confirmed("self-checked").rounds));
    raw[0].checkIns = [{ checkpoint: "24h", recordedAt: iso(30), replies: 2 }];
    expect(normalizeRounds(raw)[0]).not.toHaveProperty("checkIns");
    raw[0].handoff = { sentAt: "yesterday" };
    expect(normalizeRounds(raw)[0]).not.toHaveProperty("handoff");
    raw[0].handoff = { sentAt: iso(0) };
    raw[0].status = "draft";
    const [draft] = normalizeRounds(raw);
    expect(draft).not.toHaveProperty("handoff");
    expect(draft).not.toHaveProperty("checkIns");
  });

  it("loads with the workspace without a schema bump and exports as entered", () => {
    const workspace = {
      experiments: [],
      taskLog: [],
      rounds: recorded().rounds,
    } as WorkspaceState;
    const draft = migrateDraft(
      JSON.parse(JSON.stringify({ schemaVersion: 14, workspace }))
    )!;
    expect(DRAFT_SCHEMA_VERSION).toBe(14);
    expect(draft.workspace!.rounds).toEqual(workspace.rounds);
    const snapshot = {
      profile: DEMO_PROJECT.profile,
      workspace,
    } as unknown as Parameters<typeof toMarkdown>[0];
    const md = toMarkdown(snapshot);
    expect(md).toContain(`you recorded it as sent ${iso(0)}`);
    expect(md).toContain(`- Early note (you recorded it ${iso(2)}): Replies: not entered`);
    expect(md).toContain(
      `- 24h check-in (you recorded it ${iso(24)}): Replies: 2 · Tried it: not entered`
    );
    expect(md).toContain(
      `- 72h check-in (you recorded it ${iso(73)}): Replies: 0 · Tried it: 0`
    );
    expect(md).toContain(NOTE);
    expect(JSON.parse(toJson(snapshot)).workspace.rounds[0].checkIns).toEqual(
      head(recorded()).checkIns
    );
    expect(
      toMarkdown({ ...snapshot, workspace: { ...workspace, rounds: confirmed().rounds } })
    ).toContain("One-to-one message: not recorded as sent");
  });

  it("never reaches Copilot, the mirror tables or analytics", async () => {
    const rounds = recorded().rounds;
    const body = {
      workspace: { experiments: [], taskLog: [], rounds },
    } as unknown as CopilotRequest;
    const bounded = JSON.stringify(boundedCopilotRequest(body));
    expect(bounded).not.toContain(NOTE);
    expect(bounded).not.toContain("checkIns");
    expect(bounded).not.toContain("sentAt");

    resetWorkspaceTableCache();
    const writes: unknown[] = [];
    const result = { data: null, error: null };
    const client = {
      from: () => ({
        select: () => ({ limit: async () => ({ data: [], error: null }) }),
        upsert(rows: unknown) {
          writes.push(rows);
          return {
            select: () => ({ single: async () => ({ data: { id: "c1" }, error: null }) }),
            then: (resolve: (value: typeof result) => unknown) =>
              Promise.resolve(result).then(resolve),
          };
        },
      }),
    } as unknown as SupabaseClient;
    await syncWorkspaceTables(client, "user-1", "project-1", {
      workspace: { experiments: [], taskLog: [], rounds },
      profile: DEMO_PROJECT.profile,
      launchDate: "",
    });
    expect(writes.length).toBeGreaterThan(0);
    expect(JSON.stringify(writes)).not.toContain(NOTE);
    expect(JSON.stringify(writes)).not.toContain("checkIns");

    expect(
      safeProductEventProperties({ checkpoint: "24h", note: NOTE, replies: 2, tried: 1 })
    ).toEqual({ checkpoint: "24h" });
  });
});

describe("round check-ins: the Today status row", () => {
  const status = (space: Space, at: string) => roundStatus(space.rounds, new Date(at));

  it("keeps the earlier states", () => {
    expect(status({}, iso(0))).toEqual({ text: "Not started", attention: false });
    expect(status(confirmed(), iso(0))).toEqual({
      text: "Not copied yet",
      attention: true,
    });
    expect(status(confirmed("self-checked"), iso(0))).toEqual({
      text: "Confirmed, one-to-one only",
      attention: false,
    });
  });

  it("says when a check-in is due, on the boundary", () => {
    const space = handedOver();
    expect(status(space, iso(24, -1))).toEqual({
      text: "Posted by you · 24h check-in in 1m",
      attention: false,
    });
    expect(status(space, iso(24))).toEqual({ text: "24h check-in due", attention: true });
    const day = ok(
      space,
      { type: "record-check-in", checkpoint: "24h", replies: 1 },
      iso(24)
    );
    expect(status(day, iso(72, -1))).toEqual({
      text: "24h check-in recorded · 72h check-in in 1m",
      attention: false,
    });
    expect(status(day, iso(72))).toEqual({ text: "72h check-in due", attention: true });
    const done = ok(
      day,
      { type: "record-check-in", checkpoint: "72h", replies: 1 },
      iso(72)
    );
    expect(status(done, iso(200))).toEqual({
      text: "Both check-ins recorded",
      attention: false,
    });
  });

  it("names a sent one-to-one round and still asks for an unposted public post", () => {
    expect(status(handedOver("self-checked"), iso(1))).toEqual({
      text: "Sent by you · 24h check-in in 23h",
      attention: false,
    });
    const sentOnly = ok(
      confirmed("public"),
      { type: "mark-sent", confirmed: true },
      iso(0)
    );
    expect(status(sentOnly, iso(1)).attention).toBe(true);
  });

  it("names an archived invitation's open check-in quietly and never over an open one", () => {
    const archived = ok(handedOver(), { type: "archive" }, iso(1));
    expect(status(archived, iso(2))).toEqual({
      text: "No open invitation",
      attention: false,
    });
    expect(status(archived, iso(24))).toEqual({
      text: "No open invitation · 24h check-in open on an earlier one",
      attention: false,
    });
    // A new draft is what the row is about, however long the old check-in waits.
    const next = applyRoundCommand(
      archived,
      {
        type: "start",
        id: "r2",
        at: iso(200),
        change: "Failed runs can now be retried from the dashboard.",
        availability: "public",
        audience: "People who run nightly cron jobs",
        tryAction: "Retry one failed run",
        question: "Did the retry do what you expected?",
      },
      context
    );
    if (!next.ok) throw new Error(next.refusal);
    expect(status(next.next, iso(201))).toEqual({
      text: "Wording not written yet",
      attention: true,
    });
  });

  it("names the newest archived invitation when two have an open check-in", () => {
    const first = ok(handedOver(), { type: "archive" }, iso(1));
    const started = applyRoundCommand(
      first,
      {
        type: "start",
        id: "r2",
        at: iso(50),
        change: "Failed runs can now be retried from the dashboard.",
        availability: "self-checked",
        audience: "People who run nightly cron jobs",
        tryAction: "Retry one failed run",
        question: "Did the retry do what you expected?",
      },
      context
    );
    if (!started.ok) throw new Error(started.refusal);
    const written = ok(
      started.next,
      { type: "edit-invitation", field: "directMessage", text: DM },
      iso(50)
    );
    const sent = ok(
      ok(written, { type: "confirm", confirmed: true }, iso(50)),
      { type: "mark-sent", confirmed: true },
      iso(50)
    );
    const both = ok(sent, { type: "archive" }, iso(51));
    // Older: 24h and 72h open. Newer: only 24h open. The newer one is named.
    expect(status(both, iso(100))).toEqual({
      text: "No open invitation · 24h check-in open on an earlier one",
      attention: false,
    });
    const closed = ok(
      both,
      { type: "record-check-in", checkpoint: "24h", notChecked: true },
      iso(100)
    );
    // With the newer one closed, the older invitation's first open check-in shows.
    expect(status(closed, iso(100)).text).toBe(
      "No open invitation · 24h check-in open on an earlier one"
    );
    expect(status(closed, iso(130)).text).toBe(
      "No open invitation · 72h check-in open on an earlier one"
    );
  });

  it("says not checked instead of recorded", () => {
    const skipped = ok(
      handedOver(),
      { type: "record-check-in", checkpoint: "24h", notChecked: true },
      iso(30)
    );
    expect(status(skipped, iso(31))).toEqual({
      text: "24h not checked · 72h check-in in 1d 17h",
      attention: false,
    });
    const one = ok(
      skipped,
      { type: "record-check-in", checkpoint: "72h", replies: 1 },
      iso(80)
    );
    expect(status(one, iso(81)).text).toBe("Check-ins closed · 1 not checked");
    const neither = ok(
      skipped,
      { type: "record-check-in", checkpoint: "72h", notChecked: true },
      iso(80)
    );
    expect(status(neither, iso(81))).toEqual({
      text: "Check-ins closed · neither checked",
      attention: false,
    });
  });
});

describe("round check-ins: closing one without an observation", () => {
  const skip = { type: "record-check-in", checkpoint: "24h", notChecked: true } as const;

  it("records no numbers, so it can never read as zero", () => {
    const space = ok(handedOver(), skip, iso(30));
    const [entry] = head(space).checkIns!;
    expect(entry).toEqual({ checkpoint: "24h", recordedAt: iso(30), notChecked: true });
    expect(roundCheckInSummary(entry)).toBe("Not checked");
    expect(states(space, iso(31))).toEqual(["recorded", "not-due"]);
    expect(normalizeRounds(JSON.parse(JSON.stringify(space.rounds)))).toEqual(space.rounds);
    const md = toMarkdown({
      profile: DEMO_PROJECT.profile,
      workspace: { experiments: [], taskLog: [], rounds: space.rounds },
    } as unknown as Parameters<typeof toMarkdown>[0]);
    expect(md).toContain(`- 24h check-in (you recorded it ${iso(30)}): Not checked`);
    expect(md).not.toContain("Replies: 0");
    // Closed is closed: it is not rewritten into an observation afterwards.
    expect(
      refusal(space, { type: "record-check-in", checkpoint: "24h", replies: 0 }, iso(31))
    ).toMatch(/already recorded/);
  });

  it("is only for a check-in that is open, and never mixed with an observation", () => {
    const space = handedOver();
    expect(refusal(space, skip, iso(24, -1))).toMatch(/not open yet/);
    expect(
      refusal(
        space,
        { type: "record-check-in", checkpoint: "early", notChecked: true },
        iso(2)
      )
    ).toMatch(/early note needs something you saw/);
    expect(refusal(space, { ...skip, replies: 0 }, iso(30))).toMatch(
      /records no observation/
    );
    expect(refusal(space, { ...skip, note: "two replies" }, iso(30))).toMatch(
      /records no observation/
    );
  });

  it("loads hand-edited JSON without inventing or losing an observation", () => {
    const raw = JSON.parse(JSON.stringify(ok(handedOver(), skip, iso(30)).rounds));
    raw[0].checkIns = [
      { checkpoint: "early", recordedAt: iso(1), notChecked: true },
      { checkpoint: "24h", recordedAt: iso(30), notChecked: true, replies: 2 },
      { checkpoint: "72h", recordedAt: iso(80), notChecked: "yes" },
    ];
    expect(normalizeRounds(raw)[0].checkIns).toEqual([
      { checkpoint: "24h", recordedAt: iso(30), replies: 2 },
    ]);
  });
});

describe("round check-ins: a typed count", () => {
  it.each(["-5", "1e3", "0x10", "2.5", "+3", "a few", "1,2", "12 replies", "1000001"])(
    "refuses %j instead of reading it as some other number",
    (typed) => expect(parseCheckInCount(typed)).toEqual({ ok: false })
  );

  it("reads plain whole numbers and leaves empty as not entered", () => {
    expect(parseCheckInCount("")).toEqual({ ok: true });
    expect(parseCheckInCount("   ")).toEqual({ ok: true });
    expect(parseCheckInCount("0")).toEqual({ ok: true, value: 0 });
    expect(parseCheckInCount(" 12 ")).toEqual({ ok: true, value: 12 });
    expect(parseCheckInCount("1,200")).toEqual({ ok: true, value: 1200 });
    expect(parseCheckInCount("1 200")).toEqual({ ok: true, value: 1200 });
    expect(parseCheckInCount("12000")).toEqual({ ok: true, value: 12000 });
  });
});

describe("round check-ins: the clock and the handoff record", () => {
  it("keeps the first clock when a later record carries an earlier time", () => {
    const sent = ok(confirmed("public"), { type: "mark-sent", confirmed: true }, iso(0));
    const early = ok(
      sent,
      { type: "record-check-in", checkpoint: "early", replies: 1 },
      iso(2)
    );
    const day = ok(
      early,
      { type: "record-check-in", checkpoint: "24h", replies: 2 },
      iso(24)
    );
    const posted = ok(day, { type: "mark-posted", confirmed: true }, iso(-5));
    expect(head(posted).handoff).toMatchObject({ sentAt: iso(0), postedAt: iso(0) });
    expect(roundHandedOverAt(head(posted))).toBe(iso(0));
    expect(head(posted).checkIns).toHaveLength(2);
    expect(normalizeRounds(JSON.parse(JSON.stringify(posted.rounds)))).toEqual(
      posted.rounds
    );
    // The same holds the other way round.
    const first = ok(confirmed("public"), { type: "mark-posted", confirmed: true }, iso(0));
    const then = ok(first, { type: "mark-sent", confirmed: true }, iso(-5));
    expect(head(then).handoff).toMatchObject({ postedAt: iso(0), sentAt: iso(0) });
  });

  it("keeps a correct handoff when a later record comes from a clock that is behind", () => {
    // Sent at T0; the next records come from a device 30 and 80 hours behind.
    const sent = handedOver("self-checked");
    for (const behind of [-30, -80]) {
      const noted = ok(
        sent,
        { type: "record-check-in", checkpoint: "early", note: NOTE },
        iso(behind)
      );
      expect(head(noted).handoff).toEqual({ sentAt: iso(0) });
      expect(
        refusal(noted, { type: "record-check-in", checkpoint: "24h", replies: 1 }, iso(1))
      ).toMatch(/not open yet/);
      expect(
        refusal(noted, { type: "record-check-in", checkpoint: "72h", replies: 1 }, iso(2))
      ).toMatch(/not open yet/);
    }
    // Nor does a second handoff record rewrite the first.
    const posted = ok(
      confirmed("public"),
      { type: "mark-posted", confirmed: true },
      iso(0)
    );
    const both = ok(posted, { type: "mark-sent", confirmed: true }, iso(-30));
    expect(head(both).handoff).toMatchObject({ postedAt: iso(0), sentAt: iso(0) });
  });

  it("keeps a handoff that is ahead by less than 30 days, however it got there", () => {
    const ahead = ok(
      confirmed("self-checked"),
      { type: "mark-sent", confirmed: true },
      new Date(T0 + HANDOFF_IMPLAUSIBLE_MS).toISOString()
    );
    expect(roundClockAhead(head(ahead), new Date(T0))).toBe(false);
    const noted = ok(
      ahead,
      { type: "record-check-in", checkpoint: "early", note: NOTE },
      iso(0)
    );
    expect(head(noted).handoff).toEqual(head(ahead).handoff);
  });

  it("restarts the count from an early note when the handoff is years ahead", () => {
    const sent = ok(
      confirmed("self-checked"),
      { type: "mark-sent", confirmed: true },
      YEARS
    );
    expect(roundClockAhead(head(sent), new Date(T0))).toBe(true);
    // A check-in that is not open yet is refused and corrects nothing.
    expect(
      refusal(sent, { type: "record-check-in", checkpoint: "24h", replies: 1 }, iso(0))
    ).toMatch(/not open yet/);
    const noted = ok(
      sent,
      { type: "record-check-in", checkpoint: "early", note: NOTE },
      iso(5)
    );
    // The count starts at the note, not earlier: 24h after it and no sooner.
    expect(head(noted).handoff).toEqual({ sentAt: iso(5) });
    expect(roundClockAhead(head(noted), new Date(T0))).toBe(false);
    expect(
      refusal(
        noted,
        { type: "record-check-in", checkpoint: "24h", replies: 1 },
        iso(29, -1)
      )
    ).toMatch(/not open yet/);
    const day = ok(
      noted,
      { type: "record-check-in", checkpoint: "24h", replies: 1 },
      iso(29)
    );
    expect(normalizeRounds(JSON.parse(JSON.stringify(day.rounds)))).toEqual(day.rounds);
  });

  it("corrects both handoff times when the other handoff is recorded", () => {
    const sent = ok(confirmed("public"), { type: "mark-sent", confirmed: true }, YEARS);
    const posted = ok(sent, { type: "mark-posted", confirmed: true }, iso(0));
    expect(head(posted).handoff).toMatchObject({ sentAt: iso(0), postedAt: iso(0) });
    // The same the other way round, with the posted time being the wrong one.
    const first = ok(confirmed("public"), { type: "mark-posted", confirmed: true }, YEARS);
    const then = ok(first, { type: "mark-sent", confirmed: true }, iso(0));
    expect(head(then).handoff).toMatchObject({ postedAt: iso(0), sentAt: iso(0) });
    expect(head(then).handoff!.postedText).toBe(POST);
    expect(normalizeRounds(JSON.parse(JSON.stringify(then.rounds)))).toEqual(then.rounds);
  });

  it("never puts a handoff before the confirmation, and keeps one a check-in relies on", () => {
    // confirmed() is stamped an hour before T0: a record older than that is no proof.
    const sent = ok(
      confirmed("self-checked"),
      { type: "mark-sent", confirmed: true },
      YEARS
    );
    const before = ok(
      sent,
      { type: "record-check-in", checkpoint: "early", note: NOTE },
      iso(-1, -1)
    );
    expect(head(before).handoff).toEqual({ sentAt: YEARS });
    // With an entry recorded against it, the time stays for good.
    expect(roundClockAhead(head(before), new Date(T0))).toBe(false);
    const again = ok(
      before,
      { type: "record-check-in", checkpoint: "early", replies: 1 },
      iso(3)
    );
    expect(head(again).handoff).toEqual({ sentAt: YEARS });
    expect(normalizeRounds(JSON.parse(JSON.stringify(again.rounds)))).toEqual(again.rounds);
  });

  it("never moves updatedAt backwards when a command carries an earlier time", () => {
    const sent = ok(confirmed("public"), { type: "mark-sent", confirmed: true }, iso(0));
    const posted = ok(sent, { type: "mark-posted", confirmed: true }, iso(-5));
    expect(head(posted).updatedAt).toBe(iso(0));
    expect(head(posted).revision).toBe(head(sent).revision + 1);
    const later = ok(posted, { type: "archive" }, iso(3));
    expect(head(later).updatedAt).toBe(iso(3));
    expect(normalizeRounds(JSON.parse(JSON.stringify(later.rounds)))).toEqual(later.rounds);
  });

  it("holds its clock rules over seeded random commands, clock jumps and reloads", () => {
    // mulberry32: the same sequences on every run.
    let seed = 0x5eed1234;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
    const steps: Step[] = [
      { type: "mark-sent", confirmed: true },
      { type: "mark-posted", confirmed: true },
      { type: "mark-copied" },
      { type: "record-check-in", checkpoint: "early", replies: 1 },
      { type: "record-check-in", checkpoint: "24h", replies: 2 },
      { type: "record-check-in", checkpoint: "72h", notChecked: true },
      { type: "archive" },
    ];
    const due = { "24h": 24 * HOUR, "72h": 72 * HOUR } as const;
    let corrections = 0;
    let scheduled = 0;
    for (let run = 0; run < 1500; run += 1) {
      let space = confirmed(run % 2 ? "public" : "self-checked");
      const confirmedMs = Date.parse(head(space).confirmedAt!);
      let real = T0;
      let earliest = Infinity;
      for (let step = 0; step < 24; step += 1) {
        real += random() * 40 * HOUR;
        // The device is up to 100 hours off either way; now and then by years.
        const skew =
          (random() * 200 - 100) * HOUR + (random() < 0.06 ? 3 * 365 * 24 * HOUR : 0);
        const at = new Date(Math.round(real + skew)).toISOString();
        const before = head(space);
        const was = roundHandedOverAt(before);
        const result = send(space, pick(steps), at);
        if (result.ok) space = result.next;
        if (random() < 0.2) {
          const reloaded = normalizeRounds(JSON.parse(JSON.stringify(space.rounds)));
          expect(reloaded).toEqual(space.rounds);
          space = { rounds: reloaded };
        }
        const round = head(space);
        const handedOverAt = roundHandedOverAt(round);
        if (!handedOverAt) continue;
        const now = Date.parse(handedOverAt);
        if (was && now < Date.parse(was)) {
          // The only way back: an unbelievable time, to this record's own moment.
          corrections += 1;
          expect(Date.parse(was) - Date.parse(at)).toBeGreaterThan(HANDOFF_IMPLAUSIBLE_MS);
          expect(handedOverAt).toBe(at);
          expect(now).toBeGreaterThanOrEqual(confirmedMs);
          expect(before.checkIns ?? []).toEqual([]);
        }
        earliest = Math.min(earliest, now);
        for (const entry of round.checkIns ?? []) {
          if (entry.checkpoint === "early") continue;
          scheduled += 1;
          expect(Date.parse(entry.recordedAt)).toBeGreaterThanOrEqual(
            earliest + due[entry.checkpoint]
          );
        }
      }
    }
    // The run reached both things it guards.
    expect(corrections).toBeGreaterThan(20);
    expect(scheduled).toBeGreaterThan(2000);
  });

  it("adds the sent record to the posted one instead of replacing it", () => {
    const posted = ok(
      confirmed("public"),
      { type: "mark-posted", confirmed: true, url: "https://x.com/me/status/1" },
      iso(0)
    );
    const both = ok(posted, { type: "mark-sent", confirmed: true }, iso(3));
    expect(head(both).handoff).toEqual({
      postedAt: iso(0),
      postedText: POST,
      postUrl: "https://x.com/me/status/1",
      sentAt: iso(3),
    });
  });

  it("re-reads the one-to-one message against the facts before recording it as sent", () => {
    const claim = "10k users switched to this dashboard last week.";
    const supported = {
      ...context,
      facts: [
        ...DEMO_PROJECT.facts,
        {
          ...DEMO_PROJECT.facts[0],
          id: "f-traction",
          claim,
          evidence: claim,
          status: "user-confirmed" as const,
        },
      ],
    };
    const apply = (space: Space, step: Step, ctx: RoundContext) =>
      applyRoundCommand(
        space,
        {
          ...step,
          roundId: head(space).id,
          revision: head(space).revision,
          at: iso(0),
        } as RoundCommand,
        ctx
      );
    const reopened = ok(confirmed("self-checked"), { type: "reopen" }, iso(-1));
    const edited = apply(
      reopened,
      {
        type: "edit-invitation",
        field: "directMessage",
        text: `${claim} Does this view show you the run?`,
      },
      supported
    );
    if (!edited.ok) throw new Error(edited.refusal);
    const again = apply(edited.next, { type: "confirm", confirmed: true }, supported);
    if (!again.ok) throw new Error(again.refusal);
    // The fact behind the number is gone by the time the founder records it.
    expect(apply(again.next, { type: "mark-sent", confirmed: true }, context)).toEqual({
      ok: false,
      refusal: expect.stringMatching(/^Fix this first: /),
    });
    expect(apply(again.next, { type: "mark-sent", confirmed: true }, supported).ok).toBe(
      true
    );
  });
});
