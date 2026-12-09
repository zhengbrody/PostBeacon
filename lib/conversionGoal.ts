/**
 * Deterministic guard for a conversion goal read off a landing page.
 *
 * A page's call-to-action is quoted verbatim, so it can verify against the
 * page and still be useless as a growth goal: "Launch app →" is a navigation
 * button with an ornament, not a conversion the founder chose. Analysis strips
 * the ornament and refuses bare navigation labels, so the founder is asked
 * instead. Founder-entered goals never pass through here.
 */

/** Arrows, chevrons, play triangles, bullets and ASCII arrow spellings. */
const ORNAMENT =
  "(?:[\\u2190-\\u21FF\\u2794-\\u27BF\\u27F0-\\u27FF\\u2900-\\u297F\\u2B00-\\u2B11" +
  "\\u25B6\\u25B8\\u25BA\\u2023\\u203A\\u2039\\u00BB\\u00AB\\u2022\\u00B7\\uFE0E\\uFE0F" +
  "<>|*]|[-=~]+>)";
const LEADING_ORNAMENT = new RegExp(`^(?:\\s|${ORNAMENT})+`, "u");
const TRAILING_ORNAMENT = new RegExp(`(?:\\s|[.!,:;\\u2026]|${ORNAMENT})+$`, "u");

/** Remove button decoration around a call-to-action label; the words stay. */
export function stripGoalOrnaments(label: string): string {
  return label
    .replace(LEADING_ORNAMENT, "")
    .replace(TRAILING_ORNAMENT, "")
    .replace(/\s+/g, " ");
}

const NAVIGATION_VERB =
  "launch|open|enter|go to|goto|visit|view|see|try|use|continue to|back to|take me to";
const NAVIGATION_TARGET =
  "app|application|web app|webapp|product|dashboard|console|site|website|home|homepage|tool|platform|it";
const SIGN_IN_TARGET = "(?: to (?:the |your |my )?(?:app|account|dashboard))?";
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
  `(?:sign in|signin|log in|login)${SIGN_IN_TARGET}`,
  "(?:my |your )?(?:dashboard|account)",
  "(?:see |view |read )?(?:the )?(?:docs|documentation|pricing|features)",
  "home",
  "menu",
].join("|");

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeLabel(label: string): string {
  return stripGoalOrnaments(label)
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^\p{L}\p{N}' ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/ (?:now|today|here)$/, "");
}

/**
 * True when a label only opens or explains the product and names no
 * conversion ("Launch app", "Get started", "Learn more", "Sign in",
 * "Open <product name>"). "Join the waitlist", "Start free trial",
 * "Book a demo", "Sign up" and every longer phrase are left alone.
 */
export function isNavigationOnlyGoal(label: string, productName = ""): boolean {
  const normalized = normalizeLabel(label);
  if (!normalized) return true;
  const name = normalizeLabel(productName);
  const target = name ? `${NAVIGATION_TARGET}|${escapeRegExp(name)}` : NAVIGATION_TARGET;
  const pattern = new RegExp(
    `^(?:(?:${NAVIGATION_VERB})(?: the| our| your| my)? (?:${target})|${BARE_NAVIGATION})$`,
    "u"
  );
  return pattern.test(normalized);
}
