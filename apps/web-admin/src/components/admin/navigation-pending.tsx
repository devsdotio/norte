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
      // Page content sits a full gutter in from the window edges (the sidebar
      // keeps its tight frame), and its title lines up with the sidebar's
      // greeting. Width is capped so wide screens don't stretch lines.
      className="mx-auto w-full min-w-0 max-w-[1600px] flex-1 pb-8 pr-3 pt-4 lg:pr-5 lg:pt-5"
      aria-busy={showing || undefined}
    >
      {/* Kept mounted (only hidden) so a cancelled navigation loses nothing. */}
      <div hidden={showing}>{children}</div>
      {showing ? <RouteSkeleton href={pendingHref} /> : null}
    </main>
  );
}
