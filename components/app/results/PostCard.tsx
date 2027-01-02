"use client";

import { useMemo, useState } from "react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { auditDraftSafety } from "@/lib/contentSafety";
import { trialDraftIssues } from "@/lib/trialDraftSafety";
import { DraftSafetyNotice } from "./DraftSafetyNotice";
import type { Fact, PlannedExperiment, PlatformPost, ProductProfile } from "@/lib/types";

/** One ready-to-post draft: copy, inline edit, A/B hook chips, posted mark. */
export function PostCard({
  post,
  platformId,
  facts,
  profile,
  posted,
  onTogglePosted,
  onPublish,
  onUpdate,
  postIdx = 0,
  plans,
  currentTrialContextKey,
  bannedClaims,
}: {
  post: PlatformPost;
  platformId: string;
  facts: Fact[];
  profile: ProductProfile;
  posted: boolean;
  onTogglePosted: () => void; // un-mark only (the experiment record stays)
  onPublish: () => void; // marking published goes through the experiment dialog
  onUpdate: (patch: Partial<PlatformPost>) => void;
  postIdx?: number;
  plans?: PlannedExperiment[];
  currentTrialContextKey?: string;
  bannedClaims?: string[];
}) {
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const safety = useMemo(
    () => auditDraftSafety(post, facts, profile, platformId),
    [post, facts, profile, platformId]
  );
  const trialIssues = trialDraftIssues(
    platformId,
    postIdx,
    post,
    plans,
    currentTrialContextKey,
    bannedClaims
  );

  async function copy() {
    if (!safety.ready || trialIssues.length > 0) return;
    await navigator.clipboard.writeText(`${post.hook}\n\n${post.body}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  // Unique candidate hooks: the current one plus any A/B variants.
  const candidates = useMemo(
    () => Array.from(new Set([post.hook, ...(post.hookVariants || [])])).filter(Boolean),
    [post.hook, post.hookVariants]
  );
  const switchHook = (c: string) =>
    onUpdate({ hook: c, hookVariants: candidates.filter((x) => x !== c) });

  return (
    <Card className={`p-5 ${posted ? "border-emerald-800 bg-emerald-950/20" : ""}`}>
      {editing ? (
        <div className="space-y-3">
          <Field label="Hook" value={post.hook} onChange={(v) => onUpdate({ hook: v })} />
          <Field
            label="Body"
            textarea
            value={post.body}
            onChange={(v) => onUpdate({ body: v })}
          />
          <Field
            label="Image suggestion"
            value={post.imageSuggestion}
            onChange={(v) => onUpdate({ imageSuggestion: v })}
          />
          <Field
            label="Caveats"
            value={post.caveats}
            onChange={(v) => onUpdate({ caveats: v })}
          />
        </div>
      ) : (
        <>
          <div className="mb-2 text-sm font-semibold text-accent-300">{post.hook}</div>
          {candidates.length > 1 && (
            <div className="no-print mb-3 flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-neutral-500">Other openings:</span>
              {candidates.map((c, i) => (
                <button
                  key={i}
                  onClick={() => switchHook(c)}
                  className={`rounded-md px-2 py-1 text-xs transition-colors ${
                    c === post.hook
                      ? "bg-accent-500/15 text-accent-100 ring-1 ring-accent-500"
                      : "bg-surface-2 text-neutral-300 hover:text-white"
                  }`}
                >
                  {c.length > 42 ? c.slice(0, 42) + "…" : c}
                </button>
              ))}
            </div>
          )}
          <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-neutral-200">
            {post.body}
          </pre>
          <div className="mt-4 space-y-1 border-t border-line pt-3 text-xs text-neutral-400">
            {post.imageSuggestion && <p>🖼️ {post.imageSuggestion}</p>}
            {post.bestTime && <p>⏰ Best time: {post.bestTime}</p>}
            {post.caveats && <p>⚠️ {post.caveats}</p>}
          </div>
        </>
      )}

      <div className="no-print mt-4">
        {(!safety.ready || trialIssues.length === 0) && (
          <DraftSafetyNotice report={safety} />
        )}
        {trialIssues.length > 0 && (
          <p role="alert" className="mt-2 text-xs text-amber-200">
            Trial review required: {trialIssues.join(" ")}
          </p>
        )}
      </div>

      <div className="no-print mt-4 flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={!safety.ready || trialIssues.length > 0}
          title={
            trialIssues[0] ??
            (!safety.ready ? "Fix the truth-check issues before copying" : undefined)
          }
          onClick={copy}
        >
          {copied ? "Copied!" : "Copy"}
        </Button>
        <Button size="sm" variant="outline" onClick={() => setEditing((e) => !e)}>
          {editing ? "Done" : "Edit"}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!posted && (!safety.ready || trialIssues.length > 0)}
          title={
            !posted && !safety.ready
              ? "Fix the truth-check issues before recording this post"
              : undefined
          }
          onClick={posted ? onTogglePosted : onPublish}
          className={posted ? "border-emerald-600 text-emerald-200" : ""}
        >
          {posted ? "✓ Posted" : "Mark as posted"}
        </Button>
      </div>
    </Card>
  );
}
