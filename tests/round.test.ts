import { describe, expect, it } from "vitest";
import { boundedCopilotRequest } from "@/lib/api";
import { DEMO_PROJECT } from "@/lib/demo";
import { toMarkdown } from "@/lib/export";
import { migrateDraft } from "@/lib/storage";
import {
  ROUND_LIMITS,
  activeRound,
  applyRoundCommand,
  normalizeRounds,
  roundIssues,
  type RoundCommand,
  type RoundContext,
  type RoundInputs,
} from "@/lib/round";
import { flowReducer, initialFlowState, roundContext } from "@/hooks/launchFlowReducer";
import type { CopilotRequest, Round, WorkspaceState } from "@/lib/types";

const at = "2026-12-27T10:00:00.000Z";
const later = "2026-12-27T11:00:00.000Z";
const context: RoundContext = {
  facts: DEMO_PROJECT.facts,
  profile: DEMO_PROJECT.profile,
  contextKey: "ctx-1",
};
type Space = Pick<WorkspaceState, "rounds" | "weeklyTask" | "weeklyTaskHistory">;
const run = (space: Space, command: RoundCommand, ctx = context) =>
  applyRoundCommand(space, command, ctx);
const ok = (space: Space, command: RoundCommand, ctx = context): Space => {
  const result = run(space, command, ctx);
  if (!result.ok) throw new Error(result.refusal);
  return { ...space, ...result.next };
};
const refusal = (space: Space, command: RoundCommand, ctx = context) => {
  const result = run(space, command, ctx);
  return result.ok ? "" : result.refusal;
};

const inputs = {
  change: "The dashboard now shows which cron job failed last night.",
  availability: "public" as const,
  audience: "People who run nightly cron jobs",
  tryAction: "Open the dashboard and check last night's runs",
  question: "Was the failed run easy to find?",
};
const start = (over: Partial<RoundInputs> = {}): Space =>
  ok({}, { type: "start", id: "r1", at, ...inputs, ...over });
const head = (space: Space): Round => space.rounds!.at(-1)!;
const bound = (space: Space) => ({
  roundId: head(space).id,
  revision: head(space).revision,
  at: later,
});
const POST = "The dashboard now shows which cron job failed last night. Open it and check.";
const DM =
  "You said your nightly job failed without a word. Does this view show you the run?";
const drafted = (space = start()): Space =>
  ok(space, {
    type: "invitation-received",
    contextKey: "ctx-1",
    publicPost: POST,
    directMessage: DM,
    followUp: "Thanks for trying it. What was missing?",
    factIds: [DEMO_PROJECT.facts[0].id, "not-a-fact"],
    ...bound(space),
  });
const confirmed = (space = drafted()): Space =>
  ok(space, { type: "confirm", confirmed: true, ...bound(space) });

describe("round: starting", () => {
  it("starts one draft round from the founder's five answers", () => {
    const round = head(start());
    expect(round).toMatchObject({ status: "draft", revision: 0, ...inputs });
    expect(round.invitation).toBeUndefined();
  });

  it("refuses a second open round and says why", () => {
    expect(refusal(start(), { type: "start", id: "r2", at, ...inputs })).toMatch(
      /already open/
    );
  });

  it("refuses thin answers with the missing piece named", () => {
    expect(refusal({}, { type: "start", id: "r1", at, ...inputs, change: "x" })).toMatch(
      /what changed/
    );
    expect(refusal({}, { type: "start", id: "r1", at, ...inputs, audience: " " })).toMatch(
      /who should try/
    );
    expect(refusal({}, { type: "start", id: "r1", at: "nope", ...inputs })).toMatch(
      /valid time/
    );
  });

  it("links only a weekly task the founder marked verified, with a title copy", () => {
    const space: Space = {
      weeklyTaskHistory: [
        {
          id: "t1",
          title: "Show failed runs",
          kind: "product-improvement",
          outcome: "verified",
          endedAt: at,
        },
        {
          id: "t2",
          title: "Dropped idea",
          kind: "validate-demand",
          outcome: "abandoned",
          endedAt: at,
        },
      ],
    };
    const linked = ok(space, {
      type: "start",
      id: "r1",
      at,
      ...inputs,
      originTaskId: "t1",
    });
    expect(head(linked).origin).toEqual({
      kind: "weekly-task",
      taskId: "t1",
      taskTitle: "Show failed runs",
    });
    expect(
      refusal(space, { type: "start", id: "r1", at, ...inputs, originTaskId: "t2" })
    ).toMatch(/marked verified/);
    // Several rounds may announce the same task.
    const archived = ok(confirmed(drafted(linked)), {
      type: "archive",
      ...bound(confirmed(drafted(linked))),
    });
    const second = ok(archived, {
      type: "start",
      id: "r2",
      at: later,
      ...inputs,
      originTaskId: "t1",
    });
    expect(second.rounds!.map((r) => r.origin?.taskId)).toEqual(["t1", "t1"]);
  });
});

describe("round: wording", () => {
  it("keeps agent wording only for the product version it was requested for", () => {
    const space = start();
    expect(
      refusal(space, {
        type: "invitation-received",
        contextKey: "ctx-old",
        directMessage: DM,
        factIds: [],
        ...bound(space),
      })
    ).toMatch(/facts or goal changed/);
    const round = head(drafted());
    expect(round.invitation).toMatchObject({ source: "agent", publicPost: POST });
    expect(round.invitation!.factIds).toEqual([DEMO_PROJECT.facts[0].id]);
    expect(round.revision).toBe(1);
  });

  it("never keeps a public post for a change nobody can reach yet", () => {
    const space = drafted(start({ availability: "self-checked" }));
    expect(head(space).invitation!.publicPost).toBeUndefined();
    expect(
      refusal(space, {
        type: "edit-invitation",
        field: "publicPost",
        text: POST,
        ...bound(space),
      })
    ).toMatch(/not public yet/);
  });

  it("does not let a late agent draft overwrite the founder's own words", () => {
    let space = drafted();
    space = ok(space, {
      type: "edit-invitation",
      field: "directMessage",
      text: "My own words about the failed run view. Did it help?",
      ...bound(space),
    });
    expect(head(space).invitation!.source).toBe("founder");
    expect(
      refusal(space, {
        type: "invitation-received",
        contextKey: "ctx-1",
        directMessage: DM,
        factIds: [],
        ...bound(space),
      })
    ).toMatch(/edited this invitation yourself/);
  });

  it("lets the founder write everything by hand, with no model at all", () => {
    let space = start();
    expect(
      refusal(space, {
        type: "edit-invitation",
        field: "followUp",
        text: "Thanks!",
        ...bound(space),
      })
    ).toMatch(/one-to-one message first/);
    space = ok(space, {
      type: "edit-invitation",
      field: "directMessage",
      text: DM,
      ...bound(space),
    });
    expect(head(space).invitation).toEqual({
      directMessage: DM,
      source: "founder",
      factIds: [],
    });
    space = ok(space, {
      type: "edit-invitation",
      field: "publicPost",
      text: POST,
      ...bound(space),
    });
    space = ok(space, {
      type: "edit-invitation",
      field: "publicPost",
      text: "",
      ...bound(space),
    });
    expect("publicPost" in head(space).invitation!).toBe(false);
  });

  it("asks before changed details discard wording already written", () => {
    const space = drafted();
    const edit = { type: "edit-inputs" as const, ...inputs, audience: "Solo founders" };
    expect(refusal(space, { ...edit, discardInvitation: false, ...bound(space) })).toMatch(
      /discards the wording/
    );
    const next = ok(space, { ...edit, discardInvitation: true, ...bound(space) });
    expect(head(next).audience).toBe("Solo founders");
    expect(head(next).invitation).toBeUndefined();
  });

  it("refuses a command that carries an older revision", () => {
    const space = drafted();
    expect(
      refusal(space, {
        type: "confirm",
        confirmed: true,
        roundId: "r1",
        revision: 0,
        at: later,
      })
    ).toMatch(/changed since/);
  });
});

describe("round: confirming and the truth check", () => {
  it("needs the founder's explicit yes and freezes the cited facts", () => {
    const space = drafted();
    expect(refusal(space, { type: "confirm", confirmed: false, ...bound(space) })).toMatch(
      /read every word/
    );
    const round = head(confirmed(space));
    expect(round.status).toBe("confirmed");
    expect(round.confirmedAt).toBe(later);
    expect(round.frozenFacts).toEqual([
      { id: DEMO_PROJECT.facts[0].id, claim: DEMO_PROJECT.facts[0].claim },
    ]);
  });

  it("blocks an invented result, a placeholder and an over-long post", () => {
    const withPost = (text: string) => {
      const space = start();
      const a = ok(space, {
        type: "edit-invitation",
        field: "directMessage",
        text: DM,
        ...bound(space),
      });
      return ok(a, {
        type: "edit-invitation",
        field: "publicPost",
        text,
        ...bound(a),
      });
    };
    const invented = withPost("10k users already switched to this dashboard last week.");
    expect(
      refusal(invented, { type: "confirm", confirmed: true, ...bound(invented) })
    ).toMatch(/^Fix this first/);
    const placeholder = withPost("Hey [Name], the failed-run view is live. Take a look.");
    expect(
      roundIssues(head(placeholder), context.facts, context.profile).map((i) => i.field)
    ).toContain("publicPost");
    const long = withPost(`${"The failed run view is live. ".repeat(12)}Take a look.`);
    expect(head(long).invitation!.publicPost!.length).toBeGreaterThan(
      ROUND_LIMITS.publicPost
    );
    expect(refusal(long, { type: "confirm", confirmed: true, ...bound(long) })).toMatch(
      /^Fix this first/
    );
  });

  it("reads the one-to-one message in the founder's own voice", () => {
    const space = start();
    const a = ok(space, {
      type: "edit-invitation",
      field: "directMessage",
      text: "I built the failed-run view after you said your job died quietly. Does it show the run?",
      ...bound(space),
    });
    expect(roundIssues(head(a), context.facts, context.profile)).toEqual([]);
  });

  it("locks a confirmed invitation until it is reopened", () => {
    const space = confirmed();
    expect(
      refusal(space, {
        type: "edit-invitation",
        field: "directMessage",
        text: "Different",
        ...bound(space),
      })
    ).toMatch(/Reopen it/);
    const reopened = ok(space, { type: "reopen", ...bound(space) });
    expect(head(reopened)).toMatchObject({ status: "draft" });
    expect(head(reopened).confirmedAt).toBeUndefined();
    expect(head(reopened).frozenFacts).toBeUndefined();
  });
});

describe("round: handoff is the founder's report", () => {
  it("records copied and opened once, and neither means posted", () => {
    let space = confirmed();
    expect(refusal(drafted(), { type: "mark-copied", ...bound(drafted()) })).toMatch(
      /Confirm the invitation/
    );
    space = ok(space, { type: "mark-copied", ...bound(space) });
    space = ok(space, { type: "mark-opened", ...bound(space) });
    const revision = head(space).revision;
    space = ok(space, { type: "mark-copied", ...bound(space), at: "2026-12-28T00:00:00Z" });
    expect(head(space).revision).toBe(revision);
    expect(head(space).handoff).toEqual({ copiedAt: later, openedAt: later });
    expect(head(space).handoff!.postedAt).toBeUndefined();
  });

  it("records posted only on an explicit yes, with a text snapshot and a safe link", () => {
    const space = confirmed();
    expect(
      refusal(space, { type: "mark-posted", confirmed: false, ...bound(space) })
    ).toMatch(/posted it yourself/);
    expect(
      refusal(space, {
        type: "mark-posted",
        confirmed: true,
        url: "javascript:alert(1)",
        ...bound(space),
      })
    ).toMatch(/full link/);
    const posted = ok(space, {
      type: "mark-posted",
      confirmed: true,
      url: "https://x.com/me/status/1",
      ...bound(space),
    });
    expect(head(posted).handoff).toEqual({
      postedAt: later,
      postedText: POST,
      postUrl: "https://x.com/me/status/1",
    });
    expect(refusal(posted, { type: "reopen", ...bound(posted) })).toMatch(
      /kept as it was posted/
    );
    expect(
      refusal(posted, { type: "mark-posted", confirmed: true, ...bound(posted) })
    ).toMatch(/already recorded/);
  });

  it("has nothing to record as posted when the invitation is one-to-one only", () => {
    const space = confirmed(drafted(start({ availability: "self-checked" })));
    expect(
      refusal(space, { type: "mark-posted", confirmed: true, ...bound(space) })
    ).toMatch(/no public post/);
  });

  it("archives a confirmed round and simply drops an unconfirmed draft", () => {
    const dropped = ok(start(), { type: "archive", ...bound(start()) });
    expect(dropped.rounds).toEqual([]);
    const space = confirmed();
    const archived = ok(space, { type: "archive", ...bound(space) });
    expect(head(archived)).toMatchObject({ status: "archived", archivedAt: later });
    expect(activeRound(archived.rounds)).toBeUndefined();
    expect(refusal(archived, { type: "mark-copied", ...bound(archived) })).toMatch(
      /archived/
    );
  });
});

describe("round: persisted data", () => {
  it("round-trips what the machine produced", () => {
    const space = confirmed();
    const posted = ok(space, { type: "mark-posted", confirmed: true, ...bound(space) });
    expect(normalizeRounds(JSON.parse(JSON.stringify(posted.rounds)))).toEqual(
      posted.rounds
    );
  });

  it("downgrades states the machine could not have produced", () => {
    const base = { id: "r1", ...inputs, createdAt: at, updatedAt: at };
    const [noWords] = normalizeRounds([{ ...base, status: "confirmed", confirmedAt: at }]);
    expect(noWords.status).toBe("draft");
    const [fakePost] = normalizeRounds([
      {
        ...base,
        status: "draft",
        invitation: { directMessage: DM, publicPost: POST, source: "agent", factIds: [] },
        handoff: { postedAt: at, postedText: POST },
      },
    ]);
    expect(fakePost.handoff).toBeUndefined();
    const [notPublic] = normalizeRounds([
      {
        ...base,
        availability: "code-complete",
        invitation: { directMessage: DM, publicPost: POST, source: "x", factIds: [1, "f"] },
      },
    ]);
    expect(notPublic.invitation).toEqual({
      directMessage: DM,
      source: "founder",
      factIds: ["f"],
    });
    const [badLink] = normalizeRounds([
      {
        ...base,
        status: "confirmed",
        confirmedAt: at,
        invitation: { directMessage: DM, publicPost: POST, source: "agent", factIds: [] },
        handoff: { postedAt: at, postedText: POST, postUrl: "javascript:alert(1)" },
      },
    ]);
    expect(badLink.handoff).toEqual({ postedAt: at, postedText: POST });
  });

  it("drops junk, duplicates and all but the newest open round", () => {
    const base = { ...inputs, createdAt: at, updatedAt: at };
    const rounds = normalizeRounds([
      null,
      { id: "a", ...base },
      { id: "a", ...base },
      { id: "b", ...base, availability: "shipped" },
      { id: "c", ...base, createdAt: "never" },
      { id: "d", ...base },
    ]);
    expect(rounds.map((r) => r.id)).toEqual(["d"]);
    expect(normalizeRounds("nope")).toEqual([]);
  });

  it("stamps schema v14 and leaves older saves without a rounds key", () => {
    const old = migrateDraft({
      schemaVersion: 13,
      url: "x.com",
      workspace: { experiments: [], taskLog: [] },
    })!;
    expect(old.schemaVersion).toBe(14);
    expect("rounds" in old.workspace!).toBe(false);
    const kept = migrateDraft({
      schemaVersion: 14,
      workspace: { experiments: [], taskLog: [], rounds: confirmed().rounds },
    })!;
    expect(kept.workspace!.rounds).toEqual(confirmed().rounds);
  });
});

describe("round: findings of the independent review", () => {
  const written = (post: string, over: Partial<RoundInputs> = {}, dm = DM) => {
    const space = start(over);
    const a = ok(space, {
      type: "edit-invitation",
      field: "directMessage",
      text: dm,
      ...bound(space),
    });
    return post
      ? ok(a, { type: "edit-invitation", field: "publicPost", text: post, ...bound(a) })
      : a;
  };

  it("treats the post as one post: paragraphs do not make a long one confirmable", () => {
    const paragraph = "The failed run view is live now for every nightly job you run.";
    const thread = written(
      [paragraph, paragraph, paragraph, paragraph, paragraph].join("\n\n")
    );
    expect(head(thread).invitation!.publicPost!.length).toBeGreaterThan(280);
    expect(refusal(thread, { type: "confirm", confirmed: true, ...bound(thread) })).toMatch(
      /Shorten the post to 280 characters/
    );
  });

  it("keeps an over-long post whole across a reload, still unconfirmable", () => {
    const long = `${"The failed run view is live now. ".repeat(12)}Take a look.`;
    const space = written(long);
    const reloaded = { rounds: normalizeRounds(JSON.parse(JSON.stringify(space.rounds))) };
    expect(head(reloaded).invitation!.publicPost).toBe(long);
    expect(
      refusal(reloaded, { type: "confirm", confirmed: true, ...bound(reloaded) })
    ).toMatch(/Shorten the post/);
  });

  it("lets a message say the change is not public yet, and only then", () => {
    const text =
      "The dashboard shows which job failed. It is not public yet. Was it easy to find?";
    const early = written("", { availability: "self-checked" }, text);
    expect(roundIssues(head(early), context.facts, context.profile)).toEqual([]);
    const open = written("", {}, text);
    expect(roundIssues(head(open), context.facts, context.profile)).not.toEqual([]);
  });

  it("names the contradiction when a public round says it is not public", () => {
    const said = "This says the change is not public, but you marked it as public.";
    for (const text of [
      "It's not public yet. The dashboard shows which job failed. Was it easy to find?",
      "The dashboard isn\u2019t released. Was the failed run easy to find?",
      "The failed run view is not yet public. Was it easy to find?",
    ]) {
      const open = written(text, {}, text);
      const fields = roundIssues(head(open), context.facts, context.profile)
        .filter((i) => i.issue === said)
        .map((i) => i.field);
      expect(fields).toEqual(["publicPost", "directMessage"]);
      const early = written("", { availability: "self-checked" }, text);
      expect(
        roundIssues(head(early), context.facts, context.profile).map((i) => i.issue)
      ).not.toContain(said);
    }
    const fine = written("", {}, "The failed run view is public now. Was it easy to find?");
    expect(
      roundIssues(head(fine), context.facts, context.profile).map((i) => i.issue)
    ).not.toContain(said);
  });

  it("refuses to confirm or record a post when there is no product to check against", () => {
    const blind = { ...context, profile: null };
    const space = written(POST);
    expect(
      refusal(space, { type: "confirm", confirmed: true, ...bound(space) }, blind)
    ).toMatch(/Analyze your product first/);
    const done = confirmed(space);
    expect(
      refusal(done, { type: "mark-posted", confirmed: true, ...bound(done) }, blind)
    ).toMatch(/Analyze your product first/);
  });

  it("drops a posted record whose text is not the confirmed post", () => {
    const space = confirmed();
    const posted = ok(space, { type: "mark-posted", confirmed: true, ...bound(space) });
    const raw = JSON.parse(JSON.stringify(posted.rounds));
    raw[0].handoff.postedText = "Totally different text";
    raw[0].revision = Infinity;
    const [round] = normalizeRounds(raw);
    expect(round.handoff?.postedAt).toBeUndefined();
    expect(round.revision).toBe(0);
  });

  it("never drops the open round to make room for archived ones", () => {
    const base = { ...inputs, createdAt: at, updatedAt: at };
    const archived = Array.from({ length: 12 }, (_, i) => ({
      ...base,
      id: `a${i}`,
      status: "archived",
      confirmedAt: at,
      archivedAt: at,
      invitation: { directMessage: DM, source: "founder", factIds: [] },
    }));
    const rounds = normalizeRounds([{ ...base, id: "open" }, ...archived]);
    expect(rounds).toHaveLength(ROUND_LIMITS.rounds);
    expect(rounds[0].id).toBe("open");
  });

  it("keeps invitations across a re-analysis, but not the example's", () => {
    const loaded = {
      ...initialFlowState,
      projectId: "p1",
      profile: DEMO_PROJECT.profile,
      facts: DEMO_PROJECT.facts,
      workspace: { ...initialFlowState.workspace, rounds: confirmed().rounds },
    };
    const analyzed = {
      type: "ANALYZED" as const,
      profile: DEMO_PROJECT.profile,
      facts: DEMO_PROJECT.facts,
      questions: [],
    };
    expect(flowReducer(loaded, analyzed).workspace.rounds).toHaveLength(1);
    expect(
      flowReducer({ ...loaded, demo: true }, analyzed).workspace.rounds
    ).toBeUndefined();
  });
});

describe("round: boundaries around the machine", () => {
  it("never sends rounds to Copilot", () => {
    const body = {
      workspace: { experiments: [], taskLog: [], rounds: confirmed().rounds },
    } as unknown as CopilotRequest;
    expect(boundedCopilotRequest(body).workspace!.rounds).toBeUndefined();
  });

  it("exports invitations and says plainly what was not recorded as posted", () => {
    const md = toMarkdown({
      profile: DEMO_PROJECT.profile,
      workspace: { experiments: [], taskLog: [], rounds: confirmed().rounds },
    } as unknown as Parameters<typeof toMarkdown>[0]);
    expect(md).toContain("## Invitations");
    expect(md).toContain("not recorded as posted");
  });

  it("exports the wording of an invitation, and says when it is not confirmed", () => {
    const markdown = (space: Space) =>
      toMarkdown({
        profile: DEMO_PROJECT.profile,
        workspace: { experiments: [], taskLog: [], rounds: space.rounds },
      } as unknown as Parameters<typeof toMarkdown>[0]);
    const draft = markdown(drafted());
    expect(draft).toContain(
      "  - Public post: not recorded as posted; draft wording, not confirmed:"
    );
    expect(draft).not.toContain("wording you confirmed");
    const md = markdown(confirmed());
    expect(md).toContain(
      [
        "  - Public post: not recorded as posted; wording you confirmed:",
        "",
        "    ```text",
        `    ${POST}`,
        "    ```",
        "",
        "  - One-to-one message: not recorded as sent; wording you confirmed:",
        "",
        "    ```text",
        `    ${DM}`,
        "    ```",
        "",
        "  - Follow-up: wording you confirmed:",
        "",
        "    ```text",
        "    Thanks for trying it. What was missing?",
        "    ```",
      ].join("\n")
    );
    expect(md).not.toContain("not confirmed");
    // A round with no public post names none.
    const quiet = markdown(
      ok(start({ availability: "self-checked" }), {
        type: "edit-invitation",
        field: "directMessage",
        text: DM,
        ...bound(start()),
      })
    );
    expect(quiet).toContain("  - Public post: not recorded as posted\n");
  });

  it("keeps founder-typed wording from breaking the exported document", () => {
    const hostile = [
      "# Not a heading",
      "one\r# after a lone carriage return\r\n# after both",
      "```",
      "## Still not a heading",
      "````",
      "",
      "- not a list of mine",
      "~~~",
    ].join("\n");
    const space = ok(start({ change: "The dashboard shows failed jobs.\n# Injected" }), {
      type: "edit-invitation",
      field: "directMessage",
      text: hostile,
      ...bound(start()),
    });
    const md = toMarkdown({
      profile: DEMO_PROJECT.profile,
      workspace: { experiments: [], taskLog: [], rounds: space.rounds },
    } as unknown as Parameters<typeof toMarkdown>[0]);
    const lines = md.split("\n");
    const from = lines.indexOf("## Invitations");
    const section = lines.slice(from + 1);
    // No line of the section starts a heading, and the fence outlasts the text.
    expect(section.filter((line) => /^#/.test(line))).toEqual([]);
    expect(md).toContain("- **The dashboard shows failed jobs. # Injected** (Draft;");
    const open = section.indexOf("    `````text");
    const close = section.indexOf("    `````", open + 1);
    expect(open).toBeGreaterThan(-1);
    expect(section.slice(open + 1, close)).toEqual(
      hostile.split(/\r\n?|\n/).map((line) => `    ${line}`)
    );
    expect(md).not.toMatch(/\r/);
    // Everything the founder typed sits inside the fence, indented.
    expect(section.slice(open, close + 1).every((line) => line.startsWith("    "))).toBe(
      true
    );
  });

  it("keeps a linked task title on one line in the export", () => {
    const [round] = confirmed().rounds!;
    const md = toMarkdown({
      profile: DEMO_PROJECT.profile,
      workspace: {
        experiments: [],
        taskLog: [],
        rounds: [
          {
            ...round,
            origin: {
              kind: "weekly-task",
              taskId: "t1",
              taskTitle: "Show runs\n# Injected",
            },
          },
        ],
      },
    } as unknown as Parameters<typeof toMarkdown>[0]);
    expect(md).toContain("  - Announces your verified task: Show runs # Injected");
    expect(md.split("\n").filter((line) => line === "# Injected")).toEqual([]);
  });

  it("applies commands through the reducer only for the open project", () => {
    const loaded = {
      ...initialFlowState,
      projectId: "p1",
      profile: DEMO_PROJECT.profile,
      facts: DEMO_PROJECT.facts,
    };
    const command: RoundCommand = { type: "start", id: "r1", at, ...inputs };
    const other = flowReducer(loaded, { type: "ROUND_COMMAND", projectId: "p2", command });
    expect(other.workspace.rounds).toBeUndefined();
    const next = flowReducer(loaded, { type: "ROUND_COMMAND", projectId: "p1", command });
    expect(next.workspace.rounds).toHaveLength(1);
    expect(roundContext(next).contextKey).not.toBe("");
    // Re-analysing or rebuilding the strategy never clears an invitation.
    const reset = flowReducer(next, {
      type: "STRATEGY_BUILT",
      strategy: DEMO_PROJECT.strategy,
    });
    expect(reset.workspace.rounds).toHaveLength(1);
  });
});
