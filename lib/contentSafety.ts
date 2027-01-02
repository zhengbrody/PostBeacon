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
  | "unsupported-social-proof"
  | "unsupported-scarcity"
  | "unsupported-saving"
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
// A stated quantity next to a traction noun: digits with separators, magnitude
// suffixes or words (10k, 1M, 10 thousand), optional $/%/+, an optional "of"
// link and up to two traction adjectives ("10k active users", "$50k in
// revenue", "40% of teams"); a number in words that carries a magnitude ("ten
// thousand users"); or a vague plural ("thousands of users").
const METRIC_NOUNS = String.raw`users?|customers?|signups?|downloads?|installs?|revenue|mrr|arr|hours? saved|countries|teams?`;
// Nouns that also describe a team or an audience ("built by 3 people", "for 5
// developers"), so a figure beside them is traction only from 1,000 up.
const AUDIENCE_NOUNS = String.raw`developers|people|engineers|founders|companies|businesses|startups|organi[sz]ations|members|subscribers|clients|creators|makers|marketers|designers|builders|agencies|freelancers`;
const METRIC_ADJECTIVE = String.raw`(?:active|monthly|daily|weekly|paying|paid|happy|registered|total|real|beta|early|loyal|enterprise|unique|satisfied|engaged|new)`;
// Each optional part brings its own leading space, so a long run of spaces
// after a digit is walked once, not once per part. A figure does not start
// in the middle of a number ("1,1,1,…" is read once).
const DIGIT_FIGURE = String.raw`(?:\$\s*)?\b(?<!(?<![A-Za-z_])\d[,.])\d[\d,.]*(?:\s*(?:[kmb]|thousand|million|billion)\b)?\+?(?:\s*(?:%|percent\b))?`;
const WORD_FIGURE = String.raw`\b(?:(?:a|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|several|half\s+a)[\s-]+)?(?:hundred|thousand|million|billion)(?:\s+(?:thousand|million|billion))?\b`;
const VAGUE_FIGURE = String.raw`\b(?:(?:tens|hundreds)\s+of\s+)?(?:dozens|hundreds|thousands|millions|billions)\s+of\b`;
const METRIC_CLAIM = new RegExp(
  String.raw`(?:(?<digit>${DIGIT_FIGURE})|(?<word>${WORD_FIGURE})|(?<vague>${VAGUE_FIGURE}))\s*(?:of\s+|in\s+)?(?<described>(?:${METRIC_ADJECTIVE}\s+){1,2})?(?<noun>${METRIC_NOUNS}|${AUDIENCE_NOUNS})\b`,
  "gi"
);
// "Trusted by 10k." names no noun at all; the figure is still an audience.
const TRUSTED_BY = new RegExp(
  String.raw`\b(?:trusted|used|loved|chosen|adopted|relied\s+on)\s+by\s+(?:(?:over|more\s+than|nearly|almost|about|around)\s+)?(?:(?<digit>${DIGIT_FIGURE})|(?<word>${WORD_FIGURE}))`,
  "gi"
);
// How a fact may state a figure after its noun: "Users: 10,000", "revenue last
// month was $4,000". The figure must close the statement: in "Users: 10,000
// pings per month" it belongs to the pings.
const NOUN_THEN_FIGURE = new RegExp(
  String.raw`\b(?<noun>${METRIC_NOUNS}|${AUDIENCE_NOUNS})\b(?:\s+[a-z]+){0,3}?[\s:=–-]*(?<digit>${DIGIT_FIGURE})(?=\s*(?:[.,;:!?)]|$|(?:in|last|this|so\s+far|total|today|worldwide|now|as\s+of|a\s+(?:month|year|week)|per\s+(?:month|year)|monthly|annually|yearly)\b))`,
  "gi"
);
// "Teams of 2 to 5 users" describes who it is for, not how many use it.
const SIZE_OF_GROUP =
  /\b(?:teams?|groups?|squads?|crews?)\s+of\s+(?:up\s+to\s+)?(?:\d+\s*(?:-|–|to|or)\s*)?$/i;
// A figure in words, a vague plural or a figure beside an audience noun is
// read as traction only when the sentence is plainly about this product or
// its founder: "we have ten thousand users", "trusted by thousands of teams"
// with no other subject, "10,000 developers use Cronwise", or the figure
// standing alone. "Linux is used by millions of developers", "Bash is ugly,
// but thousands of teams rely on it", "Datadog serves thousands of customers"
// and "it can serve thousands of users from one VPS" are about the world,
// about someone else or about capacity.
const APPROXIMATELY = String.raw`(?:(?:over|more\s+than|at\s+least|nearly|almost|about|around)\s+)?`;
const TRUSTING = String.raw`(?:trusted|used|loved|chosen|adopted|relied\s+on)\s+by`;
const givenToProduct = (productName: string): { before: RegExp; after: RegExp } => {
  const name = productName.trim() ? `|${escapeRegex(productName.trim())}` : "";
  return {
    // Read on the clause the figure opens or closes, from its first word.
    before: new RegExp(
      String.raw`^\s*(?:(?:(?:it|we${name})\s+(?:is|are|'s|'re)\s+)?(?:(?:already|now)\s+)?${TRUSTING}|join|(?:we|i${name})(?:\s+(?:now|already))?\s+(?:has|have|had|serve[sd]?|reached|hit|passed)|(?:we|i)'ve\s+(?:got|reached|hit|passed)|our)\s+${APPROXIMATELY}$`,
      "i"
    ),
    after: new RegExp(
      String.raw`^\s+(?:(?:already|now)\s+)?(?:(?:use[sd]?|using|trusts?|rel(?:y|ies)\s+on|loves?|chose|choose|picked|switched\s+to|run\s+on|depend\s+on)\s+(?:us${name})\b|strong\b|and\s+counting\b)`,
      "i"
    ),
  };
};
// A fact that does not affirm the figure: "does not have", "fewer than",
// "lost 40 teams".
const DENIED_FIGURE =
  /n't\b|\b(?:not|never|no|none|zero|without|lost|losing|loses?|fewer|less)\b/i;
// A fact about a hope or a capacity: "our goal is", "can support", "plans to
// reach".
const NOT_TRACTION =
  /\b(?:goals?|targets?|aim(?:s|ing)?|hop(?:e|es|ing)|want(?:s|ed)?|wish(?:es)?|plans?\s+to|planning|would|could|can|might|will|should|capacity|if|when|once|until)\b/i;
// A fact about what a plan allows, read right before the figure: "covers 20
// jobs for 3 users", "up to 5 users", "plans start at 10,000 users".
const ALLOWANCE_FRAME =
  /\b(?:for|per|up\s+to|covers?|includes?|allows?|supports?|handles?|start(?:s|ing)?\s+at|limit(?:ed)?\s+(?:of|to)|max(?:imum)?(?:\s+of)?)\s+$/i;
// Words that only give a figure to the product; a fact need not repeat them.
const TRACTION_WORD =
  /^(?:trust|us|join|serv|has|have|had|reach|hit|pass|already|now|rely|rel|lov|chos|choos|pick|switch|run|depend|strong|count|adopt)$/;
// A fact about someone else: "Datadog has 10,000 users", "a competitor is
// trusted by …".
const SOMEONE_ELSE =
  /\b(?:competitors?|rivals?|alternatives?|they|their|theirs|others?)\b/i;
const OTHER_SUBJECT =
  /(?<!\b(?:[Tt]he|[Oo]ur|[Mm]y|[Tt]his|[Ii]ts|[Aa]n?)\s)\b(?!(?:It|We|This|That|There|Our|My|The|A|An|Users|Customers|Teams|Revenue)\b)([A-Z][\w.-]*)(?:\s+[A-Z][\w.-]*)?\s+(?:has|had|have|is|are|was|serves?|operates?|reached|hit|passed|got|gets|claims?|reports?|counts?|boasts?|ships?)\b/g;
const COMMON_SUBJECT =
  /^(?:users|customers|teams|developers|people|downloads|signups|installs|sales|usage|traffic|growth|revenue|mrr|arr|pricing|plans|support|everyone|today|alerts|jobs)$/;
const COMMON_OPENER =
  /^(?:the|our|we|it|this|that|there|i|my|a|an|each|every|most|some|one|users|customers|teams|people|developers|founders|early|beta|first|alerts|free|only|just|seats|spots|slots|invites|everyone|today|now)$/;
const NOT_A_COUNT_OF_USERS =
  /^(?:'|\s+to\s+(?!date\b)|\s+who\b(?!\s+(?:(?:already|now)\s+)?(?:use|trust|rely|love|chose|switched|run|depend)\b))/i;
// "Cronwise has 10,000 users? Not yet."
const isDoubted = (piece: string, next: string | undefined): boolean =>
  piece.endsWith("?") || /^not\s+yet\b/i.test(next ?? "");
// A fact that plainly says how many use this product: "Cronwise has over
// 10,000 users", "Used by 40 teams", "10k developers use Cronwise", "10,000
// users." Only such a fact carries a frame the draft adds ("Trusted by",
// "… use it"). "Used to have", "is targeting", "scales to", "claims to have",
// "Our Discord has" and "Cronwiser has" are not that.
const ABOUT = String.raw`(?:(?:over|more\s+than|at\s+least|about|around|roughly)\s+)?`;
const plainlyStated = (
  productName: string
): { withVerb: RegExp; opens: RegExp; used: RegExp; label: RegExp } => {
  const own = [
    "we",
    "i",
    "it",
    String.raw`(?:the|our)\s+(?:product|app|tool|service|platform)`,
    ...(productName.trim() ? [escapeRegex(productName.trim())] : []),
  ].join("|");
  const lead = String.raw`^\s*(?:(?:in|since|as\s+of)\s+[\w ]{1,20},\s*|(?:today|now),?\s+)?`;
  return {
    withVerb: new RegExp(
      String.raw`${lead}(?:(?:${own})(?:'ve)?\s+)?(?:(?:now|already|currently|also)\s+)?(?:has|have|got|serves?|reached|passed|hit|crossed|(?:(?:is|are)\s+(?:now\s+)?)?(?:used|trusted|loved|relied\s+on)\s+by)\s+${ABOUT}$`,
      "i"
    ),
    opens: new RegExp(String.raw`${lead}${ABOUT}$`, "i"),
    used: new RegExp(
      String.raw`^\s*(?:[.!,]|$|(?:in|across|worldwide|today|so\s+far|and)\b)|^\s+(?:(?:now|already)\s+)?(?:use|trust|rely\s+on|love|run\s+on|pay\s+for|depend\s+on)\s+(?:${own}|us)\b`,
      "i"
    ),
    label: new RegExp(
      String.raw`${lead}(?:(?:${own}|our|total|current|monthly|annual|paying|active)\s+)*$`,
      "i"
    ),
  };
};
// What takes a plain statement back, wherever it stands after the figure.
const NOT_OURS_AFTER =
  /\b(?:wait(?:ing)?\s*list|newsletter|mailing\s+list|discord|shut\s*down|churned|fixture|of\s+other|before|to\s+break\s+even|stopped|declined|and\s+left)\b/i;
const JOINS_FIGURES = new RegExp(
  String.raw`^\s*(?:,\s*(?:and\s+)?|and\s+|in\s+|across\s+|from\s+|with\s+|&\s*)?${ABOUT}$`,
  "i"
);
const ABOVE = /\b(?:over|more\s+than)\s+$/i;
const ROUGHLY = /^(?:over|more|than|least|nearly|almost|around|roughly)$/;
const AT_LEAST = /\b(?:over|more\s+than|at\s+least)\s+$/i;
const METRIC_NOUN_ONLY = new RegExp(`^(?:${METRIC_NOUNS})$`, "i");
const NOTHING_ELSE =
  /^(?:[^\p{L}\p{N}]|\b(?:over|more\s+than|at\s+least|already|now|nearly|almost|about|around|so\s+far|and\s+counting|strong|worldwide)\b)*$/iu;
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
// "Signups double because of it", "Cronwise doubles your signups": a result
// in the present tense. Without the product as its cause the same words
// describe the world ("traffic doubles on Black Friday") or what a plan does
// ("it doubles your retention window"), so the product has to be named as
// the cause, or be the subject of a growth number with nothing after it.
const MOVING_METRIC = String.raw`(?:traffic|signups?|sign-ups?|replies|conversions?|downloads|installs|revenue|sales)`;
const subjectsOf = (productName: string): string =>
  [
    "it",
    "this",
    "that",
    "we",
    String.raw`the\s+(?:product|app|tool)`,
    ...(productName.trim() ? [escapeRegex(productName.trim())] : []),
  ].join("|");
const presentMovement = (subjects: string): RegExp =>
  new RegExp(
    [
      String.raw`(?<!\byour\s)\b${MOVING_METRIC}\s+(?:doubles?|triples?|skyrockets?|soars?)\b(?![\w-])[^.!?\n,;:]{0,40}?\b(?:because\s+of|thanks\s+to)\s+(?:${subjects}|us)\b`,
      String.raw`\b(?:${subjects})\s+(?:doubles?|triples?)\s+(?:(?:your|their|our)\s+)?(?:trial\s+|paid\s+|free\s+)?${MOVING_METRIC}\b(?=\s*(?:[.!,;]|$|(?:in|within|for|overnight)\b))`,
    ].join("|"),
    "gi"
  );
const NOT_YET_TRUE = /\b(?:as|while|before|until|once|after|should|could|might|may)\b/i;
// A reported result owns its clause: a break, or a word that joins two clauses.
const RESULT_CLAUSE_EDGE =
  /[,;:—–]|\s-\s|\b(?:and|but|though|although|however|since|because|so|while|as|when)\b/i;
const RESULT_CLAUSE_EDGES = new RegExp(RESULT_CLAUSE_EDGE.source, "gi");
// Praise put in other people's mouths, with nothing after it: "people love
// it.", "our users love Cronwise.", "early users say it saves hours". A
// request or a complaint ("our users say they want webhooks"), a taste
// ("developers love the tool they know") and a sentence that goes on ("people
// love it or hate it") are not praise of the product.
const PRAISING = String.raw`(?:loves?|adores?|swears?\s+by|raves?\s+about|are\s+loving|are\s+obsessed\s+with|can't\s+get\s+enough\s+of)`;
const OWN_AUDIENCE = String.raw`(?:our|early|beta|first)\s+(?:users?|customers?|adopters|testers|subscribers|teams|clients|members)`;
const socialProof = (productName: string): RegExp => {
  const praised = `(?:it|us${productName.trim() ? `|${escapeRegex(productName.trim())}` : ""})`;
  return new RegExp(
    [
      String.raw`(?<!\byour\s)\b(?:${OWN_AUDIENCE}|people|users|customers|teams|developers|founders|everyone|everybody|folks)\s+(?:(?:really|absolutely|already|just|all|truly)\s+)?${PRAISING}\s+${praised}(?=\s*(?:[.!]|$))`,
      String.raw`(?<!\byour\s)\b${OWN_AUDIENCE}\s+(?:(?:all|already|often)\s+)?says?\s+(?:that\s+)?${praised}\s+(?:saves?|saved|cuts?|pays\s+for\s+itself|changed|is\s+(?:a\s+|an\s+|the\s+)?(?:great|amazing|awesome|fantastic|incredible|lifesaver|must-have|best))\b`,
    ].join("|"),
    "gi"
  );
};
const PRAISE_NOT_CLAIMED =
  /\b(?:if|whether|hope|hoping|wish|wants?|until|unless|once|when|will|would|might|may|could|should|makes?|making|helps?|helping|not|never|nobody|no\s+one|don't|doesn't|didn't|won't|few)\b/i;
const PRAISE_STATED = String.raw`\b(?:lov(?:e|es|ed|ing)|ador(?:e|es|ed)|rav(?:e|es|ed|ing)\s+about|swears?\s+by|recommend(?:s|ed)?)`;
const SOME_PRAISE = new RegExp(PRAISE_STATED, "i");
// Verified praise of this product: "Users love Cronwise", "it is loved by
// its users", a review that says "I love it". "Users love Datadog" and "users love Cronwise's competitor"
// praise something else.
const praiseOfProduct = (productName: string): RegExp =>
  new RegExp(
    String.raw`${PRAISE_STATED}\s+(?:it|us|this|our\s+\w+${productName.trim() ? `|(?:the\s+)?${escapeRegex(productName.trim())}` : ""})\b(?!'s)|\b(?:is|are)\s+(?:loved|adored|recommended)\s+by\b`,
    "i"
  );
// A fact sentence that does not affirm what it mentions: denied, hoped for,
// conditional, past or only claimed.
const NOT_AFFIRMED =
  /n't\b|\b(?:not|never|no|nobody|no\s+one|none|hop(?:e|es|ed|ing)|wish(?:es)?|goals?|aims?|wants?|would|could|might|if|used\s+to|formerly|no\s+longer|false|claims?)\b/i;
// Another product or company opens the sentence: "Datadog saves …",
// "Datadog's beta has …".
const OPENS_WITH_ANOTHER =
  /^["']?([A-Z][\w.-]*)(?:'s\b|\s+(?:saves?|saved|will|has|had|is|was|cuts?|gives?|helps?)\b)/;
// Pressure from a short supply: "only 5 spots left", "seats are filling up
// fast". A founder's own capacity ("I have 4 onboarding slots left this
// week", "two seats left in Friday's workshop") and what a plan allows
// ("seats are limited on the free plan") are plain statements.
const SCARCE = String.raw`(?:spots?|seats?|slots?|places|invites?|licen[cs]es|copies|openings)`;
const SCARCITY = new RegExp(
  [
    String.raw`\b(?:only|just)\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|a\s+few|a\s+handful\s+of)\s+(?:\w+\s+)?${SCARCE}\s+(?:left|remaining|remain)\b(?!\s+(?:to\b|(?:in|on)\s+my\b))`,
    String.raw`\b${SCARCE}\s+(?:(?:are|is)\s+)?(?:filling\s+(?:up\s+)?fast|going\s+fast|almost\s+gone|running\s+out)(?=\s*(?:[.!,]|$))`,
  ].join("|"),
  "gi"
);
// "Only 2 seats left if you add a third person" is how the product behaves:
// a count that is followed, before the sentence stops, by "if/when/once you"
// claims no shortage. Read from positions found once per sentence, so a long
// run of claims is not walked to its end for each of them.
const SCARCE_LEFT = /(?:left|remaining|remain)$/i;
const CONDITION_ON_READER = /\b(?:if|when|once)\s+you\b/gi;
const SENTENCE_STOP = /[.!?]/g;
const firstAtOrAfter = (sorted: number[], position: number): number | undefined => {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle] < position) low = middle + 1;
    else high = middle;
  }
  return sorted[low];
};
const scarcityClaimed = (sentence: string): ((match: RegExpExecArray) => boolean) => {
  let conditions: number[] | undefined;
  let stops: number[] | undefined;
  return (match) => {
    if (!SCARCE_LEFT.test(match[0])) return true;
    const end = match.index + match[0].length;
    conditions ??= [...sentence.matchAll(CONDITION_ON_READER)].map((found) => found.index);
    const condition = firstAtOrAfter(conditions, end);
    if (condition === undefined) return true;
    stops ??= [...sentence.matchAll(SENTENCE_STOP)].map((found) => found.index);
    const stop = firstAtOrAfter(stops, end);
    return stop !== undefined && stop < condition;
  };
};
// What the product shows or watches, or the writer's own count. "Only 1 slot
// left in the rotation if you add four people" is how the product behaves.
const SCARCITY_NOT_CLAIMED =
  /\b(?:when|whenever|if|whether|once|until|shows?|displays?|tells?|warns?|alerts?|counts?|tracks?|how\s+many|you\s+have|you've\s+got|your|i\s+have|i've\s+got|we\s+have|we've\s+got|there\s+(?:are|is))\b/i;
// "This will save you hours": a promised saving of time. "It will save 30
// days of run history", "it will auto save every few hours" and "it will not
// save you hours" promise none.
const TIME_SAVED = String.raw`(?:hours|days|weeks|months)`;
const promisedSaving = (subjects: string): RegExp =>
  new RegExp(
    String.raw`\b(?:${subjects}|you)(?:\s+will|'ll)\s+(?:(?:easily|really|probably|literally|definitely|actually)\s+)?save\s+(?:(?:you|your\s+team|teams|them|everyone|users|developers|founders)\s+)?(?:(?:at\s+least|up\s+to|about|over|around)\s+)?(?:(?:\d[\d,.]*\+?|a\s+few|several|many|countless|two|three|four|five|six|ten)\s+)?${TIME_SAVED}\b(?!\s+of\b)`,
    "gi"
  );
const SAVING_NOT_PROMISED =
  /\b(?:not|never|can't|cannot|don't|doesn't|won't|no|nobody|no\s+one|whether|hope|hoping|maybe|might|think|guess|doubt|promise[sd]?|says?|said|claims?|claimed)\b/i;
// The claim is quoted, not made: "This will save you hours" is a line I refuse to write.
const OPENS_A_QUOTE = /["']\s*$/;
// "Only 3 spots left, want one?": the question is the tag, the claim is before it.
const TAG_QUESTION = /^(.*),\s*(?:[\w']+\s+){0,5}[\w']+\?$/s;
const ASKED =
  /^(?:do|does|did|is|are|was|were|will|would|can|could|should|have|has|what|why|how|who|when|where|which)\b/i;
const REGULATED_PROMISE =
  /\b(?:guarantee(?:d|s)?|ensure(?:s|d)?|avoid(?:ing)? losses|prevent(?:s|ing)? losses|sidestep(?:s|ping)? (?:a )?(?:fall|drop|loss)|beat(?:s|ing)? the market|get rich|can(?:'t|not) lose|profits? (?:are|is) (?:certain|assured)|predict(?:s|ing)? (?:the )?market|protect(?:s|ing)?[^.\n]{0,35}(?:loss|drop|fall))\b/gi;
// An honest disclaimer names the promise in order to refuse it: "No
// guarantees.", "This is not a guarantee.", "It does not predict the market."
// Only these two promises can be refused, and only by a denial that stands
// right before the word: "Don't miss guaranteed returns" and "No setup and
// guaranteed results" are still promises.
const DISCLAIMABLE_PROMISE = /^(?:guarantee|predict)/i;
const PROMISE_REFUSED = new RegExp(
  String.raw`(?:^|[^\w'-])(?:no|not|never|without|cannot|can't|don't|doesn't|won't|isn't|aren't|(?:do|does|will|is|are|can)\s+not|nothing\s+(?:here\s+)?is|nobody\s+can|no\s+one\s+can)\s+(?:(?:a|an|any|ever|even|be|being)\s+)*$`,
  "i"
);
// The denial is itself denied: "You can't not predict the market."
const DENIAL_DENIED = /(?:n't|\bnot|\bnever|\bcannot)\s*$/i;
// A refusal holds only when the sentence stops there. After the refused word
// (and what is refused: "returns", "anything") the sentence ends, or says
// what the refusal is about ("about what markets will do"), or, after a
// comma, says what the product does instead ("it shows a scenario"). Anything
// else takes the refusal back or turns it into the claim: an exception
// ("— except MindMarket"), a contrast ("— we deliver them", "; it beats
// it"), a clause of its own ("you'll stay poor", "needed", "to lose") or
// another noun ("guaranteed losses").
const REFUSED_THING =
  /^(?:\s+(?:anything|(?:any\s+)?(?:returns?|results?|outcomes?|profits?|gains?)))?/i;
const REFUSAL_STANDS =
  /^(?:\s+(?:about|on|regarding|as\s+to)\s+[^,;:—–-]+)?(?:,\s+(?:it|this|the\s+(?:tool|app|product))\s+(?:only\s+)?(?:shows?|models?|simulates?|illustrates?|describes?|measures?|estimates?)\s+[^,;:—–-]+)?$/i;
// Words that reopen a refusal wherever they stand in what follows it.
const REFUSAL_REOPENED =
  /\b(?:not|no|never|cannot|except|but|unless|until|yet|however|though|although|still|anyway|otherwise|instead|them|those|one)\b|n't|\d/i;

/** Whether the promise word at `start`..`end` is refused, and nothing after it takes that back. */
function promiseRefused(text: string, start: number, end: number): boolean {
  const denial = PROMISE_REFUSED.exec(tail(text.slice(0, start)));
  if (!denial) return false;
  const before = tail(text.slice(0, start)).slice(0, denial.index);
  if (DENIAL_DENIED.test(before)) return false;
  const rest = text.slice(end);
  // The sentence has to stop at a full stop, an exclamation mark, a line
  // break or the end of the text; a question is not a refusal.
  const stop = rest.search(/[.!?\n]/);
  if (stop >= 0 && rest[stop] === "?") return false;
  const after = (stop < 0 ? rest : rest.slice(0, stop)).trimEnd();
  const said = after.slice(REFUSED_THING.exec(after)?.[0].length ?? 0);
  return REFUSAL_STANDS.test(said) && !REFUSAL_REOPENED.test(said);
}

/** The first promise of an outcome the text makes for a high-risk product. */
function regulatedPromise(text: string): string | undefined {
  for (const match of text.matchAll(REGULATED_PROMISE)) {
    const refused =
      DISCLAIMABLE_PROMISE.test(match[0]) &&
      promiseRefused(text, match.index, match.index + match[0].length);
    if (!refused) return match[0];
  }
  return undefined;
}
// "Cronwise is not investment advice.", "It does not predict the market.",
// "It does not guarantee returns.":
// what a regulated product has to say about itself. It denies a promise; it
// is not a limitation of the product that a fact would have to carry.
const REQUIRED_DISCLAIMER =
  /^\s+(?:(?:a|an|any|meant\s+as|intended\s+as)\s+)?(?:(?:(?:investment|financial|legal|tax|medical|trading)(?:,?\s+(?:or|and|nor)\s+)?)+\s*advice|predict\s+(?:the\s+)?markets?|guarantee\s+(?:anything|(?:any\s+)?(?:returns?|results?|outcomes?|profits?|gains?)))(?=\s*(?:[.!,;:—–)]|$))/i;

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

/** Content words. "doesn't" is kept as "doesn" (and its stray "t" dropped). */
function words(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9%]+/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word));
}

/**
 * The same words with a contraction read as its two words, so "doesn't
 * ingest" and "does not ingest" compare equal. Figures can be left out: a
 * metric's figure is compared on its own, whatever way it is written.
 */
function plainWords(value: string, withFigures = true): string[] {
  const all = words(
    value
      .toLowerCase()
      .replace(/\bcannot\b/g, "can not")
      .replace(/\b(\w+)n't\b/g, "$1 not")
  );
  return withFigures ? all : all.filter((word) => !FIGURE_WORD.test(word));
}

const FIGURE_WORD =
  /\d|^(?:percent|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|several|half|dozens|hundreds?|thousands?|millions?|billions?)$/;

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
  ]
    .filter(Boolean)
    .map((value) => readable(value).text);
}

function supportCorpus(facts: Fact[]): string[] {
  return facts
    .filter((fact) => fact.status === "observed" || fact.status === "user-confirmed")
    .flatMap((fact) => [fact.claim, fact.evidence ?? ""])
    .map((value) => readable(value).text);
}

function overlaps(wanted: Set<string>, available: Set<string>): boolean {
  if (wanted.size < 2) return false;
  const overlap = [...wanted].filter((word) => available.has(word)).length;
  return overlap >= Math.min(3, wanted.size) && overlap / wanted.size >= 0.55;
}

/** Most of the excerpt's words are in one source, read either way a contraction can be. */
function isSupported(excerpt: string, corpus: string[]): boolean {
  return supportedBy(excerpt, corpus.map(wordsOf));
}

/** A source's words, read both ways, so a source is split once. */
interface SourceWords {
  words: Set<string>;
  plain: Set<string>;
}
const wordsOf = (source: string): SourceWords => ({
  words: new Set(words(source)),
  plain: new Set(plainWords(source)),
});
function supportedBy(excerpt: string, corpus: SourceWords[]): boolean {
  const wanted = new Set(words(excerpt));
  const plain = new Set(plainWords(excerpt));
  return corpus.some(
    (source) => overlaps(wanted, source.words) || overlaps(plain, source.plain)
  );
}

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((piece) => piece.trim())
    .filter(Boolean);
}

const clipExcerpt = (value: string): string =>
  value.length > 180 ? `${value.slice(0, 177)}…` : value;

/* ---------- reading the text the way a person would ---------- */

// Letters of other alphabets that are drawn like a Latin one. A word that is
// otherwise Latin (or made only of these) is read with the Latin letters.
const LOOKALIKES: Record<string, string> = {
  а: "a",
  в: "b",
  е: "e",
  к: "k",
  м: "m",
  н: "h",
  о: "o",
  р: "p",
  с: "c",
  т: "t",
  у: "y",
  х: "x",
  і: "i",
  ј: "j",
  ѕ: "s",
  ԁ: "d",
  һ: "h",
  ӏ: "l",
  ԛ: "q",
  ԝ: "w",
  А: "A",
  В: "B",
  Е: "E",
  К: "K",
  М: "M",
  Н: "H",
  О: "O",
  Р: "P",
  С: "C",
  Т: "T",
  У: "Y",
  Х: "X",
  І: "I",
  Ј: "J",
  Ѕ: "S",
  α: "a",
  ε: "e",
  ι: "i",
  κ: "k",
  ν: "v",
  ο: "o",
  ρ: "p",
  τ: "t",
  υ: "u",
  χ: "x",
  Α: "A",
  Β: "B",
  Ε: "E",
  Ζ: "Z",
  Η: "H",
  Ι: "I",
  Κ: "K",
  Μ: "M",
  Ν: "N",
  Ο: "O",
  Ρ: "P",
  Τ: "T",
  Υ: "Y",
  Χ: "X",
};
const UNSEEN = /[\p{Cf}\p{Mn}]/u;
// Drawn as a gap, the Hangul fillers included.
const WIDE_SPACE = /[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000\u115f\u1160\u3164\uffa0]/;
const WORD_RUN = /[\p{L}\p{N}]+/gu;

interface Readable {
  /** What every pattern reads. */
  text: string;
  /** For each character of `text`, where it starts and ends in the original. */
  from: number[];
  to: number[];
}

/**
 * The text as a reader sees it: curly quotes straightened, fullwidth and styled
 * letters and digits as plain ones, invisible characters (zero-width, soft
 * hyphen, combining marks) removed, look-alike letters read as Latin. The
 * original is untouched; `from`/`to` lead back to it for the excerpt.
 */
function readable(original: string): Readable {
  let text = "";
  const from: number[] = [];
  const to: number[] = [];
  let at = 0;
  for (const char of original) {
    const end = at + char.length;
    const code = char.codePointAt(0) ?? 0;
    let seen = char;
    if (UNSEEN.test(char)) seen = "";
    else if (code >= 0xff01 && code <= 0xff5e) seen = String.fromCharCode(code - 0xfee0);
    else if (WIDE_SPACE.test(char)) seen = " ";
    else if (char === "‘" || char === "’") seen = "'";
    else if (char === "“" || char === "”") seen = '"';
    else if (code > 0x7f) {
      const plain = char.normalize("NFKC");
      if (/^[A-Za-z0-9]+$/.test(plain)) seen = plain;
    }
    for (let index = 0; index < seen.length; index++) {
      from.push(at);
      to.push(end);
    }
    text += seen;
    at = end;
  }
  // Every replacement is one UTF-16 unit for one, so the offsets still hold.
  text = text.replace(WORD_RUN, (word) => {
    const letters = [...word];
    if (!letters.some((letter) => letter in LOOKALIKES)) return word;
    if (!letters.every((letter) => letter in LOOKALIKES || /[A-Za-z0-9]/.test(letter)))
      return word;
    return letters.map((letter) => LOOKALIKES[letter] ?? letter).join("");
  });
  return { text, from, to };
}

/** The founder's own characters behind an excerpt cut from the readable text. */
function ownWords(excerpt: string, read: Readable, original: string): string {
  if (read.text === original) return excerpt;
  const clipped = excerpt.length === 178 && excerpt.endsWith("…");
  const core = clipped ? excerpt.slice(0, -1) : excerpt;
  const start = core ? read.text.indexOf(core) : -1;
  if (start === -1) return excerpt;
  const end = start + core.length;
  const own = original.slice(
    start === 0 ? 0 : read.to[start - 1],
    end < read.text.length && !clipped ? read.from[end] : read.to[end - 1]
  );
  return clipped ? `${own}…` : own.trim();
}

/** The words right before a match that belong to its own clause (bounded). */
const sameClause = (before: string): string =>
  (before.slice(-CLAUSE_WINDOW).split(CLAUSE_BREAK).pop() ?? "").slice(-200);
// Only the last 200 characters of the clause are read, so a break further
// back than this cannot change them; a long text is not split once per claim.
const CLAUSE_WINDOW = 600;
/**
 * The last stretch of the words before a match. Every pattern tested on it is
 * anchored at the end ("over ", "teams of 2 to ") and far shorter than this,
 * so the answer is the same as on the whole text without walking it each time.
 */
const tail = (before: string): string => before.slice(-TAIL_WINDOW);
const TAIL_WINDOW = 240;

/** Word endings off, so "guarantees", "guaranteed" and "guarantee" compare equal. */
const stem = (word: string): string =>
  word
    .replace(/(?:ies)$/, "y")
    .replace(/s$/, "")
    .replace(/(?:ed|ing)$/, "")
    .replace(/e+$/, "");

/* ---------- metrics ---------- */

interface MetricClaim {
  start: number;
  end: number;
  /** The figure written one way: "10k", "10,000", "ten thousand" -> "10000"; "40 percent" -> "40%". */
  figure: string;
  /** For "thousands of": the smallest stated figure that makes it true. */
  atLeast?: number;
  /** A plain number's value, when it has one. */
  value?: number;
  noun: string;
  /** In a draft: digits beside a metric noun, which the gate has always checked. */
  legacy?: boolean;
  /** In a draft: the sentence gives the figure to this product. */
  traction?: boolean;
  /** The words before it deny the figure ("does not have", "fewer than"). */
  denied?: boolean;
  /** In a fact: a hope, a capacity or an allowance, not how many use it. */
  notTraction?: boolean;
  /** "Over" or "more than" stands before it. */
  above?: boolean;
  /** In a fact: it plainly says how many use this product. */
  plain?: boolean;
  /** In a fact: the other product or company it is about. */
  foreign?: string;
  /** In a draft: the sentence the claim stands in, lower-cased. */
  context?: string;
}

const MAGNITUDE: Record<string, number> = {
  k: 1e3,
  thousand: 1e3,
  m: 1e6,
  million: 1e6,
  b: 1e9,
  billion: 1e9,
  hundred: 100,
};
const SMALL_NUMBER: Record<string, number> = {
  a: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};
const VAGUE_FLOOR: Record<string, number> = {
  dozens: 24,
  hundreds: 200,
  thousands: 2e3,
  millions: 2e6,
  billions: 2e9,
};
const AUDIENCE_LIKE =
  /^(?:audience|user|customer|team|signup|developer|people|engineer|founder|company|business|startup|organization|member|subscriber|client|creator|maker|marketer|designer|builder|agency|freelancer)$/;

type Figure = Pick<MetricClaim, "figure" | "atLeast" | "value">;

function digitFigure(raw: string): Figure {
  const lower = raw.toLowerCase();
  const percent = /%|percent/.test(lower);
  const parsed = lower
    .replace(/[$\s,+%]|percent/g, "")
    .match(/^(\d+(?:\.\d+)?)\.?(k|m|b|thousand|million|billion)?$/);
  // Not a number anyone can read ("1.2.3"): still a figure, compared as written.
  if (!parsed) return { figure: lower.replace(/\s/g, "") };
  const value =
    Math.round(Number(parsed[1]) * (parsed[2] ? MAGNITUDE[parsed[2]] : 1) * 1000) / 1000;
  return { figure: `${value}${percent ? "%" : ""}`, value: percent ? undefined : value };
}

function wordFigure(raw: string): Figure {
  const parts = raw.toLowerCase().split(/[\s-]+/);
  if (parts[0] === "several") return vagueFigure(`${parts[parts.length - 1]}s of`);
  let value = parts[0] === "half" ? 0.5 : (SMALL_NUMBER[parts[0]] ?? 1);
  for (const part of parts) value *= MAGNITUDE[part] ?? 1;
  return { figure: `${value}`, value };
}

function vagueFigure(raw: string): Figure {
  const parts = raw.toLowerCase().split(/\s+/);
  const unit = parts[parts.length - 2];
  const scale = parts.length > 2 ? (parts[0] === "tens" ? 10 : 100) : 1;
  const atLeast = (VAGUE_FLOOR[unit] ?? 2) * scale;
  return { figure: `at least ${atLeast}`, atLeast };
}

function figureOf(groups: Record<string, string | undefined>): Figure | undefined {
  if (groups.digit !== undefined) return digitFigure(groups.digit);
  if (groups.word !== undefined) return wordFigure(groups.word);
  return groups.vague === undefined ? undefined : vagueFigure(groups.vague);
}

const metricNoun = (raw: string): string =>
  /saved$/i.test(raw)
    ? "hours saved"
    : raw
        .toLowerCase()
        .replace(/ies$/, "y")
        .replace(/sses$/, "ss")
        .replace(/s$/, "")
        .replace(/^organis/, "organiz");

/** "10 000", "10'000" and "10٬000" are one figure. */
const joinFigures = (value: string): string =>
  value.replace(/(?<![\d,.])\d{1,3}(?:[ '\u066c]\d{3})+(?!\d)/g, (figure) =>
    figure.replace(/\D/g, "")
  );

/** How a draft sentence is read: the frames that give a figure to the product. */
interface ClaimReading {
  before: RegExp;
  after: RegExp;
}

/** How a fact is read: whose figure it is. */
interface FactReading {
  productName: string;
  /** The fact is a question, or the next sentence takes it back ("Not yet."). */
  doubted: boolean;
  plainly: ReturnType<typeof plainlyStated>;
}

const CLAUSE_OPENING = /[,;:—–]|\s-\s|\b(?:but|and|so|because|while)\b/i;
/**
 * The clause the words before a figure belong to. Only the last stretch is
 * read, so a long text is not walked once per figure; a clause longer than
 * that is marked as cut, and nothing reads its opening.
 */
const clauseBefore = (before: string): string => {
  const window = before.slice(-600);
  const clause = window.split(CLAUSE_OPENING).pop() ?? "";
  return clause.length === window.length && before.length > window.length
    ? `\u2026${clause}`
    : clause;
};

/** The words in order, padded, so one text can be looked for inside another. */
const spokenWords = (value: string): string =>
  ` ${value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}$%]+/gu, " ")
    .trim()} `;
const lettersOnly = (value: string): string =>
  value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** The other product or company a fact is about ("Datadog has …"), if any. */
function someoneElse(before: string, productName: string): string | undefined {
  const other = before.match(SOMEONE_ELSE)?.[0];
  if (other) return other.toLowerCase();
  const own = lettersOnly(productName);
  for (const [, subject] of before.matchAll(OTHER_SUBJECT)) {
    const name = lettersOnly(subject);
    const ours = own && (own.includes(name) || name.includes(own));
    if (!ours && !COMMON_SUBJECT.test(name)) return subject.toLowerCase();
  }
  return undefined;
}

/**
 * Every figure the text ties to a traction noun.
 *
 * In a draft (`reading` is a ClaimReading) this leaves out what is not a
 * traction claim: zero ("0 users so far"), the size of a group ("teams of 2
 * to 5 users"), a small figure beside a noun that also describes people ("3
 * engineers"), and a figure in words or beside such a noun unless the
 * sentence is plainly about this product.
 *
 * A fact (`reading` is a FactReading) is read without those exceptions, and
 * each figure is marked when the fact denies it, states a hope, a capacity or
 * an allowance, or is about someone else.
 */
function metricClaims(text: string, reading: ClaimReading | FactReading): MetricClaim[] {
  const draft = "before" in reading ? reading : undefined;
  const fact = "before" in reading ? undefined : reading;
  const claims: MetricClaim[] = [];
  // The sentence in lower case, made once however many figures it holds.
  let context: string | undefined;
  // Where a fact states the figure after its noun ("Users: 10,000").
  const labelled = new Set<number>();
  const factMarks = (start: number, end: number) => {
    const before = text.slice(0, start);
    const clause = clauseBefore(before);
    // The words that frame a figure stand right before it: "does not yet
    // have", "our goal is". Further back they are about something else.
    const near = clause.trim().split(/\s+/).slice(-4).join(" ");
    return {
      denied: DENIED_FIGURE.test(near),
      above: ABOVE.test(tail(before)),
      notTraction:
        NOT_TRACTION.test(near) ||
        ALLOWANCE_FRAME.test(tail(before)) ||
        /^\s+(?:per|each)\b/i.test(text.slice(end)),
      foreign: someoneElse(clause, fact?.productName ?? ""),
    };
  };
  for (const match of text.matchAll(METRIC_CLAIM)) {
    const groups = match.groups ?? {};
    const figure = figureOf(groups);
    if (!figure) continue;
    const noun = metricNoun(groups.noun ?? "");
    const end = match.index + match[0].length;
    const before = text.slice(0, match.index);
    if (AT_LEAST.test(tail(before)) && figure.value !== undefined)
      figure.atLeast = figure.value;
    if (!draft) {
      claims.push({
        start: match.index,
        end,
        ...figure,
        noun,
        ...factMarks(match.index, end),
      });
      continue;
    }
    // "0 users so far". "1'000" and "l0,000" end in zeros and are not zero.
    if (groups.digit?.trim() === "0" && /(?:^|[\s(])$/.test(before.slice(-1))) continue;
    if (SIZE_OF_GROUP.test(tail(before))) continue;
    const audienceOnly = !METRIC_NOUN_ONLY.test(groups.noun ?? "");
    if (audienceOnly && groups.digit !== undefined && !((figure.value ?? 0) >= 1000))
      continue;
    // What the gate has always read as a claim: digits beside a metric noun.
    const legacy =
      groups.digit !== undefined && !audienceOnly && groups.described === undefined;
    const after = text.slice(end);
    // "Dozens of users' worth of feedback", "hundreds of people to thank",
    // "join thousands of developers who are tired of YAML".
    if (!legacy && NOT_A_COUNT_OF_USERS.test(after)) continue;
    const alone = NOTHING_ELSE.test(before) && NOTHING_ELSE.test(after);
    const traction =
      alone || draft.before.test(clauseBefore(before)) || draft.after.test(after);
    if (!legacy && !traction) continue;
    claims.push({
      start: match.index,
      end,
      ...figure,
      noun,
      legacy,
      traction,
      denied: DENIED_FIGURE.test(clauseBefore(before)),
      above: ABOVE.test(tail(before)),
      context: (context ??= text.toLowerCase()),
    });
  }
  for (const match of text.matchAll(TRUSTED_BY)) {
    const figure = figureOf(match.groups ?? {});
    const end = match.index + match[0].length;
    if (!figure || claims.some((claim) => claim.start < end && match.index < claim.end))
      continue;
    const raw = match.groups?.digit ?? match.groups?.word ?? "";
    const before = text.slice(0, end - raw.length);
    if (!draft) {
      claims.push({
        start: match.index,
        end,
        ...figure,
        noun: "audience",
        ...factMarks(match.index, end),
      });
      continue;
    }
    if (!(figure.value !== undefined && figure.value >= 100)) continue;
    if (!draft.before.test(clauseBefore(before))) continue;
    claims.push({
      start: match.index,
      end,
      ...figure,
      noun: "audience",
      legacy: false,
      traction: true,
      denied: DENIED_FIGURE.test(clauseBefore(text.slice(0, match.index))),
      above: ABOVE.test(tail(before)),
      context: (context ??= text.toLowerCase()),
    });
  }
  if (!draft) {
    for (const match of text.matchAll(NOUN_THEN_FIGURE)) {
      const figure = figureOf(match.groups ?? {});
      const end = match.index + match[0].length;
      // "3 users have 20 jobs": both ends already belong to another pair.
      if (!figure || claims.some((claim) => claim.start < end && match.index < claim.end))
        continue;
      // "Users goal: 10,000", "users are not 10,000".
      const inner = match[0].slice(0, match[0].length - (match.groups?.digit ?? "").length);
      const marks = factMarks(match.index, end);
      labelled.add(match.index);
      claims.push({
        start: match.index,
        end,
        ...figure,
        noun: metricNoun(match.groups?.noun ?? ""),
        ...marks,
        notTraction: marks.notTraction || NOT_TRACTION.test(inner),
        denied: marks.denied || DENIED_FIGURE.test(inner),
        above: ABOVE.test(inner),
      });
    }
  }
  claims.sort((a, b) => a.start - b.start);
  if (fact) {
    const { plainly } = fact;
    let previous: MetricClaim | undefined;
    for (const claim of claims) {
      const before = text.slice(0, claim.start);
      const after = text.slice(claim.end);
      const opening = labelled.has(claim.start)
        ? plainly.label.test(before)
        : plainly.withVerb.test(before) ||
          (plainly.opens.test(before) && plainly.used.test(after));
      claim.plain =
        !fact.doubted &&
        !claim.denied &&
        !claim.notTraction &&
        !claim.foreign &&
        !NOT_OURS_AFTER.test(after) &&
        (opening ||
          (previous?.plain === true &&
            JOINS_FIGURES.test(text.slice(previous.end, claim.start))));
      previous = claim;
    }
  }
  return claims;
}

/** A verified source and the figures it ties to a noun. */
interface StatedMetrics {
  text: string;
  stated: MetricClaim[];
}

/**
 * A fact states this claim: the same figure, tied to the same kind of noun,
 * affirmed, and about this product. A fact that denies the figure states
 * nothing, and one about another product carries only a sentence that names
 * that product; a hope, a capacity or an allowance
 * ("our goal is", "can support", "for 3 users") is not traction.
 */
function statesMetric(source: StatedMetrics, claim: MetricClaim, plainly = false): boolean {
  return source.stated.some((stated) => {
    const sameNoun =
      stated.noun === claim.noun ||
      ((claim.noun === "audience" || claim.noun === "people") &&
        AUDIENCE_LIKE.test(stated.noun)) ||
      (stated.noun === "audience" && AUDIENCE_LIKE.test(claim.noun));
    if (!sameNoun) return false;
    // "Datadog has 10,000 users" carries only a sentence about Datadog.
    if (stated.foreign && !claim.context?.includes(stated.foreign)) return false;
    if (stated.denied && !claim.denied) return false;
    if (claim.traction && stated.notTraction) return false;
    if (plainly) {
      if (!stated.plain) return false;
      // "More than 40" needs a fact that says more than 40.
      if (claim.above && !(stated.above && stated.figure === claim.figure))
        return (
          stated.value !== undefined &&
          claim.value !== undefined &&
          stated.value > claim.value
        );
    }
    if (stated.figure === claim.figure) return true;
    return (
      claim.atLeast !== undefined &&
      stated.value !== undefined &&
      stated.value >= claim.atLeast
    );
  });
}

/**
 * Every metric in the sentence needs a verified fact that states that figure
 * for that noun, however the figure is written ("10k", "10,000", "ten
 * thousand"). A sentence with digits beside a metric noun, which the gate has
 * always checked, must also share its words with those facts as before. When
 * it does not, it is carried by a fact that holds it word for word, or by
 * facts that plainly say how many use this product and share its words
 * counted without the figures and the frame; the noun each figure is tied to
 * is settled with it, so two facts can carry one sentence.
 */
function metricsSupported(
  sentence: string,
  claims: MetricClaim[],
  corpus: StatedMetrics[]
): boolean {
  const stating = (plainly: boolean) =>
    corpus
      .filter((source) => claims.some((claim) => statesMetric(source, claim, plainly)))
      .map((source) => source.text);
  const everyClaim = (plainly: boolean) =>
    claims.every(
      (claim) =>
        (plainly && !claim.legacy) ||
        corpus.some((source) => statesMetric(source, claim, plainly))
    );
  if (!everyClaim(false)) return false;
  if (!claims.some((claim) => claim.legacy)) return true;
  const judged = claims.length < 2 ? clipExcerpt(sentence) : sentence;
  if (isSupported(judged, stating(false))) return true;
  // A fact that holds the sentence word for word says the same thing.
  const said = spokenWords(judged);
  if (stating(false).some((source) => spokenWords(source).includes(said))) return true;
  // Otherwise the sentence adds a frame of its own ("Trusted by", "… use
  // it"), so only a fact that plainly says how many use this product can
  // carry it.
  if (!everyClaim(true)) return false;
  const plain = stating(true);
  // "Trusted by", "use it": the frame is what the affirming fact settles.
  const framed = claims.every((claim) => claim.traction);
  const wanted = new Set(
    plainWords(judged, false)
      .filter((word) => !ROUGHLY.test(word))
      .map(stem)
      .filter((word) => !(framed && TRACTION_WORD.test(word)))
  );
  const settled = claims.flatMap((claim) =>
    plainWords(sentence.slice(claim.start, claim.end), false)
  );
  return plain.some((source) => {
    const available = new Set([...plainWords(source, false), ...settled].map(stem));
    return wanted.size < 2
      ? [...wanted].every((word) => available.has(word))
      : overlaps(wanted, available);
  });
}

/** The first sentence with a traction figure no verified fact states. */
function unsupportedMetricSentence(
  text: string,
  corpus: string[],
  productName: string
): string | undefined {
  const given = givenToProduct(productName);
  const plainly = plainlyStated(productName);
  const stated = corpus.map((source) => ({
    text: source,
    stated: sentences(joinFigures(source)).flatMap((piece, at, pieces) =>
      metricClaims(piece, {
        productName,
        doubted: isDoubted(piece, pieces[at + 1]),
        plainly,
      })
    ),
  }));
  let found = false;
  // A text can repeat a sentence many times; each is settled once.
  const settled = new Map<string, boolean>();
  for (const piece of sentences(text)) {
    const sentence = joinFigures(piece);
    const claims = metricClaims(sentence, given);
    if (!claims.length) continue;
    found = true;
    if (!settled.has(sentence))
      settled.set(sentence, metricsSupported(sentence, claims, stated));
    if (!settled.get(sentence)) return piece;
  }
  if (found) return undefined;
  // A figure and its noun on two lines: the pair is the claim.
  const whole = joinFigures(text);
  const [claim] = metricClaims(whole, given);
  if (!claim) return undefined;
  const excerpt = whole.slice(claim.start, claim.end);
  return metricsSupported(excerpt, [{ ...claim, start: 0, end: excerpt.length }], stated)
    ? undefined
    : excerpt;
}

/* ---------- the same figures ---------- */

const ANY_FIGURE = new RegExp(DIGIT_FIGURE, "gi");

/** The figures a text states, each written one way. A year is a date, not a figure. */
function figuresIn(text: string): Figure[] {
  return [...joinFigures(text).matchAll(ANY_FIGURE)]
    .filter((match) => !/^(?:19|20)\d\d$/.test(match[0].trim()))
    .map((match) => digitFigure(match[0]));
}

/**
 * The facts that state every figure the excerpt states. A fact about 99.9%
 * says nothing about 99.99%, and "14 replies" is not "41 replies". Small plain
 * counts ("2 weeks") are left alone: facts spell them out too often.
 */
const neededFigures = (excerpt: string): string[] =>
  figuresIn(excerpt)
    .filter(({ value }) => value === undefined || value >= 10)
    .map(({ figure }) => figure);

function withItsFigures(excerpt: string, corpus: string[]): string[] {
  const needed = neededFigures(excerpt);
  if (!needed.length) return corpus;
  return corpus.filter((source) => {
    const stated = new Set(figuresIn(source).map(({ figure }) => figure));
    return needed.every((figure) => stated.has(figure));
  });
}

/** A fact sentence that affirms something about this product. */
interface OwnStatement extends SourceWords {
  text: string;
  figures: Set<string>;
}

function statementsAboutProduct(corpus: string[], productName: string): OwnStatement[] {
  const own = lettersOnly(productName);
  return corpus.flatMap((source) =>
    sentences(source)
      .filter((piece, at, pieces) => {
        if (isDoubted(piece, pieces[at + 1]) || NOT_AFFIRMED.test(piece)) return false;
        const opener = lettersOnly(piece.match(OPENS_WITH_ANOTHER)?.[1] ?? "");
        return !opener || opener === own || COMMON_OPENER.test(opener);
      })
      .map((piece) => ({
        text: piece,
        ...wordsOf(piece),
        figures: new Set(figuresIn(piece).map(({ figure }) => figure)),
      }))
  );
}

/* ---------- limitations ---------- */

// A fact can back a denial only if it states a limit itself.
const STATES_LIMIT =
  /n't\b|\b(?:not|no|never|none|nothing|without|only|cannot|unable|lacks?|lacking|unsupported|unavailable|missing|limited|excludes?|except|yet|planned|roadmap|soon|past|beyond|after|up\s+to|free\s+for)\b/i;
// "It is not magic", "it isn't for everyone": a figure of speech, not a limit of the product.
const FIGURE_OF_SPEECH =
  /^\s+(?:magic|a\s+(?:magic|silver)\s+(?:bullet|wand|pill)|perfect|for\s+every(?:one|body)|rocket\s+science)\b/i;
const CLAUSE_END = /[,;:—–]|\s-\s/;

/** Names and acronyms: "Windows", "SMS". */
function namesIn(value: string): string[] {
  const all = value.match(/\b[\p{L}\d+#]+\b/gu) ?? [];
  const named = all.filter((word) => /^\p{Lu}/u.test(word) && word.length > 1);
  // A title-case line names nothing in particular.
  return named.length * 2 > all.length && all.length > 2 ? [] : named;
}

/**
 * The fact and the limitation run word for word except for one word between
 * two shared ones ("support Windows servers" / "support Linux servers"): a
 * different limitation, however many words they share.
 */
function swapsAWord(limitation: string, source: string): boolean {
  const mine = plainWords(limitation).map(stem);
  const theirs = plainWords(source).map(stem);
  for (let i = 1; i < mine.length - 1; i++)
    for (let j = 1; j < theirs.length - 1; j++)
      if (
        mine[i] !== theirs[j] &&
        mine[i - 1] === theirs[j - 1] &&
        mine[i + 1] === theirs[j + 1] &&
        !theirs.includes(mine[i]) &&
        !mine.includes(theirs[j])
      )
        return true;
  return false;
}

/**
 * One fact must carry the limitation: it shares the words as before, half of
 * what the product is said not to do is in it, it names every product,
 * platform or acronym the limitation names, and it does not differ by one
 * swapped word.
 */
function limitationBacked(
  judged: string,
  limit: string,
  denies: boolean,
  corpus: string[]
): boolean {
  // What the product is said not to do must be the fact's subject too: an
  // approved sentence about something else lends nothing.
  const about = [...new Set(plainWords(limit).map(stem))];
  return withItsFigures(judged, corpus).some((source) => {
    if (!isSupported(judged, [source])) return false;
    // "Does not support Windows" is not what "supports Windows" says. "Only
    // supports cron schedules" adds no denial to "supports cron schedules".
    if (denies && !STATES_LIMIT.test(source)) return false;
    const available = new Set(plainWords(source).map(stem));
    if (about.filter((word) => available.has(word)).length * 2 < about.length) return false;
    const lower = source.toLowerCase();
    return (
      namesIn(limit).every((name) => lower.includes(name.toLowerCase())) &&
      !swapsAWord(limit, source)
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
  const found = limitationClaims(sentence, limitation);
  if (!found.length) return true;
  // What the product is said not to do: from the verb to the end of its clause.
  const limitOf = (at: number) =>
    sentence.slice(found[at].end, found[at + 1]?.start).split(CLAUSE_END)[0];
  // "Only supports" narrows; "does not", "can't" and "isn't" deny.
  const denies = (at: number) =>
    !/\bonly\b/i.test(sentence.slice(found[at].start, found[at].end));
  if (found.length < 2)
    return limitationBacked(clipExcerpt(sentence), limitOf(0), denies(0), corpus);
  return found.every(({ start }, at) => {
    const stretch = sentence.slice(at === 0 ? 0 : start, found[at + 1]?.start);
    return limitationBacked(
      new Set(words(stretch)).size < 2 ? sentence : stretch,
      limitOf(at),
      denies(at),
      corpus
    );
  });
}

function limitationClaims(
  sentence: string,
  limitation: RegExp
): { start: number; end: number }[] {
  return [...sentence.matchAll(limitation)]
    .map((match) => ({ start: match.index, end: match.index + match[0].length }))
    .filter(({ end }) => {
      const after = sentence.slice(end);
      return !FIGURE_OF_SPEECH.test(after) && !REQUIRED_DISCLAIMER.test(after);
    });
}

/** The first sentence that states a limitation no verified fact carries. */
function unsupportedLimitationSentence(
  text: string,
  limitation: RegExp,
  corpus: string[]
): string | undefined {
  const every = new RegExp(limitation.source, "gi");
  const matching = sentences(text).filter((sentence) => limitation.test(sentence));
  if (matching.length)
    return matching.find((sentence) => !limitationsSupported(sentence, every, corpus));
  // A subject and its verb on two lines: the match is the claim.
  const match = text.match(limitation);
  if (!match || FIGURE_OF_SPEECH.test(text.slice((match.index ?? 0) + match[0].length)))
    return undefined;
  return limitationBacked(match[0], "", !/\bonly\b/i.test(match[0]), corpus)
    ? undefined
    : match[0];
}

/* ---------- results ---------- */

/** Where a sentence reports a result as fact, not as a condition, a plan or a trigger. */
function reportedSpans(sentence: string, present: RegExp): [number, number][] {
  const spans: [number, number][] = [];
  const planned = (before: string) =>
    (CONDITIONAL_OPENING.test(sentence) && !CLAUSE_BREAK.test(before)) ||
    FUTURE_MARKER.test(sameClause(before));
  for (const match of sentence.matchAll(REPORTED_RESULT))
    if (!planned(sentence.slice(0, match.index)))
      spans.push([match.index, match.index + match[0].length]);
  for (const match of sentence.matchAll(METRIC_MOVEMENT)) {
    const before = sentence.slice(0, match.index);
    if (!planned(before) && !WATCHED_FOR.test(sameClause(before)))
      spans.push([match.index, match.index + match[0].length]);
  }
  for (const match of sentence.matchAll(present)) {
    const clause = sameClause(sentence.slice(0, match.index));
    if (
      !planned(sentence.slice(0, match.index)) &&
      !WATCHED_FOR.test(clause) &&
      !NOT_YET_TRUE.test(clause)
    )
      spans.push([match.index, match.index + match[0].length]);
  }
  return spans;
}

/** The clause around a span: up to the nearest break or joining word on each side. */
function clauseAround(sentence: string, [start, end]: [number, number]): string {
  const before = sentence.slice(0, start);
  const after = sentence.slice(end);
  let left = 0;
  for (const edge of before.matchAll(RESULT_CLAUSE_EDGES))
    left = edge.index + edge[0].length;
  const right = after.search(RESULT_CLAUSE_EDGE);
  return sentence.slice(left, right === -1 ? sentence.length : end + right).trim();
}

/**
 * A reported result is verified when a fact shares the sentence's words, as
 * before, and also states the clause that makes the report: a verified first
 * half does not carry "and signups doubled".
 */
function resultStated(sentence: string, span: [number, number], facts: string[]) {
  const clause = clauseAround(sentence, span);
  const corpus = withItsFigures(clause, facts);
  if (!isSupported(sentence, corpus)) return false;
  if (clause.length >= sentence.trim().length) return true;
  const said = new Set(plainWords(clause));
  if (said.size >= 2) return isSupported(clause, corpus);
  return corpus.some((source) => {
    const available = new Set(plainWords(source));
    return isSupported(sentence, [source]) && [...said].every((w) => available.has(w));
  });
}

/** The first sentence that reports a result no verified fact states. */
function inventedResultSentence(
  text: string,
  corpus: string[],
  productName: string
): string | undefined {
  const present = presentMovement(subjectsOf(productName));
  return sentences(text).find((sentence) =>
    reportedSpans(sentence, present).some((span) => !resultStated(sentence, span, corpus))
  );
}

/**
 * What `CLAUSE_BREAK.test(sentence.slice(0, index))` answers, from the first
 * break in the sentence, so the words before each claim are not searched again.
 */
function breaksBefore(sentence: string, firstBreak: number, index: number): boolean {
  // "although" is the longest break: one that starts this early ends before `index`.
  if (firstBreak !== -1 && firstBreak + 8 <= index) return true;
  if (firstBreak !== -1 && firstBreak < index)
    return CLAUSE_BREAK.test(sentence.slice(0, index));
  // No break of the sentence lies before `index`; the slice can still end in
  // a joining word that the sentence continues ("…but" + "ter").
  return BREAK_WORD_AT_CUT.test(tail(sentence.slice(0, index)));
}
const BREAK_WORD_AT_CUT = /(?:^|\W)(?:but|though|although|however)$/i;

/* ---------- praise, scarcity, promised savings ---------- */

/**
 * The first sentence one of these patterns claims in earnest (not asked, not
 * negated, not hoped for or conditional) and no verified fact states.
 */
function unsupportedClaim(
  text: string,
  pattern: RegExp,
  excused: RegExp,
  stated: (sentence: string, claim: string) => boolean,
  /** A narrower reading of one match, prepared once per sentence. */
  claimedIn?: (sentence: string) => (match: RegExpExecArray) => boolean
): string | undefined {
  // A text can repeat a claim many times; each wording is settled once per
  // sentence it stands in.
  const settledBySentence = new Map<string, Map<string, boolean>>();
  return sentences(text).find((whole) => {
    // A question claims nothing, but a claim with a question tagged on does.
    let sentence = whole;
    if (whole.endsWith("?")) {
      const claimed = whole.match(TAG_QUESTION)?.[1];
      if (claimed === undefined || ASKED.test(claimed.trim())) return false;
      sentence = claimed;
    }
    const conditional = CONDITIONAL_OPENING.test(sentence);
    // Where the sentence first breaks into another clause, found once.
    const firstBreak = conditional ? sentence.search(CLAUSE_BREAK) : -1;
    const claimed = claimedIn?.(sentence);
    let settled = settledBySentence.get(sentence);
    for (const match of sentence.matchAll(pattern)) {
      if (claimed && !claimed(match)) continue;
      const before = sentence.slice(0, match.index);
      if (conditional && !breaksBefore(sentence, firstBreak, match.index)) continue;
      if (excused.test(sameClause(before)) || OPENS_A_QUOTE.test(tail(before))) continue;
      const wording = match[0].toLowerCase();
      if (!settled) settledBySentence.set(sentence, (settled = new Map()));
      if (!settled.has(wording)) settled.set(wording, stated(sentence, match[0]));
      if (!settled.get(wording)) return true;
    }
    return false;
  });
}

/* ---------- absolute promises ---------- */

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

const JOINING_WORD = /\b(?:and|but|or|plus)\b/gi;

/** The absolute assurances a sentence really makes: not negated, not denied. */
function assuredIn(sentence: string): RegExpExecArray[] {
  return [...sentence.matchAll(ABSOLUTE_GUARANTEE)].filter((match) => {
    const before = sentence.slice(0, match.index);
    const after = sentence.slice(match.index + match[0].length);
    return !NEGATED_GUARANTEE.test(before.slice(-80)) && !DENIED_AFTER.test(after);
  });
}

/** Which kind of absolute a match is: a fact about uptime does not make it "risk-free". */
function assuranceKinds(match: string): string[] {
  const lower = match.toLowerCase();
  return [
    /guarant/.test(lower) && "guarantee",
    /100/.test(lower) && "all",
    /risk/.test(lower) && "risk",
    /every\s+time|never|fail/.test(lower) && "always",
    /fool/.test(lower) && "foolproof",
  ].filter((kind): kind is string => Boolean(kind));
}

/**
 * The first absolute assurance that is really promised (not negated, asked as
 * a question, the product's own name or a technical property) and that neither
 * facts nor profile state. Support is judged on the clause that makes the
 * promise, so a long sentence around a verified claim does not dilute it.
 * When one clause makes several, each needs a fact that makes that kind of
 * promise about the words beside it, so an approved guarantee cannot carry a
 * second one.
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
  // Only a source that itself makes an absolute claim can support one. A
  // source that denies it ("is not guaranteed to …") makes none.
  const assurances = corpus.filter((source) =>
    sentences(source).some((sentence) => assuredIn(sentence).length > 0)
  );
  return sentences(text).find((sentence) => {
    if (sentence.endsWith("?")) return false;
    const promised = assuredIn(sentence).filter((match) => {
      const end = match.index + match[0].length;
      if (withinName(sentence, match.index, end)) return false;
      return !(
        /^guarantees?$/i.test(match[0]) && TECHNICAL_PROPERTY.test(sentence.slice(end))
      );
    });
    for (const match of promised) {
      const end = match.index + match[0].length;
      const before = sentence.slice(0, match.index);
      const after = sentence.slice(end);
      const lead = before.split(/[,;:—–]/).pop() ?? "";
      const tail = after.split(/[,;:—–]/)[0];
      const clause = lead + match[0] + tail;
      const stating = withItsFigures(clause, assurances);
      if (!isSupported(clause, stating) && !restated(clause, stating)) return true;
      const clauseStart = match.index - lead.length;
      const clauseEnd = end + tail.length;
      const beside = promised.filter(
        (other) => other.index >= clauseStart && other.index < clauseEnd
      );
      if (beside.length < 2) continue;
      // This promise's own words: back to the previous promise or joining
      // word, on to the next one.
      const at = beside.indexOf(match);
      const previous = beside[at - 1];
      const floor = previous ? previous.index + previous[0].length : clauseStart;
      let from = floor;
      for (const joint of sentence.slice(floor, match.index).matchAll(JOINING_WORD))
        from = floor + joint.index + joint[0].length;
      let until = beside[at + 1]?.index ?? clauseEnd;
      const joint = sentence.slice(end, until).search(JOINING_WORD);
      if (joint !== -1) until = end + joint;
      const own = [...new Set(plainWords(sentence.slice(from, until)).map(stem))];
      const kinds = assuranceKinds(match[0]);
      const carried = stating.some((source) => {
        const made = sentences(source).flatMap((piece) =>
          assuredIn(piece).flatMap((found) => assuranceKinds(found[0]))
        );
        if (!kinds.some((kind) => made.includes(kind))) return false;
        const available = new Set(plainWords(source).map(stem));
        const shared = own.filter((word) => available.has(word)).length;
        return own.length === 0 || shared / own.length >= 0.6;
      });
      if (!carried) return true;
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
  // One edit is read by the workbench, the handoff, the share kit and the
  // reducer; the same draft against the same ledger is judged once. Plan state
  // is never changed in place, so the ledger and profile objects identify it.
  let known = recentReports.get(facts);
  if (known?.profile !== profile) {
    known = { profile, reports: new Map() };
    recentReports.set(facts, known);
  }
  const key = `${platformId ?? ""}\u0000${post.hook}\u0000${post.body}`;
  let report = known.reports.get(key);
  if (!report) {
    report = judgeDraft(post, facts, profile, platformId);
    if (known.reports.size >= RECENT_REPORTS) {
      const oldest = known.reports.keys().next();
      if (!oldest.done) known.reports.delete(oldest.value);
    }
    known.reports.set(key, report);
  }
  // Each caller gets its own copy.
  return { ready: report.ready, issues: report.issues.map((found) => ({ ...found })) };
}
const RECENT_REPORTS = 12;
const recentReports = new WeakMap<
  Fact[],
  { profile: ProductProfile; reports: Map<string, DraftSafetyReport> }
>();

function judgeDraft(
  post: Pick<PlatformPost, "hook" | "body">,
  facts: Fact[],
  profile: ProductProfile,
  platformId?: string
): DraftSafetyReport {
  const original = `${post.hook}\n${post.body}`.trim();
  const read = readable(original);
  const text = read.text;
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
  const unsupportedLimitation = unsupportedLimitationSentence(text, limitation, corpus);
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

  const unsupportedMetric = unsupportedMetricSentence(text, corpus, profile.name);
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

  const inventedResult = inventedResultSentence(text, corpus, profile.name);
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

  const promised = isRegulatedProduct(profile) ? regulatedPromise(text) : undefined;
  if (promised !== undefined) {
    const made = (piece: string) => regulatedPromise(piece) !== undefined;
    add(
      issue(
        "regulated-outcome",
        "High-risk outcome promise",
        clipExcerpt(sentences(text).find(made) ?? promised),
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

  // Praise, a short supply and a saving need a fact sentence that affirms it
  // about this product. The facts are split once, however long the draft is.
  let affirmed: OwnStatement[] | undefined;
  const ownStatements = () => (affirmed ??= statementsAboutProduct(corpus, profile.name));
  const praised = praiseOfProduct(profile.name);
  const praise = unsupportedClaim(
    text,
    socialProof(profile.name),
    PRAISE_NOT_CLAIMED,
    // Any verified praise of the product carries it: a review that says "I
    // love Cronwise". Otherwise a fact that says the same thing in its words.
    (sentence) =>
      ownStatements().some((own) => praised.test(own.text)) ||
      supportedBy(
        sentence,
        ownStatements().filter((own) => !SOME_PRAISE.test(own.text))
      )
  );
  if (praise) {
    add(
      issue(
        "unsupported-social-proof",
        "Praise from users is not in the verified facts",
        clipExcerpt(praise),
        "Remove the sentence, or say what the product does. To keep it, confirm what users said as a fact in the Fact Ledger first."
      )
    );
  }

  const scarcity = unsupportedClaim(
    text,
    SCARCITY,
    SCARCITY_NOT_CLAIMED,
    (sentence) => {
      const needed = neededFigures(sentence);
      return supportedBy(
        sentence,
        ownStatements().filter((own) => needed.every((figure) => own.figures.has(figure)))
      );
    },
    scarcityClaimed
  );
  if (scarcity) {
    add(
      issue(
        "unsupported-scarcity",
        "Limited-supply claim is not in the verified facts",
        clipExcerpt(scarcity),
        "Remove the line about how few are left, or confirm the real limit as a fact in the Fact Ledger first."
      )
    );
  }

  const saving = unsupportedClaim(
    text,
    promisedSaving(subjectsOf(profile.name)),
    SAVING_NOT_PROMISED,
    (sentence, claim) => {
      // A fact that states a saving in the same unit ("saves teams 5 hours a week").
      const unit = stem(claim.match(new RegExp(`${TIME_SAVED}$`, "i"))?.[0] ?? "");
      return (
        supportedBy(sentence, ownStatements()) ||
        ownStatements().some(
          (own) =>
            /\bsav(?:e|es|ed|ing)\b/i.test(own.text) &&
            [...own.plain].some((word) => stem(word) === unit)
        )
      );
    }
  );
  if (saving) {
    add(
      issue(
        "unsupported-saving",
        "Promised saving is not in the verified facts",
        clipExcerpt(saving),
        "Say what the product does instead of promising how much it saves, or confirm the saving as a fact in the Fact Ledger first."
      )
    );
  }

  return {
    ready: issues.length === 0,
    issues: issues.map((found) => ({
      ...found,
      excerpt: ownWords(found.excerpt, read, original),
    })),
  };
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
