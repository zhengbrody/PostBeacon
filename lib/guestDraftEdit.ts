import {
  auditDraftSafety,
  charBudget,
  platformCharLimit,
  type CharBudget,
  type DraftSafetyCode,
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

/** An edit as kept in the browser record, with the receipt of its draft. */
export interface StoredGuestDraftEdit extends GuestDraftText {
  base: string;
}

/** A stored edit is browser data like any other: bounded, bound to the draft
 * it was made from, or dropped. */
export function normalizeGuestDraftEdit(
  raw: unknown,
  preview: GuestPreviewResult
): StoredGuestDraftEdit | null {
  if (!raw || typeof raw !== "object") return null;
  const { hook, body, base } = raw as Partial<StoredGuestDraftEdit>;
  if (typeof hook !== "string" || typeof body !== "string") return null;
  if (hook.length > GUEST_DRAFT_HOOK_MAX || body.length > GUEST_DRAFT_BODY_MAX) {
    return null;
  }
  if (base !== guestDraftReceipt(preview)) return null;
  return { hook, body, base };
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
    // The server says whether its high-risk outcome rule applied to this
    // product. Its category text stays on the server, so the browser names a
    // category that rule recognises.
    category: preview.product.regulated === true ? "credit" : "",
    // The server wrote the draft in brand voice; a guest cannot switch voices.
    publisherVoice: "brand",
  };
}

/** Line breaks are layout, not grammar: "10k\nusers" is the claim "10k users". */
const flatten = (value: string): string => value.replace(/\s+/g, " ").trim();

/** Hook and body as one line of prose, so a claim cannot hide in the seam. */
const flatDraft = (text: GuestDraftText): string => flatten(`${text.hook} ${text.body}`);

/** Sentences end at punctuation only. */
const sentences = (flat: string): string[] =>
  flat
    .split(/(?<=[.!?])\s+/)
    .map((piece) => piece.trim())
    .filter(Boolean);

const numbers = (value: string): string[] =>
  (value.match(/\d[\d,.]*(?:\s*(?:[kmb]\b|%))?/gi) ?? []).map((token) =>
    token.replace(/[\s,]/g, "").replace(/\.$/, "").toLowerCase()
  );

/**
 * A short, stable receipt of the server draft an edit was made from. An edit
 * is only ever shown beside the draft with the same receipt.
 */
export function guestDraftReceipt(preview: GuestPreviewResult): string {
  const source = `${preview.source.url}\u0000${preview.draft.hook}\u0000${preview.draft.body}`;
  let hash = 0x811c9dc5;
  for (let index = 0; index < source.length; index++) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${source.length.toString(36)}-${hash.toString(36)}`;
}

/** What a signed-out visitor can actually do about each issue. The shared
 * wording points at the Fact Ledger and the voice switch, which need an account. */
const GUEST_FIX: Partial<Record<DraftSafetyCode, string>> = {
  "brand-impersonation":
    "This preview is written in the product's voice. Rewrite the sentence without I, me or my. After signing in you can choose to write as the founder.",
  "invented-anecdote": "Remove the personal story, or say what the product does instead.",
  "invented-identity": "Remove the credential.",
  "invented-testimonial":
    "Remove the quote, or describe the problem without attributing it to someone.",
  "unsupported-limitation":
    "Remove the limitation here. After signing in you can confirm it as a fact first.",
  "unsupported-metric":
    "Remove the number, or keep the number exactly as the original draft states it. After signing in you can confirm new facts.",
  "invented-result":
    "Nothing has been posted yet. Remove the claim. After signing in you can confirm a real result as a fact.",
  "unsupported-guarantee": "Say what the product does instead of promising an outcome.",
  "unsupported-social-proof":
    "Remove the sentence about what users say or love, or say what the product does. After signing in you can confirm it as a fact first.",
  "unsupported-scarcity":
    "Remove the line about how few are left. After signing in you can confirm the real limit as a fact.",
  "unsupported-saving":
    "Say what the product does instead of promising how much it saves. After signing in you can confirm the saving as a fact.",
};

/**
 * Rules a line break must not weaken. A "not" or "will" on the line above can
 * excuse a promise or a result, and an approved claim on the line above can
 * lend its words to a new number, limitation or other claim below it.
 */
const LINE_BOUND_CODES = new Set<DraftSafetyCode>([
  "unsupported-guarantee",
  "invented-result",
  "regulated-outcome",
  "unsupported-metric",
  "unsupported-limitation",
  "unsupported-social-proof",
  "unsupported-scarcity",
  "unsupported-saving",
]);
/** The ones the words before a claim can excuse, judged on the whole laid-out text too. */
const CLAUSE_BOUND_CODES = new Set<DraftSafetyCode>([
  "unsupported-guarantee",
  "invented-result",
  "regulated-outcome",
]);

/**
 * The same deterministic truth check and platform length rule the signed-in
 * workbench uses, run in the browser on the visitor's edit. It makes no
 * request.
 *
 * The fact ledger never leaves the server, so the browser cannot ask it whether
 * a number or a limitation is verified. What it does hold is the draft the
 * server checked against that ledger. So the unchanged draft keeps the
 * server's verdict, and an edit passes only if all of these pass:
 *
 * - the platform length rule on the text as laid out;
 * - the whole gate on the text read as one line, first line and post joined,
 *   so a line break or the seam cannot split a claim in two;
 * - the gate on every sentence of that line that is not word for word in the
 *   server draft. One verified number therefore cannot hide an unverified one;
 * - the promise and result rules on the text as laid out, so a "not" or "will"
 *   on the line above cannot excuse a claim;
 * - those rules and the number, limitation, praise, scarcity and saving rules
 *   on each line that is not part of the server draft, so an approved claim
 *   whose full stop was removed cannot lend its words to a new line below it.
 *
 * The only support is a claim sentence the server draft already carried, and
 * a sentence that leans on it may not carry a number the server draft lacks.
 */
export function auditGuestDraftEdit(
  preview: GuestPreviewResult,
  text: GuestDraftText
): DraftSafetyReport {
  const original = guestDraftOriginal(preview);
  if (sameGuestDraft(text, original)) return { ready: true, issues: [] };
  const profile = previewProfile(preview);
  const audit = (hook: string, facts: Fact[]) =>
    auditDraftSafety({ hook, body: "" }, facts, profile).issues;

  const checked = sentences(flatDraft(original));
  const knownNumbers = new Set(numbers(flatDraft(original)));
  const claims: Fact[] = checked
    .filter((sentence) => audit(sentence, []).length > 0)
    .map((claim, index) => ({
      id: `preview-draft-${index}`,
      claim,
      sourceType: "page",
      status: "observed",
      confidence: 1,
      lastVerifiedAt: "",
    }));

  const issues: DraftSafetyIssue[] = [];
  const add = (found: DraftSafetyIssue[]) => {
    for (const item of found) {
      if (!issues.some((current) => current.code === item.code)) {
        issues.push({ ...item, fix: GUEST_FIX[item.code] ?? item.fix });
      }
    }
  };

  add(
    auditDraftSafety(text, claims, profile, preview.channel.platformId).issues.filter(
      (item) => item.code === "over-limit"
    )
  );
  const flat = flatDraft(text);
  // The whole-text gate quotes the sentence it objects to. When that is a
  // sentence of the server draft, the server already settled it; the other
  // sentences are judged one by one below.
  add(audit(flat, claims).filter((item) => !checked.includes(item.excerpt)));
  for (const sentence of sentences(flat)) {
    if (checked.includes(sentence)) continue;
    const supported = audit(sentence, claims);
    add(supported);
    // Support is judged on shared words, which would let "20 jobs" become
    // "200 jobs". A sentence that needed the server draft's support keeps it
    // only with the server draft's numbers.
    if (numbers(sentence).some((token) => !knownNumbers.has(token))) {
      add(
        audit(sentence, []).filter(
          (item) => !supported.some((current) => current.code === item.code)
        )
      );
    }
  }

  // Reading line breaks as spaces must not let "Not another dashboard" on one
  // line excuse "100% uptime" on the next. For the rules a negation, a future
  // word or a condition can excuse, a line break still ends the clause: the
  // text as laid out, and each sentence of each line, must pass too. A line
  // that is part of the server draft is not re-judged, so an approved claim
  // wrapped across lines stays approved. A new line is also judged for its own
  // numbers and limitations: it is a sentence of its own even when the line
  // above lost its full stop.
  const only = (codes: Set<DraftSafetyCode>, found: DraftSafetyIssue[]) =>
    found.filter((item) => codes.has(item.code));
  const approved = flatDraft(original);
  add(only(CLAUSE_BOUND_CODES, auditDraftSafety(text, claims, profile).issues));
  for (const line of `${text.hook}\n${text.body}`.split(/\n+/).map(flatten)) {
    if (!line || approved.includes(line)) continue;
    for (const sentence of sentences(line))
      add(only(LINE_BOUND_CODES, audit(sentence, claims)));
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
