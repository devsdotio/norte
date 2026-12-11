import { nextRiderStep, type RiderStep } from "@norte/shared";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import { useAuth } from "./auth-context";
import type { RiderEntry } from "./entry-route";
import { getAppFlavor } from "./flavor";
import { fetchKycDocuments } from "./kyc-upload";
import { fetchRiderIdentity } from "./rider-identity";
import { fetchOwnRiderProfile } from "./rider-profile";
import { fetchRiderVehicleDetails } from "./rider-vehicle";

/** The rider's next registration step, read from the server. Throws a readable message if it can't be read. */
export async function resolveRiderStep(userId: string): Promise<RiderStep> {
  const profile = await fetchOwnRiderProfile(userId);
  const [identity, documents, vehicle] = profile
    ? await Promise.all([
        fetchRiderIdentity(userId),
        fetchKycDocuments(userId),
        fetchRiderVehicleDetails(userId),
      ])
    : [null, [], null];
  return nextRiderStep(
    profile
      ? {
          kycStatus: profile.kycStatus,
          vehicleTier: profile.vehicleTier,
          hasIdentity: identity != null,
          documents,
          vehicle,
        }
      : null,
  );
}

/*
 * A step resolved at sign-in, so the first rider screen can trust it instead of checking again behind a blank screen.
 * Kept only briefly: after that, screens check for themselves on focus as usual.
 */
const PRIMED_FOR_MS = 15_000;
let primed: { userId: string; step: RiderStep; at: number } | null = null;

/** The step resolved at sign-in for this rider, if it's fresh. */
export function primedRiderStep(userId: string | undefined): RiderStep | null {
  if (!userId || !primed || primed.userId !== userId) return null;
  return Date.now() - primed.at < PRIMED_FOR_MS ? primed.step : null;
}

const RiderEntryContext = createContext<RiderEntry>({ kind: "loading" });

/** Rider flavor: resolves the signed-in rider's next step once per sign-in, for the launch and the Code step. */
export function RiderEntryProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = getAppFlavor() === "rider" ? (user?.id ?? null) : null;
  const [entry, setEntry] = useState<{ for: string; value: RiderEntry } | null>(null);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    resolveRiderStep(userId).then(
      (step) => {
        if (cancelled) return;
        primed = { userId, step, at: Date.now() };
        setEntry({ for: userId, value: { kind: "step", step } });
      },
      () => {
        if (!cancelled) setEntry({ for: userId, value: { kind: "unknown" } });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // Derived, so a new sign-in reads as loading in the same render its session arrives.
  const value: RiderEntry = userId && entry?.for === userId ? entry.value : { kind: "loading" };
  return <RiderEntryContext.Provider value={value}>{children}</RiderEntryContext.Provider>;
}

export function useRiderEntry(): RiderEntry {
  return useContext(RiderEntryContext);
}
