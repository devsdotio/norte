"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { adminNav } from "@/config/navigation";
import { cn } from "@/lib/utils";

import {
  SKELETON_DELAY_MS,
  STALL_TIMEOUT_MS,
  derivePendingPhase,
  isTargetArrived,
  normalizeHref,
  pathOf,
  type PendingTimerStage,
} from "./navigation-pending-state";
import { RouteSkeleton } from "./route-skeletons";

type NavPending = {
  /** Where a sidebar click is heading while the server renders it. */
  pendingHref: string | null;
  pendingSeq: number;
  navigate: (href: string) => void;
  notifyReady: (arrivedHref: string) => void;
  retry: () => void;
};

const NavPendingContext = createContext<NavPending>({
  pendingHref: null,
  pendingSeq: 0,
  navigate: () => {},
  notifyReady: () => {},
  retry: () => {},
});

export const useNavPending = () => useContext(NavPendingContext);

/**
 * Sidebar navigation as a transition: the click lands at once (link turns
 * active, top progress bar appears, target skeleton shows only if slow)
 * and stops immediately when either the transition finishes or the new route mounts.
 */
export function NavPendingProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const seqRef = useRef(0);
  const [nav, setNav] = useState<{ href: string; isRefresh: boolean; seq: number } | null>(null);

  const navigate = useCallback(
    (href: string) => {
      // Already there: read it again instead of showing the kept copy.
      const here = href === window.location.pathname + window.location.search;
      seqRef.current += 1;
      setNav({ href, isRefresh: here, seq: seqRef.current });
      startTransition(() => (here ? router.refresh() : router.push(href)));
    },
    [router],
  );

  const notifyReady = useCallback((arrivedHref: string) => {
    setNav((prev) => (prev && isTargetArrived(prev, arrivedHref) ? null : prev));
  }, []);

  const retry = useCallback(() => {
    seqRef.current += 1;
    const href = nav?.href ?? window.location.pathname + window.location.search;
    setNav({ href, isRefresh: true, seq: seqRef.current });
    startTransition(() => router.refresh());
  }, [nav, router]);

  const active = isPending && nav !== null;

  return (
    <NavPendingContext.Provider
      value={{
        pendingHref: active ? nav.href : null,
        pendingSeq: active ? nav.seq : 0,
        navigate,
        notifyReady,
        retry,
      }}
    >
      {children}
    </NavPendingContext.Provider>
  );
}

/** Mounted inside template.tsx (wrapped in Suspense) to clear skeletons the moment a route arrives. */
export function RouteReadyObserver() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { notifyReady } = useNavPending();

  useEffect(() => {
    notifyReady(normalizeHref(pathname, searchParams.toString()));
  }, [notifyReady, pathname, searchParams]);

  return null;
}

/**
 * Page content, paired with a slim top progress bar for fast loads and the target's
 * skeleton only when a cross-route navigation takes longer than SKELETON_DELAY_MS.
 *
 * The admin has no loading.tsx on purpose: with one, Next 15.5 reuses its prefetched loading state for a new search
 * on the same page (/riders → /riders?status=…) and that navigation can hang for good.
 */
export function PendingMain({ children }: { children: React.ReactNode }) {
  const { pendingHref, pendingSeq, navigate, retry } = useNavPending();
  const pathname = usePathname();
  const [timerState, setTimerState] = useState<{ seq: number; stage: PendingTimerStage }>({
    seq: 0,
    stage: "bar",
  });

  useEffect(() => {
    if (!pendingHref || pendingSeq === 0) return;
    const skeletonTimer = setTimeout(
      () => setTimerState({ seq: pendingSeq, stage: "skeleton" }),
      SKELETON_DELAY_MS,
    );
    const stallTimer = setTimeout(
      () => setTimerState({ seq: pendingSeq, stage: "stalled" }),
      STALL_TIMEOUT_MS,
    );
    return () => {
      clearTimeout(skeletonTimer);
      clearTimeout(stallTimer);
    };
  }, [pendingHref, pendingSeq]);

  // Links inside a page to another sidebar page get the same progress feedback and sidebar highlight as a sidebar click.
  const onLinkClick = (event: React.MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    const link = (event.target as Element).closest("a");
    if (!link || link.target || link.hash || link.origin !== window.location.origin) return;
    if (!adminNav.some((item) => item.href === link.pathname)) return;
    event.preventDefault();
    navigate(link.pathname + link.search);
  };

  // Search and filter forms (method="get") load in place; a full page load would drop every kept page.
  const onSearch = (event: React.FormEvent) => {
    const form = event.target as HTMLFormElement;
    if (form.getAttribute("method") !== "get") return;
    event.preventDefault();
    const fields = [...new FormData(form)].filter(([, value]) => value !== "") as [string, string][];
    const query = new URLSearchParams(fields).toString();
    navigate(new URL(form.action).pathname + (query ? `?${query}` : ""));
  };

  const timerStage: PendingTimerStage = timerState.seq === pendingSeq ? timerState.stage : "bar";
  const phase = derivePendingPhase({ pendingHref, currentPath: pathname, timerStage });
  const pendingPath = pendingHref ? pathOf(pendingHref) : null;
  const showingSkeleton = (phase === "skeleton" || phase === "stalled") && pendingPath !== null;

  return (
    <main
      id="main"
      tabIndex={-1}
      onClickCapture={onLinkClick}
      onSubmit={onSearch}
      // The page header is pinned to the top edge like the mobile header
      // block; content keeps a gutter on the right.
      // Width is capped so wide screens do not stretch lines.
      className="relative mx-auto w-full min-w-0 max-w-[1600px] flex-1 pb-10 pr-3 outline-none lg:pr-4"
      aria-busy={pendingHref !== null || undefined}
    >
      {phase === "bar" || phase === "skeleton" ? (
        <div
          aria-hidden
          className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden bg-info/20"
        >
          <span className="block h-full w-full animate-shimmer bg-gradient-to-r from-transparent via-info to-transparent" />
        </div>
      ) : null}

      {phase === "stalled" ? (
        <div
          role="status"
          className="mb-3 flex items-center justify-between gap-3 rounded-xl bg-surface-card px-4 py-2.5 text-sm text-ink shadow-rim"
        >
          <span>Taking longer than usual to load.</span>
          <Button type="button" variant="outline" size="sm" onClick={retry}>
            Retry
          </Button>
        </div>
      ) : null}

      {/* Kept mounted (only hidden) so a cancelled navigation loses nothing. */}
      <div
        hidden={showingSkeleton}
        className={cn("transition-opacity duration-fast", phase === "bar" && pendingPath === pathname && "opacity-80")}
      >
        {children}
      </div>
      {showingSkeleton ? (
        <div data-stalled={phase === "stalled" ? "true" : undefined}>
          <RouteSkeleton href={pendingPath} />
        </div>
      ) : null}
    </main>
  );
}
