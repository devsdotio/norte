import type { UiTone } from "@norte/shared";
import { CircleAlert, CircleCheck, CircleDot, CircleMinus, TriangleAlert, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Status pill — the web twin of the mobile StatusPill. Tones come from
 * `uiTone` in @norte/shared (soft fill + AA text), so a status reads the same
 * in the admin tables and in the apps. The icon says it without the colour.
 */
const TONE: Record<UiTone, { pill: string; icon: LucideIcon }> = {
  neutral: { pill: "bg-surface-muted text-ink-muted", icon: CircleMinus },
  info: { pill: "bg-info-soft text-info-ink", icon: CircleDot },
  accent: { pill: "bg-accent-soft text-ink", icon: CircleDot },
  success: { pill: "bg-success-soft text-success", icon: CircleCheck },
  warning: { pill: "bg-warning-soft text-warning", icon: TriangleAlert },
  danger: { pill: "bg-danger-soft text-danger", icon: CircleAlert },
};

export function Badge({
  tone = "neutral",
  icon,
  className,
  children,
}: {
  tone?: UiTone;
  /** In place of the tone's own icon. */
  icon?: LucideIcon;
  className?: string;
  children: React.ReactNode;
}) {
  const t = TONE[tone];
  const Icon = icon ?? t.icon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full py-0.5 pl-1.5 pr-2.5 text-xs font-semibold",
        t.pill,
        className,
      )}
    >
      <Icon aria-hidden className="h-3.5 w-3.5 shrink-0" />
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
