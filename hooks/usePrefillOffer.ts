import { useState } from "react";

/** A sentence offered to a form from elsewhere on the page. A new `count` is a new offer. */
export interface PrefillOffer {
  text: string;
  count: number;
}

/**
 * Puts an offered sentence into a field without ever wiping what the founder
 * typed: an empty field (or one still holding an earlier offer) takes it, and
 * a field with the founder's own words keeps them until the founder says to
 * replace them. Ephemeral: nothing here is saved.
 */
export function usePrefillOffer(
  offer: PrefillOffer | undefined,
  current: string,
  apply: (text: string) => void
) {
  const [seen, setSeen] = useState(0);
  const [applied, setApplied] = useState("");
  const [waiting, setWaiting] = useState<string>();
  const take = (text: string) => {
    apply(text);
    setApplied(text);
    setWaiting(undefined);
  };
  // Decided during render, so the field shows the sentence in the same commit.
  if (offer && offer.count !== seen) {
    setSeen(offer.count);
    if (offer.text && offer.text !== current) {
      if (!current.trim() || current === applied) take(offer.text);
      else setWaiting(offer.text);
    }
  }
  return {
    /** The offered sentence, while the founder has not chosen. */
    waiting,
    replace: () => waiting !== undefined && take(waiting),
    keep: () => setWaiting(undefined),
  };
}
