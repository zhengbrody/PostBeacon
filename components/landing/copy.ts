// The landing page's positioning, in one place: the hero, the page metadata and
// the share card read these, so the promise cannot differ between them.
// Both considered options and the reasons for this one: docs/M30-landing.md.

/** The headline, one sentence per line. */
export const HEADLINE = ["You built it.", "Now get people to try it."] as const;

export const AUDIENCE = "For independent founders who build with AI coding tools";

/** Who it is for and what it does, in one sentence. */
export const SUBLINE =
  "PostBeacon turns a product update into a post or a message you send yourself, then helps you learn from what comes back.";

export const SITE_TITLE = `PostBeacon — ${HEADLINE.join(" ")}`;
export const SITE_DESCRIPTION = `${AUDIENCE}. ${SUBLINE}`;

export const PRIMARY_CTA = { label: "Try with my product", href: "/app" } as const;
export const SECONDARY_CTA = { label: "See how it works", href: "/app?demo=1" } as const;
