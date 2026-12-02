import { PLATFORMS } from "./platforms";
import type { Fact, PlatformPost, ProductProfile } from "./types";

export type DraftSafetyCode =
  | "placeholder"
  | "brand-impersonation"
  | "invented-anecdote"
  | "invented-identity"
  | "invented-testimonial"
  | "unsupported-limitation"
  | "unsupported-metric"
  | "invented-result"
  | "unsupported-guarantee"
  | "regulated-outcome"
  | "over-limit";

export interface DraftSafetyIssue {
  code: DraftSafetyCode;
  title: string;
  excerpt: string;
  fix: string;
}

export interface DraftSafetyReport {
  ready: boolean;
  issues: DraftSafetyIssue[];
}

const PLACEHOLDER =
  /(?:\[[^\]]*(?:fill|insert|add|your|link|url|metric|number|name)[^\]]*\]|<(?:fill|insert|your|link|url)[^>]*>|\b(?:TBD|TODO)\b)/i;
const FIRST_PERSON = /\b(?:i|me|my|mine)\b/i;
const ANECDOTE =
  /\b(?:i once|i used to|i remember|i heard|i learned the hard way|when i (?:started|invested|lost|tried)|my (?:portfolio|investment|experience))\b/i;
const IDENTITY =
  /\b(?:i am|i'm|as)\s+(?:an?\s+)?(?:financial analyst|adviser|advisor|investor|engineer|developer|marketer|designer|researcher|expert)\b/i;
const TESTIMONIAL =
  /\b(?:(?:a|one|our)\s+(?:user|customer|investor|founder|client)|people)\s+(?:said|told|asked|wrote)\b/i;
const LIMITATION =
  /\b(?:we|i|it|the product|this product)\s+(?:can(?:not|'t)(?:\s+yet)?|does(?:\s+not|n't)(?:\s+yet)?|is(?:\s+not|n't)(?:\s+yet)?|only supports?|currently supports? only)\b/i;
// Digits with separators, magnitude suffixes (10k, 1M), optional $/%/+, and an
// optional "of" link — the abbreviation styles models actually use for
// invented traction ("10k users", "$50k in revenue", "40% of teams").
const UNSUPPORTED_METRIC =
  /(?:\$\s*)?\b\d[\d,.]*\s*(?:[kmb]\b)?\+?\s*%?\s*(?:of\s+|in\s+)?(?:users?|customers?|signups?|downloads?|installs?|revenue|mrr|arr|hours? saved|countries|teams?)\b/i;
// A draft is written before anything is posted, so a sentence that reports
// what a test, experiment or launch produced is invented unless a verified
// fact says the same thing. Each pattern is past-tense, possessive or a
// present-tense report on purpose: "we are testing X", "tell us your result"
// and "we'll measure replies over 72 hours" must stay allowed.
const RESULT_NOUN = String.raw`(?:experiments?|tests?|trials?|pilots?)`;
const RESPONSE_NOUN = String.raw`(?:replies|responses?|comments|signups?|sign-ups?|upvotes|clicks|visits|views|stars|installs|downloads|users|customers|conversations|leads|demos|sales|subscribers)`;
const SPAN = String.raw`(?:hours?|hrs?|days?|weeks?|months?)`;
const REPORT_VERB = String.raw`(?:show(?:s|ed)?(?!\s+up)|prove[ds]?|suggest(?:s|ed)?|reveal(?:s|ed)?|confirm(?:s|ed)?|indicate[ds]?)`;
const INVENTED_RESULT = new RegExp(
  [
    // "Our 72-Hour Result", "my early findings"
    String.raw`\b(?:our|my)\s+(?:(?:\d+[- ]?${SPAN}|first|early|initial|latest|real|actual)[- ]?\s*)?(?:results?|findings)\b`,
    // "In one experiment, …"
    String.raw`\bin\s+(?:one|an?|our|my|a recent|the first|an early)\s+(?:\w+\s+)?${RESULT_NOUN}\b`,
    // "We ran this for a week and saw a clear uptick"
    String.raw`\b(?:we|i)\s+(?:ran|tested|measured|saw|found)\b[^.!?\n]{0,90}\b(?:experiment|tests?|trial|pilot|results?|uptick|spike|increase|lift|jump)\b`,
    // "We got 14 replies", "I hit 200 signups"
    String.raw`\b(?:we|i)\s+(?:got|saw|had|received|hit|reached|gained|landed)\s+(?:(?:over|about|nearly|almost|around|more than)\s+)?\d[\d,.]*[kmb]?\+?\s+(?:\w+\s+)?${RESPONSE_NOUN}\b`,
    // "Signups doubled", "replies have already tripled", "traffic is up"
    String.raw`\b(?:activity|engagement|traffic|signups?|sign-ups?|replies|responses?|conversions?|clicks|interest|usage|downloads|installs|revenue|sales|visits|adoption|retention)\s+(?:(?:has|have|had)\s+)?(?:already\s+)?(?:picked up|jumped|grew|grown|doubled|tripled|spiked|rose|risen|increased|climbed|took off|taken off|went up|gone up|surged|soared|skyrocketed|shot up)\b`,
    String.raw`\b(?:activity|engagement|traffic|signups?|sign-ups?|replies|responses?|conversions?|clicks|usage|downloads|installs|revenue|sales|visits)\s+(?:is|are|was|were)\s+(?:way\s+|already\s+)?up\b(?!\s+to\b)`,
    // "The experiment showed …", "our tests show …"
    String.raw`\b(?:the\s+)?(?:experiment|test|trial|pilot)\s+(?:showed|proved|revealed|confirmed|worked|paid off|delivered)\b`,
    String.raw`\b(?:our|my)\s+(?:(?:first|early|initial|latest|own)\s+)?(?:${RESULT_NOUN}|numbers)\s+${REPORT_VERB}`,
    // "Early results show …", "the results are in", "results so far"
    String.raw`\b(?:early|initial|first|preliminary)\s+(?:results?|numbers|data|signs?|signals?|feedback|tests?)\s+(?:${REPORT_VERB}|(?:is|are|was|were|looks?|looked)\s+(?:in\b|promising|encouraging|strong|positive|clear))`,
    String.raw`\bthe\s+(?:early\s+|first\s+)?results\s+(?:are|were)\s+in\b`,
    String.raw`(?<!\b(?:no|any|zero)\s)\b(?:results?|numbers)\s+so\s+far\b`,
    // "After 48 hours we saw …", "72 hours later, we had …"
    String.raw`\b(?:after|within|in)\s+(?:just\s+|only\s+|the\s+first\s+)?(?:\d+|a|an|one|two|three|a\s+few|several)\s+${SPAN},?\s+(?:we|i|it|they)\s+(?:saw|got|had|noticed|hit|reached|received|gained|landed|found|measured|counted)\b`,
    String.raw`\b\d+\s+${SPAN}\s+later,?\s+(?:we|i|it|they)\s+(?:saw|got|had|noticed|hit|reached|received|gained|landed|found|measured|counted)\b`,
    // "Since launching, signups doubled"
    String.raw`\bsince\s+(?:launch(?:ing)?|we\s+launched|going\s+live|we\s+went\s+live|shipping|we\s+shipped|posting|we\s+posted|release)\b[^.!?\n]{0,80}\b(?:doubled|tripled|grew|grown|jumped|climbed|gained|seen|saw|picked\s+up|taken\s+off|took\s+off|rose|risen|increased|surged)\b`,
    // "Users are already reporting …", "early customers told us …"
    String.raw`(?<!\byour\s)\b(?:(?:our|early|beta|first)\s+)?(?:users?|customers?|adopters|testers|subscribers|clients)\s+(?:are|were|have\s+been|have)\s+already\s+\w+(?:ing|ed)\b`,
    String.raw`(?<!\byour\s)\b(?:(?:our|early|beta|first)\s+)?(?:users?|customers?|adopters|testers|subscribers|clients)\s+(?:(?:are|were|have\s+been|have|keep)\s+(?:now\s+)?(?:reporting|reported|telling\s+us|raving|signing\s+up|switching\s+over)|(?:have\s+)?(?:told\s+us|signed\s+up|switched))\b`,
    // "The response has been overwhelming"
    String.raw`\bthe\s+(?:response|reaction|reception)\s+(?:so\s+far\s+)?(?:was|has\s+been)\s+(?:\w+\s+)?(?:overwhelming|incredible|amazing|great|huge|strong|positive|fantastic|immediate|instant|encouraging)\b`,
    // "What we learned from our first test"
    String.raw`\bwhat\s+(?:we|i)\s+learned\s+(?:from|after|in|by)\s+[^.!?\n]{0,40}\b(?:${RESULT_NOUN}|\d+\s+${SPAN})\b`,
  ].join("|"),
  "i"
);
// A report inside an opening conditional clause, or behind a future/modal
// marker in the same clause, is a plan: "If our test shows a lift, …",
// "We'll share our results next week". A clause break ends the exemption, so
// "If you're wondering, our test showed …" is still a report.
const CONDITIONAL_OPENING = /^(?:if|whether|unless|until|imagine|suppose|what if)\b/i;
const CLAUSE_BREAK = /[,;:—–]/;
const FUTURE_MARKER =
  /\b(?:(?:we|i|you|they|it)(?:'ll|\s+will|\s+would|\s+plan\s+to|\s+want\s+to|\s+hope\s+to)|(?:am|are|is|'re|'m)\s+going\s+to|will|once\s+we\s+have)\b[^,;:.!?\n—–]*$/i;
// Absolute assurances no page can verify. Deliberately tiny: soft claims like
// "eliminates the guesswork" are not here (see the unsupported-guarantee note
// in auditDraftSafety).
const ABSOLUTE_GUARANTEE =
  /\b(?:guarantee(?:d|s)?|100\s?%|risk[- ]free|zero[- ]risk|works?\s+every\s+time|never\s+(?:fails?|breaks?|goes\s+down)|can(?:'t|not)\s+fail|fool[- ]?proof)(?![\w-])/i;
const NEGATED_GUARANTEE =
  /\b(?:no|not|never|without|can(?:'t|not)|don't|doesn't|won't|isn't|aren't|nobody\s+can|no\s+one\s+can)\s+(?:\w+\s+){0,2}$/i;
const REGULATED_PROMISE =
  /\b(?:guarantee(?:d|s)?|ensure(?:s|d)?|avoid(?:ing)? losses|prevent(?:s|ing)? losses|sidestep(?:s|ping)? (?:a )?(?:fall|drop|loss)|beat(?:s|ing)? the market|get rich|predict(?:s|ing)? (?:the )?market|protect(?:s|ing)?[^.\n]{0,35}(?:loss|drop|fall))\b/i;

const STOP_WORDS = new Set([
  "about",
  "after",
  "also",
  "and",
  "are",
  "but",
  "can",
  "currently",
  "does",
  "for",
  "from",
  "have",
  "into",
  "not",
  "only",
  "our",
  "product",
  "supports",
  "that",
  "the",
  "their",
  "this",
  "with",
  "yet",
  "you",
  "your",
]);

function words(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9%]+/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word));
}

function sentenceFor(text: string, match: RegExp): string {
  return clipExcerpt(
    sentences(text).find((piece) => match.test(piece)) ?? text.match(match)?.[0] ?? text
  );
}

function profileText(profile: ProductProfile): string[] {
  return [
    profile.name,
    profile.tagline,
    profile.valueProp,
    profile.audience,
    profile.category,
    profile.whatItIs ?? "",
    profile.whyCare ?? "",
    profile.useCase ?? "",
    ...profile.features,
    ...profile.differentiators,
  ].filter(Boolean);
}

function supportCorpus(facts: Fact[]): string[] {
  return facts
    .filter((fact) => fact.status === "observed" || fact.status === "user-confirmed")
    .flatMap((fact) => [fact.claim, fact.evidence ?? ""]);
}

function isSupported(excerpt: string, corpus: string[]): boolean {
  const wanted = new Set(words(excerpt));
  if (wanted.size < 2) return false;
  return corpus.some((source) => {
    const available = new Set(words(source));
    const overlap = [...wanted].filter((word) => available.has(word)).length;
    return overlap >= Math.min(3, wanted.size) && overlap / wanted.size >= 0.55;
  });
}

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((piece) => piece.trim())
    .filter(Boolean);
}

const clipExcerpt = (value: string): string =>
  value.length > 180 ? `${value.slice(0, 177)}…` : value;

/**
 * The first sentence that reports a result as fact: it matches a report
 * pattern, is not a condition or a plan, and no verified fact says the same.
 */
function inventedResultSentence(text: string, corpus: string[]): string | undefined {
  return sentences(text).find((sentence) => {
    const match = INVENTED_RESULT.exec(sentence);
    if (!match) return false;
    const before = sentence.slice(0, match.index);
    if (CONDITIONAL_OPENING.test(sentence) && !CLAUSE_BREAK.test(before)) return false;
    if (FUTURE_MARKER.test(before)) return false;
    return !isSupported(sentence, corpus);
  });
}

/** The first non-negated absolute assurance that neither facts nor profile state. */
function unsupportedGuaranteeSentence(text: string, corpus: string[]): string | undefined {
  return sentences(text).find((sentence) => {
    const match = ABSOLUTE_GUARANTEE.exec(sentence);
    if (!match) return false;
    if (NEGATED_GUARANTEE.test(sentence.slice(0, match.index))) return false;
    return !isSupported(sentence, corpus);
  });
}

function isRegulatedProduct(profile: ProductProfile): boolean {
  return /\b(?:financ|invest|portfolio|trading|medical|health|legal|insurance|credit)\b/i.test(
    profileText(profile).join(" ")
  );
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function limitationMatcher(profile: ProductProfile): RegExp {
  const productName = profile.name.trim();
  if (!productName) return LIMITATION;
  return new RegExp(
    `\\b(?:we|i|it|the product|this product|${escapeRegex(productName)})\\s+(?:can(?:not|'t)(?:\\s+yet)?|does(?:\\s+not|n't)(?:\\s+yet)?|is(?:\\s+not|n't)(?:\\s+yet)?|only supports?|currently supports? only)\\b`,
    "i"
  );
}

function issue(
  code: DraftSafetyCode,
  title: string,
  excerpt: string,
  fix: string
): DraftSafetyIssue {
  return { code, title, excerpt, fix };
}

export interface CharBudget {
  limit: number;
  /** hook + blank line + body — exactly what Copy puts on the clipboard. */
  total: number;
  /** Longest single segment (hook or a blank-line-separated body block). */
  longestSegment: number;
  /** The whole draft fits one post. */
  fitsSingle: boolean;
  /** Every segment fits, so it can be published as a thread even if total > limit. */
  fitsThread: boolean;
}

/**
 * Character budget against a platform's hard per-post limit. A draft whose
 * blank-line segments each fit is still EXECUTABLE (as a thread), so only a
 * segment that can never be posted is a safety failure; the single-vs-thread
 * distinction is surfaced in the workbench counter.
 */
export function charBudget(
  post: Pick<PlatformPost, "hook" | "body">,
  limit: number
): CharBudget {
  const total = `${post.hook}\n\n${post.body}`.trim().length;
  const segments = [post.hook, ...post.body.split(/\n{2,}/)]
    .map((segment) => segment.trim())
    .filter(Boolean);
  const longestSegment = segments.reduce(
    (max, segment) => Math.max(max, segment.length),
    0
  );
  return {
    limit,
    total,
    longestSegment,
    fitsSingle: total <= limit,
    fitsThread: longestSegment <= limit,
  };
}

/** The platform's hard character cap, if it has one (lib/platforms catalog). */
export function platformCharLimit(platformId?: string): number | undefined {
  if (!platformId) return undefined;
  return PLATFORMS.find((platform) => platform.id === platformId)?.charLimit;
}

/**
 * A deterministic last-mile gate for generated drafts. It deliberately checks
 * only high-confidence failure classes; it is not a vague AI "quality score".
 * A user can clear every issue by editing the exact nearby text or confirming
 * the missing fact in the ledger and regenerating.
 */
export function auditDraftSafety(
  post: Pick<PlatformPost, "hook" | "body">,
  facts: Fact[],
  profile: ProductProfile,
  platformId?: string
): DraftSafetyReport {
  const text = `${post.hook}\n${post.body}`.trim();
  const corpus = supportCorpus(facts);
  const issues: DraftSafetyIssue[] = [];
  const add = (next: DraftSafetyIssue) => {
    if (!issues.some((current) => current.code === next.code)) issues.push(next);
  };

  // Executability is part of truth: a segment no post on this platform can
  // ever hold makes the draft impossible to publish as written.
  const limit = platformCharLimit(platformId);
  if (limit) {
    const budget = charBudget(post, limit);
    if (!budget.fitsThread) {
      add(
        issue(
          "over-limit",
          `Too long to post on this platform`,
          `Longest segment is ${budget.longestSegment} of ${limit} characters.`,
          `Shorten it, or split the body into blank-line thread segments of ≤${limit} characters each.`
        )
      );
    }
  }

  if (PLACEHOLDER.test(text)) {
    add(
      issue(
        "placeholder",
        "Unresolved placeholder",
        sentenceFor(text, PLACEHOLDER),
        "Replace it with the real value or remove the sentence."
      )
    );
  }

  if ((profile.publisherVoice ?? "brand") === "brand" && FIRST_PERSON.test(text)) {
    add(
      issue(
        "brand-impersonation",
        "Brand voice is impersonating a person",
        sentenceFor(text, FIRST_PERSON),
        "Rewrite in product/team voice, or explicitly switch the project to Founder voice."
      )
    );
  }

  if (ANECDOTE.test(text)) {
    add(
      issue(
        "invented-anecdote",
        "Personal story needs confirmation",
        sentenceFor(text, ANECDOTE),
        "Use a product fact or a concrete user-confirmed story instead."
      )
    );
  }

  if (IDENTITY.test(text)) {
    add(
      issue(
        "invented-identity",
        "Professional identity is unverified",
        sentenceFor(text, IDENTITY),
        "Remove the credential unless the publisher explicitly confirmed it."
      )
    );
  }

  if (TESTIMONIAL.test(text)) {
    add(
      issue(
        "invented-testimonial",
        "Attributed quote is unverified",
        sentenceFor(text, TESTIMONIAL),
        "Use a real, consented quote or describe the problem without attribution."
      )
    );
  }

  const limitation = limitationMatcher(profile);
  if (limitation.test(text)) {
    const excerpt = sentenceFor(text, limitation);
    if (!isSupported(excerpt, corpus)) {
      add(
        issue(
          "unsupported-limitation",
          "Product limitation is not in the verified facts",
          excerpt,
          "Confirm the limitation in the Fact Ledger or remove it."
        )
      );
    }
  }

  if (UNSUPPORTED_METRIC.test(text)) {
    const excerpt = sentenceFor(text, UNSUPPORTED_METRIC);
    if (!isSupported(excerpt, corpus)) {
      add(
        issue(
          "unsupported-metric",
          "Performance or traction number is unsupported",
          excerpt,
          "Use a verified number from the product profile or remove it."
        )
      );
    }
  }

  const inventedResult = inventedResultSentence(text, corpus);
  if (inventedResult) {
    add(
      issue(
        "invented-result",
        "Reports a result that is not in the verified facts",
        clipExcerpt(inventedResult),
        "Nothing has been posted yet. Remove the claim, or confirm the result in the Fact Ledger first."
      )
    );
  }

  if (isRegulatedProduct(profile) && REGULATED_PROMISE.test(text)) {
    add(
      issue(
        "regulated-outcome",
        "High-risk outcome promise",
        sentenceFor(text, REGULATED_PROMISE),
        "Describe what the product measures or helps users understand, not an assured outcome."
      )
    );
  }

  // Soft capability claims ("eliminates the guesswork") have no wording that
  // separates them from honest product copy, so only non-negated absolutes are
  // checked, and only when neither the ledger nor the profile states them. The
  // regulated check above already owns "guarantee" for high-risk products.
  if (!issues.some((current) => current.code === "regulated-outcome")) {
    const guarantee = unsupportedGuaranteeSentence(text, [
      ...corpus,
      ...profileText(profile),
    ]);
    if (guarantee) {
      add(
        issue(
          "unsupported-guarantee",
          "Absolute promise is not in the verified facts",
          clipExcerpt(guarantee),
          "Say what the product does instead of promising an outcome, or confirm the exact claim in the Fact Ledger."
        )
      );
    }
  }

  return { ready: issues.length === 0, issues };
}

export function unsafeDraftCount(
  posts: Pick<PlatformPost, "hook" | "body">[],
  facts: Fact[],
  profile: ProductProfile,
  platformId?: string
): number {
  return posts.filter((post) => !auditDraftSafety(post, facts, profile, platformId).ready)
    .length;
}
