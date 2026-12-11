import type { RiderStep } from "@norte/shared";

import type { ProfileGate } from "./customer-profile";
import type { AppFlavor } from "./flavor";

/**
 * Where a person belongs when the app opens or a sign-in step finishes. The one place this is decided: the entry
 * redirect, the launch splash (it waits until this is known), and the Code and Name steps all read it, so a returning
 * user goes straight from the splash to their screen and a new one walks the steps without a detour or a re-fetch.
 */

export type EntryHref =
  | "/(auth)/phone"
  | "/(auth)/name"
  | "/(auth)/location"
  | "/(auth)/set-pin?mode=required"
  | "/(customer)/(tabs)"
  | "/(rider)/gate"
  | "/(rider)/onboarding/tier"
  | "/(rider)/onboarding/profile"
  | "/(rider)/onboarding/documents"
  | "/(rider)/onboarding/vehicle"
  | "/(rider)/onboarding/review"
  | "/(rider)/home";

export const RIDER_STEP_HREFS: Record<RiderStep, EntryHref> = {
  tier: "/(rider)/onboarding/tier",
  profile: "/(rider)/onboarding/profile",
  documents: "/(rider)/onboarding/documents",
  vehicle: "/(rider)/onboarding/vehicle",
  review: "/(rider)/onboarding/review",
  home: "/(rider)/home",
};

export type RiderEntry =
  | { kind: "loading" }
  | { kind: "step"; step: RiderStep }
  /** The rider's state couldn't be read: the gate screen reads it again and shows what went wrong. */
  | { kind: "unknown" };

export type EntryState = {
  flavor: AppFlavor;
  authLoading: boolean;
  signedIn: boolean;
  /** Customer flavor: name + privacy consent (F1.2). */
  profile: ProfileGate;
  /** Customer flavor: saved place (ADR-023). */
  place: { loading: boolean; needsPlace: boolean };
  /** Rider flavor: the next registration step. */
  rider: RiderEntry;
  /** Rider flavor: true when the rider has no app lock yet (F1.12, ADR-042); null while that is still being read. */
  riderNeedsLock: boolean | null;
};

export type EntryRoute =
  /** Still loading: keep the splash (or the current step's completion) up. */
  | { kind: "wait" }
  /** Signed in, but the profile couldn't be read: offer a retry, never the Name step. */
  | { kind: "retry" }
  | { kind: "go"; href: EntryHref };

export function entryRoute(s: EntryState): EntryRoute {
  if (s.authLoading) return { kind: "wait" };
  if (!s.signedIn) return go("/(auth)/phone");

  if (s.flavor === "rider") {
    // A rider sets a PIN before any onboarding step or Home (F1.12, ADR-042).
    if (s.riderNeedsLock === null) return { kind: "wait" };
    if (s.riderNeedsLock) return go("/(auth)/set-pin?mode=required");
    if (s.rider.kind === "loading") return { kind: "wait" };
    return go(s.rider.kind === "step" ? RIDER_STEP_HREFS[s.rider.step] : "/(rider)/gate");
  }

  // Name and privacy consent come before the place (F1.2).
  if (s.profile.kind === "loading" || s.place.loading) return { kind: "wait" };
  if (s.profile.kind === "unknown") return { kind: "retry" };
  if (s.profile.name || s.profile.consent) return go("/(auth)/name");
  if (s.place.needsPlace) return go("/(auth)/location");
  return go("/(customer)/(tabs)");
}

function go(href: EntryHref): EntryRoute {
  return { kind: "go", href };
}

/**
 * Whether to ask for the saved place (sign-up step 3). Only when it is known to be missing: not while it loads, not
 * when the customer skipped it, and not when it couldn't be read (a network error is not "no place"; asking again
 * would make a returning customer re-enter a place they already saved).
 */
export function needsPlaceStep(s: {
  signedIn: boolean;
  loading: boolean;
  hasPlace: boolean;
  skipped: boolean;
  readFailed: boolean;
}): boolean {
  return s.signedIn && !s.loading && !s.hasPlace && !s.skipped && !s.readFailed;
}
