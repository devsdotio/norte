"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useState, useTransition } from "react";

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
 * round trip that loading.tsx needs before it can appear.
 */
export function NavPendingProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [target, setTarget] = useState<string | null>(null);

  const navigate = useCallback(
    (href: string) => {
      setTarget(href);
      startTransition(() => router.push(href));
    },
    [router],
  );

  return (
    <NavPendingContext.Provider value={{ pendingHref: isPending ? target : null, navigate }}>
      {children}
    </NavPendingContext.Provider>
  );
}

/** Page content, swapped for the target's skeleton while a navigation is in flight. */
export function PendingMain({ children }: { children: React.ReactNode }) {
  const { pendingHref } = useNavPending();
  const pathname = usePathname();
  const showing = pendingHref !== null && pendingHref !== pathname;

  return (
    <main
      id="main"
      tabIndex={-1}
      // The page header is pinned to the top edge like the mobile header
      // block; content keeps a gutter on the right.
      // Width is capped so wide screens do not stretch lines.
      className="mx-auto w-full min-w-0 max-w-[1600px] flex-1 pb-10 pr-3 outline-none lg:pr-4"
      aria-busy={showing || undefined}
    >
      {/* Kept mounted (only hidden) so a cancelled navigation loses nothing. */}
      <div hidden={showing}>{children}</div>
      {showing ? <RouteSkeleton href={pendingHref} /> : null}
    </main>
  );
}
