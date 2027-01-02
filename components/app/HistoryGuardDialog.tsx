"use client";

import { useEffect, useRef } from "react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import {
  historyGuardCopy,
  type HistoryAtRisk,
  type HistoryGuardAction,
  type ProductChange,
} from "@/lib/historyGuard";

/**
 * Asked before a rebuilt strategy or a re-analysis replaces a plan that has
 * published experiments, and before a project is analysed from another site.
 * Keeping what is there is the default and the Esc key.
 */
export function HistoryGuardDialog({
  action,
  risk,
  change,
  onKeep,
  onProceed,
}: {
  action: HistoryGuardAction;
  risk: HistoryAtRisk | null;
  change?: ProductChange | null;
  onKeep: () => void;
  onProceed: () => void;
}) {
  const copy = historyGuardCopy(action, risk, change);
  const keepRef = useRef<HTMLButtonElement>(null);
  const proceedRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const opener = document.activeElement;
    keepRef.current?.focus();
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onKeyDown={(event) => {
        if (event.key === "Escape") onKeep();
        if (event.key !== "Tab") return;
        // Two controls: Tab moves between them and never behind the dialog.
        event.preventDefault();
        const next = document.activeElement === keepRef.current ? proceedRef : keepRef;
        next.current?.focus();
      }}
    >
      <Card
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="history-guard-title"
        aria-describedby="history-guard-body"
        className="w-full max-w-md p-6"
      >
        <h2 id="history-guard-title" className="text-lg font-semibold">
          {copy.title}
        </h2>
        <p id="history-guard-body" className="mt-2 text-sm text-neutral-300">
          {copy.body}
        </p>
        <div className="mt-5 flex flex-col gap-2 sm:flex-row-reverse">
          <Button ref={keepRef} className="min-h-11" onClick={onKeep}>
            {copy.keep}
          </Button>
          <Button
            ref={proceedRef}
            variant="outline"
            className="min-h-11"
            onClick={onProceed}
          >
            {copy.proceed}
          </Button>
        </div>
      </Card>
    </div>
  );
}
