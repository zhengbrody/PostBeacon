import {
  auditDraftSafety,
  charBudget,
  platformCharLimit,
  type CharBudget,
  type DraftSafetyIssue,
  type DraftSafetyReport,
} from "./contentSafety";
import type { Fact, GuestPreviewResult, ProductProfile } from "./types";

/** The two fields of the signed-out draft a visitor may change in the browser. */
export interface GuestDraftText {
  hook: string;
  body: string;
}

export const GUEST_DRAFT_HOOK_MAX = 500;
export const GUEST_DRAFT_BODY_MAX = 6000;

export function guestDraftOriginal(preview: GuestPreviewResult): GuestDraftText {
  return { hook: preview.draft.hook, body: preview.draft.body };
}

export function sameGuestDraft(a: GuestDraftText, b: GuestDraftText): boolean {
  return a.hook === b.hook && a.body === b.body;
}

/** A stored edit is browser data like any other: bounded, or dropped. */
export function normalizeGuestDraftEdit(raw: unknown): GuestDraftText | null {
  if (!raw || typeof raw !== "object") return null;
  const { hook, body } = raw as Partial<GuestDraftText>;
  if (typeof hook !== "string" || typeof body !== "string") return null;
  if (hook.length > GUEST_DRAFT_HOOK_MAX || body.length > GUEST_DRAFT_BODY_MAX) {
    return null;
  }
  return { hook, body };
}

/** Exactly what Copy puts on the clipboard. */
export function guestDraftClipboardText(text: GuestDraftText): string {
  return `${text.hook}\n\n${text.body}`.trim();
}

function previewProfile(preview: GuestPreviewResult): ProductProfile {
  return {
    name: preview.product.name,
    tagline: preview.product.tagline,
    valueProp: preview.product.valueProp,
    audience: preview.product.audience,
    differentiators: [],
    features: [],
    tone: "",
    category: "",
    // The server wrote the draft in brand voice; a guest cannot switch voices.
    publisherVoice: "brand",
  };
}

const sentences = (text: string): string[] =>
  text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((piece) => piece.trim())
    .filter(Boolean);

const draftSentences = (text: GuestDraftText): string[] =>
  sentences(`${text.hook}\n${text.body}`);

/**
 * The same deterministic truth check and platform length rule the signed-in
 * workbench uses, run in the browser on the visitor's edit. It makes no
 * request.
 *
 * The fact ledger never leaves the server, so the browser cannot ask it whether
 * a number or a limitation is verified. What it does hold is the draft the
 * server checked against that ledger. So: the unchanged draft keeps the
 * server's verdict, a sentence taken from it word for word is not re-judged,
 * and every other sentence is checked on its own, where the only support is a
 * claim sentence the server draft already carried. A plain sentence of the
 * original supports nothing new. Checking sentence by sentence also means a
 * verified number in one line cannot hide an unverified one in the next.
 */
export function auditGuestDraftEdit(
  preview: GuestPreviewResult,
  text: GuestDraftText
): DraftSafetyReport {
  const original = guestDraftOriginal(preview);
  if (sameGuestDraft(text, original)) return { ready: true, issues: [] };
  const profile = previewProfile(preview);
  const checked = draftSentences(original);
  const claims: Fact[] = checked
    .filter(
      (sentence) => !auditDraftSafety({ hook: sentence, body: "" }, [], profile).ready
    )
    .map((claim, index) => ({
      id: `preview-draft-${index}`,
      claim,
      sourceType: "page",
      status: "observed",
      confidence: 1,
      lastVerifiedAt: "",
    }));

  const issues: DraftSafetyIssue[] = auditDraftSafety(
    text,
    claims,
    profile,
    preview.channel.platformId
  ).issues.filter((item) => item.code === "over-limit");
  for (const sentence of draftSentences(text)) {
    if (checked.includes(sentence)) continue;
    for (const item of auditDraftSafety({ hook: sentence, body: "" }, claims, profile)
      .issues) {
      if (!issues.some((current) => current.code === item.code)) issues.push(item);
    }
  }
  return { ready: issues.length === 0, issues };
}

/** The platform's character budget for this draft, when the platform has a hard limit. */
export function guestDraftBudget(
  preview: GuestPreviewResult,
  text: GuestDraftText
): CharBudget | undefined {
  const limit = platformCharLimit(preview.channel.platformId);
  return limit ? charBudget(text, limit) : undefined;
}
