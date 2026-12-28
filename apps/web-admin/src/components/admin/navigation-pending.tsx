"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState, useTransition } from "react";

import { adminNav } from "@/config/navigation";
import { cn } from "@/lib/utils";

import { RouteSkeleton } from "./route-skeletons";

type NavPending = {
  /** Where a sidebar click is heading while the server renders it. */
  pendingHref: string | null;
  navigate: (href: string) => void;
};

const NavPendingContext = createContext<NavPending>({ pendingHref: null, navigate: () => {} });

export const useNavPending = () => useContext(NavPendingContext);

/**
 * Sidebar navigation as a transition: the click lands at once (link turns
 * active, the target page's skeleton shows) instead of waiting for the server
 * round trip.
 */
export function NavPendingProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [target, setTarget] = useState<string | null>(null);

  const navigate = useCallback(
    (href: string) => {
      setTarget(href);
      // Already there: read it again instead of showing the kept copy.
      const here = href === window.location.pathname + window.location.search;
      startTransition(() => (here ? router.refresh() : router.push(href)));
    },
    [router],
  );

  return (
    <NavPendingContext.Provider value={{ pendingHref: isPending ? target : null, navigate }}>
      {children}
    </NavPendingContext.Provider>
  );
}

/** Pages kept in the browser arrive sooner than this, so they never flash a skeleton. */
const SKELETON_DELAY_MS = 150;

/**
 * Page content, swapped for the target's skeleton while a slow navigation is in flight.
 *
 * The admin has no loading.tsx on purpose: with one, Next 15.5 reuses its prefetched loading state for a new search
 * on the same page (/riders → /riders?status=…) and that navigation can hang for good.
 */
export function PendingMain({ children }: { children: React.ReactNode }) {
  const { pendingHref, navigate } = useNavPending();
  const pathname = usePathname();
  const pendingPath = pendingHref?.split("?")[0] ?? null;
  const leaving = pendingPath !== null && pendingPath !== pathname;
  const [late, setLate] = useState(false);

  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => setLate(true), SKELETON_DELAY_MS);
    return () => {
      clearTimeout(timer);
      setLate(false);
    };
  }, [leaving]);

  // Links inside a page to another sidebar page get the same skeleton and sidebar highlight as a sidebar click.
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

  const showing = leaving && late;

  return (
    <main
      id="main"
      tabIndex={-1}
      onClickCapture={onLinkClick}
      onSubmit={onSearch}
      // The page header is pinned to the top edge like the mobile header
      // block; content keeps a gutter on the right.
      // Width is capped so wide screens do not stretch lines.
      className="mx-auto w-full min-w-0 max-w-[1600px] flex-1 pb-10 pr-3 outline-none lg:pr-4"
      aria-busy={pendingHref !== null || undefined}
    >
      {/* Kept mounted (only hidden) so a cancelled navigation loses nothing. It fades back while the next page loads. */}
      <div
        hidden={showing}
        className={cn("transition-opacity duration-slow ease-glide", pendingHref !== null && "opacity-50")}
      >
        {children}
      </div>
      {showing ? (
        <div className="animate-page-in">
          <RouteSkeleton href={pendingPath} />
        </div>
      ) : null}
    </main>
  );
}
