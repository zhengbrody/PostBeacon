"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import type { ToolStatus } from "@/lib/toolStatus";

/**
 * A secondary tool as one row: its name, what state it is in, and Open. The
 * tool stays mounted while closed, so nothing it is doing is interrupted, and
 * a row whose status needs the founder opens by itself.
 */
export function ToolDisclosure({
  title,
  status,
  openSignal = 0,
  children,
}: {
  title: string;
  status: ToolStatus;
  /** Bump to open the row from outside (e.g. a Today action that leads here). */
  openSignal?: number;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(status.attention);
  const panelId = useId();
  useEffect(() => {
    if (status.attention) setOpen(true);
  }, [status.attention]);
  useEffect(() => {
    if (openSignal > 0) setOpen(true);
  }, [openSignal]);

  return (
    <div className="rounded-xl border border-line">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((current) => !current)}
        className="flex min-h-11 w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-left"
      >
        <span className="text-sm font-medium text-neutral-100">{title}</span>
        <span className="flex items-center gap-3 text-xs">
          <span className={status.attention ? "text-accent-300" : "text-neutral-500"}>
            {status.text}
          </span>
          <span className="text-neutral-400">{open ? "Close" : "Open"}</span>
        </span>
      </button>
      <div id={panelId} hidden={!open} className="border-t border-line p-3 sm:p-4">
        {children}
      </div>
    </div>
  );
}
