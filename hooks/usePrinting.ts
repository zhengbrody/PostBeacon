"use client";

import { useEffect, useState } from "react";
import { flushSync } from "react-dom";

/**
 * True while the browser prints (Print / Cmd+P). Set synchronously before the
 * print snapshot, so a page can mount its full report for the paper.
 */
export function usePrinting(): boolean {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const before = () => flushSync(() => setPrinting(true));
    const after = () => setPrinting(false);
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);
  return printing;
}
