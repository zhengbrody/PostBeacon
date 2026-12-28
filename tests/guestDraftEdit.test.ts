// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  auditGuestDraftEdit,
  guestDraftBudget,
  guestDraftClipboardText,
  guestDraftOriginal,
  GUEST_DRAFT_BODY_MAX,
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

  it("drops a stored edit that is malformed or oversized", () => {
    expect(normalizeGuestDraftEdit({ hook: "A", body: "B", extra: 1 })).toEqual({
      hook: "A",
      body: "B",
    });
    expect(normalizeGuestDraftEdit({ hook: "A" })).toBeNull();
    expect(normalizeGuestDraftEdit({ hook: 1, body: "B" })).toBeNull();
    expect(
      normalizeGuestDraftEdit({ hook: "A", body: "x".repeat(GUEST_DRAFT_BODY_MAX + 1) })
    ).toBeNull();
  });
});

describe("guest draft edit: handoff and analytics boundary", () => {
  beforeEach(stubStorage);
  afterEach(() => vi.unstubAllGlobals());
  const now = Date.parse("2026-12-27T12:00:00.000Z");
  const edit = { hook: "My own first line", body: "My own post." };

  it("carries the edit in the same record, under the same expiry", () => {
    savePreviewHandoff(createPreviewHandoff(preview.source.url, preview, now));
    expect(savePreviewHandoffEdit(edit, now + 1000)).toBe(true);
    const stored = loadPreviewHandoff(now + 2000);
    expect(stored?.edit).toEqual(edit);
    expect(stored?.preview.draft.hook).toBe(original.hook);
    expect(stored?.expiresAt).toBe(new Date(now + PREVIEW_HANDOFF_TTL_MS).toISOString());
    expect(loadPreviewHandoff(now + PREVIEW_HANDOFF_TTL_MS)).toBeNull();
    expect(storage.size).toBe(0);
  });

  it("restoring the original removes the edit and nothing else", () => {
    savePreviewHandoff(createPreviewHandoff(preview.source.url, preview, now));
    savePreviewHandoffEdit(edit, now);
    savePreviewHandoffEdit(null, now);
    expect(loadPreviewHandoff(now)).toEqual(
      createPreviewHandoff(preview.source.url, preview, now)
    );
  });

  it("does not create a record when no preview is stored", () => {
    expect(savePreviewHandoffEdit(edit, now)).toBe(false);
    expect(storage.size).toBe(0);
  });

  it("keeps the one-time sign-in nonce rules with an edit present", () => {
    savePreviewHandoff(createPreviewHandoff(preview.source.url, preview, now));
    savePreviewHandoffEdit(edit, now);
    const nonce = markPreviewHandoffAuthPending(now);
    expect(nonce).toBeTruthy();
    // Editing after sign-in started must not drop the pending nonce.
    savePreviewHandoffEdit({ ...edit, body: "Changed again." }, now);
    expect(consumePreviewHandoffForAuthReturn("wrong", now)).toBeNull();
    const consumed = consumePreviewHandoffForAuthReturn(nonce!, now);
    expect(consumed?.edit?.body).toBe("Changed again.");
    expect(consumePreviewHandoffForAuthReturn(nonce!, now)).toBeNull();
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
