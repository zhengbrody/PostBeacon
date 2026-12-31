"use client";

import { useId, useState, type ReactNode } from "react";

/**
 * One collapsed row that opens in place. The content stays mounted while
 * closed (`hidden`), so what the founder typed or chose inside survives a
 * close, and nothing inside can be reached until the row is open.
 */
export function Disclosure({
  label,
  open: controlled,
  onOpenChange,
  className = "",
  children,
}: {
  label: ReactNode;
  /** With `onOpenChange`, the parent owns whether the row is open. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  children: ReactNode;
}) {
  const [own, setOwn] = useState(false);
  const open = controlled ?? own;
  const panelId = useId();
  return (
    <div className={`rounded-xl border border-line ${className}`}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => (onOpenChange ?? setOwn)(!open)}
        className="flex min-h-11 w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm text-neutral-300 transition-colors hover:text-neutral-100"
      >
        <span>{label}</span>
        <span
          aria-hidden
          className={`text-neutral-500 transition-transform ${open ? "rotate-180" : ""}`}
        >
          ⌄
        </span>
      </button>
      <div id={panelId} hidden={!open} className="border-t border-line">
        {children}
      </div>
    </div>
  );
}
