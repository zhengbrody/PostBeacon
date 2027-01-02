"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";
import { ExecutionProgress } from "./ExecutionProgress";
import { DraftSafetyNotice, TRUTH_CHECK_PASSED } from "./DraftSafetyNotice";
import { VoiceHint } from "./VoiceHint";
import { DraftDecisionSupport } from "./DraftDecisionSupport";
import type { ExecutionStep } from "@/lib/execution";
import { DraftCompare } from "./DraftCompare";
import { publishDestination } from "@/lib/execution";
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

const PREPARE_STEPS: ExecutionStep[] = [
  { id: "prepare", label: "Prepare", done: true, active: false },
  { id: "publish", label: "Publish", done: false, active: true },
  { id: "measure", label: "Measure", done: false, active: false },
  { id: "learn", label: "Learn", done: false, active: false },
];

const DRAFT_READY = "You post it by hand; nothing is published automatically.";

const MODEL_COST = "1 model request";

/**
 * Below `sm` the move's primary button leaves the row and stays above the
 * bottom navigation (57 px + safe area): 61 px tall, and it keeps clear of the
 * Copilot button on the right. It is in the row again while a draft is edited,
 * so the keyboard never sits under a floating button.
 */
const STICKY_PRIMARY =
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
  onRegenerate,
  onPublish,
  onAskCopilot,
  onOpenLibrary,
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
  onRegenerate: (platformId: string) => void;
  onPublish: (platformId: string, postIdx: number) => void;
  onAskCopilot: (direction: string, postIdx?: number) => void;
  onOpenLibrary: () => void;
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
  const [replacement, setReplacement] = useState<DraftReplacement>();
  const [stage, setStage] = useState<HandoffStage>("prepared");
  const [copying, setCopying] = useState(false);
  const [rewrite, setRewrite] = useState<"idle" | "running" | "failed">("idle");
  const rewriteAsked = useRef(false);
  const improveId = useId();
  const handoffNoticeId = useId();
  const wasLoading = useRef(false);
  const postsBeforeLoading = useRef(content.posts);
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
    setRewrite("idle");
    rewriteAsked.current = false;
    setFeedback(DRAFT_READY);
    // A new move opens as the last one did: with its extras closed.
    setImproveOpen(false);
    setWhyOpen(false);
  }, [content.platformId, firstAvailable, moveScope]);

  useEffect(() => {
    if (!wasLoading.current && loading) postsBeforeLoading.current = content.posts;
    if (wasLoading.current && !loading) {
      const before = postsBeforeLoading.current;
      const changed = JSON.stringify(before) !== JSON.stringify(content.posts);
      if (changed) {
        const overwritten = overwrittenDrafts(before, content.posts);
        if (overwritten.length) {
          setEdit(undefined);
          setReplacement({ cause: "rewrite", postIdx, before: overwritten });
        }
        setFeedback("Fresh draft generated ✓");
        setRewrite("idle");
      } else if (rewriteAsked.current) {
        setRewrite("failed");
        setFeedback("No new draft arrived. Your draft is unchanged.");
      }
      rewriteAsked.current = false;
    } else if (!loading && rewriteAsked.current) {
      // The request was refused before it started (the example, a read-only
      // project): whoever refused it says why.
      rewriteAsked.current = false;
      setRewrite("idle");
    }
    wasLoading.current = loading;
  }, [loading, content.posts, postIdx, rewrite]);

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
  }, [content.platformId, postIdx, post?.hook, post?.body]);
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
  const isPosted = (index: number) => Boolean(posted[`${content.platformId}-${index}`]);

  const update = (patch: Partial<PlatformPost>) =>
    onUpdatePost(content.platformId, postIdx, patch);

  const TRIAL_CHANGED =
    "Product facts or the success goal changed. Prepare and review a fresh trial kit first.";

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

  function startRewrite() {
    // The ref refuses a second press before the first has reached the page.
    if (rewriteAsked.current || loading) return;
    rewriteAsked.current = true;
    setRewrite("running");
    setFeedback("Writing a fresh draft…");
    onRegenerate(content.platformId);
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

  const publishButton = (label: string, primary: boolean) => (
    <Button
      variant={primary ? "primary" : "outline"}
      touch
      className={primary ? "max-sm:w-full" : ""}
      disabled={loading || blocked}
      title={!safety.ready ? "Fix the truth-check issues before publishing" : undefined}
      onClick={() => onPublish(content.platformId, postIdx)}
    >
      {label}
    </Button>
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
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-xs">
          <span className="text-neutral-400">
            {content.posts.length > 1
              ? versionLabel(postIdx, descriptor)
              : openingName(descriptor)}
          </span>
          {counter && <span className={counter.tone}>{counter.text}</span>}
        </div>
        {edit ? (
          <div className="space-y-3">
            <label className="block text-xs text-neutral-400">
              Opening
              <textarea
                ref={hookInput}
                value={edit.hook}
                onChange={(event) => setEdit({ ...edit, hook: event.target.value })}
                rows={2}
                className={TEXTAREA}
              />
            </label>
            <label className="block text-xs text-neutral-400">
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
              className="-m-1 cursor-text rounded-md p-1 transition-colors hover:bg-white/5"
            >
              <div className="break-words text-base font-semibold text-neutral-50">
                {post.hook}
              </div>
              <pre className="mt-3 max-h-64 overflow-y-auto whitespace-pre-wrap break-words font-sans text-[15px] leading-relaxed text-neutral-200">
                {post.body}
              </pre>
            </div>
            {(post.bestTime || post.imageSuggestion) && (
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-3 text-xs text-neutral-400">
                {post.bestTime && <span>Best time: {post.bestTime}</span>}
                {post.imageSuggestion && <span>Visual: {post.imageSuggestion}</span>}
              </div>
            )}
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
          confirm a fresh trial kit. This draft and its history are preserved.
        </p>
      )}

      {/* One status line: the truth check and what just happened. */}
      <p className="flex flex-wrap gap-x-2 gap-y-0.5 text-xs">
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
          aria-label="Did you publish it?"
          className="rounded-lg border border-accent-700/50 bg-accent-600/10 p-3"
        >
          <p className="text-sm font-medium text-neutral-50">Did you publish it?</p>
          <p className="mt-0.5 text-xs text-neutral-300">
            {handoffStageLabel(stage, content.platformName)}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {sticky(publishButton("Yes, record this post", true))}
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
            {stage === "copied" && openButton(false)}
          </div>
        </div>
      ) : (
        <>
          {composer && (
            <p id={handoffNoticeId} className="text-xs leading-relaxed text-neutral-400">
              {handoff.privacyNotice}
            </p>
          )}
          {handoff.kind === "copy-and-open" && handoff.whyManual && (
            <p className="text-xs leading-relaxed text-neutral-400">{handoff.whyManual}</p>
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
            {publishButton("I published it →", false)}
            <Button
              variant="ghost"
              touch
              aria-expanded={improveOpen}
              aria-controls={improveId}
              onClick={() => setImproveOpen((current) => !current)}
            >
              Improve
            </Button>
          </div>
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
          <p className="text-xs text-neutral-400">
            {MODEL_COST}, sent from Copilot. You see the before and after and choose Apply
            or Dismiss; the truth check runs again.
          </p>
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
                {replacement.cause === "rewrite"
                  ? "Restore the previous draft"
                  : replacement.cause === "discarded-edit"
                    ? "Reopen my edit"
                    : "Undo"}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                touch
                onClick={() => setReplacement(undefined)}
              >
                {replacement.cause === "rewrite" ? "Keep the new draft" : "Keep"}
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
                className={`rounded-lg border px-3 py-1.5 text-left text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-40 max-sm:min-h-11 ${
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
                  className="flex flex-wrap items-center gap-2 text-xs text-neutral-400"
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

      <div id={improveId} hidden={!improveOpen}>
        <div className="space-y-3 rounded-lg border border-line p-3">
          <p className="text-sm font-medium text-neutral-100">Improve this draft</p>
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
                <span className="text-xs text-neutral-400">{MODEL_COST}</span>
              </li>
            ))}
          </ul>
          {rewrite === "failed" && (
            <p
              role="alert"
              className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-amber-200"
            >
              No new draft arrived. Your draft is unchanged.
              <Button size="sm" variant="outline" touch onClick={startRewrite}>
                Retry
              </Button>
            </p>
          )}
          <p className="text-xs leading-relaxed text-neutral-400">
            The first two open Copilot with the request written; nothing is spent until you
            send it, and you see a before and after before anything changes. A rewrite
            replaces this channel’s unposted drafts, and you can restore the previous one.
          </p>
          {hooks.length > 1 && (
            <div role="group" aria-label="Openings already written">
              <p className="text-xs font-medium text-neutral-300">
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
          <Button size="sm" variant="ghost" touch onClick={onOpenLibrary}>
            Open in Library
          </Button>
        </div>
      </div>

      <ExecutionProgress steps={PREPARE_STEPS} />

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
