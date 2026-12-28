import { asRecord, asRecordList, asString, clipString } from "./coerce";
import { auditDraftSafety, type DraftSafetyCode } from "./contentSafety";
import { trialProductFacts } from "./opportunityResearch";
import { isSafeExternalHref } from "./urlPolicy";
import type {
  Fact,
  OpportunityResearch,
  OutreachContact,
  OutreachStatus,
  ProductProfile,
  Round,
  WorkspaceState,
} from "./types";

/**
 * Outreach: a short list of people the founder decided to contact personally.
 *
 * The agent may draft a message; it never sends one and never looks for
 * people's contact details. Every transition is decided here, by code, from
 * the founder's own commands. "Sent" and "replied" record what the founder
 * reports; PostBeacon cannot see the conversation.
 */
export const OUTREACH_LIMITS = {
  contacts: 20,
  draftBatch: 5,
  label: 80,
  url: 2048,
  need: 400,
  message: 700,
  reply: 400,
  roundChange: 400, // a round's "what changed" sentence, copied onto the contact
} as const;

export const OUTREACH_STATUS_LABEL: Record<OutreachStatus, string> = {
  new: "Needs a message",
  drafted: "Ready for your review",
  sent: "Sent by you",
  replied: "Replied",
  "no-reply": "No reply",
};

export type OutreachHold = "do-not-contact" | "paused";
export const OUTREACH_HOLD_LABEL: Record<OutreachHold, string> = {
  paused: "Paused",
  "do-not-contact": "Don't contact again",
};

/**
 * Paused or marked "don't contact again". While it holds, this module leaves
 * the contact out of the draft request it builds and refuses a draft, an edit
 * (when paused: until resumed), a send and an invitation. The route receives
 * only {alias, need} and cannot know about a hold.
 */
export function outreachHold(contact: OutreachContact): OutreachHold | undefined {
  return contact.doNotContactAt
    ? "do-not-contact"
    : contact.pausedAt
      ? "paused"
      : undefined;
}

/** A contact the agent may draft for: no message yet and not on hold. */
/** A waiting draft the founder did not write: the agent's, or the example's. */
const notFounderDraft = (source: OutreachContact["messageSource"]): boolean =>
  source === "agent" || source === "example";

export const awaitsDraft = (contact: OutreachContact): boolean =>
  contact.status === "new" && !outreachHold(contact);

/**
 * The round a contact can be marked as invited with: the confirmed one. At most
 * one round is not archived, so there is at most one of these.
 */
export function invitableRound(rounds: Round[] | undefined): Round | undefined {
  return rounds?.findLast((round) => round.status === "confirmed");
}

const STATUSES = Object.keys(OUTREACH_STATUS_LABEL) as OutreachStatus[];
const PLACEHOLDER = /\[[^\]\n]{1,40}\]|\{\{?[^}\n]{1,40}\}?\}|<(name|first ?name|handle)>/i;

/** Public http(s) link only; anything else is dropped rather than repaired. */
export function outreachUrl(raw: unknown): string | undefined {
  const value = asString(raw).trim();
  if (!value || value.length > OUTREACH_LIMITS.url) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
    if (url.username || url.password) return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

/** Query parameters that say how a link was shared, never which page it is. */
const TRACKING_PARAM =
  /^(?:utm_.*|ref|ref_src|ref_url|referrer|fbclid|gclid|igshid|mc_cid|mc_eid|si|share|share_id|sharing|shared)$/i;

/**
 * What two links to the same place have in common. `http`/`https`, a leading
 * `www.`, trailing slashes, the fragment, the host's letter case, tracking
 * parameters and the order of the rest are ignored. The path's case and every
 * other query parameter are kept: `item?id=1` and `item?id=2` are two people.
 */
export function outreachLinkKey(raw: string | undefined): string | undefined {
  const link = outreachUrl(raw);
  if (!link) return undefined;
  const url = new URL(link);
  const host = url.host.toLowerCase().replace(/^www\./, "");
  const path = url.pathname.replace(/\/+$/, "");
  const query = [...url.searchParams]
    .filter(([name]) => !TRACKING_PARAM.test(name))
    .map(([name, value]) => `${name}=${value}`)
    .sort()
    .join("&");
  return `${host}${path}${query ? `?${query}` : ""}`;
}

const labelKey = (label: string) => label.trim().toLowerCase();

/* ---------- promises about the person's own problem ---------- */

const OUTCOME = "fix|solve|resolve|prevent|stop|avoid|end|eliminate";
const POINTER = "(?:exactly\\s+)?(?:this|that|it|these|those)\\b";
/** What the person is struggling with: "that", "this for you", "your problem". */
const PROBLEM_NOUN = "problems?|issues?|bugs?|pain|headaches?|troubles?|outages?|errors?";
const GONE_WRONG =
  "missed|missing|failed|failing|broken|lost|removed|deleted|flaky|slow|duplicate|rejected";
/** What the person is struggling with: "that", "your on-call pain", "your missed backups", "the problem you described", "everything". */
const THEIR_PROBLEM = `(?:${POINTER}|everything\\b|your\\s+(?:[\\w-]+\\s+){0,2}(?:${PROBLEM_NOUN})\\b|your\\s+(?:${GONE_WRONG})\\s+[\\w-]+|the\\s+(?:${PROBLEM_NOUN})\\b)`;

/** A phrase that may be a promise, and whether a verified claim says the same. */
interface PromisePattern {
  pattern: RegExp;
  stated: (match: RegExpExecArray, claims: string[]) => boolean;
}

/** Supported when a verified fact uses the same word about the product. */
const sameWord: PromisePattern["stated"] = (match, claims) => {
  const word = match.slice(1).find(Boolean)?.toLowerCase();
  return !word || claims.some((claim) => new RegExp(`\\b${word}`).test(claim));
};

const stem = (word: string) => word.replace(/(?:ing|ed|es|s)$/, "");
const NEVER_AGAIN_CLAIM =
  /\bnever\b[^.!?\n]{0,60}\bagain\b|\b(?:won't|will not|does not|doesn't)\s+happen\s+again\b/;
/** "so this never happens again", "you'll never lose a post again". */
const NEVER_AGAIN: PromisePattern = {
  pattern:
    /\b(?:you|it|this|that|they)(?:'ll|\s+will)?\s+never\b([^.!?\n]{0,40})\bagain\b|\b(?:won't|will not)\s+(happen)\s+again\b/i,
  // "Never" or "again" somewhere in a fact is not support: the fact has to
  // promise the same thing never happening again.
  stated: (match, claims) => {
    const outcome = (match[1] ?? match[2] ?? "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length > 2)
      .map(stem);
    return claims.some(
      (claim) =>
        NEVER_AGAIN_CLAIM.test(claim.replace(/[‘’]/g, "'")) &&
        outcome.every((word) => claim.includes(word))
    );
  },
};
/** "to help with this", "can fix that": a purpose that points at THEIR problem. */
const IMPLIED_HELP: PromisePattern = {
  pattern: new RegExp(
    `\\b(?:to|can|could|would|should|might|may)\\s+(?:(help)(?:\\s+you)?\\s+with|(${OUTCOME}))\\s+${POINTER}|\\b(help)s\\s+(?:you\\s+)?with\\s+${POINTER}`,
    "i"
  ),
  stated: sameWord,
};
/**
 * "..., ensuring the right content for each platform", "to streamline your
 * posting decisions": a result or purpose tacked onto what the product does.
 * Both came back in real drafts. Supported when a verified fact uses the verb.
 */
const TACKED_PURPOSE: PromisePattern = {
  pattern:
    /,\s*(?:(ensur|guarantee)(?:s|es|ing)|mak(?:es|ing)\s+sure)\s+(?:that\s+)?(?:[\w'-]+\s+){0,5}[\w'-]+|\b(?:to|and)\s+(streamlin|simplif|improv|optimi[sz]|boost|maximi[sz]|sharpen|transform|supercharg)(?:e|es|y|ies|ing)?\s+(?:your|the)\s+(?:[\w'-]+\s+){0,2}[\w'-]+|\bso\s+(?:that\s+)?you\s+(?:can|will|never|always)\s+(?:[\w'-]+\s+){0,4}[\w'-]+/i,
  // "so you can ..." and "making sure ..." carry no verb a fact could share.
  stated: (match, claims) => Boolean(match[1] ?? match[2]) && sameWord(match, claims),
};
/**
 * "It will fix that", "<Product> will prevent this": the product assures an
 * outcome for the person's problem. "It will stop sending alerts after 5
 * failures" describes behaviour and has no such object.
 */
const assuredFix = (productName: string): PromisePattern => ({
  pattern: new RegExp(
    `\\b(?:it|this|that|which|${productName.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&") || "it"})(?:'ll|\\s+will)\\s+(?:\\w+ly\\s+)?(${OUTCOME})\\s+${THEIR_PROBLEM}`,
    "i"
  ),
  stated: sameWord,
});

/** "I can't promise it will fix that" is the honest sentence, not the promise. */
const DISCLAIMED =
  /\b(?:can't|cannot|can not|don't|do not|doesn't|does not|won't|will not|not)\s+(?:\w+\s+)?(?:promise|guarantee|claim|say|know)\b|\bno\s+(?:promise|guarantee)\b|\bnot sure\b/i;
/** "I hope it will fix that", "it will probably fix that": a wish, not an assurance. */
const HEDGED =
  /\b(?:hope|hoping|think|doubt|guess|maybe|perhaps|probably|possibly|hopefully)\b/i;
/** "You said it never happens again after a restart": their words, repeated back. */
const THEIR_WORDS =
  /\byou\s+(?:said|say|mentioned|wrote|posted|described|noted|told\s+me)\b/i;
const QUESTION = /\?$/;

const sentences = (text: string) =>
  text
    .replace(/[‘’]/g, "'")
    .replace(/https?:\/\/\S+/g, " ")
    .split(/(?<=[.!?])\s+|\n+/)
    .map((part) => part.trim())
    .filter(Boolean);

/** A hedge or "you said" excuses only the clause it sits in, not a promise after "and". */
const CLAUSE_BREAK = /[,;:\u2014\u2013]|\s-\s|\b(?:and|but)\b/i;

/**
 * The first phrase that promises something no verified fact says, if any.
 * A match is skipped when one of `exempt` appears in its own clause.
 */
function unsupportedPromise(
  message: string,
  facts: Fact[],
  patterns: PromisePattern[],
  exempt: RegExp[]
): string | undefined {
  const verified = trialProductFacts(facts).map((fact) => fact.claim.toLowerCase());
  for (const sentence of sentences(message)) {
    for (const { pattern, stated } of patterns) {
      const match = pattern.exec(sentence);
      if (!match) continue;
      const before = sentence.slice(0, match.index).split(CLAUSE_BREAK).pop() ?? "";
      const clause = before + match[0];
      // A question is judged whole: its mark sits at the end of the sentence.
      if (exempt.some((skip) => skip.test(skip === QUESTION ? sentence : clause))) continue;
      if (!stated(match, verified)) return match[0];
    }
  }
  return undefined;
}

/**
 * Why a message may not be recorded as sent. Same deterministic truth check as
 * public drafts, plus what is specific to a personal message: its length, a
 * leftover placeholder and an assured outcome that no verified fact states.
 */
export function outreachMessageIssues(
  message: string,
  facts: Fact[],
  profile: ProductProfile | null,
  /** Truth-check classes the caller has its own source of truth for. */
  ignore: DraftSafetyCode[] = []
): string[] {
  const text = message.trim();
  if (!text) return ["Write the message first."];
  const issues: string[] = [];
  if (text.length > OUTREACH_LIMITS.message)
    issues.push(`Keep it under ${OUTREACH_LIMITS.message} characters.`);
  if (PLACEHOLDER.test(text))
    issues.push("Replace the placeholder with real words before sending.");
  // A contact message is always sent by the founder in person, so "I built this"
  // is honest here whatever voice the project uses for public posts.
  if (profile)
    for (const issue of auditDraftSafety({ hook: "", body: text }, facts, {
      ...profile,
      publisherVoice: "founder",
    }).issues)
      if (!ignore.includes(issue.code)) issues.push(issue.title);
  const promised = unsupportedPromise(
    text,
    facts,
    [assuredFix(profile?.name ?? ""), NEVER_AGAIN],
    [DISCLAIMED, HEDGED, THEIR_WORDS]
  );
  if (promised)
    issues.push(
      `Remove the promise "${promised}". No verified fact says their problem will be fixed or never happen again.`
    );
  return [...new Set(issues)];
}

/* ---------- hints: shown beside a message, never blocking ---------- */

/**
 * "I see your Reddit post was removed": the sender claims to have watched what
 * they were only told. A sighting needs something that can be seen: the
 * person's public work ("your post", "the thread you started") or an event
 * ("you shipped two weeks ago"). "I see your point", "I read your message"
 * and "I saw you mentioned" claim none. English only.
 */
const SAW = "saw|noticed|spotted|watched|found|came\\s+across|stumbled\\s+(?:up)?on";
const LOOKED = "checked\\s+out|looked\\s+(?:at|through)|visited|viewed|browsed";
/** Sentence-initial "Saw your post"; "Read your post" there would be an instruction. */
const SAW_BARE = `${SAW}|${LOOKED}`;
const SAW_ANY = `see|seen|notice|read|come\\s+across|${SAW_BARE}`;
const SAW_EVENT = "see|saw|seen|notice|noticed|spotted|watched";
/** "Did I read your post right?" asks; it claims nothing. */
const NOT_ASKING =
  "(?<!\\b(?:did|do|have|had|can|could|should|would|will|may|might|if|whether)\\s+)";
const witnessed = (verbs: string, bareVerbs: string, seen: string) =>
  new RegExp(
    `(?:${NOT_ASKING}\\bI(?:'ve|\\s+(?:have|can|could|did))?\\s+(?:(?:just|also|recently|actually)\\s+)?(?:${verbs})|^(?:(?:just|also|recently)\\s+)?(?:${bareVerbs}))\\s+${seen}`,
    "iu"
  );
/** Work the person put in public. A message, an email or a reply reached the sender. */
const PUBLIC_WORK =
  "(?:posts?|threads?|comments?|tweets?|launch|site|website|(?:landing\\s+)?page|repo(?:sitory)?|profile|videos?|articles?|blog|write-?up|listing|review|announcement|submission|portfolio|newsletter|podcast|talk|demo|project|channel|feed|timeline)\\b";
const WORD = "[\\p{L}\\p{N}'-]+";
const DESCRIBING = `(?:\\s+(?!(?:on|to|in|at|about|for|from|with|and|or|is|was)\\b)${WORD}){0,2}`;
const SPEECH = "said|say|mentioned|wrote|told|asked";
const WITNESSED = [
  witnessed(SAW_ANY, SAW_BARE, `(?:that\\s+)?your${DESCRIBING}\\s+${PUBLIC_WORK}`),
  witnessed(
    SAW_ANY,
    SAW_BARE,
    `the${DESCRIBING}\\s+${PUBLIC_WORK}\\s+(?:that\\s+)?you\\s+(?:wrote|posted|started|made|shared|published|launched)\\b`
  ),
  witnessed(
    SAW_EVENT,
    "saw|noticed|spotted|watched",
    `(?:that\\s+)?you(?!')(?!\\s+(?:(?:had|have|also|just|already)\\s+)?(?:${SPEECH}|are|were|seem|feel|felt)\\b)(?:\\s+${WORD}){1,6}`
  ),
];

/** The first claim to have seen the person's post or situation, quoted whole. */
function witnessClaim(message: string): string | undefined {
  for (const sentence of sentences(message))
    for (const pattern of WITNESSED) {
      const match = pattern.exec(sentence);
      if (match) return match[0];
    }
  return undefined;
}

const closingWords = (message: string): string[] => {
  const all = sentences(message);
  const closing = all.filter((part) => part.endsWith("?")).pop() ?? all.pop() ?? "";
  return closing.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
};

/** Same closing: at least four words each, and four fifths of the distinct words shared. */
function sameClosing(a: string[], b: string[]): boolean {
  if (a.length < 4 || b.length < 4) return false;
  const left = new Set(a);
  const right = new Set(b);
  const shared = [...left].filter((word) => right.has(word)).length;
  return shared / (left.size + right.size - shared) >= 0.8;
}

/**
 * For each message, how many of the others end with almost the same sentence.
 * One batch of drafts and the stored list are both just a list of messages.
 */
export function repeatedClosings(messages: string[]): number[] {
  const closings = messages.map(closingWords);
  return closings.map(
    (closing, index) =>
      closings.filter((other, at) => at !== index && sameClosing(closing, other)).length
  );
}

/**
 * Worth a second look, but the founder's call, so these never block Copy or
 * "Record as sent": a claim to have seen what the person only described, an
 * implied promise about this person's problem, a result tacked onto what the
 * product does, and an agent draft that buries
 * its question or ends like the other messages on the list. A person taken from a research source
 * has a public link the founder opened, so "I saw your post" is true there.
 */
export function outreachMessageHints(
  contact: OutreachContact,
  list: OutreachContact[],
  facts: Fact[]
): string[] {
  if (!contact.message || contact.example) return [];
  const hints: string[] = [];
  const sawSource = contact.origin === "research" && Boolean(contact.url);
  const sighting = sawSource ? undefined : witnessClaim(contact.message);
  if (sighting)
    hints.push(
      `"${sighting}" says you saw it yourself. If you only know it because they told you, say it as something they told you.`
    );
  const implied = unsupportedPromise(
    contact.message,
    facts,
    [IMPLIED_HELP],
    [DISCLAIMED, QUESTION]
  );
  if (implied)
    hints.push(
      `"${implied}" can read as a promise about their exact problem, and no verified fact says the product does that. Say what it does in the words of a verified fact.`
    );
  const purpose = unsupportedPromise(
    contact.message,
    facts,
    [TACKED_PURPOSE],
    [DISCLAIMED, THEIR_WORDS, QUESTION]
  );
  if (purpose)
    hints.push(
      `"${purpose}" adds a result no verified fact states. End the sentence at what the product does.`
    );
  if (contact.messageSource === "agent") {
    if (contact.message.includes("?") && !/\?["')\]\s]*$/u.test(contact.message))
      hints.push(
        "The question is not the last thing they read. Move it to the end so that a reply takes one line."
      );
    const others = list.filter((c) => c.id !== contact.id && c.message && !c.example);
    const repeats = repeatedClosings([
      contact.message,
      ...others.map((c) => c.message ?? ""),
    ])[0];
    if (repeats)
      hints.push(
        repeats === 1
          ? "Another message on your list ends with almost the same sentence. Ask about something only this person said."
          : `${repeats} other messages on your list end with almost the same sentence. Ask about something only this person said.`
      );
  }
  return hints;
}

const isoTime = (raw: unknown): string | undefined => {
  const value = asString(raw);
  return Number.isNaN(Date.parse(value)) ? undefined : value;
};

export function normalizeOutreach(raw: unknown): OutreachContact[] {
  const seen = new Set<string>();
  const contacts: OutreachContact[] = [];
  for (const item of asRecordList(raw)) {
    const id = clipString(item.id, 80).trim();
    const label = clipString(item.label, OUTREACH_LIMITS.label).trim();
    const need = clipString(item.need, OUTREACH_LIMITS.need).trim();
    const createdAt = asString(item.createdAt);
    if (!id || seen.has(id) || !label || !need || Number.isNaN(Date.parse(createdAt)))
      continue;
    seen.add(id);
    const storedMessage = clipString(item.message, OUTREACH_LIMITS.message).trim();
    const sentAt = asString(item.sentAt);
    const sent = !Number.isNaN(Date.parse(sentAt));
    let status = STATUSES.includes(item.status as OutreachStatus)
      ? (item.status as OutreachStatus)
      : "new";
    // A state the machine could not have produced is downgraded, never trusted.
    if (status !== "new" && !storedMessage) status = "new";
    if (status !== "new" && status !== "drafted" && !sent) status = "drafted";
    const url = outreachUrl(item.url);
    const reply = clipString(item.reply, OUTREACH_LIMITS.reply).trim();
    const messageSource = ["agent", "founder", "example"].includes(
      asString(item.messageSource)
    )
      ? (item.messageSource as OutreachContact["messageSource"])
      : undefined;
    const doNotContactAt = isoTime(item.doNotContactAt);
    const pausedAt = doNotContactAt ? undefined : isoTime(item.pausedAt);
    // "Don't contact again" discards a waiting agent draft; one found here is dropped too.
    const discarded =
      Boolean(doNotContactAt) && status === "drafted" && notFounderDraft(messageSource);
    if (discarded) status = "new";
    const message = discarded ? "" : storedMessage;
    const closedAt =
      status === "replied" || status === "no-reply" ? isoTime(item.closedAt) : undefined;
    const invited = asRecord(item.invitedRound);
    const invitedRound = {
      roundId: clipString(invited.roundId, 80).trim(),
      change: clipString(invited.change, OUTREACH_LIMITS.roundChange).trim(),
      at: isoTime(invited.at) ?? "",
    };
    contacts.push({
      id,
      revision:
        typeof item.revision === "number" && item.revision >= 0
          ? Math.floor(item.revision)
          : 0,
      label,
      ...(url ? { url } : {}),
      need,
      origin: item.origin === "research" ? "research" : "founder",
      ...(asString(item.sourceId) ? { sourceId: clipString(item.sourceId, 80) } : {}),
      status,
      ...(message ? { message, messageSource: messageSource ?? "founder" } : {}),
      ...(message && Array.isArray(item.factIds)
        ? {
            factIds: item.factIds
              .filter((f): f is string => typeof f === "string" && f.length <= 60)
              .slice(0, 6),
          }
        : {}),
      ...(status === "replied" && reply ? { reply } : {}),
      createdAt,
      updatedAt: Number.isNaN(Date.parse(asString(item.updatedAt)))
        ? createdAt
        : asString(item.updatedAt),
      ...(sent && status !== "new" && status !== "drafted" ? { sentAt } : {}),
      ...(closedAt ? { closedAt } : {}),
      ...(invitedRound.roundId && invitedRound.change && invitedRound.at
        ? { invitedRound }
        : {}),
      ...(pausedAt ? { pausedAt } : {}),
      ...(doNotContactAt ? { doNotContactAt } : {}),
      ...(item.example === true ? { example: true } : {}),
    });
    if (contacts.length >= OUTREACH_LIMITS.contacts) break;
  }
  return contacts;
}

/* ---------- commands ---------- */

type Bound = { contactId: string; revision: number; at: string };
export type OutreachCommand =
  | {
      type: "add";
      id: string;
      label: string;
      url?: string;
      need: string;
      origin: "founder" | "research";
      sourceId?: string;
      example?: boolean;
      at: string;
    }
  | ({ type: "remove" } & Bound)
  | ({
      type: "draft-received";
      message: string;
      factIds: string[];
      source: "agent" | "example";
    } & Bound)
  | ({ type: "edit-message"; message: string } & Bound)
  | ({ type: "mark-sent"; confirmed: boolean } & Bound)
  | ({ type: "record-reply"; reply: string } & Bound)
  | ({ type: "mark-no-reply" } & Bound)
  /** The founder's report that they invited this person with a confirmed round. */
  | ({ type: "mark-invited"; roundId: string } & Bound)
  | ({ type: "undo-invited" } & Bound)
  | ({ type: "pause" } & Bound)
  | ({ type: "resume" } & Bound)
  | ({ type: "stop-contact"; confirmed: boolean } & Bound)
  | ({ type: "allow-contact"; confirmed: boolean } & Bound);

export interface OutreachContext {
  facts: Fact[];
  profile: ProductProfile | null;
}

export type OutreachResult =
  { ok: true; next: Pick<WorkspaceState, "outreach"> } | { ok: false; refusal: string };

const refuse = (refusal: string): OutreachResult => ({ ok: false, refusal });
const STALE =
  "This contact changed since that action was started. Review it and try again.";
const STOPPED = "You marked this person as don't contact again. Undo that first.";
const PAUSED = "This contact is paused. Resume it first.";

export function applyOutreachCommand(
  workspace: Pick<WorkspaceState, "outreach" | "rounds">,
  command: OutreachCommand,
  context: OutreachContext
): OutreachResult {
  const list = workspace.outreach ?? [];
  if (Number.isNaN(Date.parse(command.at))) return refuse("That action has no valid time.");

  if (command.type === "add") {
    const label = command.label.trim().slice(0, OUTREACH_LIMITS.label);
    const need = command.need.trim().slice(0, OUTREACH_LIMITS.need);
    if (!label) return refuse("Say who this is, in your own words.");
    if (need.length < 8) return refuse("Say what this person needs, in a sentence.");
    const url = outreachUrl(command.url);
    if (command.url?.trim() && !url)
      return refuse("Use a full public link starting with https://, or leave it empty.");
    if (list.length >= OUTREACH_LIMITS.contacts)
      return refuse(
        `The list holds ${OUTREACH_LIMITS.contacts} people. Remove one before adding another.`
      );
    if (list.some((c) => c.id === command.id)) return refuse(STALE);
    const link = outreachLinkKey(url);
    const listed = list.find(
      (c) =>
        (command.sourceId && c.sourceId === command.sourceId) ||
        (link && outreachLinkKey(c.url) === link)
    );
    // A marked person is also recognised by label when the new entry has no link.
    const stopped = listed?.doNotContactAt
      ? listed
      : link
        ? undefined
        : list.find((c) => c.doNotContactAt && labelKey(c.label) === labelKey(label));
    if (stopped)
      return refuse(
        `You marked "${stopped.label}" as don't contact again, and this is the same ${
          command.sourceId && stopped.sourceId === command.sourceId
            ? "source"
            : link
              ? "link"
              : "label"
        }. To add them, tick "Yes, I may contact this person again" on their entry first.`
      );
    if (listed)
      return refuse(
        command.sourceId && listed.sourceId === command.sourceId
          ? "That source is already on the list."
          : "That link is already on the list."
      );
    const contact: OutreachContact = {
      id: command.id,
      revision: 0,
      label,
      ...(url ? { url } : {}),
      need,
      origin: command.origin,
      ...(command.sourceId ? { sourceId: command.sourceId } : {}),
      status: "new",
      createdAt: command.at,
      updatedAt: command.at,
      ...(command.example ? { example: true } : {}),
    };
    return { ok: true, next: { outreach: [...list, contact] } };
  }

  const current = list.find((c) => c.id === command.contactId);
  if (!current || current.revision !== command.revision) return refuse(STALE);
  const replace = (patch: Partial<OutreachContact>): OutreachResult => ({
    ok: true,
    next: {
      outreach: list.map((c) =>
        c.id === current.id
          ? { ...c, ...patch, revision: c.revision + 1, updatedAt: command.at }
          : c
      ),
    },
  });
  const editable = current.status === "new" || current.status === "drafted";
  const hold = outreachHold(current);

  switch (command.type) {
    case "remove":
      // Stays on the list, marked, until the founder undoes the mark.
      if (hold === "do-not-contact") return refuse(STOPPED);
      return { ok: true, next: { outreach: list.filter((c) => c.id !== current.id) } };
    case "draft-received":
    case "edit-message": {
      if (hold) return refuse(hold === "paused" ? PAUSED : STOPPED);
      if (!editable)
        return refuse("This message was already recorded as sent. It is kept as sent.");
      const message = command.message.trim();
      if (!message) return refuse("Write the message first.");
      if (message.length > OUTREACH_LIMITS.message)
        return refuse(`Keep it under ${OUTREACH_LIMITS.message} characters.`);
      if (command.type === "edit-message")
        return replace({ message, messageSource: "founder", status: "drafted" });
      // An agent draft must not overwrite words the founder wrote meanwhile.
      if (current.messageSource === "founder")
        return refuse("You edited this message yourself, so the draft was not applied.");
      const known = new Set(context.facts.map((f) => f.id));
      return replace({
        message,
        messageSource: command.source,
        factIds: command.factIds.filter((id) => known.has(id)).slice(0, 6),
        status: "drafted",
      });
    }
    case "mark-sent": {
      if (hold) return refuse(hold === "paused" ? PAUSED : STOPPED);
      if (current.status !== "drafted" || !current.message)
        return refuse("There is no reviewed message to record as sent.");
      if (!command.confirmed)
        return refuse("Confirm that you sent it yourself. PostBeacon sends nothing.");
      const issues = outreachMessageIssues(current.message, context.facts, context.profile);
      if (issues.length) return refuse(`Fix this first: ${issues[0]}`);
      return replace({ status: "sent", sentAt: command.at });
    }
    case "record-reply": {
      if (current.status !== "sent" && current.status !== "no-reply")
        return refuse("Record a reply only for a message you sent.");
      const reply = command.reply.trim().slice(0, OUTREACH_LIMITS.reply);
      if (reply.length < 3) return refuse("Say in a few words what they replied.");
      return replace({ status: "replied", reply, closedAt: command.at });
    }
    case "mark-no-reply":
      if (current.status !== "sent")
        return refuse("Only a sent message can be closed as no reply.");
      return replace({ status: "no-reply", closedAt: command.at });
    case "mark-invited": {
      if (hold) return refuse(hold === "paused" ? PAUSED : STOPPED);
      const round = invitableRound(workspace.rounds);
      if (!round || round.id !== command.roundId)
        return refuse("Confirm an invitation first. Only a confirmed one can be recorded.");
      if (current.invitedRound?.roundId === round.id)
        return refuse("You already recorded this person as invited with this update.");
      return replace({
        invitedRound: {
          roundId: round.id,
          change: round.change.slice(0, OUTREACH_LIMITS.roundChange),
          at: command.at,
        },
      });
    }
    case "undo-invited":
      if (!current.invitedRound)
        return refuse("No invitation is recorded for this person.");
      return replace({ invitedRound: undefined });
    case "pause":
      if (hold) return refuse(hold === "paused" ? "Already paused." : STOPPED);
      return replace({ pausedAt: command.at });
    case "resume":
      if (hold !== "paused") return refuse("This contact is not paused.");
      return replace({ pausedAt: undefined });
    case "stop-contact": {
      if (hold === "do-not-contact")
        return refuse("Already marked as don't contact again.");
      if (!command.confirmed)
        return refuse("Confirm that you do not want to contact this person again.");
      // A waiting agent draft is discarded; words the founder wrote are kept.
      const discard =
        current.status === "drafted" && notFounderDraft(current.messageSource);
      return replace({
        doNotContactAt: command.at,
        pausedAt: undefined,
        ...(discard
          ? {
              status: "new",
              message: undefined,
              messageSource: undefined,
              factIds: undefined,
            }
          : {}),
      });
    }
    case "allow-contact":
      if (hold !== "do-not-contact")
        return refuse("This person is not marked as don't contact again.");
      if (!command.confirmed)
        return refuse("Confirm that you want to contact this person again.");
      return replace({ doNotContactAt: undefined });
  }
}

/* ---------- derived views ---------- */

export interface OutreachSummary {
  total: number;
  toReview: number; // new or drafted
  sent: number; // sent, replied or no-reply
  awaiting: number; // sent, not closed
  replied: number;
  paused: number;
  stopped: number; // marked "don't contact again"
}

export function outreachSummary(list: OutreachContact[] | undefined): OutreachSummary {
  const contacts = list ?? [];
  const count = (...s: OutreachStatus[]) =>
    contacts.filter((c) => s.includes(c.status)).length;
  // A contact on hold is not waiting for the founder, whatever its status.
  const open = (...s: OutreachStatus[]) =>
    contacts.filter((c) => s.includes(c.status) && !outreachHold(c)).length;
  return {
    total: contacts.length,
    toReview: open("new", "drafted"),
    sent: count("sent", "replied", "no-reply"),
    awaiting: open("sent"),
    replied: count("replied"),
    paused: contacts.filter((c) => outreachHold(c) === "paused").length,
    stopped: contacts.filter((c) => outreachHold(c) === "do-not-contact").length,
  };
}

/**
 * What stays on the list when the product is analysed again. A person already
 * contacted, invited, paused or marked "don't contact again" is the founder's
 * record and stays; an unsent message answered the old facts and is dropped.
 * A kept contact that is reset gets a new revision, so a draft requested
 * before the new analysis is refused as stale when it arrives.
 */
export function outreachAfterReanalysis(list: OutreachContact[]): OutreachContact[] {
  return list
    .filter((c) => c.sentAt || c.invitedRound || c.pausedAt || c.doNotContactAt)
    .map((c) =>
      c.sentAt
        ? c
        : {
            ...c,
            revision: c.revision + 1,
            status: "new",
            message: undefined,
            messageSource: undefined,
            factIds: undefined,
          }
    );
}

/** Research sources with a real quote that are not on the list yet. */
export function outreachSuggestions(
  research: OpportunityResearch | undefined,
  list: OutreachContact[] | undefined
): { sourceId: string; url: string; label: string; need: string }[] {
  if (!research || research.example) return [];
  const taken = new Set((list ?? []).flatMap((c) => (c.sourceId ? [c.sourceId] : [])));
  return research.sources
    .filter(
      (source) =>
        !taken.has(source.id) &&
        (source.verification === "quote-found" ||
          source.verification === "user-provided") &&
        Boolean(outreachUrl(source.url))
    )
    .map((source) => ({
      sourceId: source.id,
      url: source.url,
      label: (source.title || new URL(source.url).hostname).slice(0, OUTREACH_LIMITS.label),
      need: source.quote.slice(0, OUTREACH_LIMITS.need),
    }));
}

/** Fictional message for the demo. Written by code; no model is called. */
export function exampleOutreachMessage(productName: string): string {
  return `Fictional example. You mentioned this problem. I built ${productName} and cannot say yet whether it is any use for it. Would you try it once and tell me where it was unclear?`;
}

/** What the model receives for one contact: the need only, never who or where. */
export function outreachModelInput(
  contacts: OutreachContact[]
): { alias: string; contactId: string; revision: number; need: string }[] {
  return contacts
    .filter((c) => awaitsDraft(c) && !c.example)
    .slice(0, OUTREACH_LIMITS.draftBatch)
    .map((c, index) => ({
      alias: `c${index + 1}`,
      contactId: c.id,
      revision: c.revision,
      need: c.need,
    }));
}

/**
 * A draft that left the product link out gets it back, in code: in parentheses
 * after the product's name, or as its own sentence before the closing question.
 * The message is returned as it came when it has a link already, when the link
 * is not a plain http(s) address, or when there is no room for it.
 */
export function withProductLink(
  message: string,
  productUrl: string | undefined,
  productName: string
): string {
  const url = productUrl?.trim() ?? "";
  if (!url || url.length > 200 || /[\s()]/.test(url) || !isSafeExternalHref(url))
    return message;
  if (/https?:\/\//i.test(message)) return message;
  const name = productName.trim();
  const at = name ? message.toLowerCase().indexOf(name.toLowerCase()) : -1;
  const end = at + name.length;
  const whole =
    at >= 0 &&
    !/[\p{L}\p{N}]/u.test(message[at - 1] ?? "") &&
    !/[\p{L}\p{N}]/u.test(message[end] ?? "");
  const closing = /(?<=[.!?])\s+(?=[^.!?]*\?["')\]\s]*$)/u.exec(message);
  const linked = whole
    ? `${message.slice(0, end)} (${url})${message.slice(end)}`
    : closing
      ? `${message.slice(0, closing.index)} ${url}${message.slice(closing.index)}`
      : `${message} ${url}`;
  return linked.length > OUTREACH_LIMITS.message ? message : linked;
}

export function asOutreachDrafts(
  raw: unknown
): { alias: string; message: string; factIds: string[] }[] {
  return asRecordList(asRecord(raw).messages).flatMap((item) => {
    const alias = asString(item.id).trim();
    const message = clipString(item.message, OUTREACH_LIMITS.message).trim();
    if (!/^c[1-5]$/.test(alias) || !message || PLACEHOLDER.test(message)) return [];
    return [
      {
        alias,
        message,
        factIds: Array.isArray(item.factIds)
          ? item.factIds.filter((f): f is string => typeof f === "string").slice(0, 6)
          : [],
      },
    ];
  });
}
