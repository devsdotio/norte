import { Loader2 } from "lucide-react";
import { forwardRef } from "react";

import { cn } from "@/lib/utils";

/**
 * Admin button: the mobile KitButton's variants, drawn flat (ADR-061).
 *
 *   primary  graphite — the usual action
 *   accent   Sunset Coral with graphite text — the one call to action per page
 *   blue     Electric Blue — selection / informational actions
 *   outline  white with a rim — secondary
 *   quiet    text only — tertiary
 *   danger   destructive (suspend, reject)
 *   dangerOutline  the entry point to a destructive flow
 */
export type ButtonVariant = "primary" | "accent" | "blue" | "outline" | "quiet" | "danger" | "dangerOutline";
export type ButtonSize = "sm" | "md" | "lg";

const BASE =
  "relative inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap font-semibold " +
  "transition-[filter,background-color,color] duration-instant ease-out " +
  "disabled:pointer-events-none disabled:opacity-45 " +
  "aria-[busy=true]:pointer-events-none";

const VARIANT: Record<ButtonVariant, string> = {
  primary: "bg-primary text-primary-fg hover:brightness-125",
  accent: "bg-accent text-accent-fg hover:brightness-105",
  blue: "bg-info text-info-fg hover:brightness-110",
  outline:
    "bg-surface-card text-ink shadow-rim hover:bg-surface-muted",
  quiet: "bg-transparent text-ink-muted hover:bg-surface-muted hover:text-ink",
  danger: "bg-danger text-danger-fg hover:brightness-110",
  dangerOutline:
    "bg-surface-card text-ink-muted shadow-rim hover:bg-danger-soft hover:text-danger",
};

const SIZE: Record<ButtonSize, string> = {
  sm: "h-9 min-w-9 rounded-xl px-3 text-xs [&_svg]:h-3.5 [&_svg]:w-3.5",
  md: "h-11 min-w-touch rounded-2xl px-4 text-sm [&_svg]:h-4 [&_svg]:w-4",
  lg: "h-12 min-w-touch rounded-full px-6 text-sm font-bold [&_svg]:h-4 [&_svg]:w-4",
};

/** Class string for things that should look like a button (e.g. a Next <Link>). */
export function buttonClass(variant: ButtonVariant = "primary", size: ButtonSize = "md", className?: string) {
  return cn(BASE, VARIANT[variant], SIZE[size], className);
}

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows a spinner, keeps the width, and blocks repeat clicks. */
  loading?: boolean;
  /** Label while loading, e.g. "Saving…". Defaults to the children. */
  loadingLabel?: React.ReactNode;
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", loading, loadingLabel, className, children, type = "button", disabled, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled}
      aria-busy={loading || undefined}
      className={buttonClass(variant, size, className)}
      {...props}
    >
      {loading ? (
        <>
          <Loader2 aria-hidden className="animate-spin" />
          {loadingLabel ?? children}
        </>
      ) : (
        children
      )}
    </button>
  );
});
