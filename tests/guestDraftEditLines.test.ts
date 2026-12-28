import { describe, expect, it } from "vitest";
import type { DraftSafetyCode } from "@/lib/contentSafety";
import { auditGuestDraftEdit, guestDraftOriginal } from "@/lib/guestDraftEdit";
import type { GuestPreviewResult } from "@/lib/types";

// An approved claim whose full stop was removed used to lend its words to a
// new line below it: read as one line, "…for 3 users It can't send SMS alerts"
// shares most of its words with the approved sentence. A new line is now
// judged as a sentence of its own.

const preview: GuestPreviewResult = {
  source: { url: "https://cronwise.dev/", hostname: "cronwise.dev" },
  product: {
    name: "Cronwise",
    tagline: "Cron monitoring for small teams",
    valueProp: "Alerts when a scheduled job misses its run",
    audience: "Developers who run cron jobs",
  },
  channel: {
    platformId: "reddit",
    platformName: "Reddit",
    score: 82,
    rationale: "Developers discuss failed jobs there.",
    angle: "The silent failure.",
  },
  draft: {
    hook: "A cron job that fails silently is worse than one that crashes.",
    body: "It alerts you when a job fails.\nThe free tier covers 20 jobs for 3 users.",
    imageSuggestion: "",
    bestTime: "",
    caveats: "",
    truthCheck: "passed",
  },
  provenance: {
    analysis: { provider: "openai", model: "test" },
    scoring: [{ provider: "openai", model: "test" }],
    content: { provider: "openai", model: "test" },
  },
};
const { hook } = guestDraftOriginal(preview);
const NO_STOP = "It alerts you when a job fails.\nThe free tier covers 20 jobs for 3 users";
const codes = (body: string) =>
  auditGuestDraftEdit(preview, { hook, body }).issues.map((issue) => issue.code);

describe("guest draft edit: a new line under an approved claim", () => {
  it.each<[string, DraftSafetyCode]>([
    [`${NO_STOP}\nIt can't send SMS alerts.`, "unsupported-limitation"],
    [`${NO_STOP}\nCronwise does not support Windows.`, "unsupported-limitation"],
    [`${NO_STOP}\nTrusted by 20 users`, "unsupported-metric"],
    [`${NO_STOP}\nTrusted by 3 users`, "unsupported-metric"],
    [`${NO_STOP}\n\nIt can't send SMS alerts.`, "unsupported-limitation"],
    [`${NO_STOP}\nPeople love it`, "unsupported-social-proof"],
    [`${NO_STOP}\nOnly 3 spots left`, "unsupported-scarcity"],
    [`${NO_STOP}\nThis will save you hours`, "unsupported-saving"],
    [`${NO_STOP} It can't send SMS alerts.`, "unsupported-limitation"],
    [`${NO_STOP} Trusted by 20 users`, "unsupported-metric"],
    // What a plan allows is not how many use it.
    [`${NO_STOP}.\n3 users.`, "unsupported-metric"],
    [`${NO_STOP}.\n\n3 users.`, "unsupported-metric"],
    [`${NO_STOP}. 3 users.`, "unsupported-metric"],
    [`${NO_STOP}.\nTrusted by 3 users.`, "unsupported-metric"],
  ])("blocks %j", (body, code) => {
    expect(codes(body)).toContain(code);
  });

  it.each([
    "It alerts you when a job fails.\nThe free tier covers 20 jobs\nfor 3 users.",
    "It alerts you when a job fails.\nThe free tier covers 20 jobs for\n3 users.",
    "It alerts you when a job fails.\n\nThe free tier covers 20 jobs for 3 users.",
    "It alerts you the moment a job fails.\nThe free tier covers 20 jobs for 3 users.",
    `${NO_STOP}\nTry it on one job first.`,
    `${NO_STOP}\nIt is not magic.`,
  ])("passes %j", (body) => {
    expect(codes(body)).toEqual([]);
  });

  it("tells a signed-out visitor what to change for the new kinds of claim", () => {
    const fixes = auditGuestDraftEdit(preview, {
      hook,
      body: `${NO_STOP}.\nPeople love it. Only 3 spots left. This will save you hours.`,
    }).issues.map((issue) => issue.fix);
    expect(fixes).toHaveLength(3);
    for (const fix of fixes) {
      expect(fix).toMatch(/After signing in/);
      expect(fix).not.toMatch(/Fact Ledger/);
    }
  });
});
