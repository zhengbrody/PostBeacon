import { describe, expect, it } from "vitest";
import {
  describeDraft,
  descriptorLine,
  openingSentence,
  versionLabel,
  versionName,
  whatChanged,
} from "@/lib/draftVersions";
import { DEMO_PROJECT } from "@/lib/demo";

const draft = (hook: string, body = "Body text.") => ({ hook, body });

describe("what a draft's text says about itself", () => {
  it.each([
    ["How do you notice when a cron job stops checking in?", "question"],
    ["How to catch a cron job that stopped", "how-to"],
    ["Here's how I watch my backups", "how-to"],
    ["3 backups failed before anyone noticed", "number"],
    ["$40 a month bought me nothing", "number"],
    ["A backup job on one of my projects stopped running in March. I found out.", "story"],
    ["After a backup silently failed, I built a cron monitor", "story"],
    ["I’m done guessing whether the job ran", "statement"],
    ["Cron jobs fail silently and nobody is told", "statement"],
    // The review's counterexamples: neither a story nor a problem.
    ["Our API is now 2x faster.", "statement"],
    ["Hard drives are cheap.", "statement"],
    ["We need a better way to watch cron jobs", "statement"],
    ["We finally shipped CSV export", "story"],
    ["Cronwise watches cron jobs", "statement"],
  ])("%s → %s", (hook, opening) => {
    expect(describeDraft(draft(hook)).opening).toBe(opening);
  });

  it("reads the opening from the first sentence only, and from the body when the hook is empty", () => {
    expect(openingSentence(draft("Jobs run nightly. Do yours?"))).toBe("Jobs run nightly.");
    expect(describeDraft(draft("Jobs run nightly. Do yours?")).opening).toBe("statement");
    expect(describeDraft(draft("", "Why did it stop? Nobody knew.")).opening).toBe(
      "question"
    );
  });

  it("counts length like the platform counter and names the fit", () => {
    const short = describeDraft(draft("Hello", "World"), 280);
    expect(short).toMatchObject({ length: 12, fit: "single" });
    const thread = describeDraft(draft("a".repeat(200), "b".repeat(200)), 280);
    expect(thread.fit).toBe("thread");
    expect(describeDraft(draft("a".repeat(300)), 280).fit).toBe("too-long");
    expect(describeDraft(draft("a".repeat(300))).fit).toBe("unlimited");
  });

  it("sees a link and a closing question", () => {
    expect(describeDraft(draft("Hi", "Try cronwise.dev/p/your-id")).hasLink).toBe(true);
    expect(describeDraft(draft("Hi", "See https://example.org")).hasLink).toBe(true);
    expect(describeDraft(draft("Hi", "No address here.")).hasLink).toBe(false);
    // A dotted name is not a link.
    expect(describeDraft(draft("Hi", "Built on socket.io")).hasLink).toBe(false);
    expect(descriptorLine(describeDraft(draft("Hi", "socket.io")))).toContain("no link");
    expect(describeDraft(draft("Hi", "Docs at www.example.org")).hasLink).toBe(true);
    expect(describeDraft(draft("Hi", "What would you add?")).endsWithQuestion).toBe(true);
    expect(describeDraft(draft("What? No.", "Done.")).endsWithQuestion).toBe(false);
  });

  it("is the same for the same text, and never a score or a prediction", () => {
    for (const channel of DEMO_PROJECT.result.content)
      for (const post of channel.posts) {
        const line = descriptorLine(describeDraft(post, 280));
        expect(line).toBe(descriptorLine(describeDraft({ ...post }, 280)));
        expect(line).not.toMatch(/%|score|likely|predict|viral|probab/i);
      }
  });

  it("names versions by place and opening", () => {
    expect(versionName(0)).toBe("Version A");
    expect(versionName(2)).toBe("Version C");
    expect(versionLabel(1, describeDraft(draft("Why now?")))).toBe(
      "Version B — Direct question"
    );
    expect(descriptorLine(describeDraft(draft("Why now?", "See a.dev/x"), 280))).toBe(
      "Direct question · 21 characters · has a link"
    );
    expect(versionLabel(0, describeDraft(draft("Hard drives are cheap.")))).toBe(
      "Version A — Opens with a statement"
    );
  });
});

describe("what changed between two drafts", () => {
  const story = describeDraft(draft("I lost a backup in March.", "It was silent."), 280);
  it("says how the opening changed, in plain words", () => {
    const question = describeDraft(
      draft("How do you notice a dead cron job?", "It was silent."),
      280
    );
    expect(whatChanged(story, question)).toBe(
      "Opening changed from a first-person story to a direct question. 9 characters longer."
    );
  });

  it("names length, fit, link and closing-question changes", () => {
    const longer = describeDraft(
      draft(
        "I lost a backup in March.",
        `${"x".repeat(270)}\n\nSee a.dev/x now. Would you use it?`
      ),
      280
    );
    const line = whatChanged(story, longer);
    expect(line).toContain("characters longer.");
    expect(line).toContain("Now needs a thread.");
    expect(line).toContain("A link was added.");
    expect(line).toContain("Now ends with a question.");
    expect(whatChanged(longer, story)).toContain("The link was removed.");
    expect(whatChanged(longer, story)).toContain("Now fits one post.");
  });

  it("does not invent a difference when the rules see none", () => {
    const other = describeDraft(draft("I lost a backup in April.", "It was silent."), 280);
    expect(whatChanged(story, other)).toBe(
      "Same opening style and length; only the wording differs."
    );
  });
});
