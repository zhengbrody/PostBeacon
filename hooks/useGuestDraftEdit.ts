"use client";

import { useEffect, useMemo, useState } from "react";
import {
  auditGuestDraftEdit,
  guestDraftBudget,
  guestDraftClipboardText,
  guestDraftOriginal,
  GUEST_DRAFT_BODY_MAX,
  GUEST_DRAFT_HOOK_MAX,
  sameGuestDraft,
  type GuestDraftText,
} from "@/lib/guestDraftEdit";
import type { CharBudget, DraftSafetyReport } from "@/lib/contentSafety";
import { loadPreviewHandoff, savePreviewHandoffEdit } from "@/lib/previewHandoff";
import type { GuestPreviewResult } from "@/lib/types";

export interface GuestDraftEditState {
  text: GuestDraftText;
  edited: boolean;
  report: DraftSafetyReport;
  budget: CharBudget | undefined;
  canCopy: boolean;
  feedback: string;
  change(patch: Partial<GuestDraftText>): void;
  restore(): void;
  copy(): Promise<void>;
}

/**
 * The visitor's edit of the signed-out draft. It lives in this browser only:
 * component state plus the existing one-hour handoff record. It makes no
 * request, sends no analytics event and uses no preview quota.
 */
export function useGuestDraftEdit(
  preview: GuestPreviewResult | null
): GuestDraftEditState | null {
  const [edit, setEdit] = useState<GuestDraftText | null>(null);
  const [feedback, setFeedback] = useState("");

  // A new preview starts from the server draft; a reload gets the stored edit
  // back only when it belongs to this exact preview.
  useEffect(() => {
    setFeedback("");
    const handoff = preview ? loadPreviewHandoff() : null;
    setEdit(
      preview &&
        handoff?.edit &&
        handoff.url === preview.source.url &&
        sameGuestDraft(guestDraftOriginal(handoff.preview), guestDraftOriginal(preview))
        ? handoff.edit
        : null
    );
  }, [preview]);

  return useMemo(() => {
    if (!preview) return null;
    const original = guestDraftOriginal(preview);
    const text = edit ?? original;
    const report = auditGuestDraftEdit(preview, text);
    const hasText = guestDraftClipboardText(text).length > 0;

    const store = (next: GuestDraftText | null) => {
      setEdit(next);
      setFeedback("");
      savePreviewHandoffEdit(next);
    };

    return {
      text,
      edited: edit !== null,
      report,
      budget: guestDraftBudget(preview, text),
      canCopy: report.ready && hasText,
      feedback,
      change(patch) {
        const next = {
          hook: (patch.hook ?? text.hook).slice(0, GUEST_DRAFT_HOOK_MAX),
          body: (patch.body ?? text.body).slice(0, GUEST_DRAFT_BODY_MAX),
        };
        store(sameGuestDraft(next, original) ? null : next);
      },
      restore() {
        store(null);
        setFeedback("The original draft is back.");
      },
      async copy() {
        if (!report.ready || !hasText) {
          setFeedback(
            hasText
              ? "The truth check blocked copying. Fix the text shown below first."
              : "There is nothing to copy yet."
          );
          return;
        }
        try {
          if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
          await Promise.race([
            navigator.clipboard.writeText(guestDraftClipboardText(text)),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error("Clipboard timed out")), 1500)
            ),
          ]);
          setFeedback("Copied. Paste it into the platform and post it yourself.");
        } catch {
          setFeedback("Copy failed. Select the draft text and copy it by hand.");
        }
      },
    };
  }, [preview, edit, feedback]);
}
