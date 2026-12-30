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
  /** Ride permits waiting for review (F4.1). */
  ridePermitBadge?: number;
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
export function Sidebar({ displayName = "Admin", kycBadge, topupBadge, ridePermitBadge, deliveryFromCentavos }: SidebarProps) {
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
    const place = (slide: boolean) => {
      const link = nav.querySelector<HTMLElement>('[aria-current="page"]');
      if (!link) return nav.removeAttribute("data-pill");
      pill.style.transition = slide ? "" : "none";
      pill.style.transform = `translateY(${link.offsetTop}px)`;
      pill.style.height = `${link.offsetHeight}px`;
      if (nav.dataset.pill) return;
      void pill.offsetHeight; // Land on the first link without sliding from the top.
      nav.dataset.pill = "on";
    };
    place(true);
    // The rows change height with the window: the highlight sticks to its link instead of trailing behind.
    let height = nav.offsetHeight;
    const resize = new ResizeObserver(() => {
      if (nav.offsetHeight === height) return; // The first call, on observe, must not cut the slide short.
      height = nav.offsetHeight;
      place(false);
    });
    resize.observe(nav);
    return () => resize.disconnect();
  }, [current]);

  return (
    <aside className="sticky top-0 flex h-screen w-16 shrink-0 flex-col border-r border-line bg-surface-card p-2 lg:w-56 lg:p-3">
      <div className="flex justify-center py-3 lg:hidden">
        <LogoMark className="h-7" />
      </div>
      <div className="hidden items-center justify-between px-2 pb-3 pt-2 lg:flex">
        <Wordmark className="text-ink" />
        <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-ink">Admin</span>
      </div>

      {/* Only this part scrolls, so who's signed in and Sign out stay at the bottom. The side bleed keeps focus rings whole. */}
      <div className="-mx-2 flex min-h-0 flex-1 flex-col overflow-y-auto px-2 [scrollbar-width:none] lg:-mx-3 lg:px-3 [&::-webkit-scrollbar]:hidden">
        <nav ref={navRef} aria-label="Main" className="group/nav relative flex flex-1 flex-col gap-1">
          <span
            ref={pillRef}
            aria-hidden
            className="absolute inset-x-0 top-0 rounded-xl bg-info opacity-0 group-data-[pill]/nav:opacity-100 will-change-transform group-data-[pill]/nav:transition-[transform,height] group-data-[pill]/nav:duration-slow group-data-[pill]/nav:ease-glide"
          />
          {adminNav.map((item, i) => {
            const active = isActive(current, item.href);
            const Icon = item.icon;
            const live =
              item.href === "/kyc"
                ? kycBadge
                : item.href === "/topups"
                  ? topupBadge
                  : item.href === "/ride-permits"
                    ? ridePermitBadge
                    : undefined;
            const badge = live != null && live > 0 ? live : item.badge;
            return (
              <Fragment key={item.href}>
              {item.group !== adminNav[i - 1]?.group ? (
                <p className="relative mt-3 shrink-0 px-2 pb-1 text-xs font-semibold text-ink-muted max-lg:sr-only lg:mt-2">{item.group}</p>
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
                  // Rows share the free height, 32 to 40 px, so the menu and the blue box fit most windows without scrolling.
                  "lg:max-h-[40px] lg:min-h-[32px] lg:flex-1",
                  "transition-colors duration-base ease-glide",
                  active
                    ? "bg-info text-info-fg group-data-[pill]/nav:bg-transparent"
                    : "text-ink-muted hover:bg-surface-muted hover:text-ink",
                )}
              >
                {/* Where you are: the icon springs right and grows a little, the label glides along. Pressing sinks the icon. */}
                <Icon
                  aria-hidden
                  className={cn(
                    "h-[18px] w-[18px] shrink-0 transition-transform duration-slow ease-spring group-active:scale-90",
                    active && "scale-110 lg:translate-x-1.5",
                  )}
                  strokeWidth={2}
                />
                <span className={cn("flex-1 transition-transform duration-slow ease-glide max-lg:sr-only", active && "lg:translate-x-1.5")}>
                  {item.label}
                </span>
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

        <dl className="mb-3 mt-4 hidden space-y-1.5 rounded-xl bg-info p-3 text-xs text-info-fg lg:block">
          <div className="flex justify-between gap-2">
            <dt>Zone</dt>
            <dd className="truncate font-semibold">{adminPilotTagline}</dd>
          </div>
          {deliveryFromCentavos != null ? (
            <div className="flex justify-between gap-2">
              <dt>Delivery base</dt>
              <dd className="font-semibold tabular-nums">{peso(deliveryFromCentavos)}</dd>
            </div>
          ) : null}
          <div className="flex justify-between gap-2">
            <dt>Commission</dt>
            <dd className="font-semibold tabular-nums">{PHASE1_BOGO.commissionRateOnDelivery * 100}% of fee</dd>
          </div>
        </dl>
      </div>

      <div className="flex shrink-0 items-center gap-2.5 border-t border-line pt-3 max-lg:flex-col">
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
