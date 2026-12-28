"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import {
  OUTREACH_HOLD_LABEL,
  OUTREACH_LIMITS,
  OUTREACH_STATUS_LABEL,
  awaitsDraft,
  outreachHold,
  outreachMessageHints,
  outreachMessageIssues,
} from "@/lib/outreach";
import type { OutreachController } from "@/hooks/useOutreach";
import type { OutreachContact, Round } from "@/lib/types";

const INPUT =
  "w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-neutral-100 placeholder:text-neutral-500 outline-none focus:border-accent-500 max-sm:min-h-11";
const LABEL = "mb-1 block text-xs font-medium text-neutral-400";

const TONE: Record<OutreachContact["status"], string> = {
  new: "border-line text-neutral-400",
  drafted: "border-amber-700/60 text-amber-300",
  sent: "border-accent-700/60 text-accent-300",
  replied: "border-emerald-700/60 text-emerald-300",
  "no-reply": "border-line text-neutral-500",
};

/**
 * Below the `sm` breakpoint every control on this card is at least 44 px tall;
 * from `sm` up the classes fall away and the desktop look is unchanged.
 */
const TAP = "max-sm:min-h-11";
const TAP_LINK = `${TAP} max-sm:inline-flex max-sm:items-center max-sm:px-1 underline`;
const TICK = `flex items-center gap-2 text-xs ${TAP} max-sm:[&>input]:size-5 max-sm:[&>input]:shrink-0`;
/** A summary keeps its marker, so it grows by padding: 16 px line + 2 × 14 px. */
const SUMMARY = "cursor-pointer text-xs max-sm:py-3.5";

/** What the founder recorded about the update itself, in the words the card uses. */
function roundRecord(round: Round): string {
  const { postedAt, sentAt } = round.handoff ?? {};
  return postedAt && sentAt
    ? "posted and sent"
    : postedAt
      ? "posted"
      : sentAt
        ? "sent"
        : "";
}

const newId = () =>
  `oc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const now = () => new Date().toISOString();

/** The founder's own report that this person was invited with a confirmed round. */
function InvitedLine({
  contact,
  controller,
  locked,
}: {
  contact: OutreachContact;
  controller: OutreachController;
  locked: boolean;
}) {
  // The yes covers one wording: the update as it reads at this revision.
  const [ticked, setTicked] = useState("");
  const [refusal, setRefusal] = useState("");
  const bound = { contactId: contact.id, revision: contact.revision, at: now() };
  const { round } = controller;
  const invited = contact.invitedRound;
  const canInvite = !locked && round && invited?.roundId !== round.id;
  const recorded = round ? roundRecord(round) : "";
  const wording = round ? `${round.id}:${round.revision}` : "";
  const sentMyself = Boolean(wording) && ticked === wording;
  // Offered only for the update this person was invited with, and only while
  // that update has no posted or sent record of its own.
  const canRecordRound = !locked && round && invited?.roundId === round.id && !recorded;
  if (!invited && !canInvite) return null;
  return (
    <div className="mt-3 space-y-2 text-xs leading-relaxed text-neutral-400">
      {invited && (
        <p className="break-words">
          You recorded inviting them on {new Date(invited.at).toLocaleDateString()} with: “
          {invited.change}”. PostBeacon sent nothing.{" "}
          <button
            type="button"
            className={TAP_LINK}
            onClick={() => controller.send({ type: "undo-invited", ...bound })}
          >
            Undo
          </button>
        </p>
      )}
      {canRecordRound && (
        <div className="rounded-lg border border-line/60 px-3 py-2.5">
          <p className="break-words">
            The update itself has no record yet, so its 24-hour and 72-hour check-ins have
            not started. If you sent its one-to-one message to this person yourself, you can
            record that here. It is the same record as on the Update to invitation card.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
            <label className={`${TICK} text-neutral-300`}>
              <input
                type="checkbox"
                checked={sentMyself}
                onChange={(e) => {
                  setTicked(e.target.checked ? wording : "");
                  setRefusal("");
                }}
              />
              I sent this update&apos;s message myself: record the update as sent
            </label>
            <Button
              size="sm"
              variant="outline"
              className={TAP}
              disabled={!sentMyself}
              onClick={() =>
                setRefusal(controller.recordRoundSent(contact.id, sentMyself) ?? "")
              }
            >
              Record the update as sent
            </Button>
          </div>
          {refusal && (
            <p className="mt-2 break-words text-amber-300" role="alert">
              {refusal}
            </p>
          )}
        </div>
      )}
      {invited && round && invited.roundId === round.id && recorded && (
        <p className="break-words text-neutral-500">
          The update itself is recorded as {recorded}. Its check-ins are on the Update to
          invitation card.
        </p>
      )}
      {canInvite && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1 break-words">
            Your confirmed update: “{round.change}”
          </span>
          <Button
            size="sm"
            variant="outline"
            className={TAP}
            onClick={() =>
              controller.send({ type: "mark-invited", roundId: round.id, ...bound })
            }
          >
            I invited them with this update
          </Button>
          <span className="basis-full text-neutral-500">
            {recorded
              ? `This notes the person only. The update itself is already recorded as ${recorded}.`
              : "This notes the person only. It does not record the update itself as posted or sent; you are asked about that separately, right after."}
          </span>
        </div>
      )}
    </div>
  );
}

/** A paused or "don't contact again" contact: kept, quiet, and no way to send. */
function HeldRow({
  contact,
  controller,
  hold,
}: {
  contact: OutreachContact;
  controller: OutreachController;
  hold: "paused" | "do-not-contact";
}) {
  const [confirmed, setConfirmed] = useState(false);
  const bound = { contactId: contact.id, revision: contact.revision, at: now() };
  return (
    <li className="rounded-lg border border-line/40 px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="rounded border border-line px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
          {OUTREACH_HOLD_LABEL[hold]}
        </span>
        <span className="min-w-0 flex-1 break-words text-sm text-neutral-400">
          {contact.label}
          {contact.sentAt && ` · ${OUTREACH_STATUS_LABEL[contact.status]}`}
        </span>
        {hold === "paused" && (
          <Button
            size="sm"
            className={TAP}
            variant="outline"
            onClick={() => controller.send({ type: "resume", ...bound })}
          >
            Resume
          </Button>
        )}
      </div>
      <p className="mt-1 break-words text-xs leading-relaxed text-neutral-500">
        {hold === "paused"
          ? "They stay on the list. This card asks for no draft for them until you resume."
          : "They stay on the list, marked. This card asks for no draft for them, and nothing can be recorded as sent or invited."}{" "}
        Their need: {contact.need}
      </p>
      <InvitedLine contact={contact} controller={controller} locked />
      {hold === "do-not-contact" && (
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <label className={`${TICK} text-neutral-400`}>
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            Yes, I may contact this person again
          </label>
          <Button
            size="sm"
            className={TAP}
            variant="outline"
            disabled={!confirmed}
            onClick={() => controller.send({ type: "allow-contact", confirmed, ...bound })}
          >
            Allow contact again
          </Button>
        </div>
      )}
    </li>
  );
}

/** Not now, or never again. The second needs an explicit yes. */
function HoldControls({
  contact,
  controller,
}: {
  contact: OutreachContact;
  controller: OutreachController;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const bound = { contactId: contact.id, revision: contact.revision, at: now() };
  return (
    <details className="mt-3">
      <summary className={`${SUMMARY} text-neutral-500`}>
        Not now, or don&apos;t contact again
      </summary>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Button
          size="sm"
          className={TAP}
          variant="outline"
          onClick={() => controller.send({ type: "pause", ...bound })}
        >
          Not now
        </Button>
        <label className={`${TICK} text-neutral-300`}>
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          Yes, don&apos;t contact this person again
        </label>
        <Button
          size="sm"
          className={TAP}
          variant="outline"
          disabled={!confirmed}
          onClick={() => controller.send({ type: "stop-contact", confirmed, ...bound })}
        >
          Don&apos;t contact again
        </Button>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-neutral-500">
        “Don&apos;t contact again” keeps them on the list, discards a waiting agent draft
        and this card stops asking the agent to draft for them. You can undo it. While the
        mark stands, adding the same link again, or the same label with no link, is refused.
        The same person under a different link or name is not recognised.
      </p>
    </details>
  );
}

function ContactRow({
  contact,
  controller,
}: {
  contact: OutreachContact;
  controller: OutreachController;
}) {
  const [text, setText] = useState(contact.message ?? "");
  const [confirmed, setConfirmed] = useState(false);
  const [reply, setReply] = useState("");
  const [copied, setCopied] = useState<"yes" | "blocked" | null>(null);
  const bound = { contactId: contact.id, revision: contact.revision, at: now() };
  const editable = contact.status === "new" || contact.status === "drafted";
  const dirty = text.trim() !== (contact.message ?? "");
  const issues =
    contact.message && editable
      ? outreachMessageIssues(contact.message, controller.facts, controller.profile)
      : [];
  const hints = editable
    ? outreachMessageHints(contact, controller.contacts, controller.facts)
    : [];
  const id = `outreach-${contact.id}`;
  const hold = outreachHold(contact);
  if (hold) return <HeldRow contact={contact} controller={controller} hold={hold} />;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(contact.message ?? "");
      setCopied("yes");
    } catch {
      setCopied("blocked");
    }
  };

  return (
    <li className="rounded-lg border border-line/60 px-3 py-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span
          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${TONE[contact.status]}`}
        >
          {OUTREACH_STATUS_LABEL[contact.status]}
        </span>
        <span className="min-w-0 flex-1 break-words text-sm font-medium text-neutral-100">
          {contact.label}
        </span>
        {contact.example && (
          <span className="text-[10px] uppercase tracking-wide text-neutral-500">
            Fictional
          </span>
        )}
      </div>
      <p className="mt-1 break-words text-xs leading-relaxed text-neutral-400">
        Their need: {contact.need}
      </p>
      {contact.url && (
        <a
          href={contact.url}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className={`mt-1 inline-block break-all text-xs font-medium text-accent-300 hover:text-accent-200 max-sm:inline-flex max-sm:items-center ${TAP}`}
        >
          Open where you will reply
        </a>
      )}

      {editable ? (
        <div className="mt-3">
          <label htmlFor={id} className={LABEL}>
            Your message
            {contact.messageSource === "agent" && " (drafted by the agent, edit freely)"}
          </label>
          <textarea
            id={id}
            className={INPUT}
            rows={4}
            maxLength={OUTREACH_LIMITS.message}
            value={text}
            placeholder="Write it yourself, or ask the agent to draft it."
            onChange={(e) => {
              setText(e.target.value);
              setConfirmed(false);
              setCopied(null);
            }}
          />
          {issues.length > 0 && !dirty && (
            <ul className="mt-2 space-y-1 text-xs text-amber-300" role="alert">
              {issues.map((issue) => (
                <li key={issue}>Fix before sending: {issue}</li>
              ))}
            </ul>
          )}
          {hints.length > 0 && !dirty && (
            <div role="note">
              <ul className="mt-2 space-y-1 text-xs text-neutral-400">
                {hints.map((hint) => (
                  <li key={hint}>Worth a look, your call: {hint}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {dirty && (
              <Button
                size="sm"
                className={TAP}
                disabled={!text.trim()}
                onClick={() =>
                  controller.send({ type: "edit-message", message: text, ...bound })
                }
              >
                Save message
              </Button>
            )}
            {!dirty && contact.message && issues.length === 0 && (
              <Button size="sm" variant="outline" className={TAP} onClick={copy}>
                Copy message
              </Button>
            )}
            <Button
              size="sm"
              className={TAP}
              variant="outline"
              onClick={() => controller.send({ type: "remove", ...bound })}
            >
              Remove
            </Button>
            {copied === "yes" && (
              <span className="text-xs text-emerald-300" role="status">
                Copied. Nothing was sent.
              </span>
            )}
            {copied === "blocked" && (
              <span className="text-xs text-amber-300" role="status">
                Copying was blocked. Select the text and copy it yourself.
              </span>
            )}
          </div>
          {!dirty && contact.message && issues.length === 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <label className={`${TICK} text-neutral-300`}>
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                I sent this message myself
              </label>
              <Button
                size="sm"
                className={TAP}
                disabled={!confirmed}
                onClick={() => controller.send({ type: "mark-sent", confirmed, ...bound })}
              >
                Record as sent
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-3">
          <p className="whitespace-pre-wrap break-words rounded-lg border border-line/60 bg-surface-2 px-3 py-2 text-xs leading-relaxed text-neutral-300">
            {contact.message}
          </p>
          {contact.status === "replied" && contact.reply && (
            <p className="mt-2 break-words text-xs text-emerald-300">
              What came back (your note): {contact.reply}
            </p>
          )}
          {(contact.status === "sent" || contact.status === "no-reply") && (
            <div className="mt-3">
              <label htmlFor={`${id}-reply`} className={LABEL}>
                What did they reply?
              </label>
              <input
                id={`${id}-reply`}
                className={INPUT}
                maxLength={OUTREACH_LIMITS.reply}
                value={reply}
                placeholder="In your own words. Leave empty if nothing came back."
                onChange={(e) => setReply(e.target.value)}
              />
              <div className="mt-2 flex flex-wrap gap-2">
                <Button
                  size="sm"
                  className={TAP}
                  disabled={reply.trim().length < 3}
                  onClick={() => controller.send({ type: "record-reply", reply, ...bound })}
                >
                  Record reply
                </Button>
                {contact.status === "sent" && (
                  <Button
                    size="sm"
                    className={TAP}
                    variant="outline"
                    onClick={() => controller.send({ type: "mark-no-reply", ...bound })}
                  >
                    No reply
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
      <InvitedLine contact={contact} controller={controller} locked={false} />
      <HoldControls contact={contact} controller={controller} />
    </li>
  );
}

/**
 * People the founder contacts personally. The agent drafts; the founder sends.
 * Nothing here posts, messages or looks anyone up.
 */
export function OutreachCard({ controller }: { controller: OutreachController }) {
  const [label, setLabel] = useState("");
  const [url, setUrl] = useState("");
  const [need, setNeed] = useState("");
  const { contacts, summary, suggestions } = controller;
  const waiting = contacts.filter(awaitsDraft).length;
  const full = contacts.length >= OUTREACH_LIMITS.contacts;

  const add = () => {
    const refusal = controller.send({
      type: "add",
      id: newId(),
      label,
      url,
      need,
      origin: "founder",
      ...(controller.demo ? { example: true } : {}),
      at: now(),
    });
    if (!refusal) {
      setLabel("");
      setUrl("");
      setNeed("");
    }
  };

  return (
    <Card className="no-print mb-6 p-4 sm:p-5" id="outreach">
      <section aria-labelledby="outreach-title">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent-300">
          People to contact
        </p>
        <h2 id="outreach-title" className="mt-0.5 text-sm font-semibold text-neutral-100">
          {summary.total === 0
            ? "Reach the people who already described this problem"
            : [
                `${summary.total} on the list`,
                `${summary.toReview} to review`,
                `${summary.awaiting} awaiting a reply`,
                `${summary.replied} replied`,
                ...(summary.paused ? [`${summary.paused} paused`] : []),
                ...(summary.stopped ? [`${summary.stopped} not to contact again`] : []),
              ].join(" · ")}
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-neutral-400">
          Add someone who said they need this. The agent drafts a short message from your
          verified facts; you send it yourself and record what came back. PostBeacon sends
          nothing and looks nobody up. The name and link stay in your project and are not
          sent to the model.
        </p>

        {suggestions.length > 0 && !full && (
          <div className="mt-3 rounded-lg border border-line/60 px-3 py-2.5">
            <p className="text-xs font-medium text-neutral-300">
              From your research: places where someone described the need
            </p>
            <ul className="mt-2 space-y-2">
              {suggestions.slice(0, 3).map((s) => (
                <li key={s.sourceId} className="flex flex-wrap items-start gap-2">
                  <span className="min-w-0 flex-1 break-words text-xs text-neutral-400">
                    {s.label}: “{s.need}”
                  </span>
                  <Button
                    size="sm"
                    className={TAP}
                    variant="outline"
                    onClick={() =>
                      controller.send({
                        type: "add",
                        id: newId(),
                        label: s.label,
                        url: s.url,
                        need: s.need,
                        origin: "research",
                        sourceId: s.sourceId,
                        at: now(),
                      })
                    }
                  >
                    Add to list
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {contacts.length > 0 && (
          <ol className="mt-4 space-y-2" aria-label="People to contact">
            {contacts.map((contact) => (
              <ContactRow
                key={`${contact.id}:${contact.revision}`}
                contact={contact}
                controller={controller}
              />
            ))}
          </ol>
        )}

        {waiting > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button
              size="sm"
              className={TAP}
              disabled={controller.drafting || !controller.canAskAgent}
              onClick={() => void controller.draft()}
            >
              {controller.drafting
                ? "Drafting…"
                : `Draft ${Math.min(waiting, OUTREACH_LIMITS.draftBatch)} message${Math.min(waiting, OUTREACH_LIMITS.draftBatch) === 1 ? "" : "s"}`}
            </Button>
            <span className="text-xs text-neutral-500">
              {controller.demo
                ? "Fictional example: no model is called."
                : controller.canAskAgent
                  ? "Uses 1 model request for the whole batch."
                  : "Sign in to have the agent draft, or write each message yourself."}
            </span>
          </div>
        )}

        {controller.message && (
          <p className="mt-3 text-xs leading-relaxed text-amber-300" role="alert">
            {controller.message}{" "}
            <button type="button" className={TAP_LINK} onClick={controller.dismissMessage}>
              Dismiss
            </button>
          </p>
        )}

        {!full && (
          <details className="mt-4" open={contacts.length === 0 || undefined}>
            <summary className={`${SUMMARY} font-medium text-accent-300`}>
              Add a person
            </summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="outreach-label" className={LABEL}>
                  Who (your own label)
                </label>
                <input
                  id="outreach-label"
                  className={INPUT}
                  maxLength={OUTREACH_LIMITS.label}
                  value={label}
                  placeholder="Founder asking in a forum thread"
                  onChange={(e) => setLabel(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="outreach-url" className={LABEL}>
                  Public link where you will reply (optional)
                </label>
                <input
                  id="outreach-url"
                  className={INPUT}
                  inputMode="url"
                  maxLength={OUTREACH_LIMITS.url}
                  value={url}
                  placeholder="https://"
                  onChange={(e) => setUrl(e.target.value)}
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="outreach-need" className={LABEL}>
                  What they said they need
                </label>
                <textarea
                  id="outreach-need"
                  className={INPUT}
                  rows={2}
                  maxLength={OUTREACH_LIMITS.need}
                  value={need}
                  placeholder="Their problem in a sentence. Do not paste private details."
                  onChange={(e) => setNeed(e.target.value)}
                />
              </div>
            </div>
            <div className="mt-3">
              <Button size="sm" variant="outline" className={TAP} onClick={add}>
                Add to list
              </Button>
            </div>
          </details>
        )}
      </section>
    </Card>
  );
}
