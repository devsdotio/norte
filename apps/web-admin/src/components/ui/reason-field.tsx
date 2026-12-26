"use client";

import { Check, Plus } from "lucide-react";
import { useId } from "react";

import { labelClass, textareaClass } from "@/components/ui/field";
import { cn } from "@/lib/utils";

/**
 * Reason box for reject / suspend flows. Shows how many characters are still
 * needed, so a disabled Save never looks broken.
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
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <textarea
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-describedby={`${id}-count`}
        rows={rows}
        className={textareaClass}
      />
      <p
        id={`${id}-count`}
        aria-live="polite"
        className={cn("mt-1.5 flex flex-wrap items-center gap-x-1 text-xs", remaining > 0 ? "text-ink-muted" : "text-success")}
      >
        {remaining > 0 ? null : <Check aria-hidden className="h-3.5 w-3.5" />}
        {remaining > 0 ? `${remaining} more character${remaining === 1 ? "" : "s"} needed` : "Ready to save"}
        {hint ? <span className="text-ink-muted"> · {hint}</span> : null}
      </p>
      {prompts.length > 0 ? (
        <div role="group" aria-label="Common reasons" className="mt-3 flex flex-wrap gap-1.5">
          {prompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              // Added to what's typed, never over it.
              onClick={() => onChange(value.trim() ? `${value.trim()} ${prompt}` : prompt)}
              className="inline-flex items-center gap-1 rounded-full bg-info-soft py-1.5 pl-2 pr-3 text-left text-xs font-medium text-info-ink transition-colors duration-fast hover:bg-surface-lavender"
            >
              <Plus aria-hidden className="h-3.5 w-3.5 shrink-0" />
              {prompt}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
