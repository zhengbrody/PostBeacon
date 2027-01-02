"use client";

import { useState } from "react";
import { Button, TOUCH_TARGET } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { formatCountdown, publishDestination } from "@/lib/execution";
import { openInNewTab } from "@/lib/openTab";
import {
  ROUND_AVAILABILITY_LABEL,
  ROUND_LIMITS,
  ROUND_PUBLIC_PLATFORM,
  parseCheckInCount,
  roundCheckInStates,
  roundCheckInSummary,
  roundHandoffLabel,
  roundInputsRefusal,
  roundIsPublic,
  roundIssues,
  type RoundInputs,
  type RoundInvitationField,
} from "@/lib/round";
import type { RoundController } from "@/hooks/useRound";
import { usePrefillOffer, type PrefillOffer } from "@/hooks/usePrefillOffer";
import { PrefillChoice } from "@/components/app/results/PrefillChoice";
import {
  ROUND_PREFILL_MARK,
  ROUND_PREFILL_SOURCE_LABEL,
  ROUND_SCREENSHOT_REMINDER,
  ROUND_SITUATIONS,
  STRANGER_ANSWERS,
  STRANGER_QUESTION,
  reusableAnswers,
  roundPrefill,
  roundScreenshotJobs,
  strangerAnswerEffect,
  type RoundPrefill,
  type RoundPrefillField,
  type RoundPrefillSource,
  type RoundSituation,
  type RoundSuggestion,
} from "@/lib/roundPrefill";
import { silenceReadout } from "@/lib/silenceReadout";
import { SilenceNote } from "@/components/app/results/SilenceNote";
import type { Round, RoundAvailability, RoundCheckIn } from "@/lib/types";

const INPUT = `w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-neutral-100 placeholder:text-neutral-500 outline-none focus:border-accent-500 ${TOUCH_TARGET}`;
/** A checkbox with its sentence: the whole label is the place to press. */
const CHECK = `flex items-center gap-2 text-xs text-neutral-300 ${TOUCH_TARGET}`;
const SUMMARY = "cursor-pointer text-xs font-medium max-sm:py-3.5";
const LABEL = "mb-1 block text-xs font-medium text-neutral-400";

const newId = () =>
  `rd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const now = () => new Date().toISOString();

const PIECES: { field: RoundInvitationField; label: string; hint: string; rows: number }[] =
  [
    {
      field: "publicPost",
      label: "Public post (X)",
      hint: `One post, up to ${ROUND_LIMITS.publicPost} characters, read in the voice your project posts in. Leave empty to skip it.`,
      rows: 4,
    },
    {
      field: "directMessage",
      label: "One-to-one message",
      hint: "For someone you already know. You send it yourself.",
      rows: 5,
    },
    {
      field: "followUp",
      label: "Follow-up (optional)",
      hint: "For someone who has not answered after a few days.",
      rows: 3,
    },
  ];

/** A new form. "Checked by me" is the answer that offers no public post. */
const EMPTY: FormInputs = {
  change: "",
  availability: "self-checked",
  audience: "",
  tryAction: "",
  question: "",
};
const FIELDS: RoundPrefillField[] = ["change", "audience", "tryAction", "question"];
type FormInputs = Omit<RoundInputs, "availability"> & { availability?: RoundAvailability };
type Pending = Partial<Record<RoundPrefillField, RoundPrefillSource>>;

/** Which suggested answers a form starts with, each still waiting for the founder. */
function suggested(prefill: RoundPrefill | undefined): Pending {
  const pending: Pending = {};
  if (prefill)
    for (const field of FIELDS)
      if (prefill.inputs[field] && prefill.sources[field])
        pending[field] = prefill.sources[field];
  return pending;
}

/** Under a field that still holds a suggestion: where it came from, and a yes. */
function SuggestedMark({
  source,
  onUse,
}: {
  source: RoundPrefillSource | undefined;
  onUse: () => void;
}) {
  if (!source) return null;
  return (
    <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-accent-200">
      <span>
        {ROUND_PREFILL_MARK}. From {ROUND_PREFILL_SOURCE_LABEL[source]}.
      </span>
      <button type="button" className={`underline ${TOUCH_TARGET}`} onClick={onUse}>
        Use this
      </button>
    </p>
  );
}

/** Answers the founder can pick instead of typing. Picking is their choice. */
function Chips({
  label,
  items,
  onPick,
}: {
  label: string;
  items: RoundSuggestion[];
  onPick: (text: string) => void;
}) {
  if (!items.length) return null;
  return (
    <div className="mt-1.5" role="group" aria-label={label}>
      <p className="text-xs text-neutral-500">{label}</p>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {items.map((item) => (
          <button
            key={item.text}
            type="button"
            title={`From ${ROUND_PREFILL_SOURCE_LABEL[item.source]}`}
            className={`rounded-full border border-line px-2.5 py-1 text-left text-xs text-neutral-300 hover:border-accent-500 ${TOUCH_TARGET}`}
            onClick={() => onPick(item.text)}
          >
            {item.text}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * The five answers. Used to start a round and to change an open draft. A new
 * round starts from what is already known (`prefill`): each such answer is
 * marked as a suggestion until the founder edits it or says "Use this", and
 * how far the change is gets asked every time.
 */
function AnswersForm({
  initial,
  prefill,
  prefillKey = "",
  offer,
  idPrefix,
  submitLabel,
  productUrl,
  lastAnswers,
  onSubmit,
  children,
}: {
  initial: FormInputs;
  /** Suggestions for a new round. Absent when an open draft is being changed. */
  prefill?: RoundPrefill;
  /** Changes when the suggestions should be taken again (another task chosen). */
  prefillKey?: string;
  /** A sentence for "What changed" from elsewhere on the page. */
  offer?: PrefillOffer;
  idPrefix: string;
  submitLabel: string;
  productUrl?: string;
  /** The answers of the last invitation, for "promote again". */
  lastAnswers?: Pick<RoundInputs, RoundPrefillField>;
  onSubmit: (inputs: RoundInputs) => void;
  children?: React.ReactNode;
}) {
  const [inputs, setInputs] = useState<FormInputs>(() => ({
    ...initial,
    // Announcing a verified task: how far it is gets asked, never assumed.
    ...(prefill?.originTaskId ? { availability: undefined } : {}),
    ...(prefill
      ? Object.fromEntries(
          FIELDS.flatMap((field) =>
            prefill.inputs[field] && !initial[field] ? [[field, prefill.inputs[field]]] : []
          )
        )
      : {}),
  }));
  const [pending, setPending] = useState<Pending>(() =>
    Object.fromEntries(
      Object.entries(suggested(prefill)).filter(
        ([field]) => !initial[field as RoundPrefillField]
      )
    )
  );
  const [seenKey, setSeenKey] = useState(prefillKey);
  const [situation, setSituation] = useState<RoundSituation | "">("");
  const [refusal, setRefusal] = useState("");
  const settle = (field: RoundPrefillField) =>
    setPending(({ [field]: _done, ...rest }) => rest);
  /** The founder's own edit or pick: the answer is theirs from here on. */
  const edit = (field: RoundPrefillField, value: string) => {
    setInputs((prev) => ({ ...prev, [field]: value }));
    settle(field);
    setRefusal("");
  };
  // Another task was chosen: take its suggestions, but only into a field that
  // is empty or still holds an earlier suggestion. Typed words are kept.
  if (prefill && prefillKey !== seenKey) {
    setSeenKey(prefillKey);
    const fresh = suggested(prefill);
    const nextInputs = { ...inputs };
    const nextPending = { ...pending };
    for (const field of FIELDS) {
      if (inputs[field].trim() && !pending[field]) continue;
      nextInputs[field] = prefill.inputs[field];
      if (fresh[field]) nextPending[field] = fresh[field];
      else delete nextPending[field];
    }
    // A task the founder verified is not thereby public: the question is
    // asked again, with no answer chosen for them.
    if (prefill.originTaskId) delete nextInputs.availability;
    setInputs(nextInputs);
    setPending(nextPending);
  }
  const offered = usePrefillOffer(offer, inputs.change, (change) => edit("change", change));
  const guide = ROUND_SITUATIONS.find((item) => item.id === situation);
  const mismatch =
    guide && inputs.availability && !guide.answers.includes(inputs.availability);
  return (
    <form
      className="mt-3 grid gap-3 sm:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        const { availability, ...answers } = inputs;
        // A missing answer is said first, in the machine's own words.
        const missing = roundInputsRefusal({
          ...answers,
          availability: availability ?? "self-checked",
        });
        if (missing) return setRefusal(missing);
        if (!availability) return setRefusal(`Answer “${STRANGER_QUESTION}” first.`);
        if (Object.keys(pending).length)
          return setRefusal(
            "Some answers are still suggestions. Edit each one, or choose “Use this”."
          );
        setRefusal("");
        onSubmit({ ...answers, availability });
      }}
    >
      {prefill && (
        <div className="sm:col-span-2">
          <label htmlFor={`${idPrefix}-situation`} className={LABEL}>
            What kind of update is this? (optional)
          </label>
          <select
            id={`${idPrefix}-situation`}
            className={INPUT}
            value={situation}
            onChange={(e) => setSituation(e.target.value as RoundSituation | "")}
          >
            <option value="">Not sure</option>
            {ROUND_SITUATIONS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
          {guide && (
            <div className="mt-1 space-y-1 text-xs leading-relaxed text-neutral-400">
              <p>{guide.does}</p>
              {guide.cannot && (
                <p className="text-amber-300">What this form cannot do: {guide.cannot}</p>
              )}
              {guide.reuseLast &&
                (lastAnswers ? (
                  <Button
                    size="sm"
                    variant="outline"
                    touch
                    onClick={() => {
                      setInputs((prev) => ({ ...prev, ...lastAnswers }));
                      setPending({});
                      setRefusal("");
                    }}
                  >
                    Use the answers of my last invitation
                  </Button>
                ) : (
                  <p>You have no earlier invitation to start from yet.</p>
                ))}
            </div>
          )}
        </div>
      )}
      <div className="sm:col-span-2">
        <label htmlFor={`${idPrefix}-change`} className={LABEL}>
          What changed
        </label>
        <textarea
          id={`${idPrefix}-change`}
          className={INPUT}
          rows={2}
          maxLength={ROUND_LIMITS.change}
          value={inputs.change}
          placeholder="One sentence, in your own words. Paste a line from your release notes."
          onChange={(e) => edit("change", e.target.value)}
        />
        <SuggestedMark source={pending.change} onUse={() => settle("change")} />
        {offered.waiting !== undefined && (
          <PrefillChoice
            text={offered.waiting}
            field="What changed"
            onReplace={offered.replace}
            onKeep={offered.keep}
          />
        )}
      </div>
      <fieldset className="sm:col-span-2">
        <legend className={LABEL}>{STRANGER_QUESTION}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {STRANGER_ANSWERS.map(({ value, answer }) => (
            <label
              key={value}
              className={`flex min-h-8 items-center gap-2 text-xs text-neutral-300 ${TOUCH_TARGET}`}
            >
              <input
                type="radio"
                name={`${idPrefix}-availability`}
                checked={inputs.availability === value}
                onChange={() => {
                  setInputs((prev) => ({ ...prev, availability: value }));
                  setRefusal("");
                }}
              />
              <span>
                {answer}{" "}
                <span className="text-neutral-500">
                  ({ROUND_AVAILABILITY_LABEL[value]})
                </span>
              </span>
            </label>
          ))}
        </div>
        <p className="mt-1 text-xs text-neutral-500">
          {strangerAnswerEffect(inputs.availability, productUrl)}
        </p>
        {mismatch && guide && (
          <p className="mt-1 text-xs text-amber-300">
            For “{guide.label}” the answers that fit are:{" "}
            {guide.answers
              .map((value) => STRANGER_ANSWERS.find((item) => item.value === value)?.answer)
              .join(" or ")}
            . Your answer is kept as you gave it.
          </p>
        )}
      </fieldset>
      <div>
        <label htmlFor={`${idPrefix}-audience`} className={LABEL}>
          Who should try it
        </label>
        <input
          id={`${idPrefix}-audience`}
          className={INPUT}
          maxLength={ROUND_LIMITS.audience}
          value={inputs.audience}
          placeholder="A group, not a name"
          onChange={(e) => edit("audience", e.target.value)}
        />
        <SuggestedMark source={pending.audience} onUse={() => settle("audience")} />
      </div>
      <div>
        <label htmlFor={`${idPrefix}-try`} className={LABEL}>
          The one thing to try
        </label>
        <input
          id={`${idPrefix}-try`}
          className={INPUT}
          maxLength={ROUND_LIMITS.tryAction}
          value={inputs.tryAction}
          placeholder="One action that takes a few minutes"
          onChange={(e) => edit("tryAction", e.target.value)}
        />
        <SuggestedMark source={pending.tryAction} onUse={() => settle("tryAction")} />
        {prefill && (
          <Chips
            label="Or start from one of these and edit it:"
            items={prefill.tryChips}
            onPick={(text) => edit("tryAction", text)}
          />
        )}
      </div>
      <div className="sm:col-span-2">
        <label htmlFor={`${idPrefix}-question`} className={LABEL}>
          The one question you want answered
        </label>
        <input
          id={`${idPrefix}-question`}
          className={INPUT}
          maxLength={ROUND_LIMITS.question}
          value={inputs.question}
          placeholder="Something they can answer in one line"
          onChange={(e) => edit("question", e.target.value)}
        />
        {prefill && (
          <Chips
            label="Pick one and edit it, or write your own:"
            items={prefill.questionChips}
            onPick={(text) => edit("question", text)}
          />
        )}
      </div>
      {children && <div className="sm:col-span-2">{children}</div>}
      {refusal && (
        <p className="text-xs text-amber-300 sm:col-span-2" role="alert">
          {refusal}
        </p>
      )}
      <div className="sm:col-span-2">
        <Button touch size="sm" type="submit">
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

/** Three optional screenshots, written by code from "the one thing to try". */
function ScreenshotIdeas({ tryAction }: { tryAction: string }) {
  const jobs = roundScreenshotJobs(tryAction);
  if (!jobs.length) return null;
  return (
    <details className="mt-3">
      <summary className={`${SUMMARY} text-neutral-400`}>
        Three screenshots you could take (optional)
      </summary>
      <ol className="mt-2 space-y-2 text-xs text-neutral-400">
        {jobs.map((job) => (
          <li key={job.title} className="break-words">
            <span className="text-neutral-200">{job.title}</span>
            {" · "}
            {job.shot} <span className="text-neutral-500">Focus: {job.focus}</span>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-xs text-neutral-500">
        {ROUND_SCREENSHOT_REMINDER} PostBeacon sees no screen and takes no screenshot.
      </p>
    </details>
  );
}

function Answers({ round }: { round: Round }) {
  return (
    <>
      <AnswerList round={round} />
      <ScreenshotIdeas tryAction={round.tryAction} />
    </>
  );
}

function AnswerList({ round }: { round: Round }) {
  return (
    <dl className="mt-3 grid gap-x-4 gap-y-2 text-xs sm:grid-cols-[auto_1fr]">
      {(
        [
          ["What changed", round.change],
          ["How far it is", ROUND_AVAILABILITY_LABEL[round.availability]],
          ["Who should try it", round.audience],
          ["To try", round.tryAction],
          ["Your question", round.question],
          ...(round.origin
            ? [["Announces", `${round.origin.taskTitle} (verified by you)`]]
            : []),
        ] as [string, string][]
      ).map(([term, value]) => (
        <div key={term} className="contents">
          <dt className="text-neutral-500">{term}</dt>
          <dd className="break-words text-neutral-200">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** One editable piece of the invitation while the round is a draft. */
function PieceEditor({
  round,
  piece,
  issues,
  locked,
  text,
  onText,
  onSave,
}: {
  round: Round;
  piece: (typeof PIECES)[number];
  issues: string[];
  /** A draft request is in flight: typing now would be overwritten. */
  locked: boolean;
  text: string;
  onText: (text: string) => void;
  onSave: () => void;
}) {
  const saved = round.invitation?.[piece.field] ?? "";
  const dirty = text.trim() !== saved;
  const id = `round-${piece.field}`;
  const over = piece.field === "publicPost" && text.trim().length > ROUND_LIMITS.publicPost;
  return (
    <div>
      <label htmlFor={id} className={LABEL}>
        {piece.label}
        {round.invitation?.source === "agent" &&
          saved &&
          " (drafted by the agent, edit freely)"}
      </label>
      <textarea
        id={id}
        className={INPUT}
        rows={piece.rows}
        value={text}
        placeholder={piece.hint}
        disabled={locked}
        aria-describedby={`${id}-note`}
        onChange={(e) => onText(e.target.value)}
      />
      <p
        id={`${id}-note`}
        className={`mt-1 text-xs ${over ? "text-amber-300" : "text-neutral-500"}`}
      >
        {piece.field === "publicPost"
          ? `${text.trim().length} / ${ROUND_LIMITS.publicPost} characters`
          : piece.hint}
      </p>
      {issues.length > 0 && !dirty && (
        <ul className="mt-1 space-y-1 text-xs text-amber-300" role="alert">
          {issues.map((issue) => (
            <li key={issue}>Fix before confirming: {issue}</li>
          ))}
        </ul>
      )}
      {dirty && (
        <div className="mt-2">
          <Button touch size="sm" onClick={onSave}>
            Save
          </Button>
        </div>
      )}
    </div>
  );
}

function DraftRound({ round, controller }: { round: Round; controller: RoundController }) {
  // Unsaved typing per piece; absent means "showing what is saved".
  const [edits, setEdits] = useState<Partial<Record<RoundInvitationField, string>>>({});
  // Each yes is given for one exact version of the round and expires with it.
  const [confirmedAt, setConfirmedAt] = useState<number | null>(null);
  const [discardAt, setDiscardAt] = useState<number | null>(null);
  const confirmed = confirmedAt === round.revision;
  const discard = discardAt === round.revision;
  const bound = () => ({ roundId: round.id, revision: round.revision, at: now() });
  const textOf = (field: RoundInvitationField) =>
    edits[field] ?? round.invitation?.[field] ?? "";
  const issues = round.invitation
    ? roundIssues(round, controller.facts, controller.profile)
    : [];
  const pieces = PIECES.filter(
    (piece) => piece.field !== "publicPost" || roundIsPublic(round.availability)
  );
  const unsaved = pieces.some(
    ({ field }) => textOf(field).trim() !== (round.invitation?.[field] ?? "")
  );
  const agentAllowed = round.invitation?.source !== "founder";

  return (
    <>
      <Answers round={round} />
      <details className="mt-2">
        <summary className={`${SUMMARY} text-accent-300`}>Change these answers</summary>
        <AnswersForm
          initial={round}
          idPrefix="round-edit"
          submitLabel="Save answers"
          onSubmit={(inputs) => {
            const refusal = controller.send({
              type: "edit-inputs",
              ...inputs,
              discardInvitation: discard,
              ...bound(),
            });
            if (!refusal) setEdits({});
          }}
        >
          {round.invitation && (
            <label className={CHECK}>
              <input
                type="checkbox"
                checked={discard}
                onChange={(e) => setDiscardAt(e.target.checked ? round.revision : null)}
              />
              Discard the wording already written
            </label>
          )}
        </AnswersForm>
      </details>

      {agentAllowed && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button
            touch
            size="sm"
            variant={round.invitation ? "outline" : "primary"}
            disabled={controller.drafting || !controller.canAskAgent || unsaved}
            onClick={() => void controller.draft()}
          >
            {controller.drafting
              ? "Drafting…"
              : round.invitation
                ? "Draft again"
                : "Draft the invitation"}
          </Button>
          <span className="min-w-0 flex-1 text-xs text-neutral-500">
            {controller.demo
              ? "Fictional example: no model is called."
              : controller.canAskAgent
                ? unsaved
                  ? "Save your edits first: a new draft replaces the wording."
                  : "Uses 1 model request. Your answers, product name, link, verified facts and banned claims are sent to OpenAI; no contact is."
                : "Sign in to have the agent draft it, or write it yourself below."}
          </span>
        </div>
      )}

      <div className="mt-4 space-y-4">
        {pieces.map((piece) => (
          <PieceEditor
            key={piece.field}
            round={round}
            piece={piece}
            locked={controller.drafting}
            issues={issues.filter((i) => i.field === piece.field).map((i) => i.issue)}
            text={textOf(piece.field)}
            onText={(text) => setEdits((prev) => ({ ...prev, [piece.field]: text }))}
            onSave={() => {
              const refusal = controller.send({
                type: "edit-invitation",
                field: piece.field,
                text: textOf(piece.field),
                ...bound(),
              });
              // Saving one piece keeps what is being typed in another.
              if (!refusal) setEdits((prev) => ({ ...prev, [piece.field]: undefined }));
            }}
          />
        ))}
      </div>

      {round.invitation && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <label className={CHECK}>
            <input
              type="checkbox"
              checked={confirmed}
              disabled={unsaved || issues.length > 0}
              onChange={(e) => setConfirmedAt(e.target.checked ? round.revision : null)}
            />
            I read every word. I am the one sending it.
          </label>
          <Button
            touch
            size="sm"
            disabled={!confirmed || unsaved || issues.length > 0}
            onClick={() => controller.send({ type: "confirm", confirmed, ...bound() })}
          >
            Confirm invitation
          </Button>
          {unsaved && (
            <span className="text-xs text-neutral-500">Save your edits first.</span>
          )}
        </div>
      )}
      <div className="mt-3">
        <Button
          touch
          size="sm"
          variant="outline"
          onClick={() => controller.send({ type: "archive", ...bound() })}
        >
          Discard this draft
        </Button>
      </div>
    </>
  );
}

function CopyBlock({
  label,
  text,
  onCopied,
}: {
  label: string;
  text: string;
  onCopied?: () => void;
}) {
  const [copied, setCopied] = useState<"yes" | "blocked" | null>(null);
  return (
    <div>
      <p className={LABEL}>{label}</p>
      <p className="whitespace-pre-wrap break-words rounded-lg border border-line/60 bg-surface-2 px-3 py-2 text-sm leading-relaxed text-neutral-200">
        {text}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Button
          touch
          size="sm"
          variant="outline"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setCopied("yes");
              onCopied?.();
            } catch {
              setCopied("blocked");
            }
          }}
        >
          Copy
        </Button>
        {copied === "yes" && (
          <span className="text-xs text-emerald-300" role="status">
            Copied. Nothing was posted or sent.
          </span>
        )}
        {copied === "blocked" && (
          <span className="text-xs text-amber-300" role="status">
            Copying was blocked. Select the text and copy it yourself.
          </span>
        )}
      </div>
    </div>
  );
}

const CHECK_IN_LABEL: Record<RoundCheckIn["checkpoint"], string> = {
  early: "Early note",
  "24h": "24h check-in",
  "72h": "72h check-in",
};

/** The founder enters what they saw. Empty stays unknown; nothing is judged. */
function CheckInForm({
  round,
  checkpoint,
  opensIn,
  controller,
}: {
  round: Round;
  checkpoint: RoundCheckIn["checkpoint"];
  /** For an early note: how long until the 24h check-in opens. */
  opensIn: string;
  controller: RoundController;
}) {
  const [replies, setReplies] = useState("");
  const [tried, setTried] = useState("");
  const [note, setNote] = useState("");
  const [invalid, setInvalid] = useState(false);
  const id = `round-${round.id}-check`;
  const record = (
    seen: { replies?: number; tried?: number; note?: string } | { notChecked: true }
  ) =>
    controller.send({
      type: "record-check-in",
      checkpoint,
      ...seen,
      roundId: round.id,
      revision: round.revision,
      at: now(),
    });
  const counts = [
    { key: "replies", label: "Replies", value: replies, set: setReplies },
    { key: "tried", label: "People who tried it", value: tried, set: setTried },
  ] as const;

  // A shortcut never replaces what was typed: "Nothing yet" would turn a typed
  // number into 0, and "I didn't check" would drop every field.
  const typedNumber = Boolean(replies.trim() || tried.trim());
  const typedAnything = typedNumber || Boolean(note.trim());

  return (
    <form
      className="mt-3"
      onSubmit={(event) => {
        event.preventDefault();
        // Anything but a plain whole number is refused here and nothing is
        // saved: "-5" or "a few" must never become an observed zero.
        const [seenReplies, seenTried] = [replies, tried].map(parseCheckInCount);
        const bad = !seenReplies.ok || !seenTried.ok;
        setInvalid(bad);
        if (seenReplies.ok && seenTried.ok)
          record({ replies: seenReplies.value, tried: seenTried.value, note });
      }}
    >
      <p className="text-xs font-medium text-neutral-200">
        {checkpoint === "early"
          ? "Seen something already? Save an early note"
          : `${CHECK_IN_LABEL[checkpoint]}: what did you see?`}
      </p>
      <p className="mt-1 text-xs leading-relaxed text-neutral-500">
        {checkpoint === "early"
          ? `It is kept as an early note and does not count as the 24h check-in, which opens in ${opensIn}.`
          : "Every field is optional. A number you leave empty stays unknown; it is not counted as zero."}
      </p>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {counts.map(({ key, label, value, set }) => (
          <div key={key} className="min-w-0">
            <label htmlFor={`${id}-${key}`} className={LABEL}>
              {label}
            </label>
            <input
              id={`${id}-${key}`}
              className={INPUT}
              inputMode="numeric"
              value={value}
              placeholder="Not entered"
              onChange={(e) => set(e.target.value)}
            />
          </div>
        ))}
        <div className="col-span-2">
          <label htmlFor={`${id}-note`} className={LABEL}>
            Note (optional)
          </label>
          <textarea
            id={`${id}-note`}
            className={INPUT}
            rows={2}
            maxLength={ROUND_LIMITS.checkInNote}
            value={note}
            placeholder="What people said or did, in your own words"
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      </div>
      {invalid && (
        <p className="mt-1 text-xs text-amber-300" role="alert">
          Use a whole number such as 0, 12 or 1,200, or leave it empty. Nothing was saved.
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {/* An early note is optional; a due check-in is the card's one task. */}
        <Button
          touch
          size="sm"
          type="submit"
          variant={checkpoint === "early" ? "outline" : "primary"}
        >
          {checkpoint === "early" ? "Save early note" : "Save check-in"}
        </Button>
        <Button
          touch
          size="sm"
          type="button"
          variant="outline"
          disabled={typedNumber}
          onClick={() => {
            setInvalid(false);
            record({ replies: 0, tried: 0, note });
          }}
        >
          Nothing yet
        </Button>
        {checkpoint !== "early" && (
          <Button
            touch
            size="sm"
            type="button"
            variant="outline"
            disabled={typedAnything}
            onClick={() => {
              setInvalid(false);
              record({ notChecked: true });
            }}
          >
            I didn&apos;t check
          </Button>
        )}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-neutral-500">
        &quot;Nothing yet&quot; records that you looked and saw no replies and nobody trying
        it.
        {checkpoint !== "early" &&
          ' "I didn\'t check" closes this check-in with no numbers, which is not a zero.'}
        {typedAnything &&
          (typedNumber
            ? " You typed a number, so save it as the check-in, or clear it to use a shortcut."
            : checkpoint !== "early" &&
              ' You typed a note, so "I didn\'t check" is off: save the note, or clear it.')}
      </p>
    </form>
  );
}

/**
 * The 24h and 72h check-ins of a round the founder handed over: what is due
 * and what was entered. No reading of the numbers is offered.
 */
function CheckIns({ round, controller }: { round: Round; controller: RoundController }) {
  const states = roundCheckInStates(round, controller.now);
  if (!states.length) return null;
  const entries = round.checkIns ?? [];
  const due = states.find((item) => item.state === "due");
  const open = due?.checkpoint ?? (states[0].state === "not-due" ? "early" : undefined);
  const earlyLeft =
    ROUND_LIMITS.earlyNotes - entries.filter((e) => e.checkpoint === "early").length;
  // What a check-in with no response does and does not show; never a verdict.
  const silence = silenceReadout(round, undefined, {
    invited: controller.invitedWith(round.id),
  });

  return (
    <div className="mt-3 rounded-lg border border-line/60 px-3 py-3">
      <p className={LABEL}>What happened after you handed it over</p>
      <ul className="space-y-1 text-xs text-neutral-400">
        {entries
          .filter((entry) => entry.checkpoint === "early")
          .map((entry, index) => (
            <li key={`${index}:${entry.recordedAt}`} className="break-words">
              <span className="text-neutral-200">Early note</span>
              {" · "}
              {roundCheckInSummary(entry)}
            </li>
          ))}
        {states.map((item) => (
          <li key={item.checkpoint} className="break-words">
            <span className="text-neutral-200">{CHECK_IN_LABEL[item.checkpoint]}</span>
            {" · "}
            {item.entry
              ? roundCheckInSummary(item.entry)
              : item.state === "due"
                ? "due now"
                : `opens in ${formatCountdown(item.msLeft)}`}
          </li>
        ))}
      </ul>
      {silence && <SilenceNote readout={silence} />}
      {open && (open !== "early" || earlyLeft > 0) && (
        <CheckInForm
          // Reset only by a saved entry. When the clock turns an early note into
          // the 24h check-in, what is being typed stays.
          key={entries.length}
          round={round}
          checkpoint={open}
          opensIn={formatCountdown(states[0].msLeft)}
          controller={controller}
        />
      )}
    </div>
  );
}

function ConfirmedRound({
  round,
  controller,
}: {
  round: Round;
  controller: RoundController;
}) {
  const [posted, setPosted] = useState(false);
  const [sent, setSent] = useState(false);
  const [url, setUrl] = useState("");
  const [opened, setOpened] = useState<"yes" | "blocked" | null>(null);
  const bound = () => ({ roundId: round.id, revision: round.revision, at: now() });
  const invitation = round.invitation;
  if (!invitation) return null;
  const destination = publishDestination(ROUND_PUBLIC_PLATFORM);
  const recorded = round.handoff?.postedAt;
  // Once posted or sent it is kept as it went out, so it cannot be reopened.
  const handedOver = Boolean(recorded || round.handoff?.sentAt);
  // One filled button in the card: a due check-in, else recording the public
  // post, else recording the message.
  const checkInDue = roundCheckInStates(round, controller.now).some(
    (item) => item.state === "due"
  );
  const postOpen = Boolean(invitation.publicPost) && !recorded;

  return (
    <>
      <Answers round={round} />
      <div className="mt-4 space-y-4">
        {invitation.publicPost && (
          <div className="rounded-lg border border-line/60 px-3 py-3">
            <CopyBlock
              label="Public post (X)"
              text={round.handoff?.postedText ?? invitation.publicPost}
              onCopied={() => controller.send({ type: "mark-copied", ...bound() })}
            />
            <p className="mt-3 text-xs text-neutral-400" role="status">
              {roundHandoffLabel(round)}
              {recorded && round.handoff?.postUrl && (
                <>
                  {" · "}
                  <a
                    href={round.handoff.postUrl}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className={`inline-flex items-center break-all font-medium text-accent-300 hover:text-accent-200 ${TOUCH_TARGET}`}
                  >
                    Open your post
                  </a>
                </>
              )}
            </p>
            {!recorded && (
              <>
                {destination && (
                  <div className="mt-2 flex flex-wrap items-center gap-3">
                    <Button
                      touch
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        // Recorded only when the browser really opened a tab.
                        if (!openInNewTab(destination)) return setOpened("blocked");
                        setOpened("yes");
                        controller.send({ type: "mark-opened", ...bound() });
                      }}
                    >
                      Open X
                    </Button>
                    {opened === "yes" && (
                      <span className="text-xs text-neutral-500" role="status">
                        X opened in a new tab. Paste the post there yourself. Opening X
                        posts nothing.
                      </span>
                    )}
                    {opened === "blocked" && (
                      <span className="text-xs text-amber-300" role="status">
                        Your browser blocked the new tab. Copy the post and open X manually.
                        Nothing was recorded as opened or posted.
                      </span>
                    )}
                  </div>
                )}
                <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
                  <div>
                    <label htmlFor="round-post-url" className={LABEL}>
                      Link to your post (optional)
                    </label>
                    <input
                      id="round-post-url"
                      className={INPUT}
                      inputMode="url"
                      value={url}
                      placeholder="https://"
                      onChange={(e) => setUrl(e.target.value)}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className={CHECK}>
                      <input
                        type="checkbox"
                        checked={posted}
                        onChange={(e) => setPosted(e.target.checked)}
                      />
                      I posted it myself
                    </label>
                    <Button
                      touch
                      size="sm"
                      variant={checkInDue ? "outline" : "primary"}
                      disabled={!posted}
                      onClick={() =>
                        controller.send({
                          type: "mark-posted",
                          confirmed: posted,
                          url,
                          ...bound(),
                        })
                      }
                    >
                      Record as posted
                    </Button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}
        <div className="rounded-lg border border-line/60 px-3 py-3">
          <CopyBlock label="One-to-one message" text={invitation.directMessage} />
          {round.handoff?.sentAt ? (
            <p className="mt-3 text-xs text-neutral-400" role="status">
              You recorded it as sent
            </p>
          ) : (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <label className={CHECK}>
                <input
                  type="checkbox"
                  checked={sent}
                  onChange={(e) => setSent(e.target.checked)}
                />
                I sent it myself
              </label>
              <Button
                touch
                size="sm"
                variant={checkInDue || postOpen ? "outline" : "primary"}
                disabled={!sent}
                onClick={() =>
                  controller.send({ type: "mark-sent", confirmed: sent, ...bound() })
                }
              >
                Record as sent
              </Button>
            </div>
          )}
        </div>
        {invitation.followUp && <CopyBlock label="Follow-up" text={invitation.followUp} />}
      </div>
      <CheckIns round={round} controller={controller} />
      <p className="mt-3 text-xs leading-relaxed text-neutral-500">
        To keep track of who you sent the message to, add them under People to contact.
        {handedOver
          ? " Only what you enter here is kept; PostBeacon does not know what happened after you copied this."
          : " Once you record that you posted or sent it, check-ins open here 24 and 72 hours later."}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {!handedOver && (
          <Button
            touch
            size="sm"
            variant="outline"
            onClick={() => controller.send({ type: "reopen", ...bound() })}
          >
            Reopen to edit
          </Button>
        )}
        <Button
          touch
          size="sm"
          variant="outline"
          onClick={() => controller.send({ type: "archive", ...bound() })}
        >
          Archive and start another
        </Button>
      </div>
    </>
  );
}

/**
 * One update becomes one invitation. The founder answers five questions, the
 * agent may draft the wording, and the founder posts and sends by hand.
 * Nothing here posts, messages or looks anyone up.
 */
export function RoundCard({
  controller,
  prefill,
  announce,
}: {
  controller: RoundController;
  /**
   * The founder's own sentence from the Agent surface's box, put into "What
   * changed" of the empty form. A new `count` is a new request; once an
   * invitation was started from it, it is not offered again.
   */
  prefill?: PrefillOffer;
  /** A verified task whose "Announce this" was pressed. A new `count` is a new press. */
  announce?: { taskId: string; count: number };
}) {
  const { round, archived, tasks } = controller;
  const [taskId, setTaskId] = useState("");
  // "Announce this" on a verified task: the task is chosen here, and the form
  // takes its summary as a suggestion. Nothing is started for the founder.
  const [announced, setAnnounced] = useState(0);
  if (announce && announce.count !== announced) {
    setAnnounced(announce.count);
    if (tasks.some((task) => task.id === announce.taskId)) setTaskId(announce.taskId);
  }
  const suggestions = roundPrefill({
    workspace: controller.workspace,
    profile: controller.profile,
    facts: controller.facts,
    ...(taskId ? { taskId } : {}),
  });

  return (
    <Card className="no-print mb-6 p-4 sm:p-5" id="round">
      <section aria-labelledby="round-title">
        <p className="text-[13px] font-semibold text-accent-300">Announce an update</p>
        <h2 id="round-title" className="mt-0.5 text-sm font-semibold text-neutral-100">
          {!round
            ? "Tell a few people what you just shipped"
            : round.status === "draft"
              ? "Review the invitation before you use it"
              : round.handoff?.postedAt || round.handoff?.sentAt
                ? "Handed over: record what you see"
                : "Ready: post and send it yourself"}
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-neutral-400">
          Say what changed, who should try it and what you want to hear back. You get one
          invitation to post and send by hand. PostBeacon posts nothing, sends nothing and
          looks nobody up. No channel ranking is needed for this.
        </p>

        {!round && (
          <AnswersForm
            key={archived.length}
            initial={EMPTY}
            prefill={suggestions}
            prefillKey={taskId}
            offer={prefill}
            idPrefix="round-new"
            submitLabel="Start invitation"
            productUrl={controller.productUrl}
            lastAnswers={reusableAnswers(controller.workspace.rounds)}
            onSubmit={(inputs) => {
              const refusal = controller.send({
                type: "start",
                id: newId(),
                at: now(),
                ...inputs,
                ...(taskId ? { originTaskId: taskId } : {}),
              });
              if (!refusal) setTaskId("");
            }}
          >
            {tasks.length > 0 && (
              <>
                <label htmlFor="round-task" className={LABEL}>
                  Does this announce a task you verified? (optional)
                </label>
                <select
                  id="round-task"
                  className={INPUT}
                  value={taskId}
                  onChange={(e) => setTaskId(e.target.value)}
                >
                  <option value="">Not linked to a task</option>
                  {tasks.map((task) => (
                    <option key={task.id} value={task.id}>
                      {task.title}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-neutral-500">
                  Verified by you. Not yet a public claim.
                </p>
              </>
            )}
          </AnswersForm>
        )}
        {round?.status === "draft" && (
          <DraftRound key={round.id} round={round} controller={controller} />
        )}
        {round?.status === "confirmed" && (
          <ConfirmedRound key={round.id} round={round} controller={controller} />
        )}

        {controller.message && (
          <p className="mt-3 text-xs leading-relaxed text-amber-300" role="alert">
            {controller.message}{" "}
            <button
              type="button"
              className={`inline-flex items-center underline ${TOUCH_TARGET}`}
              onClick={controller.dismissMessage}
            >
              Dismiss
            </button>
          </p>
        )}

        {archived.length > 0 && (
          <details className="mt-4">
            <summary className={`${SUMMARY} text-neutral-400`}>
              Earlier invitations ({archived.length})
            </summary>
            <ul className="mt-2 space-y-2">
              {[...archived].reverse().map((item) => (
                <li key={item.id} className="break-words text-xs text-neutral-400">
                  <span className="text-neutral-200">{item.change}</span>
                  {" · for "}
                  {item.audience}
                  {" · "}
                  {item.invitation?.publicPost
                    ? roundHandoffLabel(item)
                    : item.handoff?.sentAt
                      ? "You recorded it as sent"
                      : "One-to-one only"}
                  <CheckIns round={item} controller={controller} />
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
    </Card>
  );
}
