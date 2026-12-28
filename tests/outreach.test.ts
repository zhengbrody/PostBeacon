import { describe, expect, it } from "vitest";
import { boundedCopilotRequest } from "@/lib/api";
import { DEMO_PROJECT } from "@/lib/demo";
import {
  outreachLinkKey,
  OUTREACH_LIMITS,
  applyOutreachCommand,
  asOutreachDrafts,
  exampleOutreachMessage,
  normalizeOutreach,
  outreachAfterReanalysis,
  outreachMessageHints,
  withProductLink,
  outreachMessageIssues,
  outreachModelInput,
  outreachSuggestions,
  outreachSummary,
  repeatedClosings,
  type OutreachCommand,
} from "@/lib/outreach";
import type {
  CopilotRequest,
  Fact,
  OpportunityResearch,
  OutreachContact,
  Round,
  WorkspaceState,
} from "@/lib/types";
import { toJson, toMarkdown } from "@/lib/export";
import { flowReducer, initialFlowState, type FlowAction } from "@/hooks/launchFlowReducer";
import { migrateWorkspaceHistory } from "@/lib/experimentHistory";

const at = "2026-11-28T10:00:00.000Z";
const context = { facts: DEMO_PROJECT.facts, profile: DEMO_PROJECT.profile };
type Space = Pick<WorkspaceState, "outreach" | "rounds">;
const run = (space: Space, command: OutreachCommand) =>
  applyOutreachCommand(space, command, context);
const ok = (space: Space, command: OutreachCommand): Space => {
  const result = run(space, command);
  if (!result.ok) throw new Error(result.refusal);
  return result.next;
};
const refusal = (space: Space, command: OutreachCommand) => {
  const result = run(space, command);
  return result.ok ? "" : result.refusal;
};
const add = (id = "a", extra: Partial<OutreachCommand & { type: "add" }> = {}) =>
  ({
    type: "add",
    id,
    label: "Founder in a forum thread",
    url: `https://example.com/thread/${id}`,
    need: "Cannot tell which channel to try first",
    origin: "founder",
    at,
    ...extra,
  }) as OutreachCommand;
const one = (space: Space) => space.outreach![0];
const bound = (space: Space) => ({
  contactId: one(space).id,
  revision: one(space).revision,
  at,
});
const MESSAGE =
  "You said choosing a channel is hard. I built a tool for that. Try it once?";
const drafted = () => {
  const space = ok({}, add());
  return ok(space, {
    type: "draft-received",
    message: MESSAGE,
    factIds: [DEMO_PROJECT.facts[0].id, "invented"],
    source: "agent",
    ...bound(space),
  });
};

describe("outreach: the founder sends, the code decides state", () => {
  it("adds a contact as new and keeps the link only when it is a public URL", () => {
    const space = ok({}, add());
    expect(one(space)).toMatchObject({ status: "new", revision: 0, origin: "founder" });
    expect(refusal({}, add("b", { url: "javascript:alert(1)" }))).toContain("https://");
    expect(refusal({}, add("b", { url: "https://user:pw@example.com/" }))).toContain(
      "https://"
    );
    expect(one(ok({}, add("b", { url: "" }))).url).toBeUndefined();
  });

  it("refuses an empty label, a missing need and duplicates", () => {
    expect(refusal({}, add("a", { label: " " }))).toContain("who this is");
    expect(refusal({}, add("a", { need: "short" }))).toContain("needs");
    const space = ok({}, add());
    expect(refusal(space, add("b"))).toBe("");
    expect(refusal(space, add("c", { url: "https://example.com/thread/a" }))).toContain(
      "already on the list"
    );
    const sourced = ok({}, add("s", { sourceId: "src1" }));
    expect(refusal(sourced, add("t", { sourceId: "src1", url: "" }))).toContain(
      "already on the list"
    );
  });

  it("holds at most the list limit", () => {
    let space: Space = {};
    for (let i = 0; i < OUTREACH_LIMITS.contacts; i += 1) space = ok(space, add(`c${i}`));
    expect(refusal(space, add("extra"))).toContain("Remove one");
  });

  it("applies an agent draft, keeps only known fact ids and bumps the revision", () => {
    const space = drafted();
    expect(one(space)).toMatchObject({
      status: "drafted",
      messageSource: "agent",
      revision: 1,
      factIds: [DEMO_PROJECT.facts[0].id],
    });
  });

  it("refuses a late draft after the founder edited or removed the contact", () => {
    const space = ok({}, add());
    const stale = bound(space);
    const edited = ok(space, { type: "edit-message", message: "My own words", ...stale });
    const late: OutreachCommand = {
      type: "draft-received",
      message: MESSAGE,
      factIds: [],
      source: "agent",
      ...stale,
    };
    expect(refusal(edited, late)).toContain("changed since");
    // Even with the current revision, the founder's words are not overwritten.
    expect(refusal(edited, { ...late, ...bound(edited) })).toContain("edited this message");
    expect(one(edited).message).toBe("My own words");
    const removed = ok(space, { type: "remove", ...stale });
    expect(refusal(removed, late)).toContain("changed since");
  });

  it("records sent only for a reviewed message the founder confirms", () => {
    const space = ok({}, add());
    expect(
      refusal(space, { type: "mark-sent", confirmed: true, ...bound(space) })
    ).toContain("no reviewed message");
    const ready = drafted();
    expect(
      refusal(ready, { type: "mark-sent", confirmed: false, ...bound(ready) })
    ).toContain("sent it yourself");
    const sent = ok(ready, { type: "mark-sent", confirmed: true, ...bound(ready) });
    expect(one(sent)).toMatchObject({ status: "sent", sentAt: at });
    // A double click carries the old revision and changes nothing.
    expect(
      refusal(sent, { type: "mark-sent", confirmed: true, ...bound(ready) })
    ).toContain("changed since");
  });

  it("blocks sending a message that reports a result nobody verified", () => {
    const space = ok({}, add());
    const lying = ok(space, {
      type: "edit-message",
      message: "In one experiment, activity picked up in just 72 hours. Try it?",
      ...bound(space),
    });
    expect(
      refusal(lying, { type: "mark-sent", confirmed: true, ...bound(lying) })
    ).toContain("Fix this first");
    const placeholder = ok(space, {
      type: "edit-message",
      message: "Hi [Name], I built this for you.",
      ...bound(space),
    });
    expect(
      refusal(placeholder, { type: "mark-sent", confirmed: true, ...bound(placeholder) })
    ).toContain("placeholder");
  });

  it("keeps a sent message fixed and records only the founder's report of a reply", () => {
    const ready = drafted();
    const sent = ok(ready, { type: "mark-sent", confirmed: true, ...bound(ready) });
    expect(
      refusal(sent, { type: "edit-message", message: "new", ...bound(sent) })
    ).toContain("kept as sent");
    expect(
      refusal(ready, { type: "record-reply", reply: "yes", ...bound(ready) })
    ).toContain("message you sent");
    const silent = ok(sent, { type: "mark-no-reply", ...bound(sent) });
    expect(one(silent).status).toBe("no-reply");
    // A late reply can still be recorded.
    const replied = ok(silent, {
      type: "record-reply",
      reply: "They tried it and asked about pricing",
      ...bound(silent),
    });
    expect(one(replied)).toMatchObject({ status: "replied", closedAt: at });
    expect(outreachSummary(replied.outreach)).toEqual({
      total: 1,
      toReview: 0,
      sent: 1,
      awaiting: 0,
      replied: 1,
      paused: 0,
      stopped: 0,
    });
  });
});

describe("outreach: what is stored and what reaches a model", () => {
  it("downgrades stored states the machine could not have produced", () => {
    const base = {
      id: "x",
      label: "Someone",
      need: "Needs a clearer first step",
      createdAt: at,
    };
    const [noMessage, noSentAt, junk] = normalizeOutreach([
      { ...base, status: "sent" },
      { ...base, id: "y", status: "replied", message: "hello there", reply: "ok" },
      { ...base, id: "z", status: "weird", url: "ftp://x", message: "hi", revision: -3 },
      { ...base, id: "x" },
      { id: "no-label", need: "long enough need", createdAt: at },
    ]);
    expect(noMessage.status).toBe("new");
    expect(noSentAt).toMatchObject({ status: "drafted" });
    expect(noSentAt.reply).toBeUndefined();
    expect(junk).toMatchObject({ status: "new", revision: 0 });
    expect(junk.url).toBeUndefined();
    expect(normalizeOutreach("nonsense")).toEqual([]);
  });

  it("sends the model the need only: never the label, the link or the real id", () => {
    const space = ok(ok({}, add("real-id-1")), add("real-id-2"));
    const input = outreachModelInput(space.outreach!);
    expect(input.map((p) => p.alias)).toEqual(["c1", "c2"]);
    const wire = JSON.stringify(input.map(({ alias, need }) => ({ alias, need })));
    expect(wire).not.toContain("real-id");
    expect(wire).not.toContain("example.com");
    expect(wire).not.toContain("Founder in a forum");
  });

  it("never sends the people on the list to the Copilot model", () => {
    const space = ok({}, add());
    const bounded = boundedCopilotRequest({
      workspace: { experiments: [], taskLog: [], ...space },
    } as unknown as CopilotRequest);
    expect(bounded.workspace?.outreach).toBeUndefined();
  });

  it("drafts only for contacts without a message, five at a time", () => {
    let space: Space = {};
    for (let i = 0; i < 7; i += 1) space = ok(space, add(`c${i}`));
    expect(outreachModelInput(space.outreach!)).toHaveLength(OUTREACH_LIMITS.draftBatch);
    expect(outreachModelInput(drafted().outreach!)).toEqual([]);
  });

  it("drops model output with a bad alias, no text or a placeholder", () => {
    expect(
      asOutreachDrafts({
        messages: [
          { id: "c1", message: "A real message", factIds: ["f1", 2] },
          { id: "c9", message: "wrong alias" },
          { id: "c2", message: "" },
          { id: "c3", message: "Hi [Name], try it" },
        ],
      })
    ).toEqual([{ alias: "c1", message: "A real message", factIds: ["f1"] }]);
    expect(asOutreachDrafts(null)).toEqual([]);
  });

  it("flags an over-long message", () => {
    expect(
      outreachMessageIssues("x".repeat(OUTREACH_LIMITS.message + 1), [], null)[0]
    ).toContain("under");
    expect(outreachMessageIssues("  ", [], null)).toEqual(["Write the message first."]);
  });

  it("lets a founder say 'I built' whatever voice the project posts in", () => {
    // The sentence a real gpt-4o draft opened with on 2026-11-29. With a real
    // profile (brand voice by default) the check used to block every agent draft.
    const profile = { ...DEMO_PROJECT.profile, publisherVoice: "brand" as const };
    const message = `I built ${profile.name} for people who run scheduled jobs. Try it once and tell me what was unclear.`;
    expect(outreachMessageIssues(message, DEMO_PROJECT.facts, profile)).toEqual([]);
    // The founder voice is not a licence to report results.
    expect(
      outreachMessageIssues(
        `I built ${profile.name}. In one experiment, activity picked up in just 72 hours.`,
        DEMO_PROJECT.facts,
        profile
      )
    ).not.toEqual([]);
  });

  it("suggests only research sources with a real quote that are not listed yet", () => {
    const source = (id: string, verification: string) => ({
      id,
      url: `https://forum.example/${id}`,
      quote: "I can never tell which channel is worth my time as a solo founder",
      verification,
      checkedAt: at,
      rules: "unknown",
    });
    const research = {
      sources: [
        source("s1", "quote-found"),
        source("s2", "fetch-failed"),
        source("s3", "user-provided"),
      ],
    } as unknown as OpportunityResearch;
    expect(outreachSuggestions(research, []).map((s) => s.sourceId)).toEqual(["s1", "s3"]);
    const listed = [{ sourceId: "s1" } as OutreachContact];
    expect(outreachSuggestions(research, listed).map((s) => s.sourceId)).toEqual(["s3"]);
    expect(outreachSuggestions({ ...research, example: true }, [])).toEqual([]);
  });
});

describe("outreach: promises and repeated endings in a contact message", () => {
  // Assembled from the sentences docs/M27.2-outreach.md quotes from the real
  // gpt-4o draft of 2026-11-29; the full text was not recorded.
  const REAL_DRAFT =
    "You mentioned that Reddit removed your post. I built PostBeacon to help with this. It lists product facts, each marked verified or not verified. Would you try it once and tell me what was unclear? https://postbeacon.app";
  const fact = (id: string, claim: string, status: Fact["status"] = "observed"): Fact => ({
    id,
    claim,
    status,
    sourceType: "page",
    confidence: 0.9,
    lastVerifiedAt: at,
  });
  const FACTS = [fact("f1", "Lists product facts, each marked verified or not verified.")];
  const profile = { ...DEMO_PROJECT.profile, name: "PostBeacon" };
  const contact = (
    id: string,
    message: string,
    extra: Partial<OutreachContact> = {}
  ): OutreachContact => ({
    id,
    revision: 1,
    label: "Someone",
    need: "Reddit removed my post about a new app",
    origin: "founder",
    status: "drafted",
    message,
    messageSource: "agent",
    createdAt: at,
    updatedAt: at,
    ...extra,
  });
  const hints = (message: string, facts = FACTS, list: OutreachContact[] = []) =>
    outreachMessageHints(contact("me", message), list, facts);
  const blocked = (message: string, facts = FACTS) =>
    outreachMessageIssues(message, facts, profile).filter((issue) =>
      issue.includes("promise")
    );

  it("hints at 'to help with this' in the real draft without blocking it", () => {
    expect(outreachMessageIssues(REAL_DRAFT, FACTS, profile)).toEqual([]);
    const [hint, ...rest] = hints(REAL_DRAFT);
    expect(hint).toContain('"to help with this"');
    expect(hint).toContain("no verified fact");
    // That draft also put its link after the question.
    expect(rest).toEqual([
      "The question is not the last thing they read. Move it to the end so that a reply takes one line.",
    ]);
  });

  it("hints at other purposes aimed at the person's problem", () => {
    for (const sentence of [
      "I built it to fix exactly this.",
      "PostBeacon can help you with that.",
      "It helps with this.",
      "I made it to prevent that.",
    ])
      expect(
        hints(`You said Reddit removed your post. ${sentence}`),
        sentence
      ).toHaveLength(1);
  });

  // The real gpt-4o draft of 2026-12-08. The person had only told the founder
  // that a Reddit post was removed; there was no link to see.
  const WITNESS_DRAFT =
    "I see your Reddit post was removed. I built PostBeacon. It verifies product facts, chooses a growth experiment, prepares a draft, and shapes your next move. It evaluates over 19 platforms. Does finding a platform with more tech-oriented discussions interest you?";

  it("hints at 'I see your Reddit post' in the real draft and quotes it, without blocking", () => {
    const before = outreachMessageIssues(
      WITNESS_DRAFT.replace("I see your", "You mentioned your"),
      FACTS,
      profile
    );
    // The hint adds nothing to what blocks Copy or "Record as sent".
    expect(outreachMessageIssues(WITNESS_DRAFT, FACTS, profile)).toEqual(before);
    const found = hints(WITNESS_DRAFT);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('"I see your Reddit post"');
    // The hint names the problem and hands over no opener to paste.
    expect(found[0]).toContain("say it as something they told you");
    expect(found[0]).not.toMatch(/You (?:mentioned|said|wrote)/);
    // The founder's own words get the same hint: it is about the claim, not the author.
    expect(
      outreachMessageHints(
        contact("me", WITNESS_DRAFT, { messageSource: "founder" }),
        [],
        FACTS
      )
    ).toHaveLength(1);
  });

  it("hints at other claims to have seen the person's post or situation", () => {
    for (const [sentence, quoted] of [
      ["I saw your post about Reddit.", "I saw your post"],
      ["I noticed your launch post got removed.", "I noticed your launch post"],
      ["I spotted your thread yesterday.", "I spotted your thread"],
      ["I came across your post on Reddit.", "I came across your post"],
      ["I read your post on Reddit.", "I read your post"],
      ["I watched your launch go quiet.", "I watched your launch"],
      ["I see that you tried Reddit once.", "I see that you tried Reddit once"],
      ["I noticed you shipped two weeks ago.", "I noticed you shipped two weeks ago"],
      ["i just saw your post.", "i just saw your post"],
      ["I\u2019ve seen your Reddit post.", "I've seen your Reddit post"],
      ["I have read your thread.", "I have read your thread"],
      ["I SAW YOUR POST.", "I SAW YOUR POST"],
      ["Just saw your post.", "Just saw your post"],
      ["Saw your post on Reddit.", "Saw your post"],
      ["I can see your post was removed.", "I can see your post"],
      ["I did see your post.", "I did see your post"],
      ["I noticed the post you wrote.", "I noticed the post you wrote"],
      ["I saw the thread you started.", "I saw the thread you started"],
      ["I checked out your site.", "I checked out your site"],
      ["I looked at your landing page.", "I looked at your landing page"],
    ]) {
      const found = hints(`${sentence} Which rule did they cite?`);
      expect(found, sentence).toHaveLength(1);
      expect(found[0], sentence).toContain(`"${quoted}"`);
    }
  });

  it("hints at a sighting stated in a sentence that ends with a question", () => {
    for (const [message, quoted] of [
      [
        "I saw your Reddit post was removed, which rule did they cite?",
        "I saw your Reddit post",
      ],
      ["I saw your post \u2014 did the mods say why?", "I saw your post"],
    ]) {
      const found = hints(message);
      expect(found, message).toHaveLength(1);
      expect(found[0], message).toContain(`"${quoted}"`);
    }
  });

  it("leaves idioms and what the founder really received alone", () => {
    for (const sentence of [
      "I see your frustration.",
      "I see your problem with Reddit.",
      "I see your points.",
      "I read you loud and clear.",
      "I found your product interesting.",
      "I found you through a friend.",
      "I see you're frustrated.",
      "I see you are frustrated.",
      "I read your message.",
      "I read your email.",
      "I saw your reply to me.",
      "I saw you had mentioned Reddit.",
      "I didn't see your post.",
      "Read your post once more before you send it.",
    ])
      expect(hints(`${sentence} Which rule did they cite?`), sentence).toEqual([]);
  });

  it("shows no sighting hint for a person taken from a research source with a link", () => {
    const fromResearch = contact("me", WITNESS_DRAFT, {
      origin: "research",
      sourceId: "s1",
      url: "https://www.reddit.com/r/SideProject/comments/abc",
    });
    expect(outreachMessageHints(fromResearch, [], FACTS)).toEqual([]);
    // Without a link there was nothing for the founder to open.
    expect(
      outreachMessageHints({ ...fromResearch, url: undefined }, [], FACTS)
    ).toHaveLength(1);
    // The other hints still apply to a research contact.
    expect(
      outreachMessageHints(
        { ...fromResearch, message: "I saw your post. I built it to fix exactly this." },
        [],
        FACTS
      )
    ).toHaveLength(1);
  });

  it("leaves honest openings and non-sighting uses of the same verbs alone", () => {
    for (const sentence of [
      "You mentioned that Reddit removed your post.",
      "You wrote that your Reddit post was removed.",
      "You said you tried Reddit once.",
      "I read that as a moderation problem.",
      "I see why that is frustrating.",
      "I see your point.",
      "I saw you mentioned Reddit.",
      "I noticed you said the post was removed.",
      "I never saw your post.",
      "Did I read your post right?",
      "Have I seen your post before?",
      "Reddit removed your post, you said.",
      "I sawed your desk in half.",
      "I ready your invite today.",
    ])
      expect(hints(`${sentence} Which rule did they cite?`), sentence).toEqual([]);
  });

  it("blocks an assured outcome that no verified fact states", () => {
    for (const sentence of [
      "PostBeacon will fix that.",
      "It will fix that.",
      "It'll prevent this for good.",
      "Use it so this never happens again.",
      "With it you’ll never lose a post again.",
      "That won't happen again.",
    ])
      expect(blocked(`Reddit removed your post. ${sentence}`), sentence).toHaveLength(1);
  });

  it("refuses to record a promised outcome as sent, and allows it once reworded", () => {
    const space = ok({}, add());
    const promised = ok(space, {
      type: "edit-message",
      message: "You said choosing a channel is hard. It will fix that.",
      ...bound(space),
    });
    expect(
      refusal(promised, { type: "mark-sent", confirmed: true, ...bound(promised) })
    ).toContain("Remove the promise");
    const reworded = ok(promised, {
      type: "edit-message",
      message: "You said choosing a channel is hard. I built a tool for that. Try it once?",
      ...bound(promised),
    });
    expect(
      run(reworded, { type: "mark-sent", confirmed: true, ...bound(reworded) }).ok
    ).toBe(true);
  });

  it("accepts the promise or the purpose when a verified fact uses the same word", () => {
    const supported = [
      fact("f1", "Prevents duplicate posts across channels."),
      fact("f2", "Helps founders choose a first channel."),
      fact("f3", "You never lose a draft again."),
    ];
    expect(blocked("It will prevent that.", supported)).toEqual([]);
    expect(blocked("With it you'll never lose a draft again.", supported)).toEqual([]);
    // "Never" or "again" in a fact is not the same outcome.
    expect(blocked("So this never happens again.", supported)).toHaveLength(1);
    expect(
      blocked("So this never happens again.", [
        fact("f4", "A removed draft never has to be rewritten."),
        fact("f5", "Run the check again at any time."),
      ])
    ).toHaveLength(1);
    expect(hints("I built it to help with this.", supported)).toEqual([]);
    // An inferred fact is not support.
    const guessed = supported.map((f) => ({ ...f, status: "inferred" as const }));
    expect(blocked("It will prevent that.", guessed)).toHaveLength(1);
    expect(hints("I built it to help with this.", guessed)).toHaveLength(1);
  });

  it("leaves honest messages alone", () => {
    for (const message of [
      "You said Reddit removed your post. I built PostBeacon. It lists product facts, each marked verified or not verified. Would the removal reason be worth checking there?",
      // The founder's own commitment is not a product promise.
      "Thanks for the report. I will fix that today and tell you when it is live.",
      "I do not know whether it can help with this. Would you try it?",
      "I never want to write a launch post by hand again, so I built this.",
      "It stopped working for me too. Did you find a way to get help with posting?",
      "I will stop by the thread again tomorrow.",
    ]) {
      expect(outreachMessageIssues(message, FACTS, profile), message).toEqual([]);
      expect(hints(message), message).toEqual([]);
    }
    // Disclaiming the outcome is the opposite of promising it, with either apostrophe.
    for (const disclaimed of [
      "I can't promise it will fix that. Would you tell me if it does?",
      "I can’t promise it will fix that. Would you tell me if it does?",
      "I can't promise it will fix that.",
      "I can't guarantee anything. Would you try it?",
      "I can’t guarantee anything. Would you try it?",
      "I built PostBeacon. I cannot say it will fix that.",
      "There is no guarantee this never happens again.",
    ]) {
      expect(outreachMessageIssues(disclaimed, FACTS, profile), disclaimed).toEqual([]);
      expect(hints(disclaimed), disclaimed).toEqual([]);
    }
  });

  it("does not read behaviour, a hope or the person's own words as a promise", () => {
    for (const message of [
      "It will stop sending alerts after 5 failures.",
      "PostBeacon will end the trial after 14 days.",
      "I hope it will fix that.",
      "I think it will fix that, but tell me if not.",
      "This will probably solve nothing for you, honestly.",
      "You said it never happens again after a restart. Is that right?",
      "You mentioned it will never run on time again.",
      "It is 100% free. Would you try it?",
    ])
      expect(outreachMessageIssues(message, FACTS, profile), message).toEqual([]);
  });

  it("names the promised phrase so the founder knows which sentence to change", () => {
    expect(
      outreachMessageIssues("Reddit removed your post. It will fix that.", FACTS, profile)
    ).toEqual([
      'Remove the promise "It will fix that". No verified fact says their problem will be fixed or never happen again.',
    ]);
    expect(blocked("PostBeacon will solve your posting problem.")[0]).toContain(
      '"PostBeacon will solve your posting problem"'
    );
    expect(blocked("Use it so this never happens again.")[0]).toContain(
      '"this never happens again"'
    );
  });

  it("does not hint at a question about what the person tried or wants", () => {
    for (const question of [
      "What would solve this for you?",
      "What did you try to fix it?",
      "Is anyone able to fix this?",
    ])
      expect(hints(`You said Reddit removed your post. ${question}`), question).toEqual([]);
  });

  it("finds drafts in one batch that end with almost the same sentence", () => {
    const parroted = "Would you try it once and tell me what was unclear?";
    expect(
      repeatedClosings([
        `You said Reddit removed your post. ${parroted}`,
        `You said picking a channel is hard. ${parroted} https://postbeacon.app`,
        "You said you post at night. Would you try it once and tell me where it was unclear?",
        "You said your thread got no replies. Which subreddit was it?",
        "No question here. Thanks for reading.",
      ])
    ).toEqual([2, 2, 2, 0, 0]);
    // Too short to call a pattern, and different questions that share stock words.
    expect(repeatedClosings(["Try it?", "Try it?"])).toEqual([0, 0]);
    expect(
      repeatedClosings([
        "Would you tell me which subreddit removed it?",
        "Would you tell me how long a post takes you?",
      ])
    ).toEqual([0, 0]);
  });

  it("hints at a repeated ending on agent drafts only, and stops once it is reworded", () => {
    const ending = "Would you try it once and tell me what was unclear?";
    const other = contact("b", `You said picking a channel is hard. ${ending}`);
    const sent = contact("c", `You post at night. ${ending}`, { status: "sent" });
    const message = `You said Reddit removed your post. ${ending}`;
    expect(hints(message, FACTS, [other])[0]).toContain("Another message");
    expect(hints(message, FACTS, [other, sent])[0]).toContain("2 other messages");
    // Words the founder wrote, and the coded demo text, are not second-guessed.
    expect(
      outreachMessageHints(
        contact("me", message, { messageSource: "founder" }),
        [other],
        FACTS
      )
    ).toEqual([]);
    expect(
      hints(message, FACTS, [contact("d", `Fictional. ${ending}`, { example: true })])
    ).toEqual([]);
    expect(
      hints("You said Reddit removed your post. Which rule did they cite?", FACTS, [other])
    ).toEqual([]);
    // A repeated ending never blocks Copy or "Record as sent".
    expect(outreachMessageIssues(message, FACTS, profile)).toEqual([]);
  });

  it("hints when an agent draft puts anything after its question, as the measured draft did", () => {
    // Production, 2026-12-12: the link came after the question.
    const measured =
      "You mentioned trying Reddit and seeing your post removed. I built PostBeacon, which evaluates 19+ platforms across 8 categories. When you post on a platform, what's the most important thing you hope to achieve? You can find out more at https://postbeacon.app.";
    expect(hints(measured)).toEqual([
      "The question is not the last thing they read. Move it to the end so that a reply takes one line.",
    ]);
    const reordered =
      "You mentioned trying Reddit and seeing your post removed. I built PostBeacon (https://postbeacon.app). Which rule did the moderators cite?";
    expect(hints(reordered)).toEqual([]);
    expect(hints(`${reordered.slice(0, -1)}?"`)).toEqual([]);
    // No question at all, or the founder's own words: nothing to move.
    expect(hints("You said Reddit removed your post. I built PostBeacon.")).toEqual([]);
    expect(
      outreachMessageHints(contact("me", measured, { messageSource: "founder" }), [], FACTS)
    ).toEqual([]);
    expect(outreachMessageIssues(measured, FACTS, profile)).toEqual([]);
  });

  it("hints at a result tacked onto what the product does, as both measured drafts did", () => {
    // Production, 2026-12-14.
    const first =
      "You tried posting on Reddit and your post was removed. I built PostBeacon, which evaluates 19+ platforms across 8 categories to streamline your posting decisions. What outcome tells you which channel to try next?";
    const second =
      "You spend hours rewriting the same post for different platforms. I created PostBeacon, where you review drafts manually before publishing, ensuring the right content for each platform. How do you know if your post effectively reaches its audience?";
    expect(hints(first)).toEqual([
      '"to streamline your posting decisions" adds a result no verified fact states. End the sentence at what the product does.',
    ]);
    expect(hints(second)[0]).toContain('", ensuring the right content for each platform"');
    expect(
      hints("I built PostBeacon so you can stop guessing which channel works.")[0]
    ).toContain("adds a result no verified fact states");
    // A verified fact that uses the verb supports it.
    expect(
      hints(first, [...FACTS, fact("f9", "PostBeacon streamlines posting decisions")])
    ).toEqual([]);
    // What the product does, their own words, a question and an honest disclaimer pass.
    for (const fine of [
      "I built PostBeacon, which ranks channels and drafts one post for the first.",
      "You said you rewrite posts to improve your reach on LinkedIn.",
      "Would a ranked list help you, ensuring the first post goes somewhere useful?",
      "I can't promise it works, making sure of that is your call.",
    ])
      expect(hints(fine)).toEqual([]);
    expect(outreachMessageIssues(first, FACTS, profile)).toEqual([]);
  });

  it("puts a missing product link after the product's name, or before the closing question", () => {
    const url = "https://postbeacon.app";
    expect(
      withProductLink(
        "You said X. I built PostBeacon, which ranks channels. Which did you try?",
        url,
        "PostBeacon"
      )
    ).toBe(
      "You said X. I built PostBeacon (https://postbeacon.app), which ranks channels. Which did you try?"
    );
    // No product name in the message: its own sentence, and the question stays last.
    expect(
      withProductLink(
        "You said X. I built a tool for this. Which did you try?",
        url,
        "PostBeacon"
      )
    ).toBe(
      "You said X. I built a tool for this. https://postbeacon.app Which did you try?"
    );
    expect(withProductLink("You said X. I built a tool.", url, "")).toBe(
      "You said X. I built a tool. https://postbeacon.app"
    );
    // "PostBeaconX" is another word, not the product's name.
    expect(withProductLink("I like PostBeaconX. Why?", url, "PostBeacon")).toBe(
      "I like PostBeaconX. https://postbeacon.app Why?"
    );
    // Left as it came: a link is there, no link was given, the link is not plain http(s), no room.
    const linked = "I built PostBeacon. More at https://postbeacon.app/app. Why?";
    expect(withProductLink(linked, url, "PostBeacon")).toBe(linked);
    for (const bad of [
      undefined,
      "",
      "javascript:alert(1)",
      "mailto:a@b.co",
      "https://a.co/x (y)",
      "not a url",
    ])
      expect(withProductLink("I built PostBeacon. Why?", bad, "PostBeacon")).toBe(
        "I built PostBeacon. Why?"
      );
    const full = `I built PostBeacon. ${"a".repeat(OUTREACH_LIMITS.message - 30)}`;
    expect(withProductLink(full, url, "PostBeacon")).toBe(full);
  });

  it("keeps the coded demo message clear of both checks", () => {
    const message = exampleOutreachMessage("PostBeacon");
    expect(outreachMessageIssues(message, FACTS, profile)).toEqual([]);
    expect(hints(message)).toEqual([]);
  });
});

describe("promises that used to slip through (M27.3 follow-up)", () => {
  const issues = (message: string) =>
    outreachMessageIssues(message, [], DEMO_PROJECT.profile).filter((issue) =>
      issue.startsWith("Remove the promise")
    );

  it.each([
    // An exemption earlier in the sentence does not excuse a later clause.
    "You said backups fail, and it will fix that.",
    "You said it breaks; with Cronwise it will never happen again.",
    "Maybe you noticed: it will fix that.",
    "I don't know you, but it will fix that.",
    "Not sure if you saw: it will fix that.",
    // The person's problem named in more ways than a bare pointer.
    "It will fix your missed backups.",
    "It will fix the problem you described.",
    "It will fix everything.",
    "It will prevent the outage you had.",
    "It will end your on-call pain.",
  ])("blocks %s", (message) => {
    expect(issues(message), message).toHaveLength(1);
  });

  it.each([
    // The exemption sits in the promise's own clause.
    "You said it never happens again after a restart. Is that right?",
    "I hope it will fix that.",
    "It will probably fix that.",
    "I can't promise it will fix that.",
    // Product behaviour, not the person's problem.
    "It will stop sending alerts after 5 failures.",
    "Cronwise will end the trial after 14 days.",
    "It will end your trial after 14 days.",
    "It will stop your scheduled job when you pause it.",
  ])("passes %s", (message) => {
    expect(issues(message), message).toEqual([]);
  });
});

/* ---------- M28.1: invited in a round, paused, don't contact again ---------- */

const CHANGE = "Exports now include the weekly review";
const round = (extra: Partial<Round> = {}): Round => ({
  id: "round-1",
  revision: 3,
  status: "confirmed",
  change: CHANGE,
  availability: "public",
  audience: "Founders who export their plan",
  tryAction: "Export a plan",
  question: "Was anything missing?",
  invitation: { directMessage: "Exports changed.", source: "founder", factIds: [] },
  createdAt: at,
  updatedAt: at,
  confirmedAt: at,
  ...extra,
});
const later = "2026-12-27T09:00:00.000Z";
const act = (space: Space, command: Record<string, unknown>) =>
  ({ ...bound(space), ...command }) as OutreachCommand;
/** The same command on the next state: `rounds` is not part of what a command returns. */
const step = (space: Space, command: Record<string, unknown>): Space => ({
  ...space,
  ...ok(space, act(space, command)),
});
const why = (space: Space, command: Record<string, unknown>) =>
  refusal(space, act(space, command));

describe("outreach: a contact invited with a confirmed round", () => {
  const withRound = (r: Round = round()): Space => ({ ...ok({}, add()), rounds: [r] });

  it("records the founder's report with the round id and a frozen copy of what changed", () => {
    const space = step(withRound(), {
      type: "mark-invited",
      roundId: "round-1",
      at: later,
    });
    expect(one(space).invitedRound).toEqual({
      roundId: "round-1",
      change: CHANGE,
      at: later,
    });
    // It is a report, not a send: the message state is untouched.
    expect(one(space)).toMatchObject({ status: "new", revision: 1 });
    expect(one(space).sentAt).toBeUndefined();
  });

  it("refuses without a confirmed round, for another round and twice for the same one", () => {
    const need = "Confirm an invitation first";
    expect(why(ok({}, add()), { type: "mark-invited", roundId: "round-1" })).toContain(
      need
    );
    for (const status of ["draft", "archived"] as const)
      expect(
        why(withRound(round({ status })), { type: "mark-invited", roundId: "round-1" })
      ).toContain(need);
    expect(why(withRound(), { type: "mark-invited", roundId: "other" })).toContain(need);
    const invited = step(withRound(), { type: "mark-invited", roundId: "round-1" });
    expect(why(invited, { type: "mark-invited", roundId: "round-1" })).toContain(
      "already recorded"
    );
  });

  it("can be undone, and a later round replaces the earlier record", () => {
    const invited = step(withRound(), { type: "mark-invited", roundId: "round-1" });
    const undone = step(invited, { type: "undo-invited" });
    expect(one(undone).invitedRound).toBeUndefined();
    expect(why(undone, { type: "undo-invited" })).toContain("No invitation is recorded");

    const next: Space = {
      ...invited,
      rounds: [
        round({ status: "archived" }),
        round({ id: "round-2", change: "Second update" }),
      ],
    };
    const again = step(next, { type: "mark-invited", roundId: "round-2" });
    expect(one(again).invitedRound).toMatchObject({
      roundId: "round-2",
      change: "Second update",
    });
  });

  it("keeps the copy when the round is gone, and drops a record that is not whole", () => {
    const invited = step(withRound(), { type: "mark-invited", roundId: "round-1" });
    const stored = JSON.parse(JSON.stringify(invited.outreach));
    expect(normalizeOutreach(stored)[0].invitedRound).toEqual(one(invited).invitedRound);
    const loaded = migrateWorkspaceHistory({
      experiments: [],
      taskLog: [],
      outreach: stored,
      rounds: [],
    });
    expect(loaded.outreach![0].invitedRound?.change).toBe(CHANGE);
    for (const broken of [
      { roundId: "round-1", change: CHANGE },
      { roundId: "round-1", change: "", at },
      { roundId: "", change: CHANGE, at },
      { roundId: "round-1", change: CHANGE, at: "yesterday" },
      "round-1",
    ])
      expect(
        normalizeOutreach([{ ...stored[0], invitedRound: broken }])[0].invitedRound
      ).toBeUndefined();
    expect(
      normalizeOutreach([
        { ...stored[0], invitedRound: { roundId: "r", change: "x".repeat(900), at } },
      ])[0].invitedRound?.change
    ).toHaveLength(OUTREACH_LIMITS.roundChange);
  });

  it("goes through the reducer, and needs no model", () => {
    const loaded = flowReducer(initialFlowState, {
      type: "PROJECT_LOADED",
      project: {
        ...DEMO_PROJECT,
        id: "project-a",
        workspace: { experiments: [], taskLog: [], ...withRound() },
      },
      demo: false,
    });
    const contact = loaded.workspace.outreach![0];
    const command: OutreachCommand = {
      type: "mark-invited",
      roundId: "round-1",
      contactId: contact.id,
      revision: contact.revision,
      at: later,
    };
    const next = flowReducer(loaded, {
      type: "OUTREACH_COMMAND",
      projectId: "project-a",
      command,
    });
    expect(next.workspace.outreach![0].invitedRound?.roundId).toBe("round-1");
    expect(next.workspace.rounds).toEqual(loaded.workspace.rounds);
    // Another project's command changes nothing.
    expect(
      flowReducer(loaded, { type: "OUTREACH_COMMAND", projectId: "other", command })
    ).toBe(loaded);
  });
});

describe("outreach: paused", () => {
  it("leaves a paused contact out of draft requests and deletes nothing", () => {
    const two = ok(ok({}, add("a")), add("b"));
    const paused = step(two, { type: "pause", at: later });
    expect(one(paused)).toMatchObject({
      pausedAt: later,
      status: "new",
      label: one(two).label,
    });
    expect(outreachModelInput(paused.outreach!).map((p) => p.contactId)).toEqual(["b"]);
    expect(outreachSummary(paused.outreach)).toMatchObject({
      total: 2,
      toReview: 1,
      paused: 1,
      stopped: 0,
    });
    const resumed = step(paused, { type: "resume" });
    expect(one(resumed).pausedAt).toBeUndefined();
    expect(outreachModelInput(resumed.outreach!)).toHaveLength(2);
    expect(why(resumed, { type: "resume" })).toContain("not paused");
  });

  it("refuses a late draft, a send and an invitation while paused, and keeps the message", () => {
    const base = ok({}, add());
    const stale = bound(base);
    const paused: Space = { ...step(base, { type: "pause" }), rounds: [round()] };
    // The request that was in flight carries the old revision.
    expect(
      refusal(paused, {
        type: "draft-received",
        message: MESSAGE,
        factIds: [],
        source: "agent",
        ...stale,
      })
    ).toContain("changed since");
    expect(
      why(paused, {
        type: "draft-received",
        message: MESSAGE,
        factIds: [],
        source: "agent",
      })
    ).toContain("paused");
    expect(why(paused, { type: "mark-invited", roundId: "round-1" })).toContain("paused");
    expect(why(paused, { type: "edit-message", message: MESSAGE })).toContain(
      "Resume it first"
    );
    expect(one(paused).message).toBeUndefined();
    expect(why(paused, { type: "pause" })).toContain("Already paused");

    const draft = step(drafted(), { type: "pause" });
    expect(one(draft)).toMatchObject({ status: "drafted", message: MESSAGE });
    expect(why(draft, { type: "mark-sent", confirmed: true })).toContain("paused");
    expect(outreachSummary(draft.outreach).toReview).toBe(0);
  });
});

describe("outreach: mutants an independent review found alive", () => {
  it("keeps a pause across a reload", () => {
    const paused = step(drafted(), { type: "pause", at: later });
    const stored = JSON.parse(JSON.stringify(paused.outreach));
    const [loaded] = normalizeOutreach(stored);
    expect(loaded.pausedAt).toBe(later);
    expect(loaded).toEqual(stored[0]);
    expect(outreachModelInput([{ ...loaded, status: "new" }])).toEqual([]);
  });

  it("invites with the latest confirmed round when a list holds more than one", () => {
    const space: Space = {
      ...ok({}, add()),
      rounds: [round(), round({ id: "round-2", change: "Second update" })],
    };
    expect(why(space, { type: "mark-invited", roundId: "round-1" })).toContain(
      "Confirm an invitation first"
    );
    expect(
      one(step(space, { type: "mark-invited", roundId: "round-2" })).invitedRound?.change
    ).toBe("Second update");
  });

  it("copies at most 400 characters of what changed onto the contact", () => {
    const space: Space = {
      ...ok({}, add()),
      rounds: [round({ change: "x".repeat(900) })],
    };
    expect(
      one(step(space, { type: "mark-invited", roundId: "round-1" })).invitedRound?.change
    ).toHaveLength(400);
  });

  it("discards an example draft, like an agent draft, on don't contact again", () => {
    const fresh = ok({}, add());
    const example = step(fresh, {
      type: "draft-received",
      message: MESSAGE,
      factIds: [],
      source: "example",
    });
    expect(one(example).messageSource).toBe("example");
    const marked = one(step(example, { type: "stop-contact", confirmed: true }));
    expect(marked.status).toBe("new");
    expect(marked.message).toBeUndefined();
    const [loaded] = normalizeOutreach([{ ...one(example), doNotContactAt: later }]);
    expect(loaded.status).toBe("new");
    expect(loaded.message).toBeUndefined();
  });
});

describe("outreach: don't contact again", () => {
  const stopped = (space: Space = drafted()) =>
    step(space, { type: "stop-contact", confirmed: true, at: later });

  it("needs an explicit yes, both to set and to undo", () => {
    expect(why(drafted(), { type: "stop-contact", confirmed: false })).toContain("Confirm");
    const space = stopped();
    expect(one(space).doNotContactAt).toBe(later);
    expect(why(space, { type: "stop-contact", confirmed: true })).toContain("Already");
    expect(why(space, { type: "allow-contact", confirmed: false })).toContain("Confirm");
    const undone = step(space, { type: "allow-contact", confirmed: true });
    expect(one(undone).doNotContactAt).toBeUndefined();
    expect(why(undone, { type: "allow-contact", confirmed: true })).toContain("not marked");
  });

  it("discards a waiting agent draft and keeps words the founder wrote", () => {
    const agent = one(stopped());
    expect(agent).toMatchObject({ status: "new" });
    expect(agent.message).toBeUndefined();
    expect(agent.messageSource).toBeUndefined();
    expect(agent.factIds).toBeUndefined();
    // Undoing does not bring the discarded draft back.
    const undone = step(stopped(), { type: "allow-contact", confirmed: true });
    expect(one(undone).message).toBeUndefined();

    const own = step(drafted(), { type: "edit-message", message: "My own words here." });
    expect(one(stopped(own))).toMatchObject({
      status: "drafted",
      message: "My own words here.",
      messageSource: "founder",
    });
  });

  it("is never drafted for, sent, invited, edited or removed", () => {
    const fresh = ok(ok({}, add("a")), add("b"));
    const space: Space = { ...stopped(fresh), rounds: [round()] };
    expect(outreachModelInput(space.outreach!).map((p) => p.contactId)).toEqual(["b"]);
    const marked = "don't contact again";
    expect(
      why(space, { type: "draft-received", message: MESSAGE, factIds: [], source: "agent" })
    ).toContain(marked);
    expect(why(space, { type: "edit-message", message: MESSAGE })).toContain(marked);
    expect(why(space, { type: "mark-invited", roundId: "round-1" })).toContain(marked);
    expect(why(space, { type: "pause" })).toContain(marked);
    expect(why(space, { type: "remove" })).toContain(marked);
    expect(space.outreach).toHaveLength(2);

    const own = stopped(
      step(drafted(), { type: "edit-message", message: "My own words here." })
    );
    expect(why(own, { type: "mark-sent", confirmed: true })).toContain(marked);
    expect(one(own).status).toBe("drafted");
  });

  it("clears a pause, keeps a sent record, and leaves the summary quiet", () => {
    const paused = step(ok({}, add()), { type: "pause" });
    expect(one(stopped(paused)).pausedAt).toBeUndefined();

    const sent = step(drafted(), { type: "mark-sent", confirmed: true });
    const closed = stopped(sent);
    expect(one(closed)).toMatchObject({ status: "sent", message: MESSAGE });
    expect(outreachSummary(closed.outreach)).toMatchObject({
      total: 1,
      toReview: 0,
      sent: 1,
      awaiting: 0,
      stopped: 1,
    });
    // What they answered can still be written down.
    expect(
      one(step(closed, { type: "record-reply", reply: "Please stop writing to me" })).status
    ).toBe("replied");
  });

  it("stays on the list, counts toward the cap and stops the same person being added again", () => {
    let space: Space = stopped(ok({}, add("a")));
    expect(refusal(space, add("again", { url: one(space).url }))).toContain(
      "as don't contact again, and this is the same link"
    );
    for (let i = 1; i < OUTREACH_LIMITS.contacts; i += 1) space = ok(space, add(`c${i}`));
    expect(space.outreach).toHaveLength(OUTREACH_LIMITS.contacts);
    expect(refusal(space, add("overflow"))).toContain("holds 20");
  });

  it("survives a reload, and a stored agent draft beside the mark is dropped", () => {
    const space = stopped();
    expect(normalizeOutreach(JSON.parse(JSON.stringify(space.outreach)))).toEqual(
      JSON.parse(JSON.stringify(space.outreach))
    );
    const [edited, both, junk] = normalizeOutreach([
      { ...one(drafted()), doNotContactAt: later },
      { ...one(ok({}, add("b"))), doNotContactAt: later, pausedAt: later },
      { ...one(ok({}, add("c"))), doNotContactAt: "never", pausedAt: 7 },
    ]);
    expect(edited).toMatchObject({ status: "new", doNotContactAt: later });
    expect(edited.message).toBeUndefined();
    expect(both.pausedAt).toBeUndefined();
    expect(junk.doNotContactAt).toBeUndefined();
    expect(junk.pausedAt).toBeUndefined();
  });
});

describe("outreach: the new contact state in storage, export and model requests", () => {
  it("loads a contact saved before these fields exactly as it was", () => {
    const old = JSON.parse(
      JSON.stringify([
        one(drafted()),
        one(step(drafted(), { type: "mark-sent", confirmed: true })),
      ])
    );
    old[1].id = "b";
    const loaded = normalizeOutreach(old);
    expect(loaded).toEqual(old);
    for (const contact of loaded)
      expect(Object.keys(contact)).not.toEqual(
        expect.arrayContaining(["invitedRound", "pausedAt", "doNotContactAt"])
      );
  });

  it("never sends the round link, a pause or the mark to a model", () => {
    const base: Space = { ...ok(ok({}, add("a")), add("b")), rounds: [round()] };
    const invited = step(base, { type: "mark-invited", roundId: "round-1" });
    const input = outreachModelInput(invited.outreach!);
    expect(input).toHaveLength(2);
    for (const person of input)
      expect(Object.keys(person).sort()).toEqual([
        "alias",
        "contactId",
        "need",
        "revision",
      ]);
    expect(JSON.stringify(input)).not.toContain(CHANGE);
    expect(JSON.stringify(input)).not.toContain("round-1");
    const bounded = boundedCopilotRequest({
      workspace: { experiments: [], taskLog: [], ...invited },
    } as unknown as CopilotRequest);
    expect(JSON.stringify(bounded)).not.toContain(CHANGE);
    expect(bounded.workspace?.outreach).toBeUndefined();
    expect(bounded.workspace?.rounds).toBeUndefined();
  });

  it("carries the contact state in the JSON and Markdown exports", () => {
    let space: Space = {
      ...ok(ok(ok({}, add("a")), add("b")), add("c")),
      rounds: [round()],
    };
    space = step(space, { type: "mark-invited", roundId: "round-1", at: later });
    const [a, b, c] = space.outreach!;
    const outreach = [
      a,
      { ...b, pausedAt: later },
      { ...c, doNotContactAt: later },
    ] as OutreachContact[];
    const snap = {
      profile: DEMO_PROJECT.profile,
      strategy: null,
      result: null,
      workspace: { experiments: [], taskLog: [], outreach },
    } as unknown as Parameters<typeof toMarkdown>[0];
    const md = toMarkdown(snap);
    expect(md).toContain("## People to contact");
    expect(md).toContain(`You recorded inviting them on 2026-12-27 with: ${CHANGE}`);
    expect(md).not.toContain(later);
    expect(md).toContain("(Needs a message; Paused)");
    expect(md).toContain("(Needs a message; Don't contact again)");
    const json = JSON.parse(toJson(snap));
    expect(json.workspace.outreach.map((x: OutreachContact) => x.pausedAt)).toEqual([
      undefined,
      later,
      undefined,
    ]);
    expect(json.workspace.outreach[0].invitedRound.change).toBe(CHANGE);
    expect(json.workspace.outreach[2].doNotContactAt).toBe(later);
    expect(
      toMarkdown({ ...snap, workspace: { experiments: [], taskLog: [] } })
    ).not.toContain("People to contact");
  });

  it("keeps invited and don't-contact people across a re-analysis, without their unsent drafts", () => {
    const base: Space = {
      ...ok(ok(ok(ok({}, add("a")), add("b")), add("c")), add("d")),
      rounds: [round()],
    };
    const [a, b, c, d] = step(base, { type: "mark-invited", roundId: "round-1" }).outreach!;
    const kept = outreachAfterReanalysis([
      { ...a, status: "drafted", message: "Old words", messageSource: "founder" },
      { ...b, doNotContactAt: later },
      { ...c, pausedAt: later },
      { ...d, status: "sent", message: "Sent words", sentAt: at },
    ]);
    expect(kept.map((x) => x.id)).toEqual(["a", "b", "c", "d"]);
    expect(kept[0]).toMatchObject({ status: "new", invitedRound: { roundId: "round-1" } });
    expect(kept[0].message).toBeUndefined();
    expect(kept[0].messageSource).toBeUndefined();
    expect(kept[1].doNotContactAt).toBe(later);
    // A pause must not lose the person.
    expect(kept[2]).toMatchObject({ id: "c", pausedAt: later, status: "new" });
    // A reset contact gets a new revision; a sent one is left exactly as it was.
    expect(kept.slice(0, 3).map((x) => x.revision)).toEqual([
      a.revision + 1,
      b.revision + 1,
      c.revision + 1,
    ]);
    expect(kept[3]).toEqual({ ...d, status: "sent", message: "Sent words", sentAt: at });
    // Someone neither contacted, invited nor held is dropped, as before.
    expect(outreachAfterReanalysis([d])).toEqual([]);
  });

  it("applies that rule when the reducer analyses the product again", () => {
    const [a, b] = ok(ok({}, add("a")), add("b")).outreach!;
    const load = (outreach: OutreachContact[]) =>
      flowReducer(initialFlowState, {
        type: "PROJECT_LOADED",
        project: {
          ...DEMO_PROJECT,
          id: "project-a",
          workspace: { experiments: [], taskLog: [], outreach },
        },
        demo: false,
      });
    const again: FlowAction = {
      type: "ANALYZED",
      profile: DEMO_PROJECT.profile,
      facts: [],
      questions: [],
    };
    const next = flowReducer(
      load([
        a,
        {
          ...b,
          doNotContactAt: later,
          status: "drafted",
          message: "My own words here.",
          messageSource: "founder",
          factIds: ["f1"],
        },
      ]),
      again
    );
    expect(next.workspace.outreach).toHaveLength(1);
    const kept = next.workspace.outreach![0];
    expect(kept).toMatchObject({
      id: "b",
      doNotContactAt: later,
      status: "new",
      revision: b.revision + 1,
    });
    expect(kept.message).toBeUndefined();
    expect(kept.messageSource).toBeUndefined();
    expect(kept.factIds).toBeUndefined();
    expect(flowReducer(load([a]), again).workspace.outreach).toBeUndefined();
  });
});

/* ---------- M28.1 follow-ups: the same link, the close time ---------- */

describe("outreach: the same person is not added twice", () => {
  const URL_A = "https://forum.example/u/Ada";
  const SAME = [
    "https://forum.example/u/Ada/",
    "https://forum.example/u/Ada?utm_source=x",
    "https://forum.example/u/Ada#a",
    "http://forum.example/u/Ada",
    "https://www.forum.example/u/Ada",
    "https://FORUM.Example/u/Ada",
    "HTTP://WWW.FORUM.EXAMPLE/u/Ada/?utm_campaign=1#top",
  ];
  const marked = (extra: Partial<OutreachCommand & { type: "add" }> = {}): Space =>
    step(ok({}, add("a", { label: "Ada from the forum", url: URL_A, ...extra })), {
      type: "stop-contact",
      confirmed: true,
    });

  it("compares links by host, path and the parameters that name the page", () => {
    for (const link of SAME) expect(outreachLinkKey(link)).toBe("forum.example/u/Ada");
    expect(outreachLinkKey("https://forum.example/u/ada")).toBe("forum.example/u/ada");
    expect(outreachLinkKey("https://forum.example/")).toBe("forum.example");
    expect(outreachLinkKey("https://forum.example:8443/u")).toBe("forum.example:8443/u");
    expect(outreachLinkKey("https://news.example/item?id=1#c")).toBe(
      "news.example/item?id=1"
    );
    // Tracking parameters go, the rest are sorted.
    expect(
      outreachLinkKey("https://x.example/p?b=2&utm_source=share&a=1&fbclid=z&ref_src=tw")
    ).toBe("x.example/p?a=1&b=2");
    expect(outreachLinkKey("not a link")).toBeUndefined();
    expect(outreachLinkKey(undefined)).toBeUndefined();
  });

  it("keeps two people apart when only a query parameter names them, marked or not", () => {
    const pairs = [
      [
        "https://news.ycombinator.com/item?id=41000001",
        "https://news.ycombinator.com/item?id=42999999",
      ],
      [
        "https://news.ycombinator.com/user?id=ann",
        "https://news.ycombinator.com/user?id=bob",
      ],
      ["https://youtube.com/watch?v=AAA", "https://youtube.com/watch?v=BBB"],
      [
        "https://social.example/profile.php?id=1",
        "https://social.example/profile.php?id=2",
      ],
      [
        "https://board.example/viewtopic.php?t=10",
        "https://board.example/viewtopic.php?t=11",
      ],
      ["https://blog.example/?p=7", "https://blog.example/?p=8"],
      ["https://app.example/thread?commentId=5", "https://app.example/thread?commentId=6"],
    ];
    for (const [first, second] of pairs) {
      const plain = ok({}, add("a", { url: first }));
      expect(ok(plain, add("b", { url: second })).outreach).toHaveLength(2);
      const space = step(plain, { type: "stop-contact", confirmed: true });
      expect(ok(space, add("b", { url: second })).outreach).toHaveLength(2);
      // The same person again, with a share parameter and the fragment, is refused.
      expect(refusal(space, add("c", { url: `${first}&utm_source=share#x` }))).toContain(
        "this is the same link"
      );
      expect(refusal(plain, add("c", { url: `${first}&utm_source=share#x` }))).toBe(
        "That link is already on the list."
      );
    }
  });

  it("treats a parameter that may be an identifier as part of the link", () => {
    for (const name of [
      "ref",
      "si",
      "share",
      "share_id",
      "sharing",
      "shared",
      "referrer",
      "utm_id",
    ]) {
      const first = `https://app.example/view?${name}=abc123`;
      const second = `https://app.example/view?${name}=def456`;
      const plain = ok({}, add("a", { url: first }));
      expect(ok(plain, add("b", { url: second })).outreach).toHaveLength(2);
      const space = step(plain, { type: "stop-contact", confirmed: true });
      expect(ok(space, add("b", { url: second })).outreach).toHaveLength(2);
      expect(refusal(space, add("c", { url: first }))).toContain("this is the same link");
    }
  });

  it("recognises a marked profile link shared with tracking parameters", () => {
    const space = marked({ url: "https://linkedin.com/in/ann" });
    for (const url of [
      "https://www.linkedin.com/in/ann?utm_source=share",
      "https://linkedin.com/in/ann/?utm_medium=member_desktop&ref_src=x&gclid=abc",
    ])
      expect(refusal(space, add("again", { url }))).toContain(
        `You marked "Ada from the forum" as don't contact again, and this is the same link`
      );
  });

  it("refuses every obvious spelling of a don't-contact-again link, naming the mark and the undo", () => {
    const space = marked();
    for (const [index, url] of SAME.entries()) {
      const said = refusal(space, add(`again-${index}`, { label: "Someone new", url }));
      expect(said).toContain(`You marked "Ada from the forum" as don't contact again`);
      expect(said).toContain("this is the same link");
      expect(said).toContain('tick "Yes, I may contact this person again"');
    }
    // A different path, or the same path in another letter case, is another link.
    for (const url of ["https://forum.example/u/Bea", "https://forum.example/u/ada"])
      expect(ok(space, add("other", { url })).outreach).toHaveLength(2);
  });

  it("refuses a re-add with no link and the same label, and only then", () => {
    for (const space of [marked(), marked({ url: undefined })]) {
      for (const label of ["Ada from the forum", "  ada FROM the forum  "]) {
        const said = refusal(space, add("again", { label, url: undefined }));
        expect(said).toContain("as don't contact again, and this is the same label");
        expect(said).toContain('tick "Yes, I may contact this person again"');
      }
      expect(
        ok(space, add("b", { label: "Ada from the forums", url: undefined })).outreach
      ).toHaveLength(2);
    }
    // The label is compared only when the new entry has no link of its own.
    expect(
      ok(
        marked(),
        add("b", { label: "Ada from the forum", url: "https://other.example/a" })
      ).outreach
    ).toHaveLength(2);
    // Two ordinary people may share a label.
    const plain = ok({}, add("a", { url: undefined }));
    expect(ok(plain, add("b", { url: undefined })).outreach).toHaveLength(2);
  });

  it("lets the person be added again once the mark is undone", () => {
    const space = marked({ url: undefined });
    const allowed = step(space, { type: "allow-contact", confirmed: true });
    expect(
      ok(allowed, add("b", { label: "Ada from the forum", url: undefined })).outreach
    ).toHaveLength(2);
  });

  it("refuses the same link for an ordinary contact under the same rule", () => {
    const space = ok({}, add("a", { url: "https://news.example/item?id=1" }));
    for (const url of [
      "http://www.news.example/item/?id=1#comment",
      "https://NEWS.example/item?id=1",
    ])
      expect(refusal(space, add("b", { url }))).toBe("That link is already on the list.");
  });

  it("keeps a line break in a label or need inside its Markdown bullet", () => {
    for (const br of ["\n", "\r\n", "\r", "\u2028"]) {
      const contact = {
        ...one(ok({}, add("a"))),
        label: `Ada${br}# H`,
        need: `Needs help${br}# H2`,
        invitedRound: { roundId: "r", change: `Changed${br}# H3`, at: later },
      } as OutreachContact;
      const md = toMarkdown({
        profile: DEMO_PROJECT.profile,
        strategy: null,
        result: null,
        workspace: { experiments: [], taskLog: [], outreach: [contact] },
      } as unknown as Parameters<typeof toMarkdown>[0]);
      expect(md).toContain("- **Ada # H** (");
      expect(md).toContain("  - Their need: Needs help # H2");
      expect(md).toContain("with: Changed # H3");
      expect(md.split(/\r\n|[\r\n\u2028]/).some((line) => line.startsWith("# H"))).toBe(
        false
      );
    }
  });
});

describe("outreach: when a contact was closed", () => {
  const sent = () => step(drafted(), { type: "mark-sent", confirmed: true });

  it("keeps the close time of a replied and a no-reply contact across a reload", () => {
    for (const command of [
      { type: "record-reply", reply: "They asked about pricing", at: later },
      { type: "mark-no-reply", at: later },
    ]) {
      const closed = step(sent(), command);
      expect(one(closed).closedAt).toBe(later);
      const stored = JSON.parse(JSON.stringify(closed.outreach));
      expect(normalizeOutreach(stored)).toEqual(stored);
      expect(normalizeOutreach(stored)[0].closedAt).toBe(later);
    }
  });

  it("drops a close time that is not a date, or that sits on an open contact", () => {
    const closed = JSON.parse(
      JSON.stringify(step(sent(), { type: "mark-no-reply", at: later }).outreach)
    );
    for (const closedAt of ["soon", 7, null, ""])
      expect(normalizeOutreach([{ ...closed[0], closedAt }])[0].closedAt).toBeUndefined();
    const open = JSON.parse(JSON.stringify(sent().outreach));
    expect(
      normalizeOutreach([{ ...open[0], closedAt: later }])[0].closedAt
    ).toBeUndefined();
  });
});
