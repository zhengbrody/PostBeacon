"use client";

import Link from "next/link";
import { ComponentProps } from "react";
import { usePrimaryAllowed } from "./PrimaryScope";

type Variant = "primary" | "ghost" | "outline";
type Size = "sm" | "md";

const base =
  "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed";

const variants: Record<Variant, string> = {
  primary: "bg-accent-600 text-white hover:bg-accent-500",
  ghost: "text-neutral-300 hover:text-white hover:bg-white/5",
  outline: "border border-line text-neutral-200 hover:border-accent-500",
};

const sizes: Record<Size, string> = {
  sm: "px-3 py-1.5 text-[13px]",
  md: "px-5 py-2.5 text-sm",
};

/**
 * At least 44 px tall below the `sm` breakpoint, where controls are pressed
 * with a finger; unchanged from `sm` up. Buttons take it through the `touch`
 * prop, and a label wrapping a checkbox or radio can use the class directly.
 */
export const TOUCH_TARGET = "max-sm:min-h-11";

function classes(variant: Variant, size: Size, className?: string, touch?: boolean) {
  return `${base} ${variants[variant]} ${sizes[size]} ${touch ? TOUCH_TARGET : ""} ${className ?? ""}`;
}

/** Outside the screen's one task (`PrimaryScope`), a filled button is outlined. */
function useShownVariant(variant: Variant): Variant {
  const allowed = usePrimaryAllowed();
  return variant === "primary" && !allowed ? "outline" : variant;
}

/**
 * `type` defaults to "button": inside a `<form>` only a button that says
 * `type="submit"` submits it.
 */
export function Button({
  variant = "primary",
  size = "md",
  touch,
  type = "button",
  className,
  ...props
}: ComponentProps<"button"> & { variant?: Variant; size?: Size; touch?: boolean }) {
  const shown = useShownVariant(variant);
  return (
    <button type={type} className={classes(shown, size, className, touch)} {...props} />
  );
}

export function ButtonLink({
  variant = "primary",
  size = "md",
  className,
  ...props
}: ComponentProps<typeof Link> & { variant?: Variant; size?: Size }) {
  const shown = useShownVariant(variant);
  return <Link className={classes(shown, size, className)} {...props} />;
}
