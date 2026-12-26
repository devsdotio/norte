"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { adminNav, adminPilotTagline } from "@/config/navigation";
import { PHASE1_BOGO } from "@norte/shared";
import { LogOut } from "lucide-react";
import { Fragment, useEffect, useRef } from "react";
import { signOutAdmin } from "@/app/(admin)/auth-actions";
import { Button } from "@/components/ui/button";
import { CountBadge } from "@/components/ui/badge";
import { peso } from "@/components/credit/money";
import { LogoMark } from "@/components/ui/logo-mark";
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
 * White rail: wordmark, grouped navigation (Electric Blue for where you are),
 * the pilot's fixed numbers, then who's signed in. Below `lg` it narrows to
 * icons, so tables keep the width.
 */
export function Sidebar({ displayName = "Admin", kycBadge, topupBadge, deliveryFromCentavos }: SidebarProps) {
  const pathname = usePathname();
  const { pendingHref, navigate } = useNavPending();
  // The clicked link turns active at once, not when the page arrives.
  const current = pendingHref?.split("?")[0] ?? pathname;

  // One blue highlight slides to the active link. Until it is placed (first paint), the link paints its own.
  const navRef = useRef<HTMLElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const nav = navRef.current;
    const pill = pillRef.current;
    if (!nav || !pill) return;
    const place = () => {
      const link = nav.querySelector<HTMLElement>('[aria-current="page"]');
      if (!link) return nav.removeAttribute("data-pill");
      pill.style.transform = `translateY(${link.offsetTop}px)`;
      pill.style.height = `${link.offsetHeight}px`;
      if (nav.dataset.pill) return;
      void pill.offsetHeight; // Land on the first link without sliding from the top.
      nav.dataset.pill = "on";
    };
    place();
    const resize = new ResizeObserver(place);
    resize.observe(nav);
    return () => resize.disconnect();
  }, [current]);

  return (
    <aside className="sticky top-0 flex h-screen w-16 shrink-0 flex-col overflow-y-auto border-r [scrollbar-width:none] [&::-webkit-scrollbar]:hidden border-line bg-surface-card p-2 lg:w-56 lg:p-3">
      <div className="flex justify-center py-3 lg:hidden">
        <LogoMark className="h-7" />
      </div>
      <div className="hidden items-center justify-between px-2 pb-3 pt-2 lg:flex">
        <Wordmark className="text-ink" />
        <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-ink">Admin</span>
      </div>

      <nav ref={navRef} aria-label="Main" className="group/nav relative flex flex-1 flex-col gap-1">
        <span
          ref={pillRef}
          aria-hidden
          className="absolute inset-x-0 top-0 rounded-xl bg-info opacity-0 group-data-[pill]/nav:opacity-100 group-data-[pill]/nav:transition-[transform,height] group-data-[pill]/nav:duration-slow group-data-[pill]/nav:ease-in-out"
        />
        {adminNav.map((item, i) => {
          const active = isActive(current, item.href);
          const Icon = item.icon;
          const live = item.href === "/kyc" ? kycBadge : item.href === "/topups" ? topupBadge : undefined;
          const badge = live != null && live > 0 ? live : item.badge;
          return (
            <Fragment key={item.href}>
            {item.group !== adminNav[i - 1]?.group ? (
              <p className="relative mt-3 px-2 pb-1 text-xs font-semibold text-ink-muted max-lg:sr-only">{item.group}</p>
            ) : null}
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              title={item.label}
              onClick={(event) => {
                // New tab / window clicks keep the browser's own behaviour.
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                event.preventDefault();
                navigate(item.href);
              }}
              className={cn(
                "group relative flex min-h-touch items-center gap-3 rounded-xl px-2 text-sm font-medium max-lg:justify-center",
                "transition-colors duration-slow ease-in-out hover:duration-fast",
                active
                  ? "bg-info text-info-fg group-data-[pill]/nav:bg-transparent"
                  : "text-ink-muted hover:bg-surface-muted hover:text-ink",
              )}
            >
              <Icon aria-hidden className="h-[18px] w-[18px] shrink-0" strokeWidth={2} />
              <span className="flex-1 max-lg:sr-only">{item.label}</span>
              {badge != null && badge > 0 ? (
                <>
                  <CountBadge count={badge} className={cn("max-lg:absolute max-lg:right-0 max-lg:top-0", active && "lg:bg-white/25 lg:text-white")} />
                  <span className="sr-only">({badge} waiting)</span>
                </>
              ) : null}
            </Link>
            </Fragment>
          );
        })}
      </nav>

      <dl className="mt-4 hidden space-y-1.5 border-t border-line px-2 pt-3 text-xs lg:block">
        <div className="flex justify-between gap-2">
          <dt className="text-ink-muted">Zone</dt>
          <dd className="truncate font-semibold text-ink">{adminPilotTagline}</dd>
        </div>
        {deliveryFromCentavos != null ? (
          <div className="flex justify-between gap-2">
            <dt className="text-ink-muted">Delivery base</dt>
            <dd className="font-semibold tabular-nums text-ink">{peso(deliveryFromCentavos)}</dd>
          </div>
        ) : null}
        <div className="flex justify-between gap-2">
          <dt className="text-ink-muted">Commission</dt>
          <dd className="font-semibold tabular-nums text-ink">{PHASE1_BOGO.commissionRateOnDelivery * 100}% of fee</dd>
        </div>
      </dl>

      <div className="mt-3 flex items-center gap-2.5 border-t border-line pt-3 max-lg:flex-col">
        <div
          aria-hidden
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-fg"
        >
          {displayName.slice(0, 1).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1 max-lg:sr-only">
          <p className="text-[11px] text-ink-muted">Signed in as</p>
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
