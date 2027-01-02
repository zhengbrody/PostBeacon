import { roundIsPublic } from "./round";
import {
  SIGNAL_LABELS,
  isFinalContractCheckpoint,
  outcomeSignal,
  signalLabel,
} from "./successContract";
import type { Experiment, Outcome, OutcomeMetric, Round, RoundCheckIn } from "./types";

/**
 * M30.4 — what a post or an invitation with no response does and does not
 * show. Deterministic, from what the founder recorded and nothing else.
 *
 * It never says the product failed, and it is not a second recommendation: it
 * is the explanation under the step that already follows a result
 * (`afterResult` in lib/nextMove.ts), with the one smallest thing to do
 * inside that step. Unknown stays unknown: reach that was not recorded is
 * "unknown", never "low".
 */

export type SilenceCause =
  | "reach" // not enough people saw it
  | "audience" // the people who saw it are not the people it is for
  | "value" // the wording does not say why to care
  | "call-to-action" // the wording does not say what to do
  | "entry" // something stops people where the product starts
  | "evidence"; // too little was observed to say anything

export const SILENCE_CAUSE_LABEL: Record<SilenceCause, string> = {
  reach: "Not enough people saw it",
  audience: "The people who saw it are not who it is for",
  value: "The wording does not say why to care",
  "call-to-action": "The wording does not say what to do",
  entry: "Something stops people where the product starts",
  evidence: "Too little was observed to say",
};

const CAUSES = Object.keys(SILENCE_CAUSE_LABEL) as SilenceCause[];

/** What the founder's record amounts to. Three different things, never merged. */
export type SilenceObservation =
  | "observed-zero" // the founder looked and saw none
  | "not-checked" // the founder closed the check without looking
  | "not-measured"; // nothing was entered for the numbers that matter

export type SilenceReach = "unknown" | "low" | "observed";

export type SilenceAdjustmentKind =
  | "wait-for-check"
  | "record-numbers"
  | "record-reach"
  | "reach-directly"
  | "check-entry"
  | "change-opening"
  | "ask-a-replier"
  | "send-follow-up";

export interface SilenceCauseRead {
  cause: SilenceCause;
  label: string;
  /** Whether what was recorded can rule this out. */
  state: "cannot-rule-out" | "less-likely";
  why: string;
}

export interface SilenceReadout {
  observation: SilenceObservation;
  /** Never a verdict on the product. */
  headline: string;
  /** What was recorded, in plain words. */
  recorded: string;
  reach: SilenceReach;
  reachNote: string;
  /** All six explanations, each with what the record says about it. */
  causes: SilenceCauseRead[];
  cannotRuleOut: SilenceCause[];
  /** Exactly one, the smallest thing to do inside the step that follows. */
  adjustment: { kind: SilenceAdjustmentKind; text: string };
}

/** Views below this say too little to tell the wording from the audience. */
export const LOW_REACH_VIEWS = 200;
/** Fewer direct invitations than this is too few to read silence from. */
export const LOW_REACH_INVITED = 5;

const SEEN: OutcomeMetric[] = ["impressions"];
const ARRIVED: OutcomeMetric[] = ["clicks", "visits", "repoVisits"];
const RESPONDED: OutcomeMetric[] = [
  "replies",
  "comments",
  "qualifiedReplies",
  "upvotes",
  "stars",
  "issues",
  "signups",
  "revenue",
  "custom",
];

const observed = (outcome: Outcome, metrics: OutcomeMetric[]): number[] =>
  metrics.flatMap((metric) => {
    const value = outcomeSignal(outcome, metric);
    return value === undefined ? [] : [value];
  });

const HEADLINE = "No response recorded. That is not a verdict on the product.";

function read(
  cannotRuleOut: SilenceCause[],
  why: Partial<Record<SilenceCause, string>>
): Pick<SilenceReadout, "causes" | "cannotRuleOut"> {
  return {
    cannotRuleOut: CAUSES.filter((cause) => cannotRuleOut.includes(cause)),
    causes: CAUSES.map((cause) => ({
      cause,
      label: SILENCE_CAUSE_LABEL[cause],
      state: cannotRuleOut.includes(cause) ? "cannot-rule-out" : "less-likely",
      why: why[cause] ?? "Nothing recorded separates this from the others.",
    })),
  };
}

const ALL = CAUSES;
const isRound = (subject: Experiment | Round): subject is Round =>
  "availability" in subject;

function experimentReadout(
  experiment: Experiment,
  outcomes: Outcome[]
): SilenceReadout | undefined {
  const outcome = outcomes.at(-1);
  if (!outcome || outcome.invalidatedReason) return undefined;
  // An experiment from before there was a goal keeps its old read and advice;
  // a second reading beside them would contradict it.
  const contract = experiment.successContract;
  if (!contract) return undefined;
  const window = contract.evaluationWindow;
  const final = isFinalContractCheckpoint(outcome.checkpoint, window);
  const judged = signalLabel(contract).toLowerCase();
  // The number the founder chose to be judged by is a response whatever its
  // kind (clicks, visits, views), and a positive read is never a silence.
  const primaryValue = outcomeSignal(outcome, contract.primarySignal);
  if (primaryValue !== undefined && primaryValue > 0) return undefined;
  const verdict = outcome.verdict;
  if (
    verdict &&
    (verdict.call === "supported" ||
      verdict.call === "promising" ||
      verdict.assessment === "target-reached" ||
      verdict.assessment === "improved")
  )
    return undefined;
  const responses = observed(outcome, RESPONDED);
  if (responses.some((value) => value > 0)) return undefined;
  const views = observed(outcome, SEEN)[0];
  const arrivals = observed(outcome, ARRIVED);
  const arrived = Math.max(0, ...arrivals);
  const where = experiment.platformName;
  const wait = {
    kind: "wait-for-check" as const,
    text: `Change nothing yet. The ${window} check is the one that decides; record it when it opens.`,
  };

  if (primaryValue === undefined && !responses.length) {
    // Nothing was entered for any response: that is not a zero.
    return {
      observation: "not-measured",
      headline: "No response was recorded, and none was ruled out either.",
      recorded: `No number was entered for ${judged}. That is unknown, not zero.`,
      reach: views === undefined ? "unknown" : views < LOW_REACH_VIEWS ? "low" : "observed",
      reachNote:
        views === undefined
          ? "Reach is unknown: no views were recorded."
          : `${views} views.`,
      ...read(ALL, {
        evidence: "The number this post is judged by was not recorded.",
      }),
      adjustment: final
        ? {
            kind: "record-numbers",
            text: `Look at the post on ${where} and record ${judged}, even if it is zero. A zero you saw and a number you did not look at are different results.`,
          }
        : wait,
    };
  }

  // Named exactly: a zero the founder entered is not a zero for a number they left empty.
  // "Was not entered" is said only of a number that really is absent.
  const zeros = RESPONDED.filter((metric) => outcomeSignal(outcome, metric) === 0).map(
    (metric) => (metric === "custom" ? judged : SIGNAL_LABELS[metric].toLowerCase())
  );
  const recorded =
    primaryValue === 0
      ? `You recorded zero ${judged}.`
      : `You recorded zero ${zeros.join(" and ")}. ${judged[0].toUpperCase()}${judged.slice(1)} was not entered.`;
  if (arrived > 0) {
    const core = read(["entry", "call-to-action", "evidence"], {
      reach: `${arrived} ${arrived === 1 ? "click or visit was" : "clicks or visits were"} recorded, so it was seen.`,
      audience: "Whoever followed the link was at least curious.",
      value: "The wording was enough to make someone follow the link.",
      "call-to-action":
        "People reached the product. Whether they knew what to do there is not recorded.",
      entry:
        "People arrived and nobody is recorded as going further. A sign-up wall, a slow page or an unclear first screen would look exactly like this.",
      evidence: `${arrived} ${arrived === 1 ? "arrival is" : "arrivals are"} too few to be sure of anything.`,
    });
    return {
      observation: "observed-zero",
      headline: HEADLINE,
      recorded: `${recorded} ${arrived} ${arrived === 1 ? "click or visit was" : "clicks or visits were"} recorded.`,
      reach: "observed",
      reachNote: `${arrived} recorded ${arrived === 1 ? "arrival" : "arrivals"}.`,
      ...core,
      adjustment: final
        ? {
            kind: "check-entry",
            text: "Open your own link signed out, on a phone, and do the one thing the post asks for. It is the only cause you can confirm alone.",
          }
        : wait,
    };
  }

  if (views === undefined) {
    return {
      observation: "observed-zero",
      headline: HEADLINE,
      recorded,
      reach: "unknown",
      reachNote:
        "Reach is unknown: no views were recorded, so nothing shows that anyone saw the post.",
      ...read(ALL, {
        reach: "No views were recorded. This cannot be told apart from a post nobody saw.",
        evidence: "One zero with no reach beside it is the whole record.",
      }),
      adjustment: final
        ? {
            kind: "record-reach",
            text: `Look up the views of the post on ${where} and record them. Until reach is known, a different wording would change two things at once.`,
          }
        : wait,
    };
  }

  if (views < LOW_REACH_VIEWS) {
    return {
      observation: "observed-zero",
      headline: HEADLINE,
      recorded: `${recorded} ${views} views were recorded.`,
      reach: "low",
      reachNote: `${views} views were recorded, fewer than ${LOW_REACH_VIEWS}.`,
      ...read(ALL, {
        reach: `${views} views is few enough that silence is the expected result.`,
        audience: "At this reach the audience cannot be told apart from the wording.",
        value: "At this reach the wording cannot be told apart from the audience.",
        "call-to-action": "No arrivals were recorded, so the ask was not tested.",
        entry: "Nobody is recorded as arriving, so the entry was not tested.",
      }),
      adjustment: final
        ? {
            kind: "reach-directly",
            text: "Keep the wording. Send the same message to a few people who fit and whom you can reach directly, so you know it was read.",
          }
        : wait,
    };
  }

  const arrivalsKnown = arrivals.length > 0;
  return {
    observation: "observed-zero",
    headline: HEADLINE,
    recorded: `${recorded} ${views} views were recorded.`,
    reach: "observed",
    reachNote: `${views} views were recorded.`,
    ...read(
      ["audience", "value", "call-to-action", ...(arrivalsKnown ? [] : ["entry" as const])],
      {
        reach: `${views} views: it was seen.`,
        audience: "Who the viewers were is not recorded.",
        value:
          "It was seen and nobody responded. The first line is what most viewers read.",
        "call-to-action": "It was seen and nobody followed it.",
        entry: arrivalsKnown
          ? "Zero arrivals were recorded, so nobody reached the entry."
          : "Clicks were not recorded, so a blocked entry cannot be told apart.",
        evidence: `${views} views with no response is a real observation of this one post.`,
      }
    ),
    adjustment: final
      ? {
          kind: "change-opening",
          text: `Keep ${where} and the audience. Change only the first line so it says what a person can do, and post once more.`,
        }
      : wait,
  };
}

function roundReadout(
  round: Round,
  invited: number | undefined
): SilenceReadout | undefined {
  const entries = round.checkIns ?? [];
  const entry: RoundCheckIn | undefined =
    entries.findLast((item) => item.checkpoint !== "early") ?? entries.at(-1);
  if (!entry) return undefined;
  const final = entry.checkpoint === "72h";
  const wait = {
    kind: "wait-for-check" as const,
    text: "Change nothing yet. The 72h check-in is the main read; record it when it opens.",
  };
  const sent = invited && invited > 0 ? invited : 0;
  const reachNote =
    (sent
      ? `You marked ${sent} ${sent === 1 ? "person" : "people"} as invited with this update.`
      : "Nobody is marked as invited with this update.") +
    " A check-in has no place for views, so the reach of the post is unknown.";

  if (entry.notChecked)
    return {
      observation: "not-checked",
      headline: "Nothing was observed. That is not a zero.",
      recorded: `You closed the ${entry.checkpoint} check-in without looking.`,
      reach: "unknown",
      reachNote,
      ...read(ALL, { evidence: "Nothing was looked at, so nothing is known either way." }),
      adjustment: final
        ? {
            kind: "reach-directly",
            text: "This invitation says nothing either way. Next time, mark each person you send it to as invited, so you know how many received it.",
          }
        : wait,
    };

  if (entry.replies === undefined && entry.tried === undefined)
    return {
      observation: "not-measured",
      headline: "No response was recorded, and none was ruled out either.",
      recorded: "Only a note was saved. Replies and tries were not entered.",
      reach: "unknown",
      reachNote,
      ...read(ALL, { evidence: "No number was entered for this check-in." }),
      adjustment: final
        ? {
            kind: "reach-directly",
            text: "Nothing can be read from this check-in. Send the same message to a few more people who fit, mark them as invited, and count replies next time.",
          }
        : wait,
    };

  if ((entry.tried ?? 0) > 0) return undefined;
  const replies = entry.replies ?? 0;
  if (replies > 0) {
    // People answered and nobody is recorded as trying it.
    if (entry.tried === undefined) return undefined;
    return {
      observation: "observed-zero",
      headline: "People replied and nobody is recorded as trying it.",
      recorded: `You recorded ${replies} ${replies === 1 ? "reply" : "replies"} and zero people who tried it.`,
      reach: "observed",
      reachNote,
      ...read(["call-to-action", "entry", "evidence"], {
        reach: "It was read: people replied.",
        audience: "People who reply are at least the kind of people who care.",
        value: "It was worth a reply.",
        "call-to-action": "They answered without doing the one thing you asked for.",
        entry: "Something between the message and the product may have stopped them.",
        evidence: `${replies} ${replies === 1 ? "reply is" : "replies are"} too few to be sure.`,
      }),
      adjustment: {
        kind: "ask-a-replier",
        text: "Ask one person who replied what stopped them from trying it. Their answer separates an unclear ask from a blocked entry.",
      },
    };
  }

  const missing =
    entry.replies === undefined
      ? " Replies were not entered."
      : entry.tried === undefined
        ? " People who tried it were not entered."
        : "";
  const canOpen = roundIsPublic(round.availability);
  return {
    observation: "observed-zero",
    headline: HEADLINE,
    recorded:
      (entry.replies === 0 && entry.tried === 0
        ? "You recorded zero replies and zero people who tried it."
        : entry.replies === 0
          ? "You recorded zero replies."
          : "You recorded zero people who tried it.") + missing,
    reach: !sent ? "unknown" : sent < LOW_REACH_INVITED ? "low" : "observed",
    reachNote,
    ...read(sent >= LOW_REACH_INVITED ? ALL.filter((cause) => cause !== "reach") : ALL, {
      reach: !sent
        ? "Nothing recorded shows how many people received it."
        : sent < LOW_REACH_INVITED
          ? `${sent} ${sent === 1 ? "person is" : "people are"} marked as invited, by your own record. That is few.`
          : `${sent} people are marked as invited, by your own record.`,
      entry: canOpen
        ? "You can check this one yourself in two minutes."
        : "The change is not public, so there was no entry to test.",
      evidence: "Zeros with no reach beside them are the whole record.",
    }),
    adjustment: !final
      ? wait
      : sent && round.invitation?.followUp
        ? {
            kind: "send-follow-up",
            text: "Send the follow-up you already confirmed to the people who have not answered. Keep the wording as it is.",
          }
        : canOpen
          ? {
              kind: "check-entry",
              text: "Open your own link signed out, on a phone, and do the one thing you asked people to try. It is the only cause you can confirm alone.",
            }
          : {
              kind: "reach-directly",
              text: "Keep the wording. Send the same message to a few more people who fit, and mark each one as invited so you know how many received it.",
            },
  };
}

/**
 * The reading for the latest recorded result of a post (an experiment) or an
 * invitation (a round). Undefined when there is no result yet, when the result
 * was marked unusable, or when somebody did respond: this is only about silence.
 *
 * `outcomes` defaults to the experiment's own; a round reads its check-ins.
 * `invited` is how many contacts the founder marked as invited with the round.
 */
export function silenceReadout(
  subject: Experiment | Round,
  outcomes?: Outcome[],
  options: { invited?: number } = {}
): SilenceReadout | undefined {
  return isRound(subject)
    ? roundReadout(subject, options.invited)
    : experimentReadout(subject, outcomes ?? subject.outcomes);
}
