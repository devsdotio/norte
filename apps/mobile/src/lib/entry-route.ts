import type { AppSide, KycStatus, RiderStanding, RiderStep } from "@norte/shared";

import type { ProfileGate } from "./customer-profile";

/**
 * Where a person belongs when the app opens or a sign-in step finishes. The one place this is decided: the entry
 * redirect, the launch splash (it waits until this is known), and the Code and Name steps all read it, so a returning
 * user goes straight from the splash to their screen and a new one walks the steps without a detour or a re-fetch.
 */

/**
 * The entry screen's own path (app/entry.tsx). Use it, not "/", to reach the entry from a customer screen: "/" is
 * also the customer Home tab, and expo-router prefers the match in the caller's own group.
 */
export const ENTRY_PATH = "/entry";

export type EntryHref =
  | "/(auth)/welcome"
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
  | "/(rider)/(tabs)/home";

export const RIDER_STEP_HREFS: Record<RiderStep, EntryHref> = {
  tier: "/(rider)/onboarding/tier",
  profile: "/(rider)/onboarding/profile",
  documents: "/(rider)/onboarding/documents",
  vehicle: "/(rider)/onboarding/vehicle",
  review: "/(rider)/onboarding/review",
  home: "/(rider)/(tabs)/home",
};

export type RiderEntry =
  | { kind: "loading" }
  /** Signed in, and the account has no rider row: a customer. */
  | { kind: "none" }
  | { kind: "step"; step: RiderStep; kycStatus: KycStatus }
  /** The rider's state couldn't be read: the gate screen reads it again and shows what went wrong. */
  | { kind: "unknown" };

/** The account's rider standing (null = no rider row), or "loading" / "unknown" while it isn't known. */
export function riderStandingOf(entry: RiderEntry): RiderStanding | "loading" | "unknown" {
  switch (entry.kind) {
    case "loading":
    case "unknown":
      return entry.kind;
    case "none":
      return null;
    case "step":
      return { kycStatus: entry.kycStatus };
  }
}

export type EntryState = {
  /** The side to open: `resolveSide(standing, remembered)`. Null while it can't be worked out yet. */
  side: AppSide | null;
  /**
   * The side this account last used on this phone; "loading" while it is being read. Invariant: only ever stored for
   * an account with a rider row ("Become a rider" stays in memory until the row exists).
   */
  rememberedSide: AppSide | null | "loading";
  /** This account tapped "Become a rider" during this sign-in and has no rider row yet (F1.13). */
  riderStart: boolean;
  authLoading: boolean;
  signedIn: boolean;
  /** Customer side: name + privacy consent (F1.2). */
  profile: ProfileGate;
  /** Customer side: saved place (ADR-023). */
  place: { loading: boolean; needsPlace: boolean };
  /** The account's rider standing: no row, the next registration step, or not readable. */
  rider: RiderEntry;
  /**
   * True when the account has no app lock yet (F1.12, ADR-042); null while that is still being read. Only counts for
   * an account with a rider row or one starting "Become a rider".
   */
  riderNeedsLock: boolean | null;
  /** The choice made on the welcome screen (F1.14): null = never asked on this phone, "loading" while it is read. */
  intent: AppSide | null | "loading";
  /** The choice is still being applied to this session (`sessionPlan`): no side is final yet. */
  settling: boolean;
};

export type EntryRoute =
  /** Still loading: keep the splash (or the current step's completion) up. */
  | { kind: "wait" }
  /** Signed in, but the profile or rider standing couldn't be read: offer a retry, never the Name step. */
  | { kind: "retry" }
  | { kind: "go"; href: EntryHref };

export function entryRoute(s: EntryState): EntryRoute {
  if (s.authLoading) return { kind: "wait" };
  if (!s.signedIn) {
    if (s.intent === "loading") return { kind: "wait" };
    // Asked once per phone; after that the phone step shows the choice and can change it.
    return go(s.intent === null ? "/(auth)/welcome" : "/(auth)/phone");
  }
  if (s.rider.kind === "loading" || s.rememberedSide === "loading") return { kind: "wait" };

  if (s.rider.kind === "unknown") {
    // A failed read is not "no row": keep the side this account last used, or offer a retry. Never guess rider.
    if (s.rememberedSide === null) return { kind: "retry" };
    // A remembered side means a rider row (only riders get one), so the lock still comes first on either side.
    const lock = lockFirst(s);
    if (lock) return lock;
    // Remembered rider: the gate reads the step again and explains a failure.
    return s.rememberedSide === "customer" ? customerRoute(s) : go("/(rider)/gate");
  }

  if (s.settling) return { kind: "wait" };

  // Anyone with a rider row, or starting one, sets a PIN first, whichever side (F1.12, ADR-042).
  if (s.rider.kind === "step" || s.riderStart) {
    const lock = lockFirst(s);
    if (lock) return lock;
  }
  if (s.rider.kind === "none") {
    // The one way a rider-less account reaches a rider screen: it chose "Become a rider" this sign-in.
    return s.riderStart ? go("/(rider)/onboarding/tier") : customerRoute(s);
  }

  if (s.side === null) return { kind: "wait" };
  if (s.side === "rider") return go(RIDER_STEP_HREFS[s.rider.step]);
  return customerRoute(s);
}

/**
 * Where a finished sign-in step (`self`) moves on to: "wait" while the route is still loading; the entry screen
 * ("/") when it must offer a retry (it reads both the profile and the rider standing again, never the Name step);
 * "stuck" when the route would land back on this same step; else the route's screen.
 */
export function stepTarget(route: EntryRoute, self: string): "wait" | "stuck" | "/" | EntryHref {
  if (route.kind === "wait") return "wait";
  if (route.kind === "retry") return "/";
  return route.href === self ? "stuck" : route.href;
}

/** Set-PIN (or wait) when the account has no app lock yet; null when it has one. */
function lockFirst(s: EntryState): EntryRoute | null {
  if (s.riderNeedsLock === null) return { kind: "wait" };
  return s.riderNeedsLock ? go("/(auth)/set-pin?mode=required") : null;
}

/** Name and privacy consent come before the place (F1.2). */
function customerRoute(s: EntryState): EntryRoute {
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
