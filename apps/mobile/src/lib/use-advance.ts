import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";

import { useAuth } from "./auth-context";
import type { EntryHref } from "./entry-route";
import { useEntryRoute } from "./launch-ready";

/** Longest a finished step waits for the account to load before saying so. */
const ADVANCE_TIMEOUT_MS = 10_000;

/**
 * Moves a finished sign-in step on to wherever `entryRoute` now says, using the account state the app already loads
 * (no second read of the profile or place). Call `advance()` once the step's own work is done; the move happens as
 * soon as the route is known. If it would land back on this step, or nothing loads in time, `stuck` says why.
 */
export function useAdvance(self: EntryHref | "/(auth)/verify") {
  const router = useRouter();
  const { session, profileError } = useAuth();
  const route = useEntryRoute();
  const [armed, setArmed] = useState(false);
  const [stuck, setStuck] = useState<string | null>(null);

  const kind = route.kind;
  const href = route.kind === "go" ? route.href : null;

  useEffect(() => {
    // The session lands a moment after the code is verified; until then the route still says "signed out".
    if (!armed || !session || kind === "wait") return;
    // An unread profile: the Name step offers the retry.
    const next = kind === "retry" ? "/(auth)/name" : href;
    if (!next || next === self) {
      setArmed(false);
      setStuck(profileError ?? "We couldn't load your account. Check your internet and try again.");
      return;
    }
    setArmed(false);
    router.replace(next);
  }, [armed, session, kind, href, self, profileError, router]);

  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => {
      setArmed(false);
      setStuck("This is taking longer than usual. Check your internet and try again.");
    }, ADVANCE_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [armed]);

  const advance = useCallback(() => {
    setStuck(null);
    setArmed(true);
  }, []);

  return { advance, stuck };
}
