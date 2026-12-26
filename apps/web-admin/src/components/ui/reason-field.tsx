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
  prompts = [],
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
  /** Common reasons, one click each; the text stays editable. */
  prompts?: readonly string[];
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
        className="w-full resize-y rounded-xl border border-field bg-surface-card p-2.5 text-xs text-ink outline-none transition duration-fast placeholder:text-ink-subtle focus:border-info focus:ring-4 focus:ring-info/15 focus-visible:outline-none"
      />
      <p
        id={`${id}-count`}
        aria-live="polite"
        className={cn("mt-1 text-[11px] leading-snug", remaining > 0 ? "text-ink-muted" : "text-success")}
      >
        {remaining > 0 ? `${remaining} more character${remaining === 1 ? "" : "s"} needed` : "Ready to save"}
        {hint ? <span className="text-ink-muted"> · {hint}</span> : null}
      </p>
      {prompts.length > 0 ? (
        <div role="group" aria-label="Common reasons" className="mt-1.5 flex flex-wrap gap-1">
          {prompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              // Added to what's typed, never over it.
              onClick={() => onChange(value.trim() ? `${value.trim()} ${prompt}` : prompt)}
              className="rounded-lg bg-info-soft px-2 py-1 text-left text-[11px] font-medium leading-snug text-info-ink transition-colors duration-fast hover:bg-surface-lavender"
            >
              {prompt}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
