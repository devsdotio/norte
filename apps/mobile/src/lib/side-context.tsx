import type { AppSide } from "@norte/shared";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { useAuth } from "./auth-context";
import { useRiderStanding } from "./rider-entry";
import { sideMemory } from "./side-memory";
import { currentSide, isRiderRow, type Standing } from "./side-state";

type SideValue = {
  /**
   * The side to show (F1.13): a switch or "Become a rider" made during this sign-in, else
   * `resolveSide(standing, remembered)`; on an unreadable standing, the remembered side (may be null). Null while
   * loading or signed out. Never "rider" for an account with no rider row unless it chose "Become a rider".
   */
  side: AppSide | null;
  /** The account's rider standing (null = no rider row), or "loading" / "unknown" while it isn't known. */
  standing: Standing;
  /** The side this account last used on this phone; "loading" while it is read. Only riders have one. */
  rememberedSide: AppSide | null | "loading";
  /** This account tapped "Become a rider" during this sign-in and has no rider row yet. */
  riderStart: boolean;
  /** Shows `side` from now on; remembered on the phone only for an account with a rider row. Does not navigate. */
  setSide: (side: AppSide) => Promise<void>;
  /** "Become a rider": the rider side for this sign-in, until the rider row exists (then it is remembered). */
  startRider: () => Promise<void>;
};

const noop = async () => {};

const SideContext = createContext<SideValue>({
  side: null,
  standing: "loading",
  rememberedSide: "loading",
  riderStart: false,
  setSide: noop,
  startRider: noop,
});

/** Which side (ordering or riding) the signed-in account sees, replacing the old build flavor (F1.13). */
export function SideProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const standing = useRiderStanding();

  // Everything is keyed by account id, so two accounts on one phone never share a side.
  const [remembered, setRemembered] = useState<{ for: string; value: AppSide | null } | null>(null);
  const [override, setOverride] = useState<{ for: string; side: AppSide } | null>(null);
  const [riderStartFor, setRiderStartFor] = useState<string | null>(null);

  // A sign-out (or another account) forgets this sign-in's switch and "Become a rider" (adjusted while rendering,
  // so the next account never sees them, even for one frame).
  const [signedInAs, setSignedInAs] = useState(userId);
  if (signedInAs !== userId) {
    setSignedInAs(userId);
    setOverride(null);
    setRiderStartFor(null);
  }

  // Read the remembered side once per sign-in.
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void sideMemory.get(userId).then((value) => {
      if (!cancelled) setRemembered({ for: userId, value });
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // Ends as soon as the rider row exists: from then on the account is a rider like any other.
  const startedRider = !!userId && riderStartFor === userId;
  const riderStart = startedRider && !isRiderRow(standing);
  const rememberedSide: AppSide | null | "loading" = !userId
    ? null
    : remembered?.for === userId
      ? remembered.value
      : "loading";
  const chosen = userId && override?.for === userId ? override.side : null;

  // "Become a rider" finished registering: the rider row exists, so remember the rider side like any rider.
  useEffect(() => {
    if (!userId || !startedRider || !isRiderRow(standing)) return;
    let cancelled = false;
    void sideMemory.set(userId, "rider").then(() => {
      if (cancelled) return;
      setRemembered({ for: userId, value: "rider" });
      setRiderStartFor(null);
    });
    return () => {
      cancelled = true;
    };
  }, [userId, startedRider, standing]);

  const side = currentSide({ signedIn: !!userId, chosen, standing, rememberedSide, riderStart });

  const setSide = useCallback(
    async (next: AppSide) => {
      if (!userId) return;
      // Only an account with a rider row has a side to remember (a rider-less account is always "customer").
      if (isRiderRow(standing)) {
        await sideMemory.set(userId, next);
        setRemembered({ for: userId, value: next });
      }
      // Back to ordering ends an unfinished "Become a rider".
      if (next === "customer") setRiderStartFor(null);
      setOverride({ for: userId, side: next });
    },
    [userId, standing],
  );

  const startRider = useCallback(async () => {
    if (!userId) return;
    if (isRiderRow(standing)) {
      await setSide("rider");
      return;
    }
    setRiderStartFor(userId);
    setOverride({ for: userId, side: "rider" });
  }, [userId, standing, setSide]);

  const value = useMemo<SideValue>(
    () => ({ side, standing, rememberedSide, riderStart, setSide, startRider }),
    [side, standing, rememberedSide, riderStart, setSide, startRider],
  );
  return <SideContext.Provider value={value}>{children}</SideContext.Provider>;
}

export function useSide(): SideValue {
  return useContext(SideContext);
}
