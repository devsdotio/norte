import { nextRiderStep, type KycStatus, type RiderStanding, type RiderStep } from "@norte/shared";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import { useAuth } from "./auth-context";
import { riderStandingOf, type RiderEntry } from "./entry-route";
import { fetchKycDocuments } from "./kyc-upload";
import { fetchRiderIdentity } from "./rider-identity";
import { fetchOwnRiderProfile } from "./rider-profile";
import { fetchRiderVehicleDetails } from "./rider-vehicle";

/** A rider standing that was read: no rider row, or the next registration step. */
export type ResolvedRiderEntry = { kind: "none" } | { kind: "step"; step: RiderStep; kycStatus: KycStatus };

/**
 * The account's rider standing, read from the server: `none` when it has no rider row (a customer), else the next
 * registration step. Throws a readable message if it can't be read.
 */
export async function resolveRiderEntry(userId: string): Promise<ResolvedRiderEntry> {
  const profile = await fetchOwnRiderProfile(userId);
  if (!profile) return { kind: "none" };
  const [identity, documents, vehicle] = await Promise.all([
    fetchRiderIdentity(userId),
    fetchKycDocuments(userId),
    fetchRiderVehicleDetails(userId),
  ]);
  const step = nextRiderStep({
    kycStatus: profile.kycStatus,
    vehicleTier: profile.vehicleTier,
    hasIdentity: identity != null,
    documents,
    vehicle,
  });
  return { kind: "step", step, kycStatus: profile.kycStatus };
}

/** The rider's next registration step, or null when the account has no rider row. Throws if it can't be read. */
export async function resolveRiderStep(userId: string): Promise<RiderStep | null> {
  const entry = await resolveRiderEntry(userId);
  return entry.kind === "step" ? entry.step : null;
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

/**
 * Resolves the signed-in account's rider standing once per sign-in, for every account (F1.13, one app): the launch,
 * the Code step and the side all read it.
 */
export function RiderEntryProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [entry, setEntry] = useState<{ for: string; value: RiderEntry } | null>(null);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    resolveRiderEntry(userId).then(
      (resolved) => {
        if (cancelled) return;
        if (resolved.kind === "step") primed = { userId, step: resolved.step, at: Date.now() };
        setEntry({ for: userId, value: resolved });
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

/** The account's rider standing (null = no rider row), or "loading" / "unknown" while it isn't known. */
export function useRiderStanding(): RiderStanding | "loading" | "unknown" {
  return riderStandingOf(useRiderEntry());
}
