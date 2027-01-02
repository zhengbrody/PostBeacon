import { charBudget } from "./contentSafety";
import type { PlatformPost } from "./types";

/**
 * What a founder can see about a draft without reading it twice: how it opens,
 * how long it is, whether it carries a link and whether it ends on a question.
 * Read from the text by fixed rules. Never a model label, a score or a
 * prediction of how the draft will do. A label is given only when the text
 * plainly shows it: anything else "opens with a statement", and a bare name
 * with a dot in it ("socket.io") is not called a link.
 */
export type OpeningKind = "question" | "how-to" | "number" | "story" | "statement";

export interface DraftDescriptor {
  opening: OpeningKind;
  /** Characters of the whole draft, as the platform counter counts them. */
  length: number;
  fit: "single" | "thread" | "too-long" | "unlimited";
  hasLink: boolean;
  endsWithQuestion: boolean;
}

type DraftText = Pick<PlatformPost, "hook" | "body">;

const OPENING_NOUN: Record<OpeningKind, string> = {
  question: "a direct question",
  "how-to": "a how-to",
  number: "a number",
  story: "a first-person story",
  statement: "a statement",
};

const OPENING_NAME: Record<OpeningKind, string> = {
  question: "Direct question",
  "how-to": "How-to",
  number: "Number first",
  story: "First-person story",
  statement: "Opens with a statement",
};

const HOW_TO = /^(how to|how i|how we|here'?s how|here is how|a guide to|step \d)\b/i;
const STARTS_WITH_NUMBER = /^[$€£]?\d/;
// A story is said only of a first-person sentence told in the past tense:
// "I built…", "we lost…", "…one of my projects stopped…".
const PAST_VERB =
  "(?!(?:need|feed|speed|seed|proceed|exceed|succeed|indeed|embed|bleed|breed)\\b)[a-z]{2,}ed|built|made|spent|lost|got|went|had|wrote|found|ran|saw|broke|quit|left|took|kept|gave|thought|knew|began|sold|told|met|paid|came|did|fell|felt|heard|held|led|sent|woke|chose|grew|read|put|cut|shut|hit";
const FIRST_PERSON_PAST = new RegExp(
  `\\b(?:i|we) (?:(?:just|finally|once|also|never|almost|recently) )?(?:was|were|${PAST_VERB})\\b|\\b(?:my|our)\\b[^.!?]*?\\b(?:${PAST_VERB})\\b`,
  "i"
);
// A scheme, "www.", or a domain followed by a path. A bare dotted name is not
// called a link: it may be a library or a file.
const LINK =
  /https?:\/\/\S+|\bwww\.[a-z0-9-]+\.[a-z]{2,}|\b[a-z0-9-]+\.(com|app|io|dev|co|org|net|ai|so|sh|xyz)\/\S/i;

/** The first sentence of the draft: the opening a reader meets. */
export function openingSentence(post: DraftText): string {
  const text = (post.hook.trim() || post.body.trim()).replace(/\s+/g, " ");
  const end = text.search(/[.!?](\s|$)/);
  return end < 0 ? text : text.slice(0, end + 1);
}

function openingKind(post: DraftText): OpeningKind {
  const opening = openingSentence(post).replace(/[’‘]/g, "'");
  if (opening.endsWith("?")) return "question";
  if (HOW_TO.test(opening)) return "how-to";
  if (STARTS_WITH_NUMBER.test(opening)) return "number";
  if (FIRST_PERSON_PAST.test(opening)) return "story";
  return "statement";
}

export function describeDraft(post: DraftText, limit?: number): DraftDescriptor {
  const text = `${post.hook}\n\n${post.body}`.trim();
  const budget = limit ? charBudget(post, limit) : undefined;
  return {
    opening: openingKind(post),
    length: text.length,
    fit: !budget
      ? "unlimited"
      : budget.fitsSingle
        ? "single"
        : budget.fitsThread
          ? "thread"
          : "too-long",
    hasLink: LINK.test(text),
    endsWithQuestion: text.endsWith("?"),
  };
}

/** "Version A", "Version B", … by the draft's place in the channel. */
export function versionName(index: number): string {
  return `Version ${String.fromCharCode(65 + index)}`;
}

function lengthPhrase(descriptor: DraftDescriptor): string {
  const characters = `${descriptor.length} characters`;
  if (descriptor.fit === "thread") return `${characters}, a thread`;
  if (descriptor.fit === "too-long") return `${characters}, too long to post`;
  return characters;
}

/** "First-person story": how the draft opens, as a short name. */
export function openingName(descriptor: DraftDescriptor): string {
  return OPENING_NAME[descriptor.opening];
}

/** "First-person story · 273 characters · has a link". */
export function descriptorLine(descriptor: DraftDescriptor): string {
  return [
    OPENING_NAME[descriptor.opening],
    lengthPhrase(descriptor),
    descriptor.hasLink ? "has a link" : "no link",
    ...(descriptor.endsWithQuestion ? ["ends with a question"] : []),
  ].join(" · ");
}

/** "Version B — Direct question". */
export function versionLabel(index: number, descriptor: DraftDescriptor): string {
  return `${versionName(index)} — ${OPENING_NAME[descriptor.opening]}`;
}

/**
 * One plain line on how `to` differs from `from`, built only from what the
 * two descriptors say. Two drafts that read the same by these rules are said
 * to differ in wording only.
 */
export function whatChanged(from: DraftDescriptor, to: DraftDescriptor): string {
  const parts: string[] = [];
  if (from.opening !== to.opening)
    parts.push(
      `Opening changed from ${OPENING_NOUN[from.opening]} to ${OPENING_NOUN[to.opening]}.`
    );
  const delta = to.length - from.length;
  if (delta !== 0)
    parts.push(
      `${Math.abs(delta)} ${Math.abs(delta) === 1 ? "character" : "characters"} ${delta < 0 ? "shorter" : "longer"}.`
    );
  if (from.fit !== to.fit && to.fit !== "unlimited")
    parts.push(
      to.fit === "single"
        ? "Now fits one post."
        : to.fit === "thread"
          ? "Now needs a thread."
          : "Now too long to post."
    );
  if (from.hasLink !== to.hasLink)
    parts.push(to.hasLink ? "A link was added." : "The link was removed.");
  if (from.endsWithQuestion !== to.endsWithQuestion)
    parts.push(
      to.endsWithQuestion ? "Now ends with a question." : "No longer ends with a question."
    );
  return parts.length
    ? parts.join(" ")
    : "Same opening style and length; only the wording differs.";
}
