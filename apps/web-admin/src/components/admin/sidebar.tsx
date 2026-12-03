"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { adminNav, adminPilotTagline } from "@/config/navigation";
import { PHASE1_BOGO } from "@norte/shared";
import { LogOut, Package, Plus } from "lucide-react";
import { signOutAdmin } from "@/app/(admin)/auth-actions";
import { Button } from "@/components/ui/button";
import { CountBadge } from "@/components/ui/badge";

type SidebarProps = {
  displayName?: string;
  kycBadge?: number;
};

/** Overview matches only "/"; every other item also owns its sub-pages. */
function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

export function Sidebar({ displayName = "Admin", kycBadge }: SidebarProps) {
  const pathname = usePathname();

  return (
    <aside className="flex h-full w-[248px] shrink-0 flex-col rounded-3xl bg-surface-card bg-sheen-light p-4 shadow-float">
      <div className="mb-6 flex items-center gap-3 px-2 pt-2">
        <div
          aria-hidden
          className="flex h-11 w-11 items-center justify-center rounded-full bg-primary bg-sheen-dark text-sm font-bold text-primary-fg shadow-button-primary"
        >
          {displayName.slice(0, 1).toUpperCase()}
        </div>
        <div className="min-w-0">
          <p className="text-xs text-ink-muted">Hello,</p>
          <p className="truncate text-sm font-semibold text-ink">{displayName}</p>
        </div>
      </div>

      <nav aria-label="Main" className="flex flex-1 flex-col gap-1">
        {adminNav.map((item) => {
          const active = isActive(pathname, item.href);
          const Icon = item.icon;
          const badge = item.href === "/kyc" && kycBadge != null && kycBadge > 0 ? kycBadge : item.badge;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-touch items-center gap-3 rounded-2xl px-3 text-sm font-medium",
                "transition-[background-color,color,box-shadow,transform] duration-fast active:scale-[0.98]",
                active
                  ? "bg-info bg-sheen-blue text-info-fg shadow-button-blue"
                  : "text-ink-muted hover:bg-surface-muted hover:text-ink",
              )}
            >
              <Icon aria-hidden className="h-[18px] w-[18px] shrink-0" strokeWidth={2} />
              <span className="flex-1">{item.label}</span>
              {badge != null && badge > 0 ? (
                <>
                  <CountBadge count={badge} className={active ? "bg-white/25 text-white" : undefined} />
                  <span className="sr-only">({badge} waiting)</span>
                </>
              ) : null}
            </Link>
          );
        })}
      </nav>

      <div className="mt-4 rounded-2xl bg-graphite bg-sheen-dark p-4 text-white shadow-dark-card">
        <div className="mb-3 flex items-center gap-2 text-xs font-medium text-graphite-fg">
          <Package aria-hidden className="h-4 w-4" />
          Today&apos;s pilot
        </div>
        <ul className="space-y-1 text-[11px] text-graphite-fg">
          <li>Zone: {PHASE1_BOGO.zoneSlug}</li>
          <li>Delivery base: ₱{PHASE1_BOGO.deliveryFeeBasePhp}</li>
          <li>Commission: {PHASE1_BOGO.commissionRateOnDelivery * 100}% on fee</li>
        </ul>
        <p className="mt-3 text-[10px] text-graphite-muted">{adminPilotTagline}</p>
        {/* Not wired yet: say so instead of a button that silently does nothing. */}
        <Button
          variant="accent"
          size="sm"
          disabled
          title="Creating errands from admin is not available yet"
          className="mt-4 w-full"
        >
          New errand
          <Plus aria-hidden />
          <span className="ml-1 rounded-full bg-graphite/10 px-1.5 text-[10px]">Soon</span>
        </Button>
      </div>

      <form action={signOutAdmin} className="mt-4">
        <Button type="submit" variant="outline" className="w-full">
          <LogOut aria-hidden />
          Sign out
        </Button>
      </form>
    </aside>
  );
}
