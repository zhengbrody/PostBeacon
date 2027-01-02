"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";
import { ExecutionProgress } from "./ExecutionProgress";
import { DraftSafetyNotice, TRUTH_CHECK_PASSED } from "./DraftSafetyNotice";
import { VoiceHint } from "./VoiceHint";
import { DraftDecisionSupport } from "./DraftDecisionSupport";
import { DraftCompare } from "./DraftCompare";
import { ALREADY_POSTED_LABEL, PUBLISH_QUESTION, RECORD_POST_LABEL } from "@/lib/appLabels";
import { publishDestination, stepsFor } from "@/lib/execution";
import {
  asksIfPublished,
  buildPublishHandoff,
  handoffStageLabel,
  nextHandoffStage,
  type HandoffStage,
} from "@/lib/publishHandoff";
import {
  draftText,
  overwrittenDrafts,
  pickProposal,
  replacementHolds,
  replacementLabel,
  undoPlan,
  type DraftReplacement,
} from "@/lib/draftHistory";
import { describeDraft, openingName, versionLabel, versionName } from "@/lib/draftVersions";
import { trialDraftIssues } from "@/lib/trialDraftSafety";
import { auditDraftSafety, charBudget, platformCharLimit } from "@/lib/contentSafety";
import type {
  Fact,
  PlatformContent,
  PlatformPost,
  PlatformRecommendation,
  ProductProfile,
  SuccessContract,
} from "@/lib/types";

/** A draft that is not posted yet: written, and waiting for the founder to post it. */
const DRAFT_STEPS = stepsFor("publish", { published: false });

const DRAFT_READY = "You post it by hand; nothing is published automatically.";

const MODEL_COST = "1 model request";
const NO_REWRITE = "No new draft arrived. Your draft is unchanged.";

/**
 * Below `sm` the move's primary button leaves the row and stays above the
 * bottom navigation (57 px + safe area): 61 px tall, and it keeps clear of the
 * Copilot button on the right. It is in the row again while a draft is edited,
 * so the keyboard never sits under a floating button.
 */
export const STICKY_PRIMARY =
  "max-sm:fixed max-sm:inset-x-0 max-sm:bottom-[calc(3.5625rem+env(safe-area-inset-bottom))] max-sm:z-20 max-sm:border-t max-sm:border-line max-sm:bg-surface max-sm:p-2 max-sm:pr-[7.5rem] print:static";

const TEXTAREA =
  "mt-1 block w-full rounded-md border border-line bg-surface-2 px-3 py-2 text-base text-neutral-100 outline-none focus:border-accent-400 sm:text-sm";

/**
 * The move's draft as a place to work: the text and its actions first, then
 * versions, improvements and the explanation. Every change of text reruns the
 * truth check, which alone decides whether the draft can be copied, opened on
 * the platform or recorded. Copying or opening records nothing.
 */
export function InlinePostWorkbench({
  content,
  facts,
  profile,
  recommendation,
  successContract,
  posted,
  defaultPostIdx,
  loading,
  onUpdatePost,
  onProposeRewrite,
  onPublish,
  onAskCopilot,
  onOpenCampaigns,
  productUrl,
  plan,
  currentTrialContextKey,
  trialPlans = [],
  bannedClaims = [],
  moveScope = 0,
  focusSignal = 0,
  onSelectDraft,
}: {
  content: PlatformContent;
  facts: Fact[];
  profile: ProductProfile;
  recommendation?: PlatformRecommendation;
  successContract?: SuccessContract;
  posted: Record<string, boolean>;
  defaultPostIdx?: number;
  loading: boolean;
  onUpdatePost: (platformId: string, idx: number, patch: Partial<PlatformPost>) => void;
  /**
   * One request for a rewrite of this channel's drafts. It replaces nothing:
   * the drafts come back to be compared. Not a list: the request was refused
   * and whoever refused it says why. An empty list: nothing arrived.
   */
  onProposeRewrite: (platformId: string) => Promise<PlatformPost[] | null | undefined>;
  onPublish: (platformId: string, postIdx: number) => void;
  onAskCopilot: (direction: string, postIdx?: number) => void;
  onOpenCampaigns: () => void;
  productUrl?: string;
  plan?: import("@/lib/types").PlannedExperiment;
  currentTrialContextKey?: string;
  trialPlans?: import("@/lib/types").PlannedExperiment[];
  bannedClaims?: string[];
  /** Changes when the account or project does: a different move, same ids. */
  moveScope?: number;
  /** Bump to bring the draft into view and put the focus on it. */
  focusSignal?: number;
  /** Reports the draft on screen, so every way to record a post uses it. */
  onSelectDraft?: (platformId: string, postIdx: number) => void;
}) {
  const requestedIsAvailable =
    defaultPostIdx !== undefined &&
    Boolean(content.posts[defaultPostIdx]) &&
    !posted[`${content.platformId}-${defaultPostIdx}`];
  const firstAvailable = requestedIsAvailable
    ? defaultPostIdx
    : Math.max(
        0,
        content.posts.findIndex((_, index) => !posted[`${content.platformId}-${index}`])
      );
  const [postIdx, setPostIdx] = useState(firstAvailable);
  /** The open edit. The plan's draft changes only when it is saved. */
  const [edit, setEdit] = useState<Pick<PlatformPost, "hook" | "body">>();
  const [feedback, setFeedback] = useState(DRAFT_READY);
  const [improveOpen, setImproveOpen] = useState(false);
  const [whyOpen, setWhyOpen] = useState(false);
  const [compareIdx, setCompareIdx] = useState<number>();
  const [held, setReplacement] = useState<DraftReplacement>();
  // Undo belongs to the text it would take back. It is offered only while the
  // draft reads what the replacement wrote, and is dropped for good once the
  // draft has moved on (another project, a later applied proposal).
  const replacement = held && replacementHolds(held, content.posts) ? held : undefined;
  const landed = useRef<DraftReplacement | undefined>(undefined);
  useEffect(() => {
    if (!held) return;
    if (replacementHolds(held, content.posts)) landed.current = held;
    else if (landed.current === held) setReplacement(undefined);
  }, [held, content.posts]);
  const [stage, setStage] = useState<HandoffStage>("prepared");
  const [copying, setCopying] = useState(false);
  const [rewrite, setRewrite] = useState<"idle" | "running" | "failed">("idle");
  /** A rewrite that arrived. It is not in the plan until the founder uses it. */
  const [proposal, setProposal] = useState<Pick<PlatformPost, "hook" | "body">>();
  const rewriteAsked = useRef(false);
  /** Bumps when the draft on screen changes: an answer for an older one is dropped. */
  const draftEpoch = useRef(0);
  const handoffNoticeId = useId();
  const previousPosts = useRef(content.posts);
  const previousPlatform = useRef(content.platformId);
  const draftRef = useRef<HTMLDivElement>(null);
  const hookInput = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    onSelectDraft?.(content.platformId, postIdx);
  }, [content.platformId, postIdx, onSelectDraft]);

  useEffect(() => {
    if (focusSignal <= 0) return;
    const draft = draftRef.current;
    if (!draft) return;
    draft.scrollIntoView?.({ behavior: "instant", block: "center" });
    draft.focus({ preventScroll: true });
  }, [focusSignal]);

  // A draft recorded as posted is history: the workbench moves to the next
  // draft that can still be posted instead of offering the posted one again.
  const currentPosted = Boolean(posted[`${content.platformId}-${postIdx}`]);
  useEffect(() => {
    if (!currentPosted || firstAvailable === postIdx) return;
    setPostIdx(firstAvailable);
    setEdit(undefined);
    setReplacement(undefined);
    setFeedback(DRAFT_READY);
  }, [currentPosted, firstAvailable, postIdx]);

  useEffect(() => {
    setPostIdx(firstAvailable);
    setEdit(undefined);
    setReplacement(undefined);
    setCompareIdx(undefined);
    setFeedback(DRAFT_READY);
    // A new move opens as the last one did: with its extras closed.
    setImproveOpen(false);
    setWhyOpen(false);
  }, [content.platformId, firstAvailable, moveScope]);

  useEffect(() => {
    const earlier = previousPosts.current;
    previousPosts.current = content.posts;
    if (previousPlatform.current !== content.platformId) {
      previousPlatform.current = content.platformId;
      return;
    }
    // A rewrite that also added drafts keeps the founder on the rewritten one.
    if (
      content.posts.length > earlier.length &&
      !overwrittenDrafts(earlier, content.posts).length
    ) {
      const nextIndex = content.posts.length - 1;
      const reviewedTrial = (trialPlans.length ? trialPlans : plan ? [plan] : []).some(
        (item) =>
          item.platformId === content.platformId &&
          item.postIdx === nextIndex &&
          Boolean(item.opportunity)
      );
      setPostIdx(nextIndex);
      setEdit(undefined);
      setReplacement(
        reviewedTrial ? undefined : { cause: "new-version", postIdx, before: [] }
      );
      setFeedback(
        reviewedTrial
          ? "Reviewed trial selected — the invitation is above; its contract is under Why this move."
          : `${versionName(nextIndex)} selected — the truth check ran again.`
      );
    }
  }, [content.platformId, content.posts, postIdx, trialPlans, plan]);

  const post = content.posts[postIdx] ?? content.posts[0];
  // Any change of the text on screen starts the handoff over: what was copied
  // or opened before is no longer this draft.
  useEffect(() => {
    setStage((current) => nextHandoffStage(current, "draft-changed"));
    // A rewrite was written against the earlier text: it is not offered for this one.
    draftEpoch.current += 1;
    setProposal(undefined);
    setRewrite("idle");
  }, [content.platformId, postIdx, post?.hook, post?.body, moveScope]);
  useEffect(() => {
    if (edit) hookInput.current?.focus({ preventScroll: true });
    // Only when the editor opens, not on each keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(edit)]);

  const hooks = useMemo(
    () => Array.from(new Set([post?.hook, ...(post?.hookVariants ?? [])])).filter(Boolean),
    [post?.hook, post?.hookVariants]
  );
  if (!post) return null;

  const editing = Boolean(edit);
  // What is on screen: the open edit, otherwise the saved draft.
  const shown: PlatformPost = edit ? { ...post, ...edit } : post;
  const safety = auditDraftSafety(shown, facts, profile, content.platformId);
  const allPlans = trialPlans.length ? trialPlans : plan ? [plan] : [];
  const activePlan = allPlans.find(
    (item) =>
      item.status !== "cancelled" &&
      item.platformId === content.platformId &&
      item.postIdx === postIdx
  );
  const trialIssues = trialDraftIssues(
    content.platformId,
    postIdx,
    shown,
    allPlans,
    currentTrialContextKey,
    bannedClaims
  );
  const trialStale = trialIssues.length > 0;
  const handoff = buildPublishHandoff({
    platformId: content.platformId,
    post,
    facts,
    profile,
  });
  const hasDestination = Boolean(publishDestination(content.platformId));
  const limit = platformCharLimit(content.platformId);
  const budget = limit ? charBudget(shown, limit) : undefined;
  const descriptor = describeDraft(shown, limit);
  const blocked = !safety.ready || trialStale;
  // The truth check reads the rewrite before it can be chosen, and the saved
  // draft again once it is.
  const proposalSafety = proposal
    ? auditDraftSafety({ ...post, ...proposal }, facts, profile, content.platformId)
    : undefined;
  const isPosted = (index: number) => Boolean(posted[`${content.platformId}-${index}`]);

  const update = (patch: Partial<PlatformPost>) =>
    onUpdatePost(content.platformId, postIdx, patch);

  const TRIAL_CHANGED =
    "Product facts or the goal changed. Prepare and review a fresh trial invitation first.";

  function startEdit() {
    if (edit) return;
    setEdit({ hook: post.hook, body: post.body });
    setFeedback("Editing. The truth check follows what you type.");
  }

  function saveEdit() {
    if (!edit) return;
    setEdit(undefined);
    if (edit.hook === post.hook && edit.body === post.body) {
      setFeedback("Nothing changed.");
      return;
    }
    setReplacement({
      cause: "edit",
      postIdx,
      before: [{ idx: postIdx, text: draftText(post) }],
      produced: { idx: postIdx, text: edit },
    });
    update(edit);
    setFeedback("Edit saved ✓");
  }

  function cancelEdit() {
    setEdit(undefined);
    setFeedback("Edit cancelled. The draft is unchanged.");
  }

  function selectVersion(index: number) {
    if (index === postIdx) return;
    const unsaved =
      edit && (edit.hook !== post.hook || edit.body !== post.body) ? edit : undefined;
    setEdit(undefined);
    setReplacement(
      unsaved ? { cause: "discarded-edit", postIdx, before: [], unsaved } : undefined
    );
    setPostIdx(index);
    setFeedback(`${versionName(index)} selected ✓`);
  }

  function switchOpening(hook: string) {
    if (hook === post.hook) return;
    setReplacement({
      cause: "opening",
      postIdx,
      before: [{ idx: postIdx, text: draftText(post) }],
      produced: { idx: postIdx, text: { hook, body: post.body } },
    });
    update({ hook, hookVariants: hooks.filter((candidate) => candidate !== hook) });
    setFeedback("Opening changed ✓ The truth check ran again.");
  }

  function undo() {
    if (!replacement) return;
    const steps = undoPlan(replacement);
    for (const { idx, patch } of steps.patches)
      onUpdatePost(content.platformId, idx, patch);
    setPostIdx(steps.select);
    setEdit(steps.reopenEdit);
    setReplacement(undefined);
    setFeedback(
      steps.reopenEdit ? "Your edit is open again." : "Undone ✓ The earlier text is back."
    );
  }

  async function copyDraft() {
    if (copying) return;
    if (trialStale) return setFeedback(TRIAL_CHANGED);
    if (!safety.ready) {
      setFeedback("Truth check blocked copying — edit the highlighted claim first.");
      return;
    }
    setCopying(true);
    setFeedback("Copying draft…");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await Promise.race([
        navigator.clipboard.writeText(`${post.hook}\n\n${post.body}`),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("Clipboard timed out")), 1500)
        ),
      ]);
      setStage((current) => nextHandoffStage(current, "copied"));
      setFeedback(`Copied ✓ Paste it on ${content.platformName}.`);
    } catch {
      setFeedback("Copy failed — select the draft text manually.");
    } finally {
      setCopying(false);
    }
  }

  function openPlatform() {
    if (trialStale) return setFeedback(TRIAL_CHANGED);
    if (handoff.kind === "unavailable") {
      setFeedback(handoff.reason);
      return;
    }
    try {
      // noopener can return null even after success. Opening is neither proof of
      // a visible composer nor publication, so never infer either from this handle.
      window.open(handoff.href, "_blank", "noopener,noreferrer");
      setStage((current) => nextHandoffStage(current, "opened"));
      setFeedback(
        handoff.kind === "prefilled-compose"
          ? "Review the draft on X and press Post there yourself. If no tab appeared, copy the draft and open X by hand."
          : `Paste the draft on ${content.platformName} and review it there. If no tab appeared, open the platform by hand.`
      );
    } catch {
      setFeedback(
        `Could not request the platform window. Copy the draft and open ${content.platformName} manually. Nothing was marked published.`
      );
    }
  }

  async function startRewrite() {
    // The ref refuses a second press before the first has reached the page.
    if (rewriteAsked.current || loading) return;
    rewriteAsked.current = true;
    const epoch = draftEpoch.current;
    setProposal(undefined);
    setRewrite("running");
    setFeedback("Writing another version. Your draft stays as it is.");
    let posts: PlatformPost[] | null | undefined;
    try {
      posts = await onProposeRewrite(content.platformId);
    } catch {
      posts = [];
    } finally {
      rewriteAsked.current = false;
    }
    // The draft changed while the request ran: the answer is for an older text.
    if (epoch !== draftEpoch.current) return;
    if (!Array.isArray(posts)) {
      setRewrite("idle");
      setFeedback(DRAFT_READY);
      return;
    }
    const next = pickProposal(posts, postIdx, post);
    if (!next) {
      setRewrite("failed");
      setFeedback(NO_REWRITE);
      return;
    }
    setRewrite("idle");
    setProposal(next);
    setFeedback("Another version is ready to compare. Your draft is unchanged.");
  }

  function acceptProposal() {
    if (!proposal) return;
    setReplacement({
      cause: "rewrite",
      postIdx,
      before: [{ idx: postIdx, text: draftText(post) }],
      produced: { idx: postIdx, text: proposal },
    });
    // The rewrite's opening replaces this draft's; its stored openings stay.
    update({ hook: proposal.hook, body: proposal.body });
    setFeedback("You are using the rewrite ✓ The truth check ran again.");
  }

  function keepMine() {
    setProposal(undefined);
    setFeedback("Kept yours. The rewrite was discarded.");
  }

  const counter = budget
    ? budget.fitsSingle
      ? { tone: "text-neutral-400", text: `${budget.total}/${budget.limit} chars` }
      : budget.fitsThread
        ? {
            tone: "text-amber-300",
            text: `${budget.total} chars — post it as a thread (every segment fits ${budget.limit})`,
          }
        : {
            tone: "text-red-400",
            text: `Longest segment ${budget.longestSegment}/${budget.limit} chars — too long to post`,
          }
    : undefined;

  const publishButton = (label: string, kind: "primary" | "quiet") =>
    kind === "primary" ? (
      <Button
        touch
        className="max-sm:w-full"
        disabled={loading || blocked}
        title={!safety.ready ? "Fix the truth-check issues before publishing" : undefined}
        onClick={() => onPublish(content.platformId, postIdx)}
      >
        {label}
      </Button>
    ) : (
      <button
        type="button"
        disabled={loading || blocked}
        title={!safety.ready ? "Fix the truth-check issues before publishing" : undefined}
        onClick={() => onPublish(content.platformId, postIdx)}
        className="font-medium text-accent-300 hover:text-accent-200 hover:underline disabled:cursor-not-allowed disabled:opacity-40 max-sm:min-h-11"
      >
        {label}
      </button>
    );
  const copyButton = (primary: boolean) => (
    <Button
      variant={primary ? "primary" : "outline"}
      touch
      className={primary ? "max-sm:w-full" : ""}
      disabled={blocked || copying}
      title={!safety.ready ? "Fix the truth-check issues before copying" : undefined}
      onClick={copyDraft}
    >
      {copying ? "Copying…" : "Copy draft"}
    </Button>
  );
  const openButton = (primary: boolean) =>
    hasDestination && (
      <Button
        variant={primary ? "primary" : "outline"}
        touch
        className={primary ? "max-sm:w-full" : ""}
        disabled={loading || trialStale || handoff.kind === "unavailable"}
        aria-describedby={
          handoff.kind === "prefilled-compose" ? handoffNoticeId : undefined
        }
        title={handoff.reason}
        onClick={openPlatform}
      >
        {handoff.kind === "prefilled-compose"
          ? "Review & open X ↗"
          : handoff.kind === "copy-and-open"
            ? `Open ${content.platformName} ↗`
            : `Open ${content.platformName}`}
      </Button>
    );
  const sticky = (button: ReactNode) => <div className={STICKY_PRIMARY}>{button}</div>;
  const composer = handoff.kind === "prefilled-compose";

  const replaced = replacement?.before.find((item) => item.idx === postIdx);
  const comparedFrom =
    replacement?.cause === "new-version"
      ? {
          name: versionName(replacement.postIdx),
          text: content.posts[replacement.postIdx],
        }
      : replaced && replacement?.cause !== "edit"
        ? { name: "Before", text: replaced.text }
        : undefined;
  const others = content.posts
    .map((_, index) => index)
    .filter((index) => index !== postIdx);
  const compared =
    compareIdx !== undefined && others.includes(compareIdx) ? compareIdx : others[0];

  return (
    <div className="mt-4 space-y-3">
      <div
        ref={draftRef}
        tabIndex={-1}
        className="rounded-xl border border-line bg-black/20 p-4 outline-none focus-visible:border-accent-500"
        role="group"
        aria-label={`Draft for ${content.platformName}`}
      >
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[13px]">
          <span className="text-neutral-400">
            {content.posts.length > 1
              ? versionLabel(postIdx, descriptor)
              : openingName(descriptor)}
          </span>
          {counter && <span className={counter.tone}>{counter.text}</span>}
        </div>
        {edit ? (
          <div className="space-y-3">
            <label className="block text-[13px] text-neutral-400">
              Opening
              <textarea
                ref={hookInput}
                value={edit.hook}
                onChange={(event) => setEdit({ ...edit, hook: event.target.value })}
                rows={2}
                className={TEXTAREA}
              />
            </label>
            <label className="block text-[13px] text-neutral-400">
              Body
              <textarea
                value={edit.body}
                onChange={(event) => setEdit({ ...edit, body: event.target.value })}
                rows={8}
                className={`${TEXTAREA} leading-relaxed`}
              />
            </label>
          </div>
        ) : (
          <>
            {/* A click on the text opens the editor; the Edit button does the
                same for a keyboard or a screen reader. */}
            <div
              onClick={startEdit}
              title="Click to edit"
              className="-m-1 cursor-text rounded-md p-1 transition-colors hover:bg-white/5 motion-reduce:transition-none"
            >
              <div className="break-words text-base font-semibold text-neutral-50">
                {post.hook}
              </div>
              <pre className="mt-3 max-h-64 overflow-y-auto whitespace-pre-wrap break-words font-sans text-[15px] leading-relaxed text-neutral-200">
                {post.body}
              </pre>
            </div>
          </>
        )}
      </div>

      {/* Block reasons are never folded: they sit above the actions. */}
      {!safety.ready && <DraftSafetyNotice report={safety} />}
      {trialStale && (
        <p
          role="alert"
          className="rounded-lg border border-amber-900/50 p-3 text-sm text-amber-200"
        >
          Trial blocked: {trialIssues.join("; ")}. Restore the reviewed draft or prepare and
          confirm a fresh trial invitation. This draft and its history are preserved.
        </p>
      )}

      {/* One status line: the truth check and what just happened. */}
      <p className="flex flex-wrap gap-x-2 gap-y-0.5 text-[13px]">
        {!blocked && <span className="text-emerald-300">{TRUTH_CHECK_PASSED}</span>}
        <span className="text-neutral-200" role="status" aria-live="polite">
          {feedback}
        </span>
      </p>

      {edit ? (
        <div className="flex flex-wrap gap-2">
          <Button touch onClick={saveEdit}>
            Save
          </Button>
          <Button variant="outline" touch onClick={cancelEdit}>
            Cancel
          </Button>
        </div>
      ) : asksIfPublished(stage) ? (
        <div
          role="group"
          aria-label={PUBLISH_QUESTION}
          className="rounded-lg border border-accent-700/50 bg-accent-600/10 p-3"
        >
          <p className="text-sm font-medium text-neutral-50">{PUBLISH_QUESTION}</p>
          <p className="mt-0.5 text-[13px] text-neutral-300">
            {handoffStageLabel(stage, content.platformName)}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {sticky(publishButton(RECORD_POST_LABEL, "primary"))}
            <Button
              variant="outline"
              touch
              onClick={() => {
                setStage((current) => nextHandoffStage(current, "not-yet"));
                setFeedback(DRAFT_READY);
              }}
            >
              Not yet
            </Button>
            {/* Whichever half of the handoff is still to do stays in reach. */}
            {stage === "copied" ? openButton(false) : copyButton(false)}
          </div>
        </div>
      ) : (
        <>
          {composer && (
            <p
              id={handoffNoticeId}
              className="text-[13px] leading-relaxed text-neutral-400"
            >
              {handoff.privacyNotice}
            </p>
          )}
          {handoff.kind === "copy-and-open" && handoff.whyManual && (
            <p className="text-[13px] leading-relaxed text-neutral-400">
              {handoff.whyManual}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {!safety.ready
              ? sticky(
                  <Button touch className="max-sm:w-full" onClick={startEdit}>
                    Fix this draft
                  </Button>
                )
              : sticky(composer ? openButton(true) : copyButton(true))}
            {(composer || !safety.ready) && copyButton(false)}
            {!composer && openButton(false)}
            {safety.ready && (
              <Button variant="outline" touch onClick={startEdit}>
                Edit draft
              </Button>
            )}
          </div>
          {/* The quiet route for a post made some other way. The question above
              a copy or an open is the main one. */}
          <p className="text-[13px] text-neutral-400">
            Posted it some other way? {publishButton(ALREADY_POSTED_LABEL, "quiet")}
          </p>
        </>
      )}

      {!safety.ready && !edit && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Button
            size="sm"
            variant="outline"
            touch
            onClick={() =>
              onAskCopilot(
                `Repair the selected draft [${content.platformId} #${postIdx}] so it passes the deterministic Truth Gate. Fix only these issue codes: ${safety.issues
                  .map((issue) => issue.code)
                  .join(
                    ", "
                  )}. Preserve every supported factual claim and the selected angle. Propose exactly one generate_variant action with postIdx ${postIdx} and the complete replacement hook and body. Show the before/after diff and do not change the draft until I explicitly apply it.`,
                postIdx
              )
            }
          >
            Repair issues with Copilot →
          </Button>
          <p className="text-[13px] text-neutral-400">
            {MODEL_COST}, sent from Copilot. You see the before and after and choose Apply
            or Dismiss; the truth check runs again.
          </p>
        </div>
      )}

      {proposal && !edit && (
        <div
          className="space-y-3 rounded-lg border border-accent-700/50 p-3"
          role="group"
          aria-label="Proposed rewrite"
        >
          <p className="text-sm text-neutral-100">
            Another version of this draft. Nothing is replaced until you choose it.
          </p>
          <DraftCompare
            from={{ name: "Yours", text: post }}
            to={{ name: "Rewrite", text: proposal }}
            limit={limit}
          />
          {proposalSafety && !proposalSafety.ready && (
            <>
              <DraftSafetyNotice report={proposalSafety} />
              <p className="text-[13px] text-amber-200">
                The rewrite does not pass the truth check. If you use it, copying and
                recording stay locked until you fix it.
              </p>
            </>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" touch onClick={acceptProposal}>
              Use this version
            </Button>
            <Button size="sm" variant="ghost" touch onClick={keepMine}>
              Keep mine
            </Button>
          </div>
        </div>
      )}

      {replacement && (
        <div
          className="space-y-3 rounded-lg border border-line bg-surface-2/60 p-3"
          role="status"
          aria-live="polite"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-neutral-100">{replacementLabel(replacement)}</p>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" touch onClick={undo}>
                {replacement.cause === "discarded-edit" ? "Reopen my edit" : "Undo"}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                touch
                onClick={() => setReplacement(undefined)}
              >
                Keep
              </Button>
            </div>
          </div>
          {comparedFrom && (
            <DraftCompare
              from={comparedFrom}
              to={{
                name: replacement.cause === "new-version" ? versionName(postIdx) : "Now",
                text: post,
              }}
              limit={limit}
            />
          )}
        </div>
      )}

      <VoiceHint text={`${shown.hook}\n\n${shown.body}`} />

      {content.posts.length > 1 && (
        <div className="space-y-3">
          <div
            className="flex flex-wrap items-center gap-2"
            role="group"
            aria-label="Versions"
          >
            {content.posts.map((candidate, index) => (
              <button
                key={index}
                type="button"
                aria-pressed={index === postIdx}
                disabled={isPosted(index)}
                onClick={() => selectVersion(index)}
                className={`rounded-lg border px-3 py-1.5 text-left text-sm transition-colors motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-40 max-sm:min-h-11 ${
                  index === postIdx
                    ? "border-accent-500 bg-accent-600/15 text-neutral-50"
                    : "border-line text-neutral-300 hover:border-neutral-600 hover:text-neutral-100"
                }`}
              >
                {versionLabel(index, describeDraft(candidate, limit))}
                {isPosted(index) && " · posted"}
              </button>
            ))}
            <Button
              size="sm"
              variant="ghost"
              touch
              aria-expanded={compareIdx !== undefined}
              onClick={() =>
                setCompareIdx((current) => (current === undefined ? others[0] : undefined))
              }
            >
              Compare
            </Button>
          </div>
          {compareIdx !== undefined && compared !== undefined && (
            <div className="space-y-3 rounded-lg border border-line p-3">
              {others.length > 1 && (
                <div
                  className="flex flex-wrap items-center gap-2 text-[13px] text-neutral-400"
                  role="group"
                  aria-label="Compare with"
                >
                  Compare with
                  {others.map((index) => (
                    <Button
                      key={index}
                      size="sm"
                      variant="outline"
                      touch
                      aria-pressed={index === compared}
                      className={index === compared ? "border-accent-500" : ""}
                      onClick={() => setCompareIdx(index)}
                    >
                      {versionName(index)}
                    </Button>
                  ))}
                </div>
              )}
              <DraftCompare
                from={{ name: `${versionName(postIdx)} (selected)`, text: shown }}
                to={{
                  name: versionName(compared),
                  text: content.posts[compared],
                  action: (
                    <Button
                      size="sm"
                      variant="outline"
                      touch
                      disabled={isPosted(compared)}
                      onClick={() => selectVersion(compared)}
                    >
                      Use {versionName(compared)}
                    </Button>
                  ),
                }}
                limit={limit}
              />
            </div>
          )}
        </div>
      )}

      {!edit && (post.bestTime || post.imageSuggestion) && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-neutral-400">
          {post.bestTime && <span>Best time: {post.bestTime}</span>}
          {post.imageSuggestion && <span>Visual: {post.imageSuggestion}</span>}
        </div>
      )}

      <Disclosure label="Improve" open={improveOpen} onOpenChange={setImproveOpen}>
        <div className="space-y-3 p-3 sm:p-4">
          <ul className="space-y-2">
            {[
              {
                label: "Make it sound more natural",
                run: () =>
                  onAskCopilot(
                    `Remove AI tells from draft ${postIdx + 1} without changing any factual claim.`,
                    postIdx
                  ),
                disabled: editing,
              },
              {
                label: "Change the opening",
                run: () =>
                  onAskCopilot(
                    `Give draft ${postIdx + 1} a sharper, platform-native hook and explain why it is stronger.`,
                    postIdx
                  ),
                disabled: editing,
              },
              {
                label: rewrite === "running" ? "Rewriting…" : "Rewrite this draft",
                run: startRewrite,
                disabled: editing || loading || rewrite === "running",
              },
            ].map((action) => (
              <li
                key={action.label}
                className="flex flex-wrap items-center gap-x-3 gap-y-1"
              >
                <Button
                  size="sm"
                  variant="outline"
                  touch
                  disabled={action.disabled}
                  onClick={action.run}
                >
                  {action.label}
                </Button>
                <span className="text-[13px] text-neutral-400">{MODEL_COST}</span>
              </li>
            ))}
          </ul>
          {rewrite === "failed" && (
            <p
              role="alert"
              className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-amber-200"
            >
              {NO_REWRITE}
              <Button size="sm" variant="outline" touch onClick={startRewrite}>
                Retry
              </Button>
            </p>
          )}
          <p className="text-[13px] leading-relaxed text-neutral-400">
            The first two open Copilot with the request written; nothing is spent until you
            send it, and you see a before and after before anything changes. A rewrite is
            shown beside your draft first; it replaces nothing until you choose it.
          </p>
          {hooks.length > 1 && (
            <div role="group" aria-label="Openings already written">
              <p className="text-[13px] font-medium text-neutral-300">
                Openings already written (no model request)
              </p>
              <ul className="mt-2 space-y-2">
                {hooks
                  .filter((hook) => hook !== post.hook)
                  .map((hook, index) => (
                    <li
                      key={`${index}-${hook}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line px-3 py-2"
                    >
                      <span className="min-w-0 flex-1 basis-48 break-words text-sm text-neutral-200">
                        {hook}
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        touch
                        disabled={editing}
                        onClick={() => switchOpening(hook)}
                      >
                        Use this opening
                      </Button>
                    </li>
                  ))}
              </ul>
            </div>
          )}
          <Button size="sm" variant="ghost" touch onClick={onOpenCampaigns}>
            Open in Campaigns
          </Button>
        </div>
      </Disclosure>

      <ExecutionProgress steps={DRAFT_STEPS} />

      <Disclosure label="Why this move" open={whyOpen} onOpenChange={setWhyOpen}>
        {/* Built only while open: its share kit is three more texts to
            truth-check on every keystroke. Closing resets its share mode. */}
        {whyOpen && (
          <div className="p-3 sm:p-4">
            <DraftDecisionSupport
              content={content}
              facts={facts}
              post={shown}
              profile={profile}
              recommendation={recommendation}
              successContract={activePlan?.successContract ?? successContract}
              productUrl={productUrl}
              variable={activePlan?.variable}
              heldConstant={activePlan?.heldConstant}
              externalIssues={trialIssues}
              disableShareCopy={Boolean(activePlan?.opportunity)}
            />
          </div>
        )}
      </Disclosure>
    </div>
  );
}
