"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { PrimaryScope } from "./PrimaryScope";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/**
 * A modal the page behind cannot show through or be tabbed into. It closes on
 * Escape, on the backdrop and on its Close button, keeps Tab inside, and gives
 * the focus back to where it was. The page behind is locked from scrolling
 * while it is open. The body scrolls; the footer stays in view,
 * so the confirming button can be reached on a short screen without scrolling.
 */
export function Dialog({
  title,
  onClose,
  footer,
  children,
}: {
  title: string;
  onClose: () => void;
  footer: ReactNode;
  children: ReactNode;
}) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    panel.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close.current();
        return;
      }
      if (event.key !== "Tab" || !panel.current) return;
      const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (item) => !item.closest("[hidden]")
      );
      if (!items.length) return event.preventDefault();
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      const inside = panel.current.contains(active) && active !== panel.current;
      if (event.shiftKey ? !inside || active === first : !inside || active === last) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    // The page behind does not scroll under the dialog. What the page had is
    // put back, so a dialog opened over another leaves the lock in place.
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", onKey, true);
      opener?.focus?.({ preventScroll: true });
    };
  }, []);

  return (
    // A dialog is a screen of its own: its confirm may be filled whatever the
    // page behind holds back.
    <PrimaryScope allowed reset>
      <div
        className="no-print fixed inset-0 z-50 flex items-end justify-center bg-black/75 sm:items-center sm:p-4"
        onClick={onClose}
      >
        <div
          ref={panel}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          tabIndex={-1}
          onClick={(event) => event.stopPropagation()}
          className="flex max-h-[100dvh] w-full max-w-lg flex-col rounded-t-xl border border-line bg-surface outline-none sm:max-h-[calc(100dvh-2rem)] sm:rounded-xl"
        >
          <div className="flex items-start justify-between gap-3 px-5 pt-4">
            <h2 id={titleId} className="break-words text-lg font-semibold text-neutral-50">
              {title}
            </h2>
            <button
              type="button"
              aria-label="Close"
              onClick={onClose}
              className="-mr-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-white/5 hover:text-neutral-100"
            >
              <span aria-hidden>✕</span>
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">{children}</div>
          <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
            {footer}
          </div>
        </div>
      </div>
    </PrimaryScope>
  );
}
