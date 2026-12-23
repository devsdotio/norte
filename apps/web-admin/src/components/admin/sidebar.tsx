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
import { peso } from "@/components/credit/money";
import { Wordmark } from "@/components/ui/wordmark";

import { useNavPending } from "./navigation-pending";

type SidebarProps = {
  displayName?: string;
  kycBadge?: number;
  /** Rider top-ups waiting for approval (F7.6). */
  topupBadge?: number;
  /** The zone's base delivery fee (F7.5); the row is hidden when unknown. */
  deliveryFromCentavos?: number | null;
};

/** Overview matches only "/"; every other item also owns its sub-pages. */
function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

/*
 * White floating rail — the desk-sized twin of the mobile floating tab bar:
 * wordmark, navigation (Electric Blue for where you are), today's pilot
 * numbers on a blue tile, then who's signed in.
 */
export function Sidebar({ displayName = "Admin", kycBadge, topupBadge, deliveryFromCentavos }: SidebarProps) {
  const pathname = usePathname();
  const { pendingHref, navigate } = useNavPending();
  // The clicked link turns active at once, not when the page arrives.
  const current = pendingHref ?? pathname;

  return (
    <aside className="sticky top-2.5 m-2.5 mr-0 flex h-[calc(100vh-1.25rem)] w-[14rem] shrink-0 flex-col overflow-y-auto rounded-3xl bg-surface-card bg-sheen-light p-3 shadow-float">
      <div className="flex items-center justify-between px-2 pb-5 pt-2">
        <Wordmark className="text-ink" />
        <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-ink">Admin</span>
      </div>

      <nav aria-label="Main" className="flex flex-1 flex-col gap-1">
        {adminNav.map((item) => {
          const active = isActive(current, item.href);
          const Icon = item.icon;
          const live = item.href === "/kyc" ? kycBadge : item.href === "/topups" ? topupBadge : undefined;
          const badge = live != null && live > 0 ? live : item.badge;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              onClick={(event) => {
                // New tab / window clicks keep the browser's own behaviour.
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                event.preventDefault();
                if (item.href !== pathname) navigate(item.href);
              }}
              className={cn(
                "group flex min-h-touch items-center gap-3 rounded-2xl px-2 text-sm font-medium",
                "transition-[background-color,color,box-shadow,transform] duration-fast active:scale-[0.98]",
                active
                  ? "bg-info bg-sheen-blue text-info-fg shadow-button-blue"
                  : "text-ink-muted hover:bg-surface-muted hover:text-ink",
              )}
            >
              <span
                className={cn(
                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-colors duration-fast",
                  active ? "bg-white/15" : "bg-surface-muted text-ink-muted group-hover:bg-surface-card group-hover:text-info",
                )}
              >
                <Icon aria-hidden className="h-[17px] w-[17px]" strokeWidth={2} />
              </span>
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

      <div className="mt-4 rounded-2xl bg-info bg-sheen-blue p-4 text-white shadow-header-blue">
        <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-white">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/15 text-accent-soft">
            <Package aria-hidden className="h-3.5 w-3.5" />
          </span>
          Today&apos;s pilot
        </div>
        <dl className="space-y-1.5 text-[11px]">
          <div className="flex justify-between gap-2">
            <dt className="text-white/75">Zone</dt>
            <dd className="truncate font-semibold text-white">{PHASE1_BOGO.zoneSlug}</dd>
          </div>
          {deliveryFromCentavos != null ? (
            <div className="flex justify-between gap-2">
              <dt className="text-white/75">Delivery base</dt>
              <dd className="font-semibold tabular-nums text-white">{peso(deliveryFromCentavos)}</dd>
            </div>
          ) : null}
          <div className="flex justify-between gap-2">
            <dt className="text-white/75">Commission</dt>
            <dd className="font-semibold tabular-nums text-white">
              {PHASE1_BOGO.commissionRateOnDelivery * 100}% on fee
            </dd>
          </div>
        </dl>
        <p className="mt-3 text-[10px] text-white/75">{adminPilotTagline}</p>
        {/* Not wired yet: say so instead of a button that silently does nothing. */}
        <Button
          variant="accent"
          size="sm"
          disabled
          title="Creating errands from admin is not available yet"
          className="mt-3 w-full"
        >
          New errand
          <Plus aria-hidden />
          <span className="ml-1 rounded-full bg-graphite/10 px-1.5 text-[10px]">Soon</span>
        </Button>
      </div>

      <div className="mt-3 flex items-center gap-2.5 rounded-2xl bg-surface-muted/70 p-2 shadow-well">
        <div
          aria-hidden
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary bg-sheen-dark text-sm font-bold text-primary-fg shadow-button-primary"
        >
          {displayName.slice(0, 1).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] text-ink-muted">Hello,</p>
          <p className="truncate text-sm font-semibold text-ink">{displayName}</p>
        </div>
        <form action={signOutAdmin}>
          <Button type="submit" variant="quiet" size="sm" title="Sign out" aria-label="Sign out" className="px-2">
            <LogOut aria-hidden />
          </Button>
        </form>
      </div>
    </aside>
  );
}
