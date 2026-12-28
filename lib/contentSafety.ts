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
const LIMITATION_VERBS = String.raw`(?:can(?:not|'t)(?:\s+yet)?|does(?:\s+not|n't)(?:\s+yet)?|is(?:\s+not|n't)(?:\s+yet)?|only supports?|currently supports? only)`;
// "I can't promise it will fix that" is the writer declining to promise, the
// opposite of an invented product limitation.
const WRITER_DISCLAIMER = String.raw`(?!(?:we|i)\s+can(?:not|'t)\s+(?:promise|guarantee|say|know|tell)\b)`;
// Digits with separators, magnitude suffixes (10k, 1M), optional $/%/+, and an
// optional "of" link — the abbreviation styles models actually use for
// invented traction ("10k users", "$50k in revenue", "40% of teams").
const UNSUPPORTED_METRIC =
  /(?:\$\s*)?\b\d[\d,.]*\s*(?:[kmb]\b)?\+?\s*%?\s*(?:of\s+|in\s+)?(?:users?|customers?|signups?|downloads?|installs?|revenue|mrr|arr|hours? saved|countries|teams?)\b/i;
const FIGURE = /\b\d[\d,.]*(?:\s*[kmb]\b)?(?:\s*%)?/gi;
// A draft is written before anything is posted, so a sentence that reports
// what a test, experiment or launch produced is invented unless a verified
// fact says the same thing. Each pattern is past-tense, possessive or a
// present-tense report on purpose: "we are testing X", "tell us your result"
// and "we'll measure replies over 72 hours" must stay allowed.
const RESULT_NOUN = String.raw`(?:experiments?|tests?|trials?|pilots?)`;
const RESPONSE_NOUN = String.raw`(?:replies|responses?|comments|signups?|sign-ups?|upvotes|clicks|visits|views|stars|installs|downloads|users|customers|conversations|leads|demos|sales|subscribers)`;
const SPAN = String.raw`(?:hours?|hrs?|days?|weeks?|months?)`;
// "My tests show green", "our tests show up in CI": a status, not a finding.
const REPORT_VERB = String.raw`(?:show(?:s|ed)?(?!\s+(?:up|green|red|passing|failing)\b)|prove[ds]?|suggest(?:s|ed)?|reveal(?:s|ed)?|confirm(?:s|ed)?|indicate[ds]?)`;
// "The results are in the Timeline tab" says where they are, not what they were.
const ARE_IN = String.raw`in\b(?!\s+(?:the|a|an|our|my|your|this|that)\b)`;
const AUDIENCE = String.raw`(?:users?|customers?|adopters|testers|subscribers)`;
const TOLD_OR_DOING = String.raw`(?:reporting|telling\s+us|raving|signing\s+up|switching\s+over)`;
// "After a week we had 14 replies" is a report; "after a week I had a working
// prototype" is the builder's story. "Got", "had" and "found" need a response
// as their object, the other verbs already say something was observed.
const ELAPSED_REPORT = String.raw`(?:we|i|it|they)\s+(?:(?:saw|noticed|hit|reached|received|gained|landed|measured|counted)\b|(?:got|had|found)\s+(?!to\b)(?:(?:a|an|our|my|the|some)\s+)?(?:(?:\d[\d,.]*[kmb]?\+?|\w+)\s+){0,2}(?:${RESPONSE_NOUN}|inbox|wait(?:ing\s+)?list)\b)`;
const REPORTED_RESULT = new RegExp(
  [
    // "Our 72-Hour Result", "my early findings"
    String.raw`\b(?:our|my)\s+(?:(?:\d+[- ]?${SPAN}|first|early|initial|latest|real|actual)[- ]?\s*)?(?:results?|findings)\b`,
    // "In one experiment, …" (but not "in a test environment")
    String.raw`\bin\s+(?:one|an?|our|my|a recent|the first|an early)\s+(?:\w+\s+)?${RESULT_NOUN}\b(?!\s+(?:environment|sandbox|suite|account|mode|server|database|harness|workspace)s?\b)`,
    // "We ran this for a week and saw a clear uptick"
    String.raw`\b(?:we|i)\s+(?:ran|tested|measured|saw|found)\b[^.!?\n]{0,90}\b(?:experiment|tests?|trial|pilot|results?|uptick|spike|increase|lift|jump)\b`,
    // "We got 14 replies", "I hit 200 signups"
    String.raw`\b(?:we|i)\s+(?:got|saw|had|received|hit|reached|gained|landed)\s+(?:(?:over|about|nearly|almost|around|more than)\s+)?\d[\d,.]*[kmb]?\+?\s+(?:\w+\s+)?${RESPONSE_NOUN}\b`,
    // "The experiment showed …", "our tests show …"
    String.raw`\b(?:the\s+)?(?:experiment|test|trial|pilot)\s+(?:showed|proved|revealed|confirmed|worked|paid off|delivered)\b`,
    String.raw`\b(?:our|my)\s+(?:(?:first|early|initial|latest|own)\s+)?(?:${RESULT_NOUN}|numbers)\s+${REPORT_VERB}`,
    // "Early results show …", "the results are in", "results so far"
    String.raw`\b(?:early|initial|first|preliminary)\s+(?:results?|numbers|data|signs?|signals?|feedback|tests?)\s+(?:${REPORT_VERB}|(?:is|are|was|were|looks?|looked)\s+(?:${ARE_IN}|promising|encouraging|strong|positive|clear))`,
    String.raw`\bthe\s+(?:early\s+|first\s+)?results\s+(?:are|were)\s+${ARE_IN}`,
    String.raw`(?<!\b(?:no|any|zero)\s)\b(?:results?|numbers)\s+so\s+far\b`,
    // "After 48 hours we saw …", "72 hours later, we had a full inbox"
    String.raw`\b(?:after|within|in)\s+(?:just\s+|only\s+|the\s+first\s+)?(?:\d+|a|an|one|two|three|a\s+few|several)\s+${SPAN},?\s+${ELAPSED_REPORT}`,
    String.raw`\b\d+\s+${SPAN}\s+later,?\s+${ELAPSED_REPORT}`,
    // "Since launching, signups doubled"
    String.raw`\bsince\s+(?:launch(?:ing)?|we\s+launched|going\s+live|we\s+went\s+live|shipping|we\s+shipped|posting|we\s+posted|release)\b[^.!?\n]{0,80}\b(?:doubled|tripled|grew|grown|jumped|climbed|gained|seen|saw|picked\s+up|taken\s+off|took\s+off|rose|risen|increased|surged)\b`,
    // "Early users told us …", "our customers have already switched": the
    // writer's own audience, named as theirs, doing anything already.
    String.raw`(?<!\byour\s)\b(?:our|early|beta|first)\s+${AUDIENCE}\s+(?:(?:are|were|have\s+been|have)\s+already\s+\w+(?:ing|ed)|(?:are|were|have\s+been|have|keep)\s+(?:now\s+)?(?:reported|${TOLD_OR_DOING})|(?:have\s+)?(?:told\s+us|signed\s+up|switched))\b`,
    // "Users are already reporting …", "customers told us …". Without "our" or
    // "early" the same nouns describe any product's users ("most users are
    // already paying for a monitor"), so only telling or reporting to us counts.
    String.raw`(?<!\byour\s)\b${AUDIENCE}\s+(?:(?:have\s+)?told\s+us|(?:are|were|have\s+been|keep)\s+(?:already\s+|now\s+)?${TOLD_OR_DOING})\b`,
    // "The response has been overwhelming"
    String.raw`\bthe\s+(?:response|reaction|reception)\s+(?:so\s+far\s+)?(?:was|has\s+been)\s+(?:\w+\s+)?(?:overwhelming|incredible|amazing|great|huge|strong|positive|fantastic|immediate|instant|encouraging)\b`,
    // "What we learned from our first test"
    String.raw`\bwhat\s+(?:we|i)\s+learned\s+(?:from|after|in|by)\s+[^.!?\n]{0,40}\b(?:${RESULT_NOUN}|\d+\s+${SPAN})\b`,
  ].join("|"),
  "gi"
);
// "Signups doubled", "replies have already tripled", "traffic is up". The
// reader's own numbers ("has your traffic doubled?") are not a report.
const METRIC_MOVEMENT = new RegExp(
  [
    String.raw`(?<!\byour\s)\b(?:activity|engagement|traffic|signups?|sign-ups?|replies|responses?|conversions?|clicks|interest|usage|downloads|installs|revenue|sales|visits|adoption|retention)\s+(?:(?:has|have|had)\s+)?(?:already\s+)?(?:picked up|jumped|grew|grown|doubled|tripled|spiked|rose|risen|increased|climbed|took off|taken off|went up|gone up|surged|soared|skyrocketed|shot up)\b`,
    String.raw`(?<!\byour\s)\b(?:activity|engagement|traffic|signups?|sign-ups?|replies|responses?|conversions?|clicks|usage|downloads|installs|revenue|sales|visits)\s+(?:is|are|was|were)\s+(?:way\s+|already\s+)?up\b(?!\s+to\b)`,
  ].join("|"),
  "gi"
);
// A metric that moves inside "when …", "which …" or "the moment …" is what
// the product watches for ("alerts when usage is up"), not something that
// happened to the writer.
const WATCHED_FOR =
  /\b(?:when|whenever|if|whether|which|the\s+moment|as\s+soon\s+as|every\s+time)\b/i;
// A report inside an opening conditional clause, or behind a future/modal
// marker that governs it, is a plan: "If our test shows a lift, …", "We'll
// share our results next week". A clause break ends the exemption, so "If
// you're wondering, our test showed …" and "You will like this - signups
// doubled" are still reports.
const CONDITIONAL_OPENING = /^(?:if|whether|unless|until|imagine|suppose|what if)\b/i;
const CLAUSE_BREAK = /[,;:—–]|\s-\s|\b(?:but|though|although|however)\b/i;
const FUTURE_MARKER =
  /\b(?:(?:we|i|you|they|it)(?:'ll|\s+will|\s+would|\s+plan\s+to|\s+want\s+to|\s+hope\s+to)|(?:am|are|is|'re|'m)\s+going\s+to|will|once\s+we\s+have)\b[^.!?\n]*$/i;
// Absolute assurances no page can verify. Deliberately tiny: soft claims like
// "eliminates the guesswork" are not here (see the unsupported-guarantee note
// in auditDraftSafety). A bare "100%" is a description ("100% open source",
// "CPU at 100%"), so it counts only with an outcome after it; "never fails
// silently" describes how a failure is reported.
const NOT_HOW_IT_FAILS = String.raw`(?!\s+(?:silently|quietly|loudly)\b)`;
const ABSOLUTE_GUARANTEE_SOURCE = String.raw`\b(?:guarantee(?:d|s)?|100\s?%\s+(?:guaranteed|success(?:ful)?|uptime|accura(?:te|cy)|reliab(?:le|ility)|effective|secure|safe|of\s+the\s+time|of\s+(?:(?:your|our|all|the)\s+)?(?:\w+\s+)?(?:users|customers|jobs|cases|bugs|errors|failures|requests|messages|emails|posts|leads|problems|issues|threats|attacks))|risk[- ]free|zero[- ]risk|works?\s+every\s+time|never\s+(?:fails?|breaks?|goes\s+down)${NOT_HOW_IT_FAILS}|can(?:'t|not)\s+fail${NOT_HOW_IT_FAILS}|fool[- ]?proof)(?![\w-])`;
const ABSOLUTE_GUARANTEE = new RegExp(ABSOLUTE_GUARANTEE_SOURCE, "gi");
const STATES_GUARANTEE = new RegExp(ABSOLUTE_GUARANTEE_SOURCE, "i");
// "can't guarantee", "nothing is guaranteed", "not going to tell you this is
// guaranteed": a negation earlier in the same run of words.
// The negation has to reach the match: it may not cross "and/but/so/then",
// and a bare "no"/"without" only negates the next word or two ("no
// guarantees"), so "No setup and guaranteed results" stays a promise.
const NEGATION_FILLER = String.raw`(?:(?!(?:and|but|so|then)\b)[\w'-]+\s+)`;
const NEGATED_GUARANTEE = new RegExp(
  String.raw`\b(?:(?:not|never|nothing|nobody|no\s+one|can't|cannot|don't|doesn't|didn't|won't|wouldn't|isn't|aren't|wasn't)\s+${NEGATION_FILLER}{0,6}|(?:no|without)\s+${NEGATION_FILLER}{0,1})$`,
  "i"
);
// "Guaranteed delivery is not something cron gives you."
const DENIED_AFTER =
  /^[^,;:.!?\n—–]{0,40}\b(?:is|are)(?:\s+not|n't)\s+(?:something|a\s+thing|real|possible|what|how)\b/i;
// A property a system provides by construction ("the queue guarantees
// at-least-once delivery"), not a promised outcome.
const TECHNICAL_PROPERTY =
  /^\s+(?:\w+\s+){0,2}(?:at-least-once|at-most-once|exactly-once|ordering|in-order|ordered\s+delivery|idempoten(?:t|ce|cy)|(?:memory|type|thread|null)[- ]safety|atomicity|consistency|isolation|durability|uniqueness|mutual\s+exclusion|termination|determinism|lineariz\w+|serializ\w+)\b/i;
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

/** Curly quotes read the same as straight ones: every pattern is written straight. */
const straighten = (value: string): string =>
  value.replace(/[‘’]/g, "'").replace(/[“”]/g, '"');

/** The words right before a match that belong to its own clause (bounded). */
const sameClause = (before: string): string =>
  (before.split(CLAUSE_BREAK).pop() ?? "").slice(-200);

/**
 * The first sentence that makes a claim of this kind and fails the support
 * rule. Every matching sentence is checked: a verified sentence earlier in the
 * draft says nothing about a later one. A match that only exists across a
 * sentence break keeps the excerpt (and the verdict) it always had.
 */
function firstUnsupported(
  text: string,
  pattern: RegExp,
  supported: (sentence: string) => boolean
): string | undefined {
  const claims = sentences(text).filter((sentence) => pattern.test(sentence));
  if (claims.length) return claims.find((sentence) => !supported(sentence));
  const excerpt = text.match(pattern)?.[0];
  return excerpt === undefined || supported(excerpt) ? undefined : excerpt;
}

/** The figures a text states, written one way: "10k", "$1,000" -> "1000", "40%". */
function figures(value: string): string[] {
  return [...value.matchAll(FIGURE)].map((match) =>
    match[0].toLowerCase().replace(/[\s,]|\.(?!\d)/g, "")
  );
}

/**
 * One metric in a sentence is judged as before: the sentence (as the excerpt
 * shows it, clipped) must share its words with a verified fact. With several, each one needs a fact that both
 * supports the sentence and states that same figure, so a verified number
 * cannot carry an invented one sitting beside it.
 */
function metricsSupported(sentence: string, corpus: string[]): boolean {
  const claims = [...sentence.matchAll(new RegExp(UNSUPPORTED_METRIC.source, "gi"))];
  if (claims.length < 2) return isSupported(clipExcerpt(sentence), corpus);
  return claims.every((claim) => {
    const [figure] = figures(claim[0]);
    return corpus.some(
      (source) => figures(source).includes(figure) && isSupported(sentence, [source])
    );
  });
}

/**
 * One limitation in a sentence is judged as before, on the whole sentence.
 * With several, each is judged on its own stretch of the sentence (up to the
 * next limitation); a stretch too short to compare falls back to the sentence.
 */
function limitationsSupported(
  sentence: string,
  limitation: RegExp,
  corpus: string[]
): boolean {
  const starts = [...sentence.matchAll(new RegExp(limitation.source, "gi"))].map(
    (match) => match.index
  );
  if (starts.length < 2) return isSupported(clipExcerpt(sentence), corpus);
  return starts.every((start, at) => {
    const stretch = sentence.slice(at === 0 ? 0 : start, starts[at + 1]);
    return isSupported(new Set(words(stretch)).size < 2 ? sentence : stretch, corpus);
  });
}

/** A sentence that reports a result as fact, not as a condition, a plan or a trigger. */
function reportsResult(sentence: string): boolean {
  const planned = (before: string) =>
    (CONDITIONAL_OPENING.test(sentence) && !CLAUSE_BREAK.test(before)) ||
    FUTURE_MARKER.test(sameClause(before));
  for (const match of sentence.matchAll(REPORTED_RESULT))
    if (!planned(sentence.slice(0, match.index))) return true;
  for (const match of sentence.matchAll(METRIC_MOVEMENT)) {
    const before = sentence.slice(0, match.index);
    if (!planned(before) && !WATCHED_FOR.test(sameClause(before))) return true;
  }
  return false;
}

/** The first sentence that reports a result no verified fact states. */
function inventedResultSentence(text: string, corpus: string[]): string | undefined {
  return sentences(text).find(
    (sentence) => reportsResult(sentence) && !isSupported(sentence, corpus)
  );
}

/** A source that is repeated in this clause: most of its own words appear there. */
function restated(clause: string, corpus: string[]): boolean {
  const said = new Set(words(clause));
  return corpus.some((source) => {
    const claimed = [...new Set(words(source))];
    const shared = claimed.filter((word) => said.has(word)).length;
    return (
      claimed.length >= 2 &&
      shared >= Math.min(3, claimed.length) &&
      shared / claimed.length >= 0.8
    );
  });
}

/**
 * The first absolute assurance that is really promised (not negated, asked as
 * a question, the product's own name or a technical property) and that neither
 * facts nor profile state. Support is judged on the clause that makes the
 * promise, so a long sentence around a verified claim does not dilute it.
 */
function unsupportedGuaranteeSentence(
  text: string,
  corpus: string[],
  productName: string
): string | undefined {
  // Case-sensitive: a product called "Guaranteed" does not excuse "guaranteed".
  const name = productName.trim();
  const withinName = (sentence: string, start: number, end: number) => {
    if (!name) return false;
    const at = sentence.indexOf(name, Math.max(0, end - name.length));
    return at !== -1 && at <= start && end <= at + name.length;
  };
  // Only a source that itself makes an absolute claim can support one.
  const assurances = corpus.filter((source) => STATES_GUARANTEE.test(source));
  return sentences(text).find((sentence) => {
    if (sentence.endsWith("?")) return false;
    for (const match of sentence.matchAll(ABSOLUTE_GUARANTEE)) {
      const end = match.index + match[0].length;
      const before = sentence.slice(0, match.index);
      const after = sentence.slice(end);
      if (withinName(sentence, match.index, end)) continue;
      if (NEGATED_GUARANTEE.test(before.slice(-80)) || DENIED_AFTER.test(after)) continue;
      if (/^guarantees?$/i.test(match[0]) && TECHNICAL_PROPERTY.test(after)) continue;
      const clause =
        (before.split(/[,;:—–]/).pop() ?? "") + match[0] + after.split(/[,;:—–]/)[0];
      if (!isSupported(clause, assurances) && !restated(clause, assurances)) return true;
    }
    return false;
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
  const subjects = [
    "we",
    "i",
    "it",
    "the product",
    "this product",
    ...(productName ? [escapeRegex(productName)] : []),
  ].join("|");
  return new RegExp(
    `\\b${WRITER_DISCLAIMER}(?:${subjects})\\s+${LIMITATION_VERBS}\\b`,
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
  const text = straighten(`${post.hook}\n${post.body}`.trim());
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
  const unsupportedLimitation = firstUnsupported(text, limitation, (sentence) =>
    limitationsSupported(sentence, limitation, corpus)
  );
  if (unsupportedLimitation !== undefined) {
    add(
      issue(
        "unsupported-limitation",
        "Product limitation is not in the verified facts",
        clipExcerpt(unsupportedLimitation),
        "Confirm the limitation in the Fact Ledger or remove it."
      )
    );
  }

  const unsupportedMetric = firstUnsupported(text, UNSUPPORTED_METRIC, (sentence) =>
    metricsSupported(sentence, corpus)
  );
  if (unsupportedMetric !== undefined) {
    add(
      issue(
        "unsupported-metric",
        "Performance or traction number is unsupported",
        clipExcerpt(unsupportedMetric),
        "Use a verified number from the product profile or remove it."
      )
    );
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
    const guarantee = unsupportedGuaranteeSentence(
      text,
      [...corpus, ...profileText(profile)],
      profile.name
    );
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
