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
  | "other";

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

/** The intent the text names, by the table alone. Empty text names none. */
export function matchIntent(text: string): AgentIntentId | undefined {
  const lower = text.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
  if (!lower) return undefined;
  if (HOLD_BACK.test(lower)) return "other";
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
