"use client";

import { useEffect, useState } from "react";

/**
 * The current time, refreshed once a minute while the page is open. Anything
 * derived from the clock (a check that becomes due, the next move) takes its
 * time from here, so an open tab does not keep showing an hour-old decision.
 * A local timer only: nothing is fetched or polled.
 */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
