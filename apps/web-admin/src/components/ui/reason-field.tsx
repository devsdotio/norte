"use client";

import { useId } from "react";

import { cn } from "@/lib/utils";

/**
 * Reason box for reject / suspend flows. Shows how many characters are still
 * needed, so a disabled Save never looks broken, and focuses itself on open.
 */
export function ReasonField({
  value,
  onChange,
  label,
  placeholder,
  minChars,
  hint,
  rows = 3,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  /** Accessible label (visually hidden). */
  label: string;
  placeholder?: string;
  minChars: number;
  /** Extra line under the box, e.g. who will see the reason. */
  hint?: string;
  rows?: number;
  className?: string;
}) {
  const id = useId();
  const length = value.trim().length;
  const remaining = Math.max(0, minChars - length);

  return (
    <div className={cn("w-full", className)}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <textarea
        id={id}
        autoFocus
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-describedby={`${id}-count`}
        rows={rows}
        className="w-full resize-y rounded-xl border border-transparent bg-surface-muted p-2.5 text-xs text-ink shadow-well outline-none transition duration-fast placeholder:text-ink-subtle focus:border-info focus:bg-surface-card focus:shadow-none focus:ring-4 focus:ring-info/15 focus-visible:outline-none"
      />
      <p
        id={`${id}-count`}
        aria-live="polite"
        className={cn("mt-1 text-[11px] leading-snug", remaining > 0 ? "text-ink-muted" : "text-success")}
      >
        {remaining > 0 ? `${remaining} more character${remaining === 1 ? "" : "s"} needed` : "Ready to save"}
        {hint ? <span className="text-ink-muted"> · {hint}</span> : null}
      </p>
    </div>
  );
}
