// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { auditDraftSafety } from "@/lib/contentSafety";
import {
  auditGuestDraftEdit,
  guestDraftBudget,
  guestDraftClipboardText,
  guestDraftOriginal,
  GUEST_DRAFT_BODY_MAX,
  GUEST_DRAFT_HOOK_MAX,
  guestDraftReceipt,
  normalizeGuestDraftEdit,
} from "@/lib/guestDraftEdit";
import {
  createPreviewHandoff,
  consumePreviewHandoffForAuthReturn,
  loadPreviewHandoff,
  markPreviewHandoffAuthPending,
  parsePreviewHandoff,
  PREVIEW_HANDOFF_TTL_MS,
  savePreviewHandoff,
  savePreviewHandoffEdit,
} from "@/lib/previewHandoff";
import { safeProductEventProperties } from "@/lib/productAnalytics";
import type { GuestPreviewResult } from "@/lib/types";

const preview: GuestPreviewResult = {
  source: { url: "https://cronwise.dev/", hostname: "cronwise.dev" },
  product: {
    name: "Cronwise",
    tagline: "Cron monitoring for small teams",
    valueProp: "Alerts when a scheduled job misses its run",
    audience: "Developers who run cron jobs",
  },
  channel: {
    platformId: "twitter",
    platformName: "X / Twitter",
    score: 82,
    rationale: "Developers discuss failed jobs there.",
    angle: "The silent failure.",
  },
  draft: {
    hook: "A cron job that fails silently is worse than one that crashes.",
    body: "Cronwise alerts the team when a scheduled job misses its run.\n\nThe free tier covers 20 jobs for 3 users.",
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
const original = guestDraftOriginal(preview);
const other: GuestPreviewResult = {
  ...preview,
  draft: { ...preview.draft, hook: "Another draft entirely." },
};
const base = guestDraftReceipt(preview);
const storage = new Map<string, string>();
const stubStorage = () => {
  storage.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
};

describe("guest draft edit: browser truth check", () => {
  it("keeps the server verdict for the untouched draft", () => {
    expect(auditGuestDraftEdit(preview, original)).toEqual({ ready: true, issues: [] });
  });

  it("passes a rewording that adds no claim", () => {
    const report = auditGuestDraftEdit(preview, {
      hook: "Silent cron failures are the expensive ones.",
      body: original.body,
    });
    expect(report.ready).toBe(true);
  });

  it("keeps a number the server draft already carried, in new surrounding words", () => {
    const report = auditGuestDraftEdit(preview, {
      hook: original.hook,
      body: "Cronwise tells the team when a job misses its run.\n\nThe free tier covers 20 jobs for 3 users.",
    });
    expect(report.ready).toBe(true);
  });

  it("blocks a traction number the server draft never carried and quotes it", () => {
    const report = auditGuestDraftEdit(preview, {
      hook: original.hook,
      body: `${original.body}\n\nAlready trusted by 10k users.`,
    });
    expect(report.ready).toBe(false);
    expect(report.issues.map((item) => item.code)).toEqual(["unsupported-metric"]);
    expect(report.issues[0].excerpt).toBe("Already trusted by 10k users.");
  });

  it("a sentence taken word for word from the server draft is not re-judged", () => {
    const report = auditGuestDraftEdit(preview, {
      hook: "Silent failures cost more than loud ones.",
      body: "The free tier covers 20 jobs for 3 users.",
    });
    expect(report.ready).toBe(true);
  });

  it("a plain sentence of the original does not support a new number", () => {
    const report = auditGuestDraftEdit(preview, {
      hook: original.hook,
      body: "Cronwise alerts 5,000 teams when a scheduled job misses its run.",
    });
    expect(report.issues.map((item) => item.code)).toContain("unsupported-metric");
  });

  it("blocks a first-person line, an invented result, a promise and a placeholder", () => {
    const codes = (body: string) =>
      auditGuestDraftEdit(preview, { hook: original.hook, body }).issues.map(
        (item) => item.code
      );
    expect(codes("I built this after my own job failed.")).toContain("brand-impersonation");
    expect(codes("Our tests show alerts arrive faster.")).toContain("invented-result");
    expect(codes("Cronwise is guaranteed to catch every failure.")).toContain(
      "unsupported-guarantee"
    );
    expect(codes("Try it at [link].")).toContain("placeholder");
  });

  it("applies the platform character limit to the edit", () => {
    const long = { hook: original.hook, body: "word ".repeat(80).trim() };
    expect(auditGuestDraftEdit(preview, long).issues.map((item) => item.code)).toEqual([
      "over-limit",
    ]);
    expect(guestDraftBudget(preview, long)?.fitsThread).toBe(false);
    expect(guestDraftBudget(preview, original)?.limit).toBe(280);
    expect(
      guestDraftBudget(
        { ...preview, channel: { ...preview.channel, platformId: "reddit" } },
        long
      )
    ).toBeUndefined();
  });

  it("copies the first line, a blank line and the post", () => {
    expect(guestDraftClipboardText({ hook: "A", body: "B" })).toBe("A\n\nB");
    expect(guestDraftClipboardText({ hook: "", body: " B " })).toBe("B");
  });

  it("drops a stored edit that is malformed, oversized or from another draft", () => {
    expect(
      normalizeGuestDraftEdit({ hook: "A", body: "B", base, extra: 1 }, preview)
    ).toEqual({ hook: "A", body: "B", base });
    expect(normalizeGuestDraftEdit({ hook: "A", base }, preview)).toBeNull();
    expect(normalizeGuestDraftEdit({ hook: 1, body: "B", base }, preview)).toBeNull();
    expect(
      normalizeGuestDraftEdit(
        { hook: "A", body: "x".repeat(GUEST_DRAFT_BODY_MAX + 1), base },
        preview
      )
    ).toBeNull();
    expect(
      normalizeGuestDraftEdit(
        { hook: "x".repeat(GUEST_DRAFT_HOOK_MAX + 1), body: "B", base },
        preview
      )
    ).toBeNull();
    expect(
      normalizeGuestDraftEdit(
        { hook: "x".repeat(GUEST_DRAFT_HOOK_MAX), body: "B", base },
        preview
      )
    ).not.toBeNull();
    expect(normalizeGuestDraftEdit({ hook: "A", body: "B" }, preview)).toBeNull();
    expect(normalizeGuestDraftEdit({ hook: "A", body: "B", base }, other)).toBeNull();
  });
});

describe("guest draft edit: a line break or the seam cannot split a claim", () => {
  const codes = (hook: string, body: string) =>
    auditGuestDraftEdit(preview, { hook, body }).issues.map((item) => item.code);

  it.each([
    [
      "Already trusted by 10k\nusers. One customer\nsaid it saved their weekend.",
      ["unsupported-metric", "invented-testimonial"],
    ],
    [
      "Already trusted by 10k\n\nusers. One customer\n\nsaid it saved their weekend.",
      ["unsupported-metric", "invented-testimonial"],
    ],
    ["$50k\nin revenue last month.", ["unsupported-metric"]],
    ["$50k\n\nin revenue last month.", ["unsupported-metric"]],
    ["Cronwise does\nnot support Windows.", ["unsupported-limitation"]],
    ["Cronwise does\n\nnot support Windows.", ["unsupported-limitation"]],
    ["As an\nengineer, this hurts.", ["invented-identity"]],
    ["As an\n\nengineer, this hurts.", ["invented-identity"]],
    ["Try it at [your\nlink]", ["placeholder"]],
    ["Try it at [your\n\nlink]", ["placeholder"]],
  ])("blocks %j", (body, expected) => {
    const found = codes(original.hook, body);
    for (const code of expected) expect(found).toContain(code);
  });

  it("blocks a claim split between the first line and the post", () => {
    expect(codes("Trusted by 10k", "users. Cronwise alerts the team.")).toContain(
      "unsupported-metric"
    );
  });

  it("a line wrap inside a claim the server approved still passes", () => {
    expect(
      auditGuestDraftEdit(preview, {
        hook: "Silent failures cost more than loud ones.",
        body: "The free tier covers 20 jobs\nfor 3 users.",
      })
    ).toEqual({ ready: true, issues: [] });
  });

  it("every sentence of the first line is checked, not only the first match", () => {
    expect(
      codes(
        "The free tier covers 20 jobs for 3 users. Already trusted by 10k users.",
        "Cronwise alerts the team."
      )
    ).toEqual(["unsupported-metric"]);
  });

  it("a reworded claim keeps the server draft's support only with its numbers", () => {
    const body = (line: string) =>
      auditGuestDraftEdit(preview, { hook: original.hook, body: line });
    // Passes only because the server draft carried this claim.
    expect(body("Today the free tier covers 20 jobs for 3 users.").ready).toBe(true);
    expect(
      body("Today the free tier covers 200 jobs for 30 users.").issues.map((i) => i.code)
    ).toEqual(["unsupported-metric"]);
  });

  it("a plain sentence of the server draft supports no new limitation", () => {
    expect(
      codes(
        original.hook,
        "Cronwise does not alert the team when a scheduled job misses its run."
      )
    ).toEqual(["unsupported-limitation"]);
  });

  it("the whole text is judged too, so a full stop cannot split a placeholder", () => {
    expect(codes(original.hook, "Try it at [add your link here. Soon.]")).toEqual([
      "placeholder",
    ]);
  });

  it("gives a guest something a guest can do", () => {
    const fix = (line: string) =>
      auditGuestDraftEdit(preview, { hook: original.hook, body: line }).issues[0].fix;
    for (const line of [
      "I built this after my own job failed.",
      "Already trusted by 10k users.",
      "Cronwise does not support Windows.",
      "Our tests show alerts arrive faster.",
    ]) {
      expect(fix(line)).not.toMatch(/Fact Ledger|switch the project|product profile/);
    }
    expect(fix("I built this after my own job failed.")).toContain("without I, me or my");
    // The shared wording for signed-in founders is untouched.
    expect(
      auditDraftSafety({ hook: "Trusted by 10k users.", body: "" }, [], {
        name: "Cronwise",
        tagline: "",
        valueProp: "",
        audience: "",
        differentiators: [],
        features: [],
        tone: "",
        category: "",
      }).issues[0].fix
    ).toBe("Use a verified number from the product profile or remove it.");
  });

  it("applies the high-risk outcome rule when the server says the product is regulated", () => {
    const line = { hook: "Foliowise", body: "Foliowise helps you beat the market." };
    const finance: GuestPreviewResult = {
      ...preview,
      product: { ...preview.product, name: "Foliowise", regulated: true },
    };
    expect(auditGuestDraftEdit(finance, line).issues.map((item) => item.code)).toEqual([
      "regulated-outcome",
    ]);
    expect(
      auditGuestDraftEdit(
        { ...finance, product: { ...preview.product, name: "Foliowise" } },
        line
      ).ready
    ).toBe(true);
  });
});

describe("guest draft edit: handoff and analytics boundary", () => {
  beforeEach(stubStorage);
  afterEach(() => vi.unstubAllGlobals());
  const now = Date.parse("2026-12-27T12:00:00.000Z");
  const edit = { hook: "My own first line", body: "My own post." };

  it("carries the edit in the same record, under the same expiry", () => {
    savePreviewHandoff(createPreviewHandoff(preview.source.url, preview, now));
    expect(savePreviewHandoffEdit(edit, base, now + 1000)).toBe(true);
    const stored = loadPreviewHandoff(now + 2000);
    expect(stored?.edit).toEqual({ ...edit, base });
    expect(stored?.preview.draft.hook).toBe(original.hook);
    expect(stored?.expiresAt).toBe(new Date(now + PREVIEW_HANDOFF_TTL_MS).toISOString());
    expect(loadPreviewHandoff(now + PREVIEW_HANDOFF_TTL_MS)).toBeNull();
    expect(storage.size).toBe(0);
  });

  it("restoring the original removes the edit and nothing else", () => {
    savePreviewHandoff(createPreviewHandoff(preview.source.url, preview, now));
    savePreviewHandoffEdit(edit, base, now);
    savePreviewHandoffEdit(null, base, now);
    expect(loadPreviewHandoff(now)).toEqual(
      createPreviewHandoff(preview.source.url, preview, now)
    );
  });

  it("does not create a record when no preview is stored", () => {
    expect(savePreviewHandoffEdit(edit, base, now)).toBe(false);
    expect(storage.size).toBe(0);
  });

  it("keeps the one-time sign-in nonce rules with an edit present", () => {
    savePreviewHandoff(createPreviewHandoff(preview.source.url, preview, now));
    savePreviewHandoffEdit(edit, base, now);
    const nonce = markPreviewHandoffAuthPending(now);
    expect(nonce).toBeTruthy();
    // Editing after sign-in started must not drop the pending nonce.
    savePreviewHandoffEdit({ ...edit, body: "Changed again." }, base, now);
    expect(consumePreviewHandoffForAuthReturn("wrong", now)).toBeNull();
    const consumed = consumePreviewHandoffForAuthReturn(nonce!, now);
    expect(consumed?.edit?.body).toBe("Changed again.");
    expect(consumePreviewHandoffForAuthReturn(nonce!, now)).toBeNull();
  });

  it("an edit is never written onto, or read beside, another tab's preview", () => {
    // Tab B replaced the stored preview; tab A, still showing the first draft, types.
    savePreviewHandoff(createPreviewHandoff(other.source.url, other, now));
    expect(savePreviewHandoffEdit(edit, base, now)).toBe(false);
    expect(loadPreviewHandoff(now)?.edit).toBeUndefined();
    // A record that somehow pairs one draft with another draft's edit drops the edit.
    const handoff = createPreviewHandoff(other.source.url, other, now);
    expect(parsePreviewHandoff({ ...handoff, edit: { ...edit, base } }, now)).toEqual(
      handoff
    );
  });

  it("only a literal true keeps the regulated flag in the stored preview", () => {
    const withFlag = (regulated: unknown) =>
      parsePreviewHandoff(
        {
          ...createPreviewHandoff(preview.source.url, preview, now),
          preview: { ...preview, product: { ...preview.product, regulated } },
        },
        now
      )?.preview.product;
    expect(withFlag(true)?.regulated).toBe(true);
    expect(withFlag("true")).toEqual(preview.product);
    expect(withFlag(1)).toEqual(preview.product);
    expect(withFlag(false)).toEqual(preview.product);
  });

  it("a bad stored edit is dropped without losing the preview", () => {
    const handoff = createPreviewHandoff(preview.source.url, preview, now);
    const parsed = parsePreviewHandoff({ ...handoff, edit: { hook: 7 } }, now);
    expect(parsed).toEqual(handoff);
  });

  it("the analytics allowlist has no field an edit could ride in", () => {
    expect(
      safeProductEventProperties({ mode: "guest", edit, hook: edit.hook, body: edit.body })
    ).toEqual({ mode: "guest" });
  });
});

describe("guest draft edit: a line above cannot excuse a claim below", () => {
  const shown: GuestPreviewResult = {
    ...preview,
    channel: { ...preview.channel, platformId: "reddit" },
    draft: {
      ...preview.draft,
      hook: "Cronwise watches your cron jobs.",
      body: "It alerts you when a job fails.",
    },
  };
  const profile = {
    name: shown.product.name,
    tagline: shown.product.tagline,
    valueProp: shown.product.valueProp,
    audience: shown.product.audience,
    differentiators: [],
    features: [],
    tone: "",
    category: "",
  };
  const guest = (added: string) =>
    auditGuestDraftEdit(shown, {
      hook: shown.draft.hook,
      body: `${shown.draft.body}\n${added}`,
    });

  it.each([
    ["Cron is not simple\nGuaranteed results every time", "unsupported-guarantee"],
    ["Not another dashboard\n100% uptime", "unsupported-guarantee"],
    ["We will share more soon\nSignups doubled last week", "invented-result"],
    ["If you run cron\nOur test showed a 40% lift", "invented-result"],
    ["- never miss a run\n- guaranteed results", "unsupported-guarantee"],
    ["Nothing to install\nRisk-free", "unsupported-guarantee"],
    ["No setup\n\nGuaranteed results", "unsupported-guarantee"],
    ["Don't babysit cron\nGuaranteed results", "unsupported-guarantee"],
    ["You will like this\nWe got 40 replies in a day", "invented-result"],
    ["Guaranteed results every time", "unsupported-guarantee"],
  ])("blocks %j", (added, code) => {
    expect(guest(added).issues.map((item) => item.code)).toContain(code);
  });

  it("blocks whenever the shared gate blocks the claim line alone", () => {
    const leadIns = [
      "Cron is not simple",
      "Not another dashboard",
      "We will share more soon",
      "If you run cron",
      "- never miss a run",
      "Nothing to install",
      "No setup",
      "Don't babysit cron",
      "You will like this",
      "We can't promise anything",
      "When it ships",
      "Never again",
    ];
    const claimLines = [
      "Guaranteed results every time",
      "100% uptime",
      "Risk-free",
      "- guaranteed results",
      "Signups doubled last week",
      "Our test showed a 40% lift",
      "We got 40 replies in a day",
      "Early results are promising",
      "It never fails",
    ];
    let blockedAlone = 0;
    for (const claim of claimLines) {
      if (auditDraftSafety({ hook: claim, body: "" }, [], profile).ready) continue;
      blockedAlone++;
      for (const lead of leadIns) {
        for (const gap of ["\n", "\n\n"]) {
          expect(guest(`${lead}${gap}${claim}`).ready, `${lead} / ${claim}`).toBe(false);
        }
      }
    }
    expect(blockedAlone).toBeGreaterThanOrEqual(6);
  });

  it("an approved promise wrapped across lines stays approved", () => {
    const promised: GuestPreviewResult = {
      ...shown,
      draft: {
        ...shown.draft,
        body: "Cronwise is guaranteed to alert you within one minute.",
      },
    };
    expect(
      auditGuestDraftEdit(promised, {
        hook: "A new first line.",
        body: "Cronwise is guaranteed to alert you\nwithin one minute.",
      }).ready
    ).toBe(true);
  });
});

describe("guest draft edit: small rules worth pinning", () => {
  it("any run of white space is layout, not only a line break", () => {
    const short: GuestPreviewResult = {
      ...preview,
      draft: { ...preview.draft, body: "By 12 teams." },
    };
    expect(
      auditGuestDraftEdit(short, { hook: "A new first line.", body: "By 12\t teams." })
        .ready
    ).toBe(true);
  });

  it("only a literal true switches the high-risk rule on", () => {
    const truthy = {
      ...preview,
      product: { ...preview.product, regulated: "yes" },
    } as unknown as GuestPreviewResult;
    expect(
      auditGuestDraftEdit(truthy, {
        hook: "Foliowise",
        body: "It helps you beat the market.",
      }).ready
    ).toBe(true);
  });

  it("the receipt covers the source URL as well as the draft", () => {
    expect(
      guestDraftReceipt({
        ...preview,
        source: { url: "https://other.example/", hostname: "other.example" },
      })
    ).not.toBe(guestDraftReceipt(preview));
  });
});
