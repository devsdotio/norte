import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

/** White card with a flat hairline edge: the admin has no 3D depth (ADR-061). */
export function Card({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("scroll-mt-28 rounded-2xl bg-surface-card p-5 shadow-rim", className)} {...props}>
      {children}
    </div>
  );
}

export function CardTitle({
  icon: Icon,
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement> & { icon?: LucideIcon }) {
  return (
    <h2 className={cn("flex items-center gap-2 text-section text-ink", className)} {...props}>
      {Icon ? <Icon aria-hidden className="h-[18px] w-[18px] shrink-0 text-info" /> : null}
      <span>{children}</span>
    </h2>
  );
}
