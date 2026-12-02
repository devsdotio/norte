import { AlertCircle, AlertTriangle, CheckCircle2, Info, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

type NoticeTone = "danger" | "warning" | "info" | "success";

const TONE: Record<NoticeTone, { box: string; icon: LucideIcon }> = {
  danger: { box: "bg-danger-soft text-danger", icon: AlertCircle },
  warning: { box: "bg-warning-soft text-warning", icon: AlertTriangle },
  info: { box: "bg-info-soft text-info-ink", icon: Info },
  success: { box: "bg-success-soft text-success", icon: CheckCircle2 },
};

/**
 * Inline message (load errors, setup hints, form errors). Danger is announced
 * immediately (role="alert"); the rest politely (role="status").
 */
export function Notice({
  tone = "info",
  title,
  action,
  className,
  children,
}: {
  tone?: NoticeTone;
  title?: string;
  /** A way out — e.g. a Retry link — so an error is never a dead end. */
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  const t = TONE[tone];
  const Icon = t.icon;
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn("flex gap-3 rounded-2xl px-4 py-3 text-sm shadow-well animate-fade-in", t.box, className)}
    >
      <Icon aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        <div className={cn("break-words", title && "mt-0.5 opacity-90")}>{children}</div>
        {action ? <div className="mt-2">{action}</div> : null}
      </div>
    </div>
  );
}

/** Empty list / table state: what's missing and, ideally, what to do next. */
export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mt-6 flex flex-col items-center rounded-2xl bg-surface-lavender px-6 py-10 text-center shadow-well",
        className,
      )}
    >
      {Icon ? (
        <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-surface-card bg-sheen-light text-info shadow-chip">
          <Icon aria-hidden className="h-5 w-5" />
        </span>
      ) : null}
      <p className="text-sm font-semibold text-ink">{title}</p>
      {children ? <div className="mt-1 max-w-sm text-sm text-ink-muted">{children}</div> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
