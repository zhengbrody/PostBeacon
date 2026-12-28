import {
  SCHEDULED_CHECKPOINTS,
  checkpointDueMs,
  type ScheduledCheckpoint,
} from "./checkpoints";
import { asRecord, asRecordList, asString, clipString } from "./coerce";
import { auditDraftSafety, platformCharLimit, type DraftSafetyCode } from "./contentSafety";
import { OUTREACH_LIMITS, outreachMessageIssues } from "./outreach";
import { normalizeTrackedUrl } from "./trackedUrl";
import type {
  Fact,
  ProductProfile,
  Round,
  RoundAvailability,
  RoundCheckIn,
  RoundInvitation,
  RoundStatus,
  WorkspaceState,
} from "./types";

/**
 * M28.1 — one round: a shipped change becomes one invitation to one group of
 * people, with one thing to try and one question. Pure domain rules:
 * normalization, the checks an invitation must clear, and the state machine.
 * A model may only supply the wording; every transition is made here.
 *
 * PostBeacon posts and sends nothing. "Copied", "opened", "posted" and "sent"
 * are the founder's own report, and only "posted" keeps a snapshot of the text.
 * What happened afterwards is also only what the founder enters at the 24h and
 * 72h check-ins: it is shown as entered and never judged here.
 */

/** The public post is written for one platform, so its length rule is exact. */
export const ROUND_PUBLIC_PLATFORM = "twitter";

export const ROUND_LIMITS = {
  rounds: 10,
  change: 400,
  audience: 160,
  tryAction: 160,
  question: 200,
  publicPost: platformCharLimit(ROUND_PUBLIC_PLATFORM) ?? 280,
  directMessage: OUTREACH_LIMITS.message,
  followUp: OUTREACH_LIMITS.message,
  factIds: 6,
  earlyNotes: 3,
  checkInNote: 500,
  checkInCount: 1_000_000,
} as const;

export const ROUND_AVAILABILITY_LABEL: Record<RoundAvailability, string> = {
  "code-complete": "Code complete",
  "self-checked": "I checked it myself",
  public: "Public",
  "customer-used": "Used by a customer",
};

export const ROUND_STATUS_LABEL: Record<RoundStatus, string> = {
  draft: "Draft",
  confirmed: "Ready to send",
  archived: "Archived",
};

const AVAILABILITIES = Object.keys(ROUND_AVAILABILITY_LABEL) as RoundAvailability[];
const STATUSES = Object.keys(ROUND_STATUS_LABEL) as RoundStatus[];
/** A post may be saved longer than it can be posted; it cannot be confirmed. */
const POST_DRAFT_MAX = 2_000;
const INVITATION_FIELDS = ["publicPost", "directMessage", "followUp"] as const;
export type RoundInvitationField = (typeof INVITATION_FIELDS)[number];

/** Only a change people can reach may be offered to try, or posted about. */
export function roundIsPublic(availability: RoundAvailability): boolean {
  return availability === "public" || availability === "customer-used";
}

const validTime = (value: unknown): value is string =>
  typeof value === "string" && !Number.isNaN(Date.parse(value));

/* -------------------------------- check-ins -------------------------------- */

/**
 * The moment the founder first recorded handing the round over: posting the
 * public post or sending the one-to-one message, whichever was recorded first.
 * Both check-ins count from here, so a later record never moves the clock.
 * The one exception is a time that cannot be real (see `handoffImplausible`).
 */
export function roundHandedOverAt(round: Pick<Round, "handoff">): string | undefined {
  return [round.handoff?.postedAt, round.handoff?.sentAt]
    .filter(validTime)
    .sort((a, b) => Date.parse(a) - Date.parse(b))[0];
}

/** How far ahead of a later record a handoff must lie before it is not believed. */
export const HANDOFF_IMPLAUSIBLE_MS = 30 * 24 * 3_600_000;

/**
 * True when the recorded handoff cannot be real as seen from `atMs`, the time
 * of a later record: it lies more than 30 days ahead of it, which keeps both
 * check-ins closed ten times longer than they run. Two devices that disagree
 * by hours or days are not told apart, so anything nearer is kept. It is also
 * kept when a check-in was already recorded against it, and when the later
 * record is older than the confirmation, because the handoff came after that.
 */
function handoffImplausible(
  round: Pick<Round, "handoff" | "checkIns" | "confirmedAt">,
  atMs: number
): boolean {
  const handedOverAt = roundHandedOverAt(round);
  return (
    handedOverAt !== undefined &&
    !round.checkIns?.length &&
    validTime(round.confirmedAt) &&
    atMs >= Date.parse(round.confirmedAt) &&
    Date.parse(handedOverAt) - atMs > HANDOFF_IMPLAUSIBLE_MS
  );
}

/** True while the next handoff or early-note record would restart the count. */
export function roundClockAhead(
  round: Pick<Round, "handoff" | "checkIns" | "confirmedAt">,
  now: Date
): boolean {
  return handoffImplausible(round, now.getTime());
}

/** A count the founder observed. Anything else is "not entered", never zero. */
const observedCount = (value: unknown): number | undefined =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= 0 &&
  value <= ROUND_LIMITS.checkInCount
    ? value
    : undefined;

type Observation = Pick<RoundCheckIn, "replies" | "tried" | "note" | "notChecked">;

/**
 * A count as the founder typed it: plain digits, with commas or spaces between
 * thousands. A sign, a decimal or any other notation is not a count, and is
 * refused where it is typed instead of being read as some other number.
 */
export function parseCheckInCount(
  text: string
): { ok: true; value?: number } | { ok: false } {
  const typed = text.trim();
  if (!typed) return { ok: true };
  if (!/^\d+$|^\d{1,3}(?:[,\s]\d{3})+$/.test(typed)) return { ok: false };
  const value = observedCount(Number(typed.replace(/[,\s]/g, "")));
  return value === undefined ? { ok: false } : { ok: true, value };
}

/** What was entered, or nothing at all when every field is empty. */
function observation(raw: Record<string, unknown>): Observation | undefined {
  const replies = observedCount(raw.replies);
  const tried = observedCount(raw.tried);
  const note = clipString(raw.note, ROUND_LIMITS.checkInNote);
  if (replies === undefined && tried === undefined && !note) return undefined;
  return {
    ...(replies === undefined ? {} : { replies }),
    ...(tried === undefined ? {} : { tried }),
    ...(note ? { note } : {}),
  };
}

const earlyCount = (checkIns: RoundCheckIn[]) =>
  checkIns.filter((entry) => entry.checkpoint === "early").length;

/**
 * Why an entry may not be added at `at`, or "" when it may. One rule for the
 * command and for loading, so saved JSON holds only what the machine allows.
 */
function checkInRefusal(
  checkpoint: unknown,
  at: string,
  handedOverAt: string,
  existing: RoundCheckIn[]
): string {
  const when = Date.parse(at);
  if (checkpoint === "early") {
    if (when >= checkpointDueMs(handedOverAt, "24h"))
      return "The 24h check-in is open now. Record what you saw there.";
    if (earlyCount(existing) >= ROUND_LIMITS.earlyNotes)
      return `You saved ${ROUND_LIMITS.earlyNotes} early notes. The next entry is the 24h check-in.`;
    return "";
  }
  const scheduled = SCHEDULED_CHECKPOINTS.find((value) => value === checkpoint);
  if (!scheduled) return STALE;
  if (existing.some((entry) => entry.checkpoint === scheduled))
    return `The ${scheduled} check-in is already recorded. It is kept as you entered it.`;
  if (when < checkpointDueMs(handedOverAt, scheduled))
    return scheduled === "24h"
      ? "The 24h check-in is not open yet. Until then you can save an early note."
      : "The 72h check-in is not open yet.";
  return "";
}

function normalizeCheckIns(raw: unknown, handedOverAt: string | undefined) {
  const kept: RoundCheckIn[] = [];
  if (!handedOverAt) return kept;
  for (const item of asRecordList(raw)) {
    // "Not checked" is kept only when nothing was entered: an observation wins.
    const seen =
      observation(item) ??
      (item.notChecked === true && item.checkpoint !== "early"
        ? { notChecked: true as const }
        : undefined);
    if (
      !seen ||
      !validTime(item.recordedAt) ||
      checkInRefusal(item.checkpoint, item.recordedAt, handedOverAt, kept)
    )
      continue;
    kept.push({
      checkpoint: item.checkpoint as RoundCheckIn["checkpoint"],
      recordedAt: item.recordedAt,
      ...seen,
    });
  }
  return kept;
}

export interface RoundCheckInState {
  checkpoint: ScheduledCheckpoint;
  state: "not-due" | "due" | "recorded";
  dueAt: string;
  /** Milliseconds until it opens; 0 once it has. */
  msLeft: number;
  entry?: RoundCheckIn;
}

/**
 * Where the 24h and 72h check-ins stand at `now`. Empty until the founder
 * recorded handing the round over: there is no clock before that.
 */
export function roundCheckInStates(
  round: Pick<Round, "handoff" | "checkIns">,
  now: Date
): RoundCheckInState[] {
  const handedOverAt = roundHandedOverAt(round);
  if (!handedOverAt) return [];
  return SCHEDULED_CHECKPOINTS.map((checkpoint) => {
    const dueMs = checkpointDueMs(handedOverAt, checkpoint);
    const entry = round.checkIns?.find((item) => item.checkpoint === checkpoint);
    const msLeft = Math.max(0, dueMs - now.getTime());
    return {
      checkpoint,
      state: entry ? "recorded" : msLeft > 0 ? "not-due" : "due",
      dueAt: new Date(dueMs).toISOString(),
      msLeft,
      ...(entry ? { entry } : {}),
    };
  });
}

/** One entry exactly as the founder left it; an empty number reads "not entered". */
export function roundCheckInSummary(entry: RoundCheckIn): string {
  // Closed without looking: nothing was observed, which is not the same as zero.
  if (entry.notChecked) return "Not checked";
  const shown = (value: number | undefined) => value ?? "not entered";
  return [
    `Replies: ${shown(entry.replies)}`,
    `Tried it: ${shown(entry.tried)}`,
    ...(entry.note ? [`Note: ${entry.note.replace(/\s+/g, " ")}`] : []),
  ].join(" · ");
}

/* ------------------------------ normalization ------------------------------ */

function normalizeInvitation(
  raw: unknown,
  availability: RoundAvailability
): RoundInvitation | undefined {
  const item = asRecord(raw);
  const directMessage = clipString(item.directMessage, ROUND_LIMITS.directMessage).trim();
  if (!directMessage) return undefined;
  // Kept whole up to what the machine accepts: an over-long post is the
  // founder's to shorten, never cut on load.
  const publicPost = clipString(item.publicPost, POST_DRAFT_MAX).trim();
  const followUp = clipString(item.followUp, ROUND_LIMITS.followUp).trim();
  return {
    ...(publicPost && roundIsPublic(availability) ? { publicPost } : {}),
    directMessage,
    ...(followUp ? { followUp } : {}),
    source: item.source === "agent" ? "agent" : "founder",
    factIds: Array.isArray(item.factIds)
      ? item.factIds
          .filter((id): id is string => typeof id === "string" && id.length <= 60)
          .slice(0, ROUND_LIMITS.factIds)
      : [],
  };
}

/** Persisted JSON → rounds the machine could have produced; the rest is dropped. */
export function normalizeRounds(raw: unknown): Round[] {
  const seen = new Set<string>();
  const rounds: Round[] = [];
  for (const item of asRecordList(raw)) {
    const id = clipString(item.id, 80).trim();
    const change = clipString(item.change, ROUND_LIMITS.change).trim();
    const audience = clipString(item.audience, ROUND_LIMITS.audience).trim();
    const tryAction = clipString(item.tryAction, ROUND_LIMITS.tryAction).trim();
    const question = clipString(item.question, ROUND_LIMITS.question).trim();
    const availability = AVAILABILITIES.find((value) => value === item.availability);
    if (
      !id ||
      seen.has(id) ||
      !change ||
      !audience ||
      !tryAction ||
      !question ||
      !availability ||
      !validTime(item.createdAt)
    )
      continue;
    seen.add(id);
    const invitation = normalizeInvitation(item.invitation, availability);
    let status = STATUSES.find((value) => value === item.status) ?? "draft";
    // A state the machine could not have produced is downgraded, never trusted.
    if (status === "confirmed" && (!invitation || !validTime(item.confirmedAt)))
      status = "draft";
    if (status === "archived" && !validTime(item.archivedAt)) status = "draft";
    const wasConfirmed = validTime(item.confirmedAt) && Boolean(invitation);
    const handoffRaw = asRecord(item.handoff);
    const postedText = clipString(handoffRaw.postedText, ROUND_LIMITS.publicPost).trim();
    const posted =
      wasConfirmed &&
      status !== "draft" &&
      roundIsPublic(availability) &&
      validTime(handoffRaw.postedAt) &&
      // The record is the post as confirmed; any other text was not made here.
      postedText === invitation?.publicPost;
    const postUrl = normalizeTrackedUrl(asString(handoffRaw.postUrl));
    const handoff =
      wasConfirmed && status !== "draft"
        ? {
            ...(validTime(handoffRaw.copiedAt) ? { copiedAt: handoffRaw.copiedAt } : {}),
            ...(validTime(handoffRaw.openedAt) ? { openedAt: handoffRaw.openedAt } : {}),
            ...(posted
              ? {
                  postedAt: handoffRaw.postedAt as string,
                  postedText,
                  ...(postUrl ? { postUrl } : {}),
                }
              : {}),
            ...(validTime(handoffRaw.sentAt) ? { sentAt: handoffRaw.sentAt } : {}),
          }
        : {};
    const checkIns = normalizeCheckIns(item.checkIns, roundHandedOverAt({ handoff }));
    const origin = asRecord(item.origin);
    const taskId = clipString(origin.taskId, 80).trim();
    const taskTitle = clipString(origin.taskTitle, 240).trim();
    rounds.push({
      id,
      revision:
        typeof item.revision === "number" &&
        Number.isFinite(item.revision) &&
        item.revision >= 0
          ? Math.floor(item.revision)
          : 0,
      status,
      change,
      availability,
      audience,
      tryAction,
      question,
      ...(invitation ? { invitation } : {}),
      ...(status !== "draft" && wasConfirmed
        ? {
            frozenFacts: asRecordList(item.frozenFacts)
              .map((fact) => ({
                id: clipString(fact.id, 60),
                claim: clipString(fact.claim, 400),
              }))
              .filter((fact) => fact.id && fact.claim)
              .slice(0, ROUND_LIMITS.factIds),
          }
        : {}),
      ...(origin.kind === "weekly-task" && taskId && taskTitle
        ? { origin: { kind: "weekly-task" as const, taskId, taskTitle } }
        : {}),
      ...(Object.keys(handoff).length ? { handoff } : {}),
      ...(checkIns.length ? { checkIns } : {}),
      createdAt: item.createdAt as string,
      updatedAt: validTime(item.updatedAt) ? item.updatedAt : (item.createdAt as string),
      ...(status !== "draft" && wasConfirmed
        ? { confirmedAt: item.confirmedAt as string }
        : {}),
      ...(status === "archived" ? { archivedAt: item.archivedAt as string } : {}),
    });
  }
  // At most one round is open: an older open round a bad save left behind is dropped.
  const lastOpen = rounds.findLast((round) => round.status !== "archived");
  const archived = rounds
    .filter((round) => round.status === "archived")
    .slice(-(ROUND_LIMITS.rounds - (lastOpen ? 1 : 0)));
  return rounds.filter((round) => round === lastOpen || archived.includes(round));
}

/* --------------------------------- checks --------------------------------- */

const PLACEHOLDER = /\[[^\]\n]{1,40}\]|\{\{?[^}\n]{1,40}\}?\}|<(name|first ?name|handle)>/i;

export interface RoundIssue {
  field: RoundInvitationField;
  issue: string;
}

/** A piece that denies the availability the founder gave the round. */
const SAYS_NOT_PUBLIC =
  /(?:\bnot|n['\u2019]t)\s+(?:yet\s+)?(?:public|released|launched|live\s+yet)\b/i;

/**
 * Why an invitation may not be confirmed or recorded as posted. The same
 * deterministic truth check as every other draft: the public post in the
 * project's publisher voice with its platform's length rule, the personal
 * messages in the founder's own voice.
 */
export function roundIssues(
  round: Pick<Round, "invitation" | "availability">,
  facts: Fact[],
  profile: ProductProfile | null
): RoundIssue[] {
  const invitation = round.invitation;
  if (!invitation)
    return [{ field: "directMessage", issue: "Write the invitation first." }];
  const issues: RoundIssue[] = [];
  const add = (field: RoundInvitationField, list: string[]) => {
    for (const issue of new Set(list)) issues.push({ field, issue });
  };
  const contradiction = (text: string) =>
    roundIsPublic(round.availability) && SAYS_NOT_PUBLIC.test(text)
      ? ["This says the change is not public, but you marked it as public."]
      : [];
  if (invitation.publicPost) {
    const post = invitation.publicPost;
    const found: string[] = contradiction(post);
    if (!roundIsPublic(round.availability))
      found.push("This change is not public yet, so it cannot be posted about.");
    if (PLACEHOLDER.test(post))
      found.push("Replace the placeholder with real words before posting.");
    if (profile)
      for (const issue of auditDraftSafety(
        { hook: "", body: post },
        facts,
        profile,
        ROUND_PUBLIC_PLATFORM
      ).issues)
        if (issue.code !== "over-limit") found.push(issue.title);
    // One post, not a thread: the limit holds whatever the paragraphs look like.
    if (post.length > ROUND_LIMITS.publicPost)
      found.push(
        `Shorten the post to ${ROUND_LIMITS.publicPost} characters. It is ${post.length} now.`
      );
    add("publicPost", found);
  }
  // "It is not public yet" is the round's own stated availability, not an
  // invented product limitation.
  const ignore: DraftSafetyCode[] = roundIsPublic(round.availability)
    ? []
    : ["unsupported-limitation"];
  add("directMessage", [
    ...contradiction(invitation.directMessage),
    ...outreachMessageIssues(invitation.directMessage, facts, profile, ignore),
  ]);
  if (invitation.followUp)
    add("followUp", [
      ...contradiction(invitation.followUp),
      ...outreachMessageIssues(invitation.followUp, facts, profile, ignore),
    ]);
  return issues;
}

/* ------------------------------ state machine ------------------------------ */

export interface RoundInputs {
  change: string;
  availability: RoundAvailability;
  audience: string;
  tryAction: string;
  question: string;
}

type Bound = { roundId: string; revision: number; at: string };
export type RoundCommand =
  | ({ type: "start"; id: string; at: string; originTaskId?: string } & RoundInputs)
  /** `discardInvitation` is the founder's yes to losing wording already written. */
  | ({ type: "edit-inputs"; discardInvitation: boolean } & RoundInputs & Bound)
  | ({
      type: "invitation-received";
      /** The product version the wording was requested for. */
      contextKey: string;
      publicPost?: string;
      directMessage: string;
      followUp?: string;
      factIds: string[];
    } & Bound)
  | ({ type: "edit-invitation"; field: RoundInvitationField; text: string } & Bound)
  | ({ type: "confirm"; confirmed: boolean } & Bound)
  | ({ type: "reopen" } & Bound)
  | ({ type: "mark-copied" } & Bound)
  | ({ type: "mark-opened" } & Bound)
  | ({ type: "mark-posted"; confirmed: boolean; url?: string } & Bound)
  /** The founder's yes that they sent the one-to-one message themselves. */
  | ({ type: "mark-sent"; confirmed: boolean } & Bound)
  /** What the founder saw. An absent number is "not entered"; 0 is an observed zero. */
  | ({
      type: "record-check-in";
      checkpoint: RoundCheckIn["checkpoint"];
      replies?: number;
      tried?: number;
      note?: string;
      /** "I didn't check": closes a 24h or 72h check-in with no observation. */
      notChecked?: boolean;
    } & Bound)
  | ({ type: "archive" } & Bound);

export interface RoundContext {
  facts: Fact[];
  profile: ProductProfile | null;
  /** Fingerprint of the product version right now (see weeklyTaskContext). */
  contextKey: string;
}

type RoundSlice = Pick<WorkspaceState, "rounds" | "weeklyTask" | "weeklyTaskHistory">;
export type RoundResult =
  { ok: true; next: Pick<WorkspaceState, "rounds"> } | { ok: false; refusal: string };

const refuse = (refusal: string): RoundResult => ({ ok: false, refusal });
const STALE =
  "This invitation changed since that action was started. Review it and try again.";

/** The one round that is not archived, if any. */
export function activeRound(rounds: Round[] | undefined): Round | undefined {
  return rounds?.findLast((round) => round.status !== "archived");
}

function cleanInputs(inputs: RoundInputs): RoundInputs | string {
  const change = inputs.change.trim().slice(0, ROUND_LIMITS.change);
  const audience = inputs.audience.trim().slice(0, ROUND_LIMITS.audience);
  const tryAction = inputs.tryAction.trim().slice(0, ROUND_LIMITS.tryAction);
  const question = inputs.question.trim().slice(0, ROUND_LIMITS.question);
  if (change.length < 8) return "Say what changed, in a sentence.";
  if (!AVAILABILITIES.includes(inputs.availability))
    return "Say how far the change is: code complete, checked by you, public or used.";
  if (audience.length < 3) return "Say who should try it.";
  if (tryAction.length < 3) return "Say the one thing they can try.";
  if (question.length < 3) return "Say the one thing you want to hear back.";
  return { change, availability: inputs.availability, audience, tryAction, question };
}

/** A verified weekly task the founder may announce, by id. */
function verifiedTaskTitle(workspace: RoundSlice, taskId: string): string | undefined {
  const current = workspace.weeklyTask;
  if (current?.id === taskId && current.status === "verified")
    return current.proposal?.title;
  return workspace.weeklyTaskHistory?.find(
    (record) => record.id === taskId && record.outcome === "verified"
  )?.title;
}

export function applyRoundCommand(
  workspace: RoundSlice,
  command: RoundCommand,
  context: RoundContext
): RoundResult {
  const list = workspace.rounds ?? [];
  if (!validTime(command.at)) return refuse("That action has no valid time.");

  if (command.type === "start") {
    if (activeRound(list))
      return refuse("One invitation is already open. Finish or archive it first.");
    if (!command.id.trim() || list.some((round) => round.id === command.id))
      return refuse(STALE);
    const inputs = cleanInputs(command);
    if (typeof inputs === "string") return refuse(inputs);
    let origin: Round["origin"];
    if (command.originTaskId) {
      const taskTitle = verifiedTaskTitle(workspace, command.originTaskId);
      if (!taskTitle)
        return refuse("Only a task you marked verified can be announced from here.");
      origin = { kind: "weekly-task", taskId: command.originTaskId, taskTitle };
    }
    const round: Round = {
      id: command.id.trim().slice(0, 80),
      revision: 0,
      status: "draft",
      ...inputs,
      ...(origin ? { origin } : {}),
      createdAt: command.at,
      updatedAt: command.at,
    };
    return { ok: true, next: { rounds: [...list, round].slice(-ROUND_LIMITS.rounds) } };
  }

  const current = list.find((round) => round.id === command.roundId);
  if (!current || current.revision !== command.revision) return refuse(STALE);
  // What happened after an invitation went out can still be recorded once it is
  // archived; nothing else about an archived invitation changes.
  if (current.status === "archived" && command.type !== "record-check-in")
    return refuse("This invitation is archived.");
  const replace = (patch: Partial<Round>): RoundResult => ({
    ok: true,
    next: {
      rounds: list.map((round) =>
        round.id === current.id
          ? {
              ...round,
              ...patch,
              revision: round.revision + 1,
              // A device whose clock is behind never makes the round look older.
              updatedAt:
                Date.parse(command.at) < Date.parse(round.updatedAt)
                  ? round.updatedAt
                  : command.at,
            }
          : round
      ),
    },
  });
  const posted = Boolean(current.handoff?.postedAt);
  const draft = current.status === "draft";
  const NOT_DRAFT = "This invitation is confirmed. Reopen it to change it.";
  const NO_PROFILE =
    "Analyze your product first. The wording is checked against its facts.";
  // A handoff time that cannot be real is brought to the moment of this record,
  // and the 24h and 72h count starts there. It happens only when a handoff or a
  // check-in is recorded; a refused command changes nothing.
  const atMs = Date.parse(command.at);
  const handoff =
    current.handoff && handoffImplausible(current, atMs)
      ? {
          ...current.handoff,
          ...(current.handoff.postedAt ? { postedAt: command.at } : {}),
          ...(current.handoff.sentAt ? { sentAt: command.at } : {}),
        }
      : current.handoff;
  // Check-ins count from the first handoff recorded. A second record carrying
  // an earlier time is kept at that first moment, so the clock never moves back
  // and no entry already made falls outside its window.
  const firstHandoff = roundHandedOverAt({ handoff });
  const handoffTime =
    firstHandoff && atMs < Date.parse(firstHandoff) ? firstHandoff : command.at;

  switch (command.type) {
    case "edit-inputs": {
      if (!draft) return refuse(NOT_DRAFT);
      const inputs = cleanInputs(command);
      if (typeof inputs === "string") return refuse(inputs);
      if (current.invitation && !command.discardInvitation)
        return refuse(
          "Changing these details discards the wording already written. Confirm that first."
        );
      return replace({ ...inputs, invitation: undefined });
    }
    case "invitation-received": {
      if (!draft) return refuse(NOT_DRAFT);
      if (!context.contextKey || command.contextKey !== context.contextKey)
        return refuse(
          "Your product facts or goal changed after this wording was requested, so it was not used. Ask for it again."
        );
      // Agent wording must not overwrite words the founder wrote meanwhile.
      if (current.invitation?.source === "founder")
        return refuse("You edited this invitation yourself, so the draft was not applied.");
      const directMessage = command.directMessage.trim();
      if (!directMessage) return refuse("The draft came back empty. Ask for it again.");
      const publicPost = command.publicPost?.trim() ?? "";
      const followUp = command.followUp?.trim() ?? "";
      if (
        directMessage.length > ROUND_LIMITS.directMessage ||
        followUp.length > ROUND_LIMITS.followUp
      )
        return refuse("The draft came back too long. Ask for it again.");
      const known = new Set(context.facts.map((fact) => fact.id));
      return replace({
        invitation: {
          // A post about a change nobody can reach is never kept. One that is
          // too long is kept for the founder to shorten; it cannot be confirmed.
          ...(publicPost && roundIsPublic(current.availability) ? { publicPost } : {}),
          directMessage,
          ...(followUp ? { followUp } : {}),
          source: "agent",
          factIds: command.factIds
            .filter((id) => known.has(id))
            .slice(0, ROUND_LIMITS.factIds),
        },
      });
    }
    case "edit-invitation": {
      if (!draft) return refuse(NOT_DRAFT);
      if (!INVITATION_FIELDS.includes(command.field)) return refuse(STALE);
      const text = command.text.trim();
      if (command.field === "publicPost" && text && !roundIsPublic(current.availability))
        return refuse("This change is not public yet, so it cannot be posted about.");
      if (command.field === "directMessage" && !text)
        return refuse("The one-to-one message cannot be empty.");
      const limit =
        command.field === "publicPost" ? POST_DRAFT_MAX : ROUND_LIMITS[command.field];
      if (text.length > limit) return refuse(`Keep it under ${limit} characters.`);
      const base: RoundInvitation = current.invitation ?? {
        directMessage: "",
        source: "founder",
        factIds: [],
      };
      const next: RoundInvitation = { ...base, source: "founder", [command.field]: text };
      if (!text) delete next[command.field as "publicPost" | "followUp"];
      if (!next.directMessage)
        return refuse("Write the one-to-one message first; the rest is optional.");
      return replace({ invitation: next });
    }
    case "confirm": {
      if (!draft) return refuse("This invitation is already confirmed.");
      if (!current.invitation) return refuse("Write the invitation first.");
      if (!command.confirmed)
        return refuse("Confirm that you read every word. You are the one sending it.");
      if (!context.profile) return refuse(NO_PROFILE);
      const issues = roundIssues(current, context.facts, context.profile);
      if (issues.length) return refuse(`Fix this first: ${issues[0].issue}`);
      const claims = new Map(context.facts.map((fact) => [fact.id, fact.claim]));
      return replace({
        status: "confirmed",
        confirmedAt: command.at,
        frozenFacts: current.invitation.factIds.flatMap((id) => {
          const claim = claims.get(id);
          return claim ? [{ id, claim }] : [];
        }),
      });
    }
    case "reopen":
      if (draft) return refuse("This invitation is already open for changes.");
      if (posted)
        return refuse("This was recorded as posted. It is kept as it was posted.");
      if (current.handoff?.sentAt)
        return refuse("This was recorded as sent. It is kept as it was sent.");
      return replace({
        status: "draft",
        confirmedAt: undefined,
        frozenFacts: undefined,
        handoff: undefined,
      });
    case "mark-copied":
    case "mark-opened": {
      if (draft) return refuse("Confirm the invitation before you use it.");
      const key = command.type === "mark-copied" ? "copiedAt" : "openedAt";
      // The first time is the record; a repeat changes nothing.
      if (current.handoff?.[key]) return { ok: true, next: { rounds: list } };
      return replace({ handoff: { ...current.handoff, [key]: command.at } });
    }
    case "mark-posted": {
      if (draft) return refuse("Confirm the invitation before you record it as posted.");
      if (posted) return refuse("This is already recorded as posted.");
      const post = current.invitation?.publicPost;
      if (!post || !roundIsPublic(current.availability))
        return refuse("There is no public post in this invitation.");
      if (!command.confirmed)
        return refuse("Confirm that you posted it yourself. PostBeacon posts nothing.");
      if (!context.profile) return refuse(NO_PROFILE);
      const postUrl = normalizeTrackedUrl(command.url);
      if (command.url?.trim() && !postUrl)
        return refuse("Use a full link starting with https://, or leave it empty.");
      const issues = roundIssues(current, context.facts, context.profile).filter(
        (item) => item.field === "publicPost"
      );
      if (issues.length) return refuse(`Fix this first: ${issues[0].issue}`);
      return replace({
        handoff: {
          ...handoff,
          postedAt: handoffTime,
          postedText: post,
          ...(postUrl ? { postUrl } : {}),
        },
      });
    }
    case "mark-sent": {
      if (draft) return refuse("Confirm the invitation before you record it as sent.");
      if (current.handoff?.sentAt) return refuse("This is already recorded as sent.");
      if (!command.confirmed)
        return refuse("Confirm that you sent it yourself. PostBeacon sends nothing.");
      if (!context.profile) return refuse(NO_PROFILE);
      const issues = roundIssues(current, context.facts, context.profile).filter(
        (item) => item.field === "directMessage"
      );
      if (issues.length) return refuse(`Fix this first: ${issues[0].issue}`);
      return replace({ handoff: { ...handoff, sentAt: handoffTime } });
    }
    case "record-check-in": {
      const handedOverAt = roundHandedOverAt({ handoff });
      if (!handedOverAt)
        return refuse(
          "Record that you posted or sent it first. Check-ins count from that moment."
        );
      const existing = current.checkIns ?? [];
      const blocked = checkInRefusal(
        command.checkpoint,
        command.at,
        handedOverAt,
        existing
      );
      if (blocked) return refuse(blocked);
      for (const value of [command.replies, command.tried])
        if (value !== undefined && observedCount(value) === undefined)
          return refuse("Use whole numbers, or leave a number empty.");
      const entered = observation({ ...command });
      if (command.notChecked) {
        if (command.checkpoint === "early")
          return refuse("An early note needs something you saw.");
        if (entered)
          return refuse(
            'You entered what you saw, so save it as the check-in. "I didn\'t check" records no observation.'
          );
      }
      const seen: Observation | undefined = command.notChecked
        ? { notChecked: true }
        : entered;
      if (!seen)
        return refuse(
          command.checkpoint === "early"
            ? "Enter what you saw. An empty number stays unknown."
            : 'Enter what you saw, or choose "Nothing yet" or "I didn\'t check". An empty number stays unknown.'
        );
      // Appended, never replaced: an entry stays as the founder recorded it.
      return replace({
        handoff,
        checkIns: [
          ...existing,
          { checkpoint: command.checkpoint, recordedAt: command.at, ...seen },
        ],
      });
    }
    case "archive":
      // An unconfirmed draft is not a record worth keeping.
      if (draft)
        return { ok: true, next: { rounds: list.filter((r) => r.id !== current.id) } };
      return replace({ status: "archived", archivedAt: command.at });
  }
}

/* ------------------------------ derived views ------------------------------ */

/** Verified weekly tasks a new round may announce, newest first. */
export function announceableTasks(
  workspace: Pick<WorkspaceState, "weeklyTask" | "weeklyTaskHistory">
): { id: string; title: string }[] {
  const current = workspace.weeklyTask;
  const tasks =
    current?.status === "verified" && current.proposal?.title
      ? [{ id: current.id, title: current.proposal.title }]
      : [];
  for (const record of [...(workspace.weeklyTaskHistory ?? [])].reverse())
    if (record.outcome === "verified" && !tasks.some((task) => task.id === record.id))
      tasks.push({ id: record.id, title: record.title });
  return tasks.slice(0, 5);
}

/** Where the public handoff stands, in the founder's own reported steps. */
export function roundHandoffLabel(round: Round): string {
  if (round.handoff?.postedAt) return "You recorded it as posted";
  if (round.handoff?.openedAt) return "X opened, not recorded as posted";
  if (round.handoff?.copiedAt) return "Copied, not recorded as posted";
  return "Not copied yet";
}

/** Fictional wording for the example project. Written by code; no model is called. */
export function exampleRoundInvitation(
  round: RoundInputs
): Pick<RoundInvitation, "publicPost" | "directMessage" | "followUp"> {
  const question = /\?$/.test(round.question) ? round.question : `${round.question}?`;
  return {
    ...(roundIsPublic(round.availability)
      ? { publicPost: `Fictional example. ${round.change} ${question}` }
      : {}),
    directMessage: `Fictional example. ${round.change} If you have a minute: ${round.tryAction}. ${question}`,
    followUp: "Fictional example. No rush on this. It is there if you want a look.",
  };
}
