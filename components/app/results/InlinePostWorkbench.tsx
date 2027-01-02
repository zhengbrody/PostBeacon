"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";
import { ExecutionProgress } from "./ExecutionProgress";
import { DraftSafetyNotice, TRUTH_CHECK_PASSED } from "./DraftSafetyNotice";
import { VoiceHint } from "./VoiceHint";
import { DraftDecisionSupport } from "./DraftDecisionSupport";
import type { ExecutionStep } from "@/lib/execution";
import { buildPublishHandoff } from "@/lib/publishHandoff";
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
  const [editing, setEditing] = useState(false);
  const [feedback, setFeedback] = useState(DRAFT_READY);
  const [moreOpen, setMoreOpen] = useState(false);
  const [whyOpen, setWhyOpen] = useState(false);
  const moreId = useId();
  const [hookChange, setHookChange] = useState<{ from: string; to: string }>();
  const handoffNoticeId = useId();
  const wasLoading = useRef(false);
  const draftsBeforeLoading = useRef(JSON.stringify(content.posts));
  const previousPostCount = useRef(content.posts.length);
  const previousPlatform = useRef(content.platformId);
  const draftRef = useRef<HTMLDivElement>(null);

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
    setEditing(false);
    setHookChange(undefined);
    setFeedback(DRAFT_READY);
  }, [currentPosted, firstAvailable, postIdx]);

  useEffect(() => {
    setPostIdx(firstAvailable);
    setEditing(false);
    setHookChange(undefined);
    setFeedback(DRAFT_READY);
    // A new move opens as the last one did: with its extras closed.
    setMoreOpen(false);
    setWhyOpen(false);
  }, [content.platformId, firstAvailable, moveScope]);

  useEffect(() => {
    if (!wasLoading.current && loading)
      draftsBeforeLoading.current = JSON.stringify(content.posts);
    if (
      wasLoading.current &&
      !loading &&
      draftsBeforeLoading.current !== JSON.stringify(content.posts)
    )
      setFeedback("Fresh draft generated ✓");
    wasLoading.current = loading;
  }, [loading, content.posts]);

  useEffect(() => {
    if (previousPlatform.current !== content.platformId) {
      previousPlatform.current = content.platformId;
      previousPostCount.current = content.posts.length;
      return;
    }
    if (content.posts.length > previousPostCount.current) {
      const nextIndex = content.posts.length - 1;
      const previousHook = content.posts[postIdx]?.hook;
      const nextHook = content.posts[nextIndex]?.hook;
      const reviewedTrial = (trialPlans.length ? trialPlans : plan ? [plan] : []).some(
        (item) =>
          item.platformId === content.platformId &&
          item.postIdx === nextIndex &&
          Boolean(item.opportunity)
      );
      setPostIdx(nextIndex);
      if (!reviewedTrial && previousHook && nextHook && previousHook !== nextHook) {
        setHookChange({ from: previousHook, to: nextHook });
      } else setHookChange(undefined);
      setFeedback(
        reviewedTrial
          ? "Reviewed trial selected — the invitation is above; its contract is under Why this move."
          : "New variant selected — the deterministic Truth Gate ran again."
      );
    }
    previousPostCount.current = content.posts.length;
  }, [content.platformId, content.posts, postIdx, trialPlans, plan]);

  const post = content.posts[postIdx] ?? content.posts[0];
  const hooks = useMemo(
    () => Array.from(new Set([post?.hook, ...(post?.hookVariants ?? [])])).filter(Boolean),
    [post?.hook, post?.hookVariants]
  );
  if (!post) return null;

  const safety = auditDraftSafety(post, facts, profile, content.platformId);
  const activePlan = (trialPlans.length ? trialPlans : plan ? [plan] : []).find(
    (item) =>
      item.status !== "cancelled" &&
      item.platformId === content.platformId &&
      item.postIdx === postIdx
  );
  const trialIssues = trialDraftIssues(
    content.platformId,
    postIdx,
    post,
    trialPlans.length ? trialPlans : plan ? [plan] : [],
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
  const limit = platformCharLimit(content.platformId);
  const budget = limit ? charBudget(post, limit) : undefined;

  const update = (patch: Partial<PlatformPost>) =>
    onUpdatePost(content.platformId, postIdx, patch);

  async function copyDraft() {
    if (trialStale) {
      setFeedback(
        "Product facts or the success goal changed. Prepare and review a fresh trial kit first."
      );
      return;
    }
    if (!safety.ready) {
      setFeedback("Truth check blocked copying — edit the highlighted claim first.");
      return;
    }
    setFeedback("Copying draft…");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await Promise.race([
        navigator.clipboard.writeText(`${post.hook}\n\n${post.body}`),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("Clipboard timed out")), 1500)
        ),
      ]);
      setFeedback("Copied ✓ Paste it into the platform, then come back to start tracking.");
    } catch {
      setFeedback("Copy failed — select the draft text manually.");
    }
  }

  function openPlatform() {
    if (trialStale) {
      setFeedback(
        "Product facts or the success goal changed. Prepare and review a fresh trial kit first."
      );
      return;
    }
    if (handoff.kind === "unavailable") {
      setFeedback(handoff.reason);
      return;
    }
    try {
      // noopener can return null even after success. Opening is neither proof of
      // a visible composer nor publication, so never infer either from this handle.
      window.open(handoff.href, "_blank", "noopener,noreferrer");
      setFeedback(
        handoff.kind === "prefilled-compose"
          ? "X composer requested with this draft. Review it and press Post on X yourself. Nothing is marked published here. If no tab appears, use Copy draft and open X manually."
          : `${content.platformName} opening requested. Copy the draft, paste and review it there. Nothing is marked published here. If no tab appears, open the platform manually.`
      );
    } catch {
      setFeedback(
        `Could not request the platform window. Copy the draft and open ${content.platformName} manually. Nothing was marked published.`
      );
    }
  }

  function switchHook(hook: string) {
    if (hook === post.hook) return;
    setHookChange({ from: post.hook, to: hook });
    update({ hook, hookVariants: hooks.filter((candidate) => candidate !== hook) });
    setFeedback("Variable changed: Hook A → Hook B. Review the receipt before publishing.");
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

  const variantPicker = content.posts.length > 1 && (
    <select
      aria-label="Draft variant"
      value={postIdx}
      onChange={(event) => {
        const index = Number(event.target.value);
        setPostIdx(index);
        setFeedback(`Draft ${index + 1} selected ✓`);
      }}
      className="ml-auto rounded-md border border-line bg-surface-2 px-2 py-1 text-xs text-neutral-200 max-sm:min-h-11"
    >
      {content.posts.map((_, index) => (
        <option key={index} value={index}>
          Variant {String.fromCharCode(65 + index)}
        </option>
      ))}
    </select>
  );

  return (
    <div className="mt-4 space-y-3">
      <ExecutionProgress steps={PREPARE_STEPS} />

      <div
        ref={draftRef}
        tabIndex={-1}
        className="rounded-xl border border-line bg-black/20 p-4 outline-none focus-visible:border-accent-500"
        role="group"
        aria-label={`Draft for ${content.platformName}`}
      >
        {(variantPicker || (!editing && hooks.length > 1)) && (
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            {!editing && hooks.length > 1 && (
              <div
                className="flex min-w-0 flex-1 basis-64 flex-wrap gap-1.5"
                role="group"
                aria-label="Hook choices"
              >
                {hooks.map((hook, index) => (
                  <button
                    key={`${index}-${hook}`}
                    type="button"
                    aria-pressed={hook === post.hook}
                    onClick={() => switchHook(hook)}
                    className={`rounded-md border px-2.5 py-1 text-left text-xs transition-colors max-sm:min-h-11 ${
                      hook === post.hook
                        ? "border-accent-500 bg-accent-600/15 text-accent-200"
                        : "border-line text-neutral-400 hover:border-neutral-600 hover:text-neutral-200"
                    }`}
                  >
                    {hook.length > 58 ? `${hook.slice(0, 58)}…` : hook}
                  </button>
                ))}
              </div>
            )}
            {variantPicker}
          </div>
        )}
        <div>
          {editing ? (
            <div className="space-y-3">
              <label className="block text-xs text-neutral-400">
                Hook
                <textarea
                  value={post.hook}
                  onChange={(event) => update({ hook: event.target.value })}
                  rows={2}
                  className="mt-1 block w-full rounded-md border border-accent-700 bg-surface-2 px-3 py-2 text-sm text-neutral-100 outline-none focus:border-accent-400"
                />
              </label>
              <label className="block text-xs text-neutral-400">
                Body
                <textarea
                  value={post.body}
                  onChange={(event) => update({ body: event.target.value })}
                  rows={8}
                  className="mt-1 block w-full rounded-md border border-accent-700 bg-surface-2 px-3 py-2 text-sm leading-relaxed text-neutral-100 outline-none focus:border-accent-400"
                />
              </label>
            </div>
          ) : (
            <>
              <div className="text-sm font-semibold text-accent-200">{post.hook}</div>
              <pre className="mt-3 max-h-64 overflow-y-auto whitespace-pre-wrap font-sans text-sm leading-relaxed text-neutral-300">
                {post.body}
              </pre>
              {(post.bestTime || post.imageSuggestion) && (
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-3 text-xs text-neutral-500">
                  {post.bestTime && <span>Best time: {post.bestTime}</span>}
                  {post.imageSuggestion && <span>Visual: {post.imageSuggestion}</span>}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {hookChange && (
        <div
          className="rounded-lg border border-emerald-900/70 bg-emerald-950/20 px-3 py-2.5 text-xs"
          role="status"
          aria-live="polite"
        >
          <div className="font-semibold text-emerald-300">Variable changed · Hook</div>
          <div className="mt-1 text-neutral-500 line-through">{hookChange.from}</div>
          <div className="mt-1 text-neutral-200">→ {hookChange.to}</div>
        </div>
      )}

      {/* Warnings and block reasons are never folded: they sit above the actions. */}
      {!safety.ready && <DraftSafetyNotice report={safety} />}
      <VoiceHint text={`${post.hook}\n\n${post.body}`} />
      {trialStale && (
        <p
          role="alert"
          className="rounded-lg border border-amber-900/50 p-3 text-sm text-amber-200"
        >
          Trial blocked: {trialIssues.join("; ")}. Restore the reviewed draft or prepare and
          confirm a fresh trial kit. This draft and its history are preserved.
        </p>
      )}

      {!safety.ready && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-900/50 bg-amber-950/10 px-3 py-2.5">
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
          <p className="text-xs leading-relaxed text-neutral-500">
            Copilot proposes a replacement; you see the diff and choose Apply or Dismiss.
            The deterministic gate runs again after an applied change.
          </p>
        </div>
      )}

      {/* One status line: the truth check, the length and what just happened. */}
      <p className="flex flex-wrap gap-x-2 gap-y-0.5 rounded-lg border border-line px-3 py-2 text-xs">
        {safety.ready && !trialStale && (
          <span className="text-emerald-300">{TRUTH_CHECK_PASSED}</span>
        )}
        {counter && <span className={counter.tone}>{counter.text}</span>}
        <span className="text-accent-200" role="status" aria-live="polite">
          {feedback}
        </span>
      </p>

      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          touch
          disabled={!safety.ready || trialStale}
          title={!safety.ready ? "Fix the truth-check issues before copying" : undefined}
          onClick={copyDraft}
        >
          Copy draft
        </Button>
        <Button
          variant="outline"
          touch
          onClick={() => {
            setEditing((current) => !current);
            setFeedback(
              editing
                ? "Draft changes saved ✓"
                : "Editing draft — changes save automatically."
            );
          }}
        >
          {editing ? "Done editing" : "Edit draft"}
        </Button>
        <Button
          touch
          disabled={loading || !safety.ready || trialStale}
          title={!safety.ready ? "Fix the truth-check issues before publishing" : undefined}
          onClick={() => onPublish(content.platformId, postIdx)}
        >
          I published it →
        </Button>
        <Button
          variant="ghost"
          touch
          aria-expanded={moreOpen}
          aria-controls={moreId}
          onClick={() => setMoreOpen((current) => !current)}
        >
          More
        </Button>
      </div>

      {/* The composer button sits under its own disclosure text, so the text is
          on screen before the button can be pressed. */}
      <div id={moreId} hidden={!moreOpen}>
        <div className="space-y-3 rounded-lg border border-line p-3">
          <div id={handoffNoticeId} className="space-y-1 text-xs text-neutral-400">
            <p className="font-medium text-neutral-300">
              {handoff.kind === "prefilled-compose"
                ? "Shortcut: review the complete draft on X"
                : "Manual publishing handoff"}
            </p>
            <p>{handoff.reason}</p>
            {handoff.kind !== "unavailable" && <p>{handoff.privacyNotice}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              touch
              disabled={loading || trialStale || handoff.kind === "unavailable"}
              aria-describedby={handoffNoticeId}
              title={handoff.reason}
              onClick={openPlatform}
            >
              {handoff.kind === "prefilled-compose"
                ? "Send draft to X composer ↗"
                : `Open ${content.platformName}`}
            </Button>
            <Button
              size="sm"
              variant="outline"
              touch
              onClick={() =>
                onAskCopilot(
                  `Remove AI tells from draft ${postIdx + 1} without changing any factual claim.`,
                  postIdx
                )
              }
            >
              ✦ De-AI this draft
            </Button>
            <Button
              size="sm"
              variant="outline"
              touch
              onClick={() =>
                onAskCopilot(
                  `Give draft ${postIdx + 1} a sharper, platform-native hook and explain why it is stronger.`,
                  postIdx
                )
              }
            >
              ✦ Sharpen the hook
            </Button>
            <Button
              size="sm"
              variant="outline"
              touch
              disabled={loading}
              onClick={() => {
                setFeedback("Generating a fresh channel draft…");
                onRegenerate(content.platformId);
              }}
            >
              Regenerate
            </Button>
            <Button size="sm" variant="outline" touch onClick={onOpenLibrary}>
              Open in Library
            </Button>
          </div>
        </div>
      </div>

      <Disclosure label="Why this move" open={whyOpen} onOpenChange={setWhyOpen}>
        {/* Built only while open: its share kit is three more texts to
            truth-check on every keystroke. Closing resets its share mode. */}
        {whyOpen && (
          <div className="p-3 sm:p-4">
            <DraftDecisionSupport
              content={content}
              facts={facts}
              post={post}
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
