/**
 * Deterministic guard for a conversion goal read off a landing page.
 *
 * A page's call-to-action is quoted verbatim, so it can verify against the
 * page and still be useless as a growth goal: "Launch app →" is a navigation
 * button with an ornament, not a conversion the founder chose. Analysis strips
 * the ornament and refuses bare navigation labels, so the founder is asked
 * instead. Founder-entered goals never pass through here.
 *
 * The word lists are English only. A navigation label in any other language
 * passes as a goal; nothing here tries to solve that.
 */

/** No call-to-action is longer than a fact claim; the rest is never scanned. */
const MAX_LABEL = 500;

/**
 * One decorative character: whitespace, arrows, chevrons (dingbat brackets
 * included), play triangles, bullets, emoji and their joiners.
 */
const ORNAMENT_CHAR =
  /[\s←-⇿❬-❱➔-➿⟰-⟿⤀-⥿⬀-⬑▶▸►‣›‹»«•·‍︎️<>|*\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}]/u;
const CLOSING_PUNCTUATION = /[.!,:;…]/;
/** The shaft of an ASCII arrow: decoration only when a ">" follows it. */
const ARROW_SHAFT = /[-=~]/;

/**
 * Remove button decoration around a call-to-action label; the words stay.
 * One pass from each end, so the cost is linear in the (capped) length.
 */
export function stripGoalOrnaments(label: string): string {
  const chars = Array.from(label.slice(0, MAX_LABEL));
  let start = 0;
  let end = chars.length;
  while (start < end) {
    if (ORNAMENT_CHAR.test(chars[start])) {
      start++;
      continue;
    }
    let head = start;
    while (head < end && ARROW_SHAFT.test(chars[head])) head++;
    if (head === start || chars[head] !== ">") break;
    start = head + 1;
  }
  let arrow = false;
  while (end > start) {
    const char = chars[end - 1];
    if (ORNAMENT_CHAR.test(char) || CLOSING_PUNCTUATION.test(char)) arrow = char === ">";
    else if (!arrow || !ARROW_SHAFT.test(char)) break;
    end--;
  }
  return chars.slice(start, end).join("").replace(/\s+/g, " ");
}

const NAVIGATION_VERB =
  "launch|open|enter|access|go to|goto|go|visit|view|see|try|use|continue to|back to|take me to";
const NAVIGATION_TARGET =
  "app|application|web app|webapp|dapp|product|dashboard|console|studio|editor|playground|workspace|portal|site|website|home|homepage|tool|platform|it";
const SIGN_IN = "sign in|signin|log in|login";
const SIGN_UP = "sign up|signup|register";
const SIGN_IN_TARGET = "(?: to (?:the |your |my )?(?:app|account|dashboard))?";
const IDENTITY_PROVIDER =
  "google|github|gitlab|apple|microsoft|facebook|twitter|x|linkedin|slack|discord|email|sso|wallet";
const BARE_NAVIGATION = [
  "get started",
  "getting started",
  "start",
  "begin",
  "continue",
  "let's go",
  "lets go",
  "learn more",
  "read more",
  "see more",
  "find out more",
  "discover more",
  "explore",
  "more info",
  "more information",
  "how it works",
  "see how it works",
  `(?:${SIGN_IN})${SIGN_IN_TARGET}`,
  `(?:${SIGN_IN}|continue) (?:with|via|using) (?:${IDENTITY_PROVIDER})`,
  `(?:${SIGN_IN})(?: or)? (?:${SIGN_UP})`,
  `(?:${SIGN_UP})(?: or)? (?:${SIGN_IN})`,
  "(?:my |your )?(?:dashboard|account)",
  "(?:see |view |read )?(?:the )?(?:docs|documentation|pricing|features)",
  "home",
  "menu",
].join("|");
const NAVIGATION = new RegExp(
  `^(?:(?:${NAVIGATION_VERB})(?:(?: the| our| your| my)? (?:${NAVIGATION_TARGET}))?|${BARE_NAVIGATION})$`
);
/** "Open <something>": the something may be the product's own name. */
const OPENS_SOMETHING = new RegExp(`^(?:${NAVIGATION_VERB})(?: the| our| your| my)? (.+)$`);
/** What may trail the name on a button: "Open PostBeacon app", "Go to postbeacon.app". */
const NAME_SUFFIX =
  / (?:app|application|web app|webapp|dashboard|site|website|com|io|ai|co|dev|net|org|xyz|so)$/;
/**
 * Words that name an offer or a place to convert. A product called "Pro" or
 * "Free Trial" must not turn "Try Pro" or "Try Free Trial" into navigation.
 */
const OFFER_WORDS = new Set(
  "free trial pro plus premium demo beta plan plans starter basic team teams business enterprise store shop account waitlist newsletter now today".split(
    " "
  )
);

function plainWords(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^\p{L}\p{N}' ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeLabel(label: string): string {
  return plainWords(stripGoalOrnaments(label).replace(/\s*\([^()]*\)$/, "")).replace(
    / (?:now|today|here)$/,
    ""
  );
}

/**
 * The spellings under which a button may name the product: the whole name
 * fact, its part before a separator ("PostBeacon — AI CMO for vibecoders"),
 * and its first word, each without spaces so "Post Beacon" equals
 * "PostBeacon". A spelling made only of offer words is never a name.
 */
function nameTargets(productName: string): Set<string> {
  const name = productName.slice(0, MAX_LABEL);
  const head = plainWords(name.split(/\s[-–—|:·•]\s|[|:,(]/)[0]);
  const targets = new Set<string>();
  for (const spelling of [plainWords(name), head, head.split(" ")[0]]) {
    const words = spelling.replace(NAME_SUFFIX, "").split(" ").filter(Boolean);
    if (words.some((word) => !OFFER_WORDS.has(word))) targets.add(words.join(""));
  }
  return targets;
}

/**
 * True when a label only opens or explains the product and names no
 * conversion: a bare verb ("Launch", "Open", "Try now"), a verb with an app
 * target ("Launch app", "Open Studio", "Access the dashboard"), a sign-in
 * ("Sign in with Google", "Log in / Sign up"), "Get started", "Learn more",
 * or "Open <product name>" with or without "app". One trailing parenthetical
 * ("Launch App (Beta)") is ignored. "Join the waitlist", "Start free trial",
 * "Book a demo", "Sign up", "Open an account" and every longer phrase are
 * left alone. English only.
 */
export function isNavigationOnlyGoal(label: string, productName = ""): boolean {
  const normalized = normalizeLabel(label);
  if (!normalized || NAVIGATION.test(normalized)) return true;
  const opened = OPENS_SOMETHING.exec(normalized)?.[1];
  if (!opened || !productName) return false;
  const targets = nameTargets(productName);
  return [opened, opened.replace(NAME_SUFFIX, "")].some((spelling) =>
    targets.has(spelling.replace(/ /g, ""))
  );
}
