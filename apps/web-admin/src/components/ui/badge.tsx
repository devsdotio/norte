import type { UiTone } from "@norte/shared";

import { cn } from "@/lib/utils";

/**
 * Status pill — the web twin of the mobile StatusPill. Tones come from
 * `uiTone` in @norte/shared (soft fill + AA text), so a status reads the same
 * in the admin tables and in the apps.
 */
const TONE: Record<UiTone, { pill: string; dot: string }> = {
  neutral: { pill: "bg-surface-muted text-ink-muted", dot: "bg-ink-subtle" },
  info: { pill: "bg-info-soft text-info-ink", dot: "bg-info" },
  accent: { pill: "bg-accent-soft text-ink", dot: "bg-accent" },
  success: { pill: "bg-success-soft text-success", dot: "bg-success" },
  warning: { pill: "bg-warning-soft text-warning", dot: "bg-warning" },
  danger: { pill: "bg-danger-soft text-danger", dot: "bg-danger" },
};

export function Badge({
  tone = "neutral",
  dot = true,
  className,
  children,
}: {
  tone?: UiTone;
  /** A small colour dot, so the tone doesn't rely on colour of text alone. */
  dot?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const t = TONE[tone];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold",
        t.pill,
        className,
      )}
    >
      {dot ? <span aria-hidden className={cn("h-1.5 w-1.5 rounded-full", t.dot)} /> : null}
      {children}
    </span>
  );
}

/** Small count bubble (nav badges). */
export function CountBadge({ count, className }: { count: number; className?: string }) {
  if (count <= 0) return null;
  return (
    <span
      className={cn(
        "min-w-[1.25rem] rounded-full bg-danger px-1.5 py-0.5 text-center text-[10px] font-bold leading-none text-danger-fg",
        className,
      )}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}
