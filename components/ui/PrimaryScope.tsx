"use client";

import { createContext, useContext, type ReactNode } from "react";

const PrimaryAllowed = createContext(true);

/**
 * One filled button per screen. A part of the page that is not the screen's
 * task is wrapped with `allowed={false}`, and every primary `Button` inside
 * renders outlined; nothing else about it changes. A scope cannot re-allow
 * what an outer scope held back, except a dialog (`reset`), which is a screen
 * of its own over the page.
 */
export function PrimaryScope({
  allowed,
  reset = false,
  children,
}: {
  allowed: boolean;
  reset?: boolean;
  children: ReactNode;
}) {
  const outer = useContext(PrimaryAllowed);
  return (
    <PrimaryAllowed.Provider value={reset ? allowed : outer && allowed}>
      {children}
    </PrimaryAllowed.Provider>
  );
}

export function usePrimaryAllowed(): boolean {
  return useContext(PrimaryAllowed);
}
