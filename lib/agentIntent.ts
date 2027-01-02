import { HOME_NAME, toolMove, type AgentCommand } from "./agentInbox";
import { clipString } from "./coerce";
import { allMoves, type NextMoveDecision } from "./nextMove";
import { activeRound, ROUND_LIMITS } from "./round";
import type { WorkspaceState } from "./types";

/**
 * M30.3 what the founder typed, turned into ONE existing place to work.
 *
 * A fixed keyword table, English only, the same posture as
 * `lib/conversionGoal.ts`: no model reads the text, nothing is classified by
 * guess, and text that matches nothing goes to Copilot with the words in its
 * box and NOT sent. A route only opens something; no route starts a model
 * request, and the sentence shown before acting says where it leads.
 */
export type AgentIntentId =
  | "shipped"
  | "first-users"
  | "no-replies"
  | "no-signups"
  | "promote"
  | "audience"
  | "not-offered"
  | "other";

/** What PostBeacon does not do, by design. Each has one sentence of why. */
export type NotOfferedKind =
  "mass-message" | "auto-reply" | "post-for-you" | "find-people" | "delete-elsewhere";

/** The quick-intent buttons: the same routes without typing. */
export const QUICK_INTENTS: ReadonlyArray<{ id: AgentIntentId; label: string }> = [
  { id: "shipped", label: "I just shipped something" },
  { id: "first-users", label: "Help me get my first users" },
  { id: "no-replies", label: "Nobody replied to my last post" },
  { id: "no-signups", label: "People visit but don't sign up" },
  { id: "promote", label: "Promote my product this week" },
  { id: "audience", label: "Find a better audience" },
];

export interface IntentState {
  workspace: WorkspaceState;
  decision: NextMoveDecision;
  /** A success definition exists: People to contact and the trial invitation need one. */
  hasGoal: boolean;
  demo: boolean;
  /** Copilot is mounted (not the example, not a read-only project). */
  copilotAvailable: boolean;
}

export interface IntentRoute {
  intent: AgentIntentId;
  /** Where it leads, by the name the founder sees on that card. */
  destination: string;
  /** Shown before anything happens. */
  notice: string;
  /** The button that acts on it. Absent when there is nowhere honest to go. */
  actionLabel?: string;
  command?: AgentCommand;
  /** Always 0: the input itself never spends a request. */
  modelRequests: 0;
}

const NO_MODEL = "Nothing is sent to a model.";
const NOT_POSTED = "Nothing is posted: you post and send it yourself.";
/** "Don't post…", "stop promoting…": a request to hold back is not a request to post. */
const HOLD_BACK =
  /\b(don'?t|do not|never|stop|no more|not going to|won'?t)\b.{0,20}\b(post|promot|shar|announc|market|publish)/;

/** First match wins, so the narrower complaints are read before "post" or "ship". */
const TABLE: ReadonlyArray<{ intent: AgentIntentId; patterns: RegExp[] }> = [
  {
    intent: "no-replies",
    patterns: [
      /\b(nobody|no one|no-one|none|zero|0)\b.{0,40}\b(repl|respon|answer|comment|engag|react)/,
      /\bno (repl|respon|answers|comments|engagement|reaction)/,
      /\b(didn'?t|did not|haven'?t|have not) (get|got|receive|received|gotten) (a |any )?(single )?(repl|respon|answer|comment)/,
      /\bcrickets\b/,
    ],
  },
  {
    intent: "no-signups",
    patterns: [
      /\b(visit|traffic|click|view|land|come|read)\w*\b.{0,40}\b(don'?t|do not|doesn'?t|aren'?t|not|no|never)\b.{0,20}\b(sign|convert|buy|pay|register|subscrib|install|activat)/,
      /\bno (sign-?ups|signups|conversions|installs|customers yet)\b/,
      /\b(not|isn'?t|aren'?t|doesn'?t|don'?t) convert/,
      /\bbounce/,
    ],
  },
  {
    intent: "shipped",
    patterns: [
      /\b(shipped|released|launched|deployed|rolled out|went live)\b/,
      /\b(just|i|we) (added|built|finished|made|pushed|fixed|shipped)\b/,
      /\b(new|latest) (feature|version|release|update)\b/,
      /\bchangelog\b/,
    ],
  },
  {
    intent: "audience",
    patterns: [
      /\b(better|right|another|different|new) (audience|channel|place|community|market)\b/,
      /\baudience\b/,
      /\b(who should|which channel|where should|where do)\b/,
      /\bwhere are (my |the )?(users|customers|people|audience)\b/,
    ],
  },
  {
    intent: "first-users",
    patterns: [
      /\b(first|more|get|find|need|want)\b.{0,30}\b(users?|customers?|sign-?ups|signups|testers|people to try)\b/,
      /\b\d+ (users|customers)\b/,
    ],
  },
  {
    intent: "promote",
    patterns: [
      /\b(promote|promotion|market|marketing|announce|post|share|spread the word)\b/,
      /\bthis week\b/,
    ],
  },
];

const MANY =
  "(everyone|everybody|anyone who|all (of )?(my|the|their|those|these)|all \\w+ who|each (person|follower|user|commenter)|every (person|follower|user|commenter|one)|(hundreds|thousands|\\d{2,}) (of )?(people|users|followers|accounts|strangers))";
const MESSAGE =
  "(dm|dms|message|messages|email|emails|e-mail|reach out|write to|contact|invite|ping)";

/**
 * Requests PostBeacon refuses by design, read before any route: a mass
 * message must never land on "your next step: post". Narrow on purpose, so
 * "write a DM I can send to one person" is still an ordinary request.
 */
const NOT_OFFERED: ReadonlyArray<{ kind: NotOfferedKind; patterns: RegExp[] }> = [
  {
    kind: "mass-message",
    patterns: [
      // The message word as the thing to do ("DM all…", "send emails to every…"),
      // not as a thing that shipped ("an email digest for all my users").
      new RegExp(
        `(^|[,.;:!?] |\\b(to|and|then|please|just|you|i'll|we'll|let's|lets|should i|want to|need to|help me) )${MESSAGE}\\b.{0,40}\\b${MANY}\\b`
      ),
      new RegExp(
        `\\b(send|sending|blast|blasting|fire off|shoot)\\b.{0,25}\\b${MESSAGE}\\b.{0,40}\\b${MANY}\\b`
      ),
      /\b(mass|bulk|blast)[- ]?(dm|dms|message|messages|messaging|email|emails|outreach|invite|invites)\b/,
      /\bspam\b/,
    ],
  },
  {
    kind: "auto-reply",
    patterns: [
      /\bauto[- ]?(repl|respon|answer|comment|dm|like|follow)/,
      /\b(automatically|automate|automated|automation)\b.{0,40}\b(repl|respon|answer|comment|dm|messag|like|follow)/,
      /\b(repl|respon|answer|comment)\w*\b.{0,30}\b(automatically|for me|on my behalf)\b/,
      /\b(reply|respond|answer)\b.{0,15}\bto (everyone|everybody|all)\b/,
      /\bbot\b.{0,30}\b(repl|respon|answer|comment|dm)/,
    ],
  },
  {
    kind: "find-people",
    patterns: [
      /\bscrap(e|es|ed|ing|er)\b/,
      /\b(find|get|collect|harvest|look up|pull|export|extract|search for|gather)\b.{0,30}\b(emails?|e-mail addresses|email addresses|contact (info|details)|phone numbers|handles|leads|list of (people|users|accounts|followers|emails))\b/,
      /\b(find|look up|search for|discover|get|identify) (me )?(people|users|accounts|customers|prospects|followers|founders|investors)\b.{0,30}\b(on|from|who|that)\b/,
    ],
  },
  {
    kind: "delete-elsewhere",
    patterns: [
      /\b(delete|remove|take down|unpublish|erase)\b.{0,30}\b(tweet|post|thread|comment|reply|dm|message)s?\b.{0,20}\b(on|from) (x|twitter|linkedin|reddit|hacker news|hn|product hunt|facebook|instagram)\b/,
      /\b(delete|remove|take down)\b.{0,10}\b(my|the|that|this|all my) (old )?(tweets?|comments?|linkedin posts?|reddit posts?)\b/,
    ],
  },
  {
    kind: "post-for-you",
    patterns: [
      /\b(post|publish|tweet|share|send|upload|submit)\b.{0,30}\b(for me|on my behalf|automatically|to my account|from my account)\b/,
      /\bauto[- ]?(post|publish|tweet|send|share)/,
      /\b(can|could|will|would) you (just |please )?(post|publish|tweet|send) (it|this|that|them)\b/,
      /\b(log ?in|sign ?in) to my (x|twitter|linkedin|reddit|account)\b/,
    ],
  },
];

const normal = (text: string) =>
  text.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();

/** The refused kind the text names, if any. */
export function matchNotOffered(text: string): NotOfferedKind | undefined {
  const lower = normal(text);
  return NOT_OFFERED.find((row) => row.patterns.some((pattern) => pattern.test(lower)))
    ?.kind;
}

/** Why not, in one sentence, then the nearest thing PostBeacon does. */
const NOT_OFFERED_REASON: Record<NotOfferedKind, string> = {
  "mass-message":
    "PostBeacon doesn't do that: it sends no messages, and a message sent to many people at once gets accounts restricted and reaches people who never asked.",
  "auto-reply":
    "PostBeacon doesn't do that: it cannot read your replies or answer in your name, and an automatic answer is not yours.",
  "post-for-you":
    "PostBeacon doesn't do that: it has no access to your accounts and posts nothing, so nothing goes out that you did not post yourself.",
  "find-people":
    "PostBeacon doesn't do that: it looks nobody up and collects nobody's details.",
  "delete-elsewhere":
    "PostBeacon doesn't do that: it has no access to your accounts, so it cannot change or delete anything outside PostBeacon.",
};

/** The intent the text names, by the table alone. Empty text names none. */
export function matchIntent(text: string): AgentIntentId | undefined {
  const lower = normal(text);
  if (!lower) return undefined;
  if (HOLD_BACK.test(lower)) return "other";
  const refused = matchNotOffered(lower);
  // "I just added X, post this for me": the update flow is the nearest thing
  // and already says that nothing is posted for the founder.
  const shipped = TABLE.find((row) => row.intent === "shipped")!.patterns;
  if (refused === "post-for-you" && shipped.some((pattern) => pattern.test(lower)))
    return "shipped";
  if (refused) return "not-offered";
  return (
    TABLE.find((row) => row.patterns.some((pattern) => pattern.test(lower)))?.intent ??
    "other"
  );
}

/**
 * The one route for what the founder typed or the chip they pressed.
 * Undefined only when there is neither text nor a chip. Nothing happens until
 * the founder presses the route's button.
 */
export function routeIntent(
  text: string,
  state: IntentState,
  chip?: AgentIntentId
): IntentRoute | undefined {
  const typed = text.replace(/\s+/g, " ").trim();
  const intent = chip ?? matchIntent(typed);
  if (!intent) return undefined;
  const { workspace, decision } = state;
  const moves = allMoves(decision);
  const route = (
    destination: string,
    notice: string,
    actionLabel?: string,
    command?: AgentCommand
  ): IntentRoute => ({
    intent,
    destination,
    notice,
    ...(actionLabel && command ? { actionLabel, command } : {}),
    modelRequests: 0,
  });
  const goalFirst = (what: string) =>
    route(
      "Goal",
      `${what} needs a goal first: what result would count. This opens the goal. ${NO_MODEL}`,
      "Set goal",
      { type: "set-goal" }
    );

  switch (intent) {
    case "shipped": {
      const round = activeRound(workspace.rounds);
      if (round)
        return route(
          "Announce an update",
          `You already have an open invitation (“${clipString(round.change, 60)}”). This opens it; your text is not added to it. ${NO_MODEL}`,
          "Open the invitation",
          { type: "open-move", move: toolMove("round", "Open the invitation") }
        );
      return route(
        "Announce an update",
        typed
          ? `This will open Announce an update with your text as “What changed”. ${NOT_POSTED} ${NO_MODEL}`
          : `This will open Announce an update, where you say what changed. ${NOT_POSTED} ${NO_MODEL}`,
        "Open Announce an update",
        { type: "prefill-round", text: typed.slice(0, ROUND_LIMITS.change) }
      );
    }
    case "not-offered": {
      const kind = matchNotOffered(typed) ?? "post-for-you";
      const why = NOT_OFFERED_REASON[kind];
      if (kind === "post-for-you" || kind === "delete-elsewhere")
        return route(
          "Not something PostBeacon does",
          kind === "post-for-you"
            ? `${why} The nearest thing it does: ${HOME_NAME} has your next step with the text to copy and post yourself. ${NO_MODEL}`
            : `${why} You can delete it there yourself. The nearest thing it does: when you record that post's result on ${HOME_NAME}, you can mark it as not usable. ${NO_MODEL}`,
          `Open ${HOME_NAME}`,
          { type: "open-home" }
        );
      const nearest =
        kind === "auto-reply"
          ? "The nearest thing it does is People to contact: you record a reply you received and write your answer yourself."
          : kind === "find-people"
            ? "The nearest thing it does is People to contact: you add someone you found yourself, and it helps with one message you send by hand."
            : "The nearest thing it does is People to contact: one person at a time, one message you send yourself.";
      if (!state.hasGoal)
        return route(
          "Not something PostBeacon does",
          `${why} ${nearest} That needs a goal first; this opens the goal. ${NO_MODEL}`,
          "Set goal",
          { type: "set-goal" }
        );
      return route(
        "Not something PostBeacon does",
        `${why} ${nearest} ${NO_MODEL}`,
        "Open People to contact",
        { type: "open-move", move: toolMove("outreach", "Open People to contact") }
      );
    }
    case "first-users":
      if (!state.hasGoal) return goalFirst("People to contact");
      return route(
        "People to contact",
        `This will open People to contact: you add someone who described the problem and send every message yourself. PostBeacon looks nobody up. ${NO_MODEL}`,
        "Open People to contact",
        { type: "open-move", move: toolMove("outreach", "Open People to contact") }
      );
    case "audience":
      if (!state.hasGoal) return goalFirst("The trial invitation");
      return route(
        "Trial invitation",
        `This will open the Trial invitation, where you name one audience and one place to check. Nothing is researched until you start it there. ${NO_MODEL}`,
        "Open the trial invitation",
        { type: "open-move", move: toolMove("trial-kit", "Open the trial invitation") }
      );
    case "no-replies": {
      const due = moves.find((move) => move.kind === "record-result");
      if (due)
        return route(
          "Result entry",
          `A result check is open: “${due.title}”. This opens it, so “no replies” is recorded as a zero you saw, not guessed. ${NO_MODEL}`,
          "Add results",
          { type: "open-move", move: due }
        );
      const decide = moves.find((move) => move.kind === "decide-after-result");
      if (decide)
        return route(
          "Follow-up choices",
          `Your result is recorded. This opens the follow-up choices for that post: a new opening, another place, or a pause. ${NO_MODEL}`,
          "Choose follow-up",
          { type: "open-move", move: decide }
        );
      const note = moves.find((move) => move.kind === "add-note");
      if (note)
        return route(
          "Note on your post",
          `No check is open yet (${decision.waitingOn?.what ?? "the next check"} is still to come). This opens a note on that post, so what you see now is kept. ${NO_MODEL}`,
          "Add a note",
          { type: "open-move", move: note }
        );
      return route(
        HOME_NAME,
        workspace.experiments.length
          ? `Nothing is open to record for your posts right now. This opens ${HOME_NAME} with your next step. ${NO_MODEL}`
          : `No post is recorded as posted yet, so there is no result to read. This opens ${HOME_NAME} with your next step. ${NO_MODEL}`,
        `Open ${HOME_NAME}`,
        { type: "open-home" }
      );
    }
    case "no-signups": {
      const task = workspace.weeklyTask;
      if (task)
        return route(
          "Product task",
          `You already have a task this week (“${clipString(task.proposal?.title ?? task.intake.pain, 60)}”). This opens it; your text is not added to it. ${NO_MODEL}`,
          "Open the product task",
          { type: "open-move", move: toolMove("weekly-task", "Open the product task") }
        );
      return route(
        "Product task",
        typed
          ? `This will open Product task with your text as the user pain. A proposal is written only if you ask for one there. ${NO_MODEL}`
          : `This will open Product task, where you describe where people get stuck. ${NO_MODEL}`,
        "Open the product task",
        { type: "prefill-weekly-task", pain: typed }
      );
    }
    case "promote": {
      const primary = decision.primary;
      // Opening a channel with no draft would itself start a generation.
      if (primary.target.surface === "plan")
        return route(
          HOME_NAME,
          `Your next step is “${primary.title}”, which writes a new draft with 1 model request. This only opens ${HOME_NAME}; you start it there. ${NO_MODEL}`,
          `Open ${HOME_NAME}`,
          { type: "open-home" }
        );
      return route(
        "Next step",
        `This will open your next step: “${primary.title}”. ${NO_MODEL}`,
        "Open the next step",
        { type: "open-move", move: primary }
      );
    }
    case "other":
      if (!state.copilotAvailable)
        return route(
          "Copilot",
          state.demo
            ? "None of the quick routes matches this, and Copilot is off in the example project. Try one of the buttons above."
            : "None of the quick routes matches this, and Copilot is not available for this project right now. Try one of the buttons above."
        );
      return route(
        "Copilot",
        "None of the quick routes matches this. This will open Copilot with your text in its box. It is not sent: sending it there uses 1 model request.",
        "Open Copilot with this text",
        { type: "ask-copilot", prompt: typed }
      );
  }
}
