"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import type { ToolStatus } from "@/lib/toolStatus";

const ROW =
  "flex min-h-11 w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-left";

function RowLabel({
  title,
  status,
  action,
}: {
  title: string;
  status: ToolStatus;
  action: string;
}) {
  return (
    <>
      <span className="text-sm font-medium text-neutral-100">{title}</span>
      <span className="flex items-center gap-3 text-xs">
        <span className={status.attention ? "text-accent-300" : "text-neutral-500"}>
          {status.text}
        </span>
        <span className="text-neutral-400">{action}</span>
      </span>
    </>
  );
}

/**
 * The same row for a tool that lives on another surface: its name, its state
 * and where it opens. Used on Today for an Agent tool that needs the founder.
 */
export function ToolLinkRow({
  title,
  status,
  onOpen,
}: {
  title: string;
  status: ToolStatus;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`${ROW} rounded-xl border border-line`}
    >
      <RowLabel title={title} status={status} action="Open in Agent" />
    </button>
  );
}

/**
 * A secondary tool as one row: its name, what state it is in, and Open. The
 * tool stays mounted while closed, so nothing it is doing is interrupted, and
 * a row whose status needs the founder opens by itself. With `autoOpen` off
 * (the setup page, where one button leads) the row stays closed and its status
 * text alone says that something waits.
 */
export function ToolDisclosure({
  title,
  status,
  openSignal = 0,
  autoOpen = true,
  children,
}: {
  title: string;
  status: ToolStatus;
  /** Bump to open the row from outside (e.g. a Today action that leads here). */
  openSignal?: number;
  autoOpen?: boolean;
  children: ReactNode;
}) {
  const opensItself = autoOpen && status.attention;
  const [open, setOpen] = useState(opensItself);
  const panelId = useId();
  useEffect(() => {
    if (opensItself) setOpen(true);
  }, [opensItself]);
  // Opened from outside during render, not in an effect: whoever asked can
  // scroll to the row in the same commit and find it at its full height.
  const [signal, setSignal] = useState(0);
  if (signal !== openSignal) {
    setSignal(openSignal);
    if (openSignal > 0) setOpen(true);
  }

  return (
    <div className="rounded-xl border border-line">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((current) => !current)}
        className={ROW}
      >
        <RowLabel title={title} status={status} action={open ? "Close" : "Open"} />
      </button>
      <div id={panelId} hidden={!open} className="border-t border-line p-3 sm:p-4">
        {children}
      </div>
    </div>
  );
}
