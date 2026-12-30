"use client";

import { logoMark, logoVariants, type LogoLayer } from "@norte/shared";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { splashPhase, type SplashPhase } from "./splash-state";

const LAYERS: readonly LogoLayer[] = ["top", "middle", "base"];
const CHECK_MS = 100;

const SplashContext = createContext<(href: string) => void>(() => {});

/** Covers the screen with the splash and goes to `href`; the splash leaves once that page has loaded. */
export const useSplashTo = () => useContext(SplashContext);

/**
 * Lives in the root layout, so the splash stays up while the sign-in page is swapped for the admin underneath.
 */
export function SplashProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [href, setHref] = useState<string | null>(null);
  const [phase, setPhase] = useState<SplashPhase>("loading");
  const startedAt = useRef(0);
  const arrivedAt = useRef<number | null>(null);

  const go = useCallback(
    (target: string) => {
      startedAt.current = performance.now();
      arrivedAt.current = null;
      setPhase("loading");
      setHref(target);
      router.replace(target);
    },
    [router],
  );

  const arrived = !pathname.startsWith("/login");
  useEffect(() => {
    if (!href || phase === "leaving") return;
    const check = () => {
      const now = performance.now();
      if (arrived) arrivedAt.current ??= now;
      setPhase(
        splashPhase({
          elapsedMs: now - startedAt.current,
          arrivedMs: arrivedAt.current === null ? null : now - arrivedAt.current,
          // Every skeleton (components/ui/skeleton.tsx) shimmers; the dashboard has none and sets the attribute.
          contentLoading: document.querySelector("#main .animate-shimmer, #main [data-page-loading]") !== null,
        }),
      );
    };
    const timer = setInterval(check, CHECK_MS);
    return () => clearInterval(timer);
  }, [href, phase, arrived]);

  return (
    <SplashContext.Provider value={go}>
      {children}
      {href ? <SplashScreen phase={phase} onRetry={() => window.location.assign(href)} onGone={() => setHref(null)} /> : null}
    </SplashContext.Provider>
  );
}

/** Electric Blue with the white emblem drawing itself, like the mobile app's launch splash (docs/PRODUCT.md, Brand). */
function SplashScreen({ phase, onRetry, onGone }: { phase: SplashPhase; onRetry: () => void; onGone: () => void }) {
  const id = useId();
  const leaving = phase === "leaving";
  return (
    <div
      className={cn(
        "fixed inset-0 z-[100] flex flex-col items-center justify-center bg-info text-white",
        leaving ? "pointer-events-none animate-splash-out" : "animate-fade-in",
      )}
      onAnimationEnd={(event) => {
        if (leaving && event.target === event.currentTarget) onGone();
      }}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={logoMark.viewBox}
        aria-hidden
        className={cn("w-40", leaving ? "animate-splash-zoom" : "animate-splash-mark")}
      >
        {LAYERS.map((layer, i) => (
          <g key={layer} clipPath={`url(#${id}-${layer})`}>
            {/* Clipped to its own piece, so the outline traces exactly the final shape. */}
            <clipPath id={`${id}-${layer}`}>
              <path d={logoMark.paths[layer]} />
            </clipPath>
            <path
              d={logoMark.paths[layer]}
              pathLength={1}
              strokeDasharray={1}
              stroke={logoVariants.onBlue[layer]}
              strokeWidth={36}
              fill={logoVariants.onBlue[layer]}
              className="animate-splash-draw"
              style={{ animationDelay: `${i * 120}ms, ${i * 120 + 750}ms` }}
            />
          </g>
        ))}
      </svg>

      <div role="status" className="absolute inset-x-6 bottom-16 flex flex-col items-center gap-4 text-center text-base">
        {phase === "stalled" ? (
          <>
            <p>This is taking longer than usual.</p>
            <Button type="button" variant="outline" onClick={onRetry}>
              Try again
            </Button>
          </>
        ) : (
          <span className="sr-only">Loading Norte Admin</span>
        )}
      </div>
    </div>
  );
}
