import type { GuestDraftEditState } from "@/hooks/useGuestDraftEdit";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { DraftSafetyNotice } from "./results/DraftSafetyNotice";

/** The signed-out draft as something the visitor can reword and copy. Every
 * value comes from useGuestDraftEdit; nothing here leaves the browser. */
export function GuestDraftEditor({
  draft,
  caveats,
}: {
  draft: GuestDraftEditState;
  caveats?: string;
}) {
  const { budget } = draft;
  return (
    <div className="mt-4 rounded-lg border border-line bg-surface-2/60 p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
        {draft.edited ? "Your edit of the draft" : "Draft you can edit"}
      </p>
      <Field
        label="First line"
        value={draft.text.hook}
        onChange={(hook) => draft.change({ hook })}
        textarea
        className="mt-3"
      />
      <Field
        label="Post"
        value={draft.text.body}
        onChange={(body) => draft.change({ body })}
        textarea
        rows={8}
        className="mt-3"
      />
      {budget && (
        <p className="mt-2 text-[11px] text-neutral-500">
          {budget.total} of {budget.limit} characters.
          {!budget.fitsSingle && budget.fitsThread
            ? " Too long for one post; each blank-line part fits, so it can go out as a thread."
            : ""}
        </p>
      )}
      {caveats && (
        <p className="mt-3 text-xs leading-relaxed text-amber-300/80">
          Watch out: {caveats}
        </p>
      )}

      <div className="mt-3 space-y-2">
        <DraftSafetyNotice report={draft.report} />
        {!draft.report.ready && (
          <p className="text-[11px] leading-relaxed text-neutral-500">
            Your text is kept as you typed it. This preview can only check an edit against
            the draft the server verified, so a new number, limitation or result is blocked
            here. Sign in to confirm facts in the Fact Ledger.
          </p>
        )}
      </div>

      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <Button
          type="button"
          onClick={() => void draft.copy()}
          disabled={!draft.canCopy}
          className="min-h-11"
        >
          Copy draft
        </Button>
        {draft.edited && (
          <Button
            type="button"
            variant="outline"
            onClick={draft.restore}
            className="min-h-11"
          >
            Restore the original
          </Button>
        )}
        {draft.feedback && (
          <p className="text-xs text-neutral-300" role="status">
            {draft.feedback}
          </p>
        )}
      </div>
      <p className="mt-3 text-[11px] leading-relaxed text-neutral-500">
        Edits stay in this browser. They are not sent to PostBeacon or an AI provider and
        use no preview attempt. PostBeacon does not post for you.
      </p>
    </div>
  );
}
