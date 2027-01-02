import type { ReactNode } from "react";
import { describeDraft, descriptorLine, whatChanged } from "@/lib/draftVersions";
import type { PlatformPost } from "@/lib/types";

type DraftText = Pick<PlatformPost, "hook" | "body">;

export interface ComparedDraft {
  name: string;
  text: DraftText;
  action?: ReactNode;
}

/**
 * Two whole drafts side by side (stacked on a phone) and one plain line on how
 * the second differs from the first. The line comes from the text by fixed
 * rules; nothing here ranks the drafts or predicts a result.
 */
export function DraftCompare({
  from,
  to,
  limit,
}: {
  from: ComparedDraft;
  to: ComparedDraft;
  limit?: number;
}) {
  const before = describeDraft(from.text, limit);
  const after = describeDraft(to.text, limit);
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {[
          { draft: from, descriptor: before },
          { draft: to, descriptor: after },
        ].map(({ draft, descriptor }, index) => (
          <div
            key={index}
            className="flex min-w-0 flex-col rounded-lg border border-line bg-surface-2 p-3"
          >
            <div className="text-sm font-medium text-neutral-100">{draft.name}</div>
            <div className="mt-0.5 text-xs text-neutral-400">
              {descriptorLine(descriptor)}
            </div>
            <p className="mt-3 whitespace-pre-wrap break-words text-sm font-semibold text-neutral-100">
              {draft.text.hook}
            </p>
            <p className="mt-2 flex-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-neutral-300">
              {draft.text.body}
            </p>
            {draft.action && <div className="mt-3">{draft.action}</div>}
          </div>
        ))}
      </div>
      <p className="text-sm text-neutral-200">
        <span className="font-medium">What changed: </span>
        {whatChanged(before, after)}
      </p>
    </div>
  );
}
