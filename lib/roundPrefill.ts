import { clipString } from "./coerce";
import { ROUND_LIMITS, type RoundInputs } from "./round";
import type {
  Fact,
  ProductProfile,
  Round,
  RoundAvailability,
  WorkspaceState,
} from "./types";

/**
 * M30.4 — what the update form can fill in from state that already exists,
 * and what it has to ask. Pure projections: no command, no stored field, no
 * request. Every value here is a suggestion the founder edits or confirms;
 * "how far it is" is never suggested, because built is not public.
 */

export type RoundPrefillField = "change" | "audience" | "tryAction" | "question";

/** Where a suggested answer came from. Shown under the field. */
export type RoundPrefillSource =
  | "your-words"
  | "verified-task"
  | "task-title"
  | "last-invitation"
  | "profile"
  | "profile-inferred"
  | "task-check"
  | "goal"
  | "standard";

export const ROUND_PREFILL_MARK = "Suggested — edit or confirm";

export const ROUND_PREFILL_SOURCE_LABEL: Record<RoundPrefillSource, string> = {
  "your-words": "what you typed",
  "verified-task": "what you wrote when you verified the task",
  "task-title": "the task's title only, so say what changed",
  "last-invitation": "your last invitation",
  profile: "your product profile",
  "profile-inferred": "a guess from your page, so check it",
  "task-check": "the first check of your task, written for a tester",
  goal: "your goal",
  standard: "a standard question",
};

export interface RoundSuggestion {
  text: string;
  source: RoundPrefillSource;
}

export interface RoundPrefillInput {
  workspace: Pick<
    WorkspaceState,
    "rounds" | "weeklyTask" | "weeklyTaskHistory" | "successContract"
  >;
  profile: ProductProfile | null;
  facts: Fact[];
  /** The founder's own sentence from the Home or Agent box. */
  text?: string;
  /** A weekly task to announce. Used only if the founder marked it verified. */
  taskId?: string;
}

export interface RoundPrefill {
  /** Suggested answers. `availability` is absent on purpose: it is always asked. */
  inputs: Pick<RoundInputs, RoundPrefillField>;
  /** The source of every answer that is not empty. */
  sources: Partial<Record<RoundPrefillField, RoundPrefillSource>>;
  /** Other things the founder could pick for "the one thing to try". */
  tryChips: RoundSuggestion[];
  /** Questions to pick from. The question itself is never filled in. */
  questionChips: RoundSuggestion[];
  /** Set only when `taskId` names a task the founder marked verified. */
  originTaskId?: string;
}

const clean = (value: string | undefined, max: number) =>
  clipString(value ?? "", max)
    .replace(/\s+/g, " ")
    .trim();

/** Three product-neutral questions; the founder picks one and edits it. */
export const STANDARD_ROUND_QUESTIONS = [
  "Where did you get stuck?",
  "What did you expect to see that was not there?",
  "What would you have needed to keep using it?",
] as const;

/** The newest invitation that was really used (confirmed or archived), if any. */
function lastInvitation(rounds: Round[] | undefined): Round | undefined {
  return rounds?.findLast((round) => round.status !== "draft");
}

function distinct(list: RoundSuggestion[], taken: string[]): RoundSuggestion[] {
  const seen = new Set(taken.map((text) => text.toLowerCase()));
  return list.filter((item) => {
    const key = item.text.toLowerCase();
    if (!item.text || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function roundPrefill(input: RoundPrefillInput): RoundPrefill {
  const { workspace, profile, facts } = input;
  const inputs: RoundPrefill["inputs"] = {
    change: "",
    audience: "",
    tryAction: "",
    question: "",
  };
  const sources: RoundPrefill["sources"] = {};
  const tryChips: RoundSuggestion[] = [];

  // ---- What changed: the founder's sentence, or the task they verified.
  const current = workspace.weeklyTask;
  const verifiedNow =
    input.taskId && current?.id === input.taskId && current.status === "verified"
      ? current
      : undefined;
  const verifiedBefore = input.taskId
    ? workspace.weeklyTaskHistory?.find(
        (record) => record.id === input.taskId && record.outcome === "verified"
      )
    : undefined;
  const originTaskId = verifiedNow?.id ?? verifiedBefore?.id;
  const typed = clean(input.text, ROUND_LIMITS.change);
  const summary = clean(verifiedNow?.evidence?.changeSummary, ROUND_LIMITS.change);
  const title = clean(
    verifiedNow?.proposal?.title ?? verifiedBefore?.title,
    ROUND_LIMITS.change
  );
  if (typed) {
    inputs.change = typed;
    sources.change = "your-words";
  } else if (summary) {
    inputs.change = summary;
    sources.change = "verified-task";
  } else if (title) {
    inputs.change = title;
    sources.change = "task-title";
  }

  // ---- Who should try it: the last invitation, else the profile.
  const last = lastInvitation(workspace.rounds);
  const profileAudience = clean(profile?.audience, ROUND_LIMITS.audience);
  if (last) {
    inputs.audience = last.audience;
    sources.audience = "last-invitation";
  } else if (profileAudience) {
    const fact = facts.find((item) => item.field === "audience" || item.id === "audience");
    inputs.audience = profileAudience;
    sources.audience =
      fact?.status === "observed" || fact?.status === "user-confirmed"
        ? "profile"
        : "profile-inferred";
  }

  // ---- The one thing to try: only a sentence already sent to readers is
  // filled in. A task's check is written for a tester and a goal is not an
  // action, so both are offered to pick, never filled in.
  if (last) {
    inputs.tryAction = last.tryAction;
    sources.tryAction = "last-invitation";
  }
  tryChips.push(
    {
      text: clean(verifiedNow?.proposal?.acceptance[0], ROUND_LIMITS.tryAction),
      source: "task-check",
    },
    {
      text: clean(
        workspace.successContract?.primaryGoal ?? profile?.conversionGoal,
        ROUND_LIMITS.tryAction
      ),
      source: "goal",
    }
  );

  // ---- The one question: chips only.
  const questionChips: RoundSuggestion[] = [
    ...(last ? [{ text: last.question, source: "last-invitation" as const }] : []),
    ...STANDARD_ROUND_QUESTIONS.map((text) => ({ text, source: "standard" as const })),
  ];

  return {
    inputs,
    sources,
    tryChips: distinct(tryChips, [inputs.tryAction]),
    questionChips: distinct(questionChips, []),
    ...(originTaskId ? { originTaskId } : {}),
  };
}

/* ------------------------- built is not public ------------------------- */

export const STRANGER_QUESTION = "Can a stranger open this today?";

/**
 * The four answers, one per stored value. No value is added: "open by
 * invitation" and "announce it before it is live" cannot be stored, and the
 * form says so instead of filing them under a value that means something else.
 */
export const STRANGER_ANSWERS: { value: RoundAvailability; answer: string }[] = [
  { value: "code-complete", answer: "No, only the code is done" },
  { value: "self-checked", answer: "No, only I have checked it" },
  { value: "public", answer: "Yes, anyone can open it" },
  { value: "customer-used", answer: "Yes, and a customer has used it" },
];

/** What the chosen answer does to the invitation, said before Start. */
export function strangerAnswerEffect(
  availability: RoundAvailability | undefined,
  productUrl?: string
): string {
  if (!availability)
    return "Verified by you is not the same as public. Answer this before you start: it decides whether a public post is offered at all.";
  if (availability === "public" || availability === "customer-used")
    return `You are saying this is reachable now${productUrl?.trim() ? ` at ${productUrl.trim()}` : ""}. The public post and the link are offered only because of this answer.`;
  return "Not reachable yet: the invitation is one-to-one only. No public post is offered and no link is added.";
}

/* ----------------------------- five situations ----------------------------- */

export type RoundSituation =
  | "live-product"
  | "new-feature"
  | "beta"
  | "not-public"
  | "re-promote";

export interface RoundSituationGuide {
  id: RoundSituation;
  label: string;
  /** The answers to the stranger question that describe this situation honestly. */
  answers: RoundAvailability[];
  /** What the form does for it. */
  does: string;
  /** What it cannot do. Absent when nothing is missing. */
  cannot?: string;
  /** The form may copy the answers of the last invitation. */
  reuseLast?: true;
}

export const ROUND_SITUATIONS: RoundSituationGuide[] = [
  {
    id: "new-feature",
    label: "A feature I just released",
    answers: ["public", "customer-used"],
    does: "One public post for X and one message to send by hand. If you verified a product task for it, announce that task and its summary is filled in.",
  },
  {
    id: "live-product",
    label: "A product that is already live",
    answers: ["public", "customer-used"],
    does: "Under “What changed”, write one sentence saying what the product does. You get one public post for X and one message.",
    cannot:
      "The form has no separate kind for “nothing changed”. If you ask the agent for wording it is told this sentence is a change, so read the result for “now” and “new”.",
  },
  {
    id: "beta",
    label: "A feature in beta, open by invitation",
    answers: ["self-checked"],
    does: "A one-to-one message only, saying it is not public yet.",
    cannot:
      "“Open by invitation” cannot be recorded. No public post is offered and no link is added; paste your invite link into the message yourself.",
  },
  {
    id: "not-public",
    label: "Work that is not public yet",
    answers: ["code-complete", "self-checked"],
    does: "A one-to-one message only, for people you already know.",
    cannot:
      "A public “building this, not live yet” post is refused: PostBeacon offers a public post only for something a stranger can open.",
  },
  {
    id: "re-promote",
    label: "Nothing new: promote an existing use again",
    answers: ["public", "customer-used"],
    does: "Start from the answers of your last invitation and change what you want. The results of the earlier invitation stay with it.",
    cannot: "It is recorded as a new invitation, not as a repeat of the earlier one.",
    reuseLast: true,
  },
];

/** The last used invitation's answers, for "promote again". Availability is asked anew. */
export function reusableAnswers(
  rounds: Round[] | undefined
): Pick<RoundInputs, RoundPrefillField> | undefined {
  const last = lastInvitation(rounds);
  return last
    ? {
        change: last.change,
        audience: last.audience,
        tryAction: last.tryAction,
        question: last.question,
      }
    : undefined;
}

/* --------------------------- screenshot suggestions --------------------------- */

export interface RoundScreenshotJob {
  title: string;
  shot: string;
  focus: string;
}

export const ROUND_SCREENSHOT_REMINDER =
  "Use sample data only: no real names, accounts or balances on screen. Say in the alt text what is shown.";

/**
 * Three screenshots for an update, written by code from "the one thing to
 * try": the screen before it, the action, and what appears afterwards.
 * Optional. PostBeacon sees no screen and takes no screenshot.
 */
export function roundScreenshotJobs(tryAction: string): RoundScreenshotJob[] {
  const action = clean(tryAction, ROUND_LIMITS.tryAction).replace(/[.!?]+$/, "");
  if (action.length < 3) return [];
  return [
    {
      title: "1 · Before",
      shot: `The screen a person sees just before this: “${action}”.`,
      focus: "Where they would start. Nothing changed yet.",
    },
    {
      title: "2 · The action",
      shot: `The moment of doing it: “${action}”.`,
      focus: "The one control they use, while it is being used.",
    },
    {
      title: "3 · After",
      shot: "What the product shows once that is done.",
      focus: "The result area. No caption that promises an outcome.",
    },
  ];
}
