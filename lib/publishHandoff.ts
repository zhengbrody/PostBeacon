import { auditDraftSafety, charBudget, platformCharLimit } from "./contentSafety";
import { publishDestination } from "./execution";
import { PLATFORMS } from "./platforms";
import type { Fact, PlatformPost, ProductProfile } from "./types";

/** Conservative application URL budget, not a platform/browser guarantee. */
const MAX_COMPOSE_URL_LENGTH = 1536;
const X_INTENT = "https://twitter.com/intent/tweet";

export type PublishHandoff =
  | {
      kind: "prefilled-compose";
      href: string;
      text: string;
      privacyNotice: string;
      reason: string;
    }
  | {
      kind: "copy-and-open";
      href: string;
      text: string;
      privacyNotice: string;
      reason: string;
      /** Set when X's composer shortcut would apply but this draft cannot use it. */
      whyManual?: string;
    }
  | {
      kind: "unavailable";
      reason: string;
    };

/**
 * Projects a reviewed draft into a user-initiated handoff, never a publication.
 * No credentials, fetch, state mutation, inferred destination or silent clipping.
 * X's official publish widget uses /intent/tweet. Reddit's API submit contract
 * does not establish a supported text-prefill web URL, so it stays copy-and-open.
 */
export function buildPublishHandoff({
  platformId,
  post,
  facts,
  profile,
}: {
  platformId: string;
  post: Pick<PlatformPost, "hook" | "body">;
  facts: Fact[];
  profile: ProductProfile;
}): PublishHandoff {
  if (!PLATFORMS.some((platform) => platform.id === platformId)) {
    return { kind: "unavailable", reason: "No verified destination for this channel." };
  }
  const destination = publishDestination(platformId);
  if (!destination) {
    return { kind: "unavailable", reason: "No verified destination for this channel." };
  }
  const text = `${post.hook}\n\n${post.body}`;
  if (!text.trim()) {
    return { kind: "unavailable", reason: "Write a draft before opening the platform." };
  }
  const safety = auditDraftSafety(post, facts, profile, platformId);
  if (!safety.ready) {
    return {
      kind: "unavailable",
      reason: "Truth check blocked handoff — repair the highlighted draft issues first.",
    };
  }

  const manual = (reason: string, whyManual?: string): PublishHandoff => ({
    kind: "copy-and-open",
    href: destination,
    text,
    privacyNotice:
      "Opening the platform does not send the draft in the URL. Copying puts it on your clipboard; paste and review it on the platform. PostBeacon does not publish it or add account tokens.",
    reason,
    ...(whyManual ? { whyManual } : {}),
  });
  // On X a fallback to the manual path says why the shortcut does not apply.
  const fallback = (reason: string) => manual(reason, reason);
  if (platformId !== "twitter") {
    return manual("Copy the draft, open the platform and review before posting.");
  }
  const limit = platformCharLimit(platformId);
  if (!limit || !charBudget(post, limit).fitsSingle) {
    return fallback(
      "This draft needs a thread. Copy the complete draft and split it on X; no segment is sent or removed automatically."
    );
  }
  // The shared gate counts UTF-16 units. This deliberately stricter bound avoids
  // claiming that CJK text/emoji fits X's weighted limit; it is not a replacement
  // for X's final composer validation and does not strip or rewrite any character.
  const conservativeLength = Array.from(text).reduce(
    (length, character) => length + (character.charCodeAt(0) <= 0x7f ? 1 : 2),
    0
  );
  if (conservativeLength > limit) {
    return fallback(
      "The draft may exceed X's weighted single-post limit. Copy the complete draft and review the length on X."
    );
  }
  const url = new URL(X_INTENT);
  url.search = new URLSearchParams({ text }).toString();
  if (url.href.length > MAX_COMPOSE_URL_LENGTH) {
    return fallback(
      "The prefilled URL would be too long. Copy the complete draft and paste it on X instead."
    );
  }
  return {
    kind: "prefilled-compose",
    href: url.href,
    text,
    privacyNotice:
      "Opening X sends this draft to X in the URL, which may remain in browser history. PostBeacon does not add account tokens. Review the draft and press Post on X yourself; opening it does not publish it.",
    reason: "Review this draft in X's composer. It is not published automatically.",
  };
}

/**
 * How far a manual handoff has gone in this session. Copying a draft or
 * opening the platform is not a publication: the only way to "published" is
 * the founder's own confirmation, which is recorded elsewhere as an
 * experiment. This is interface state; it is never saved.
 */
export type HandoffStage = "prepared" | "copied" | "opened";

export type HandoffEvent = "copied" | "opened" | "not-yet" | "draft-changed";

export function nextHandoffStage(stage: HandoffStage, event: HandoffEvent): HandoffStage {
  if (event === "not-yet" || event === "draft-changed") return "prepared";
  // Opening the platform is the later step: a copy afterwards does not undo it.
  if (event === "copied") return stage === "opened" ? "opened" : "copied";
  return "opened";
}

/** After a copy or an open the founder is asked; before it, nothing is. */
export function asksIfPublished(stage: HandoffStage): boolean {
  return stage !== "prepared";
}

export function handoffStageLabel(stage: HandoffStage, platformName: string): string {
  return stage === "copied"
    ? "Draft copied. Nothing is recorded as published."
    : stage === "opened"
      ? `${platformName} opened. Nothing is recorded as published.`
      : "Draft ready. You post it by hand.";
}
