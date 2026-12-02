/**
 * The house rules for making generated content read like a real person wrote it,
 * not an LLM. Injected into every content-generation system prompt. The single
 * most important lever for the product's credibility — a post that smells like AI
 * gets ignored or flagged on exactly the platforms we target.
 */

/**
 * Machine-checkable banned phrases (lowercase base forms). Single source of
 * truth: the prompt below is built from this list, and the linter derives its
 * matchers from the same list, so the prompt, the eval and the workbench hint
 * can't drift. List the base form only; `lintVoice` matches its inflections.
 */
export const BANNED_PHRASES: string[] = [
  "in today's fast-paced world",
  "in an era of",
  "in the world of",
  "let's dive in",
  "let's face it",
  "game-changer",
  "game changing",
  "revolutionary",
  "revolutionize",
  "seamless",
  "seamlessly",
  "unlock",
  "unleash",
  "elevate",
  "supercharge",
  "leverage",
  "robust",
  "cutting-edge",
  "powerful",
  "effortless",
  "next-level",
  "10x",
  "boast",
  "excited to announce",
  "excited to share",
  "thrilled to share",
  "thrilled to announce",
  "i'm proud to",
  "say goodbye to",
  "look no further",
  "streamline",
  "empower",
  "delve",
];

/**
 * Literal, non-marketing senses of a banned word. A match is dropped when the
 * text right before or right after it fits: "unlock your phone" is an
 * instruction and "3x leverage" is a trading term, neither is hype. Keys must
 * be entries of BANNED_PHRASES; an exemption applies to every inflection.
 */
const LITERAL_USES: Record<string, { before?: RegExp; after?: RegExp }> = {
  unlock: {
    after:
      /^\s+(?:(?:the|your|a|an|my|their|this|that)\s+)?(?:\w+\s+)?(?:phones?|iphones?|devices?|doors?|screens?|accounts?|bootloaders?|sims?|pdfs?|files?|wallets?|laptops?|cars?|vaults?)\b/i,
  },
  leverage: {
    before: /(?:\b\d+(?:\.\d+)?x|\b(?:financial|margin|debt|operating))\s+$/i,
    after: /^\s+(?:ratios?|trading|limits?|buyouts?|loans?|etfs?)\b/i,
  },
  elevate: {
    after:
      /^\s+(?:privileges?|permissions?|(?:(?:error|failure|latency|cpu|memory|load)\s+)?(?:rates?|levels?|usage|temperatures?)|blood\s+pressure|heart\s+rate)\b/i,
  },
  revolutionary: { after: /^\s+war\b/i },
  robust: {
    after: /^\s+(?:regression|estimat(?:or|ors|ion)|standard errors|statistics?)\b/i,
  },
};

/** Regexes for tells that aren't a fixed phrase. */
const BANNED_PATTERNS: { name: string; re: RegExp }[] = [
  { name: 'opener "Introducing"', re: /^\s*introducing\b/i },
  { name: '"Whether you\'re X or Y"', re: /\bwhether you['’]?re\b[^.\n]{3,60}\bor\b/i },
  {
    name: "\"It's not just X — it's Y\"",
    re: /\b(?:it['’]?s|this is) not just\b[^.\n]{3,80}\b(?:it['’]?s|but)\b/i,
  },
  { name: '"not only … but also"', re: /\bnot only\b[^.\n]{3,80}\bbut also\b/i },
  {
    name: '"That\'s where X comes in"',
    re: /\bthat['’]?s where\b[^.\n]{2,60}\bcomes in\b/i,
  },
];

const escapeRe = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Inflections of a single word: unlock → unlocks/unlocked/unlocking,
 * leverage → leverages/leveraged/leveraging, seamless → seamlessly.
 * Derivations that make a different word (unlockable, robustness, elevator,
 * boastful) are deliberately NOT matched.
 */
function inflected(word: string): string {
  if (!/^[a-z]{4,}$/.test(word)) return escapeRe(word);
  return word.endsWith("e")
    ? `${word.slice(0, -1)}(?:e[sd]?|ing)`
    : `${word}(?:s|es|ed|ing|ly)?`;
}

/**
 * One whole-word, case-insensitive matcher per banned phrase. Spaces and
 * hyphens are interchangeable ("game-changer" / "game changer"), straight and
 * curly apostrophes too, and only a one-word (or hyphenated) phrase inflects.
 * The letter/digit lookarounds are what keep "cleverage" and "110x" out.
 */
function phraseMatcher(phrase: string): RegExp {
  const words = phrase.split(/[\s-]+/);
  const inflects = !/\s/.test(phrase);
  const body = words
    .map((word, i) =>
      inflects && i === words.length - 1
        ? inflected(word)
        : escapeRe(word).replace(/'/g, "['’]")
    )
    .join("[\\s\\u2010\\u2011-]+");
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, "giu");
}

const PHRASE_MATCHERS = BANNED_PHRASES.map((phrase) => ({
  phrase,
  re: phraseMatcher(phrase),
  literal: LITERAL_USES[phrase],
}));

export interface VoiceViolation {
  phrase: string; // the banned phrase (base form) / pattern name it came from
  match: string; // the exact text found in the draft, original casing
  index: number; // offset of `match` in the linted text
  excerpt: string; // where it appeared (trimmed context)
}

/**
 * Lint a piece of content against the banned list. Returns every occurrence in
 * reading order, each with the exact matched text. Used by the golden evals
 * and by the workbench's non-blocking voice hint. Never a gate: the truth
 * check in contentSafety.ts is the only thing that blocks a draft.
 */
export function lintVoice(text: string): VoiceViolation[] {
  const found: VoiceViolation[] = [];
  for (const { phrase, re, literal } of PHRASE_MATCHERS) {
    for (const m of text.matchAll(re)) {
      const end = m.index + m[0].length;
      if (literal?.before?.test(text.slice(Math.max(0, m.index - 40), m.index))) continue;
      if (literal?.after?.test(text.slice(end, end + 60))) continue;
      found.push({
        phrase,
        match: m[0],
        index: m.index,
        excerpt: text.slice(Math.max(0, m.index - 20), end + 20).trim(),
      });
    }
  }
  // "seamless" and "seamlessly" both match the same span: keep the closest phrase.
  found.sort((a, b) => a.index - b.index || b.phrase.length - a.phrase.length);
  const out = found.filter(
    (hit, i) => i === 0 || hit.index >= found[i - 1].index + found[i - 1].match.length
  );
  for (const { name, re } of BANNED_PATTERNS) {
    const m = text.match(re);
    if (m)
      out.push({
        phrase: name,
        match: m[0].trim(),
        index: (m.index ?? 0) + m[0].indexOf(m[0].trim()),
        excerpt: m[0].trim().slice(0, 60),
      });
  }
  return out.sort((a, b) => a.index - b.index);
}

const bannedList = BANNED_PHRASES.map((p) => `"${p}"`).join(", ");

export const ANTI_AI_RULES = `WRITE LIKE A REAL FOUNDER, NOT A MARKETING BOT. These rules are non-negotiable:

Banned words & phrases (never use, in any form — inflections count: "leveraging", "unlocks", "seamlessly"): ${bannedList} — and never open a piece with "Introducing".
When you reach for one of them, do not swap in a synonym. Say the concrete thing it was standing in for: what the product does, the step the reader takes, or a number from the supplied facts. If there is nothing concrete behind the word, cut the sentence.

Banned rhythms:
- No "Whether you're X or Y", "It's not just X — it's Y", "not only… but also", "That's where <product> comes in".
- No three-item triads for cadence ("faster, cleaner, smarter").
- No em-dash-into-summary tic. No rhetorical question as the opener unless that's genuinely how people talk on this platform.
- Don't end on a tidy inspirational summary line. Stop when the point is made.

Do this instead:
- Open with a concrete situation, a real result, a friction, or a plain flat claim — NOT the product name or a definition.
- Prefer specifics over adjectives: the actual annoying thing, a real number, the real workflow. If you don't have a fact, describe a concrete scenario rather than praising.
- Vary sentence length. Let some be short. A fragment is fine.
- Use first person only when the selected publisher voice allows it. Never invent a biography, credential, personal experience, customer quote, user count, or product limitation to sound human.
- State a limitation only when it exists in the supplied verified facts. If the facts do not support a detail, remove the sentence instead of guessing or leaving a placeholder.
- Emoji: at most one, and only where natives of THIS platform actually use them (zero on Hacker News, Lobsters, blogs, Stack Overflow). No hashtag stuffing.

Internal check (never reveal, never reference in output): before finalizing each piece, silently ask "would a skeptical regular of this platform smell marketing here?" If yes, rewrite it plainer and more specific. Output only the finished content.`;

/**
 * The same list restated as a last check, for the END of a content prompt:
 * a rule stated once, far above the output format, is the one models drop.
 */
export const VOICE_FINAL_CHECK = `FINAL CHECK before you return (hard constraint, applies to every "hook", every "hookVariants" entry and every "body"): none of these may appear, in any inflection or capitalization: ${bannedList}. Reread your draft for each one. If you find one, do not substitute a synonym ("frictionless", "harness", "turbocharge" fail the same way) — replace it with the concrete thing it stood for (what the product does, the step the reader takes, a number from the supplied facts) or delete the sentence. A shorter, plainer post is the correct result. Return only the JSON.`;
