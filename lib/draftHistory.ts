import type { PlatformPost } from "./types";

/** The parts of a draft a founder can change and take back. */
export type DraftText = Pick<PlatformPost, "hook" | "body" | "hookVariants">;

/**
 * The most recent replacement of what the workbench shows, kept for one Undo.
 * Session-only: the drafts themselves live in the plan state, and an undo
 * writes the earlier text back through the same path an edit uses.
 */
export interface DraftReplacement {
  cause: "edit" | "opening" | "rewrite" | "new-version" | "discarded-edit";
  /** The version that was on screen before. */
  postIdx: number;
  /** Earlier text of every draft that was overwritten; empty when none was. */
  before: { idx: number; text: DraftText }[];
  /** An edit that was open and not saved when the version changed. */
  unsaved?: Pick<PlatformPost, "hook" | "body">;
}

export interface UndoPlan {
  select: number;
  patches: { idx: number; patch: DraftText }[];
  reopenEdit?: Pick<PlatformPost, "hook" | "body">;
}

const REPLACEMENT_LABEL: Record<DraftReplacement["cause"], string> = {
  edit: "Edit saved.",
  opening: "Opening changed.",
  rewrite: "This draft was rewritten.",
  "new-version": "A new version was added and selected.",
  "discarded-edit": "Your unsaved edit was closed.",
};

export function replacementLabel(replacement: DraftReplacement): string {
  return REPLACEMENT_LABEL[replacement.cause];
}

export function draftText(post: PlatformPost): DraftText {
  return {
    hook: post.hook,
    body: post.body,
    ...(post.hookVariants ? { hookVariants: [...post.hookVariants] } : {}),
  };
}

const sameText = (a: DraftText, b: DraftText) =>
  a.hook === b.hook &&
  a.body === b.body &&
  JSON.stringify(a.hookVariants ?? []) === JSON.stringify(b.hookVariants ?? []);

/** Drafts whose text differs after a rewrite, with the text they had before. */
export function overwrittenDrafts(
  before: PlatformPost[],
  after: PlatformPost[]
): DraftReplacement["before"] {
  return before.flatMap((post, idx) =>
    after[idx] && !sameText(draftText(post), draftText(after[idx]))
      ? [{ idx, text: draftText(post) }]
      : []
  );
}

/** What one Undo does: which texts go back, and which version is shown. */
export function undoPlan(replacement: DraftReplacement): UndoPlan {
  return {
    select: replacement.postIdx,
    patches: replacement.before.map(({ idx, text }) => ({
      idx,
      patch: { hook: text.hook, body: text.body, hookVariants: text.hookVariants ?? [] },
    })),
    ...(replacement.unsaved ? { reopenEdit: replacement.unsaved } : {}),
  };
}
