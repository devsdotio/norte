import type { RiderStep } from "@norte/shared";
import { describe, expect, it } from "vitest";

import {
  entryRoute,
  needsPlaceStep,
  RIDER_STEP_HREFS,
  riderStandingOf,
  stepTarget,
  type EntryState,
  type RiderEntry,
} from "./entry-route";

const atStep = (step: RiderStep, kycStatus: "draft" | "pending" | "approved" = "draft"): RiderEntry => ({
  kind: "step",
  step,
  kycStatus,
});

const customer: EntryState = {
  side: "customer",
  rememberedSide: null,
  riderStart: false,
  authLoading: false,
  signedIn: true,
  profile: { kind: "step", name: false, consent: false },
  place: { loading: false, needsPlace: false },
  rider: { kind: "none" },
  riderNeedsLock: false,
  intent: "customer",
  settling: false,
};

const rider: EntryState = {
  ...customer,
  side: "rider",
  rememberedSide: "rider",
  // The rider side never waits on the customer profile or place.
  profile: { kind: "loading" },
  place: { loading: false, needsPlace: false },
  rider: atStep("home", "approved"),
};

const SET_PIN = { kind: "go", href: "/(auth)/set-pin?mode=required" } as const;

describe("entryRoute", () => {
  it("waits while the session is loading", () => {
    expect(entryRoute({ ...customer, authLoading: true })).toEqual({ kind: "wait" });
    expect(entryRoute({ ...rider, authLoading: true })).toEqual({ kind: "wait" });
  });

  it("sends anyone signed out to the phone step", () => {
    expect(entryRoute({ ...customer, signedIn: false })).toEqual({ kind: "go", href: "/(auth)/phone" });
    expect(entryRoute({ ...rider, signedIn: false, rider: { kind: "loading" } })).toEqual({
      kind: "go",
      href: "/(auth)/phone",
    });
  });

  it("the first open asks to order or ride; once chosen, signed out goes to the phone step (F1.14)", () => {
    const signedOut: EntryState = { ...customer, signedIn: false };
    expect(entryRoute({ ...signedOut, intent: null })).toEqual({ kind: "go", href: "/(auth)/welcome" });
    expect(entryRoute({ ...signedOut, intent: "rider" })).toEqual({ kind: "go", href: "/(auth)/phone" });
    expect(entryRoute({ ...signedOut, intent: "loading" })).toEqual({ kind: "wait" });
  });

  it("a signed-in person never sees the welcome screen", () => {
    expect(entryRoute({ ...customer, intent: null })).toEqual({ kind: "go", href: "/(customer)/(tabs)" });
    expect(entryRoute({ ...rider, intent: null })).toEqual({ kind: "go", href: "/(rider)/(tabs)/home" });
  });

  it("waits while the choice is being applied, but still offers a retry for an unreadable standing", () => {
    expect(entryRoute({ ...customer, settling: true })).toEqual({ kind: "wait" });
    expect(entryRoute({ ...rider, settling: true })).toEqual({ kind: "wait" });
    expect(entryRoute({ ...customer, settling: true, rider: { kind: "unknown" } })).toEqual({ kind: "retry" });
  });

  it("waits for the rider standing and remembered side", () => {
    expect(entryRoute({ ...customer, rider: { kind: "loading" } })).toEqual({ kind: "wait" });
    expect(entryRoute({ ...customer, rememberedSide: "loading" })).toEqual({ kind: "wait" });
    expect(entryRoute({ ...rider, rememberedSide: "loading" })).toEqual({ kind: "wait" });
    expect(entryRoute({ ...rider, side: null })).toEqual({ kind: "wait" });
  });

  it("another account on the phone gets its own side and lock rule", () => {
    const other: EntryState = { ...rider, rememberedSide: null, rider: atStep("documents") };
    expect(entryRoute({ ...other, riderNeedsLock: true })).toEqual(SET_PIN);
    expect(entryRoute({ ...other, riderNeedsLock: false })).toEqual({
      kind: "go",
      href: "/(rider)/onboarding/documents",
    });
  });

  it("pending rider lands on review and can order", () => {
    const pending = atStep("review", "pending");
    expect(entryRoute({ ...rider, rider: pending })).toEqual({ kind: "go", href: "/(rider)/onboarding/review" });
    expect(entryRoute({ ...customer, rememberedSide: "customer", rider: pending })).toEqual({
      kind: "go",
      href: "/(customer)/(tabs)",
    });
    expect(
      entryRoute({
        ...customer,
        rememberedSide: "customer",
        rider: pending,
        profile: { kind: "step", name: true, consent: false },
      }),
    ).toEqual({ kind: "go", href: "/(auth)/name" });
  });

  it("sends a rider to set a PIN on either side", () => {
    expect(
      entryRoute({ ...customer, rememberedSide: "customer", rider: atStep("home", "approved"), riderNeedsLock: true }),
    ).toEqual(SET_PIN);
    expect(entryRoute({ ...rider, riderNeedsLock: true })).toEqual(SET_PIN);
  });

  it("a customer is never sent to rider registration", () => {
    const states: EntryState[] = [
      { ...customer, rememberedSide: "rider" },
      { ...customer, side: "rider", rememberedSide: "rider" },
      { ...customer, side: "rider", rememberedSide: "rider", riderNeedsLock: true },
      { ...customer, side: "rider", rememberedSide: "rider", place: { loading: false, needsPlace: true } },
    ];
    for (const s of states) {
      const route = entryRoute(s);
      expect(route.kind).toBe("go");
      if (route.kind === "go") expect(route.href.startsWith("/(rider)")).toBe(false);
    }
  });

  it("a customer who chose Become a rider goes to set a PIN, then the tier step", () => {
    const starting: EntryState = { ...customer, riderStart: true };
    expect(entryRoute({ ...starting, riderNeedsLock: true })).toEqual(SET_PIN);
    expect(entryRoute({ ...starting, riderNeedsLock: null })).toEqual({ kind: "wait" });
    expect(entryRoute({ ...starting, riderNeedsLock: false })).toEqual({
      kind: "go",
      href: "/(rider)/onboarding/tier",
    });
  });

  it("a failed rider read with no remembered side offers a retry", () => {
    expect(entryRoute({ ...customer, rider: { kind: "unknown" } })).toEqual({ kind: "retry" });
    expect(entryRoute({ ...rider, rememberedSide: null, rider: { kind: "unknown" } })).toEqual({ kind: "retry" });
  });

  it("a failed rider read keeps the remembered side", () => {
    expect(entryRoute({ ...customer, rememberedSide: "customer", rider: { kind: "unknown" } })).toEqual({
      kind: "go",
      href: "/(customer)/(tabs)",
    });
    expect(entryRoute({ ...rider, rider: { kind: "unknown" } })).toEqual({ kind: "go", href: "/(rider)/gate" });
  });

  it("a failed rider read with any remembered side still asks for a PIN first", () => {
    // Only an account with a rider row ever has a remembered side, so a remembered side means a lock is required.
    expect(entryRoute({ ...rider, rider: { kind: "unknown" }, riderNeedsLock: true })).toEqual(SET_PIN);
    expect(entryRoute({ ...rider, rider: { kind: "unknown" }, riderNeedsLock: null })).toEqual({ kind: "wait" });
    const rememberedCustomer: EntryState = { ...customer, rememberedSide: "customer", rider: { kind: "unknown" } };
    expect(entryRoute({ ...rememberedCustomer, riderNeedsLock: true })).toEqual(SET_PIN);
    expect(entryRoute({ ...rememberedCustomer, riderNeedsLock: null })).toEqual({ kind: "wait" });
  });

  describe("customer", () => {
    it("waits for both the profile and the place before deciding", () => {
      expect(entryRoute({ ...customer, profile: { kind: "loading" } })).toEqual({ kind: "wait" });
      expect(entryRoute({ ...customer, place: { loading: true, needsPlace: false } })).toEqual({ kind: "wait" });
    });

    it("offers a retry when the profile couldn't be read, never the Name step", () => {
      expect(entryRoute({ ...customer, profile: { kind: "unknown" } })).toEqual({ kind: "retry" });
    });

    it("asks for a name or consent before the place", () => {
      const needsBoth = { ...customer, place: { loading: false, needsPlace: true } };
      expect(entryRoute({ ...needsBoth, profile: { kind: "step", name: true, consent: false } })).toEqual({
        kind: "go",
        href: "/(auth)/name",
      });
      expect(entryRoute({ ...needsBoth, profile: { kind: "step", name: false, consent: true } })).toEqual({
        kind: "go",
        href: "/(auth)/name",
      });
    });

    it("asks for a place only when none is saved or skipped", () => {
      expect(entryRoute({ ...customer, place: { loading: false, needsPlace: true } })).toEqual({
        kind: "go",
        href: "/(auth)/location",
      });
    });

    it("sends a finished customer straight Home", () => {
      expect(entryRoute(customer)).toEqual({ kind: "go", href: "/(customer)/(tabs)" });
    });
  });

  describe("rider", () => {
    it("waits for the registration state", () => {
      expect(entryRoute({ ...rider, rider: { kind: "loading" } })).toEqual({ kind: "wait" });
    });

    it("goes straight to the rider's next step, skipping the gate", () => {
      for (const [step, href] of Object.entries(RIDER_STEP_HREFS)) {
        expect(entryRoute({ ...rider, rider: atStep(step as RiderStep) })).toEqual({ kind: "go", href });
      }
    });

    it("falls back to the gate when the state couldn't be read", () => {
      expect(entryRoute({ ...rider, rider: { kind: "unknown" } })).toEqual({ kind: "go", href: "/(rider)/gate" });
    });

    it("sends a rider with no app lock to set a PIN before any step (F1.12)", () => {
      for (const step of Object.keys(RIDER_STEP_HREFS)) {
        expect(entryRoute({ ...rider, riderNeedsLock: true, rider: atStep(step as RiderStep) })).toEqual(SET_PIN);
      }
      expect(entryRoute({ ...rider, riderNeedsLock: true, rider: { kind: "unknown" } })).toEqual(SET_PIN);
    });

    it("waits while it is not yet known whether the rider has a lock", () => {
      expect(entryRoute({ ...rider, riderNeedsLock: null })).toEqual({ kind: "wait" });
    });

    it("never asks a customer for a PIN on the way in", () => {
      expect(entryRoute({ ...customer, riderNeedsLock: true })).toEqual({ kind: "go", href: "/(customer)/(tabs)" });
      expect(entryRoute({ ...customer, riderNeedsLock: null })).toEqual({ kind: "go", href: "/(customer)/(tabs)" });
    });

    it("ignores the customer profile and place", () => {
      expect(
        entryRoute({ ...rider, profile: { kind: "unknown" }, place: { loading: true, needsPlace: true } }),
      ).toEqual({ kind: "go", href: "/(rider)/(tabs)/home" });
    });
  });
});

describe("stepTarget", () => {
  it("an unreadable rider standing with nothing remembered retries on the entry screen, never the Name step", () => {
    // A returning customer with a complete profile: the Code step must not show the consent step again.
    const route = entryRoute({ ...customer, rider: { kind: "unknown" } });
    expect(stepTarget(route, "/(auth)/verify")).toBe("/");
    expect(stepTarget(route, "/(auth)/name")).toBe("/");
  });

  it("an unreadable profile retries on the entry screen too", () => {
    expect(stepTarget(entryRoute({ ...customer, profile: { kind: "unknown" } }), "/(auth)/verify")).toBe("/");
  });

  it("waits while loading, moves on to the route, and is stuck when the route is this step", () => {
    expect(stepTarget({ kind: "wait" }, "/(auth)/verify")).toBe("wait");
    expect(stepTarget(entryRoute(customer), "/(auth)/verify")).toBe("/(customer)/(tabs)");
    const name = entryRoute({ ...customer, profile: { kind: "step", name: true, consent: true } });
    expect(stepTarget(name, "/(auth)/name")).toBe("stuck");
  });
});

describe("riderStandingOf", () => {
  it("reads no rider row as null and any row as its KYC status", () => {
    expect(riderStandingOf({ kind: "none" })).toBeNull();
    expect(riderStandingOf(atStep("profile", "draft"))).toEqual({ kycStatus: "draft" });
    expect(riderStandingOf(atStep("review", "pending"))).toEqual({ kycStatus: "pending" });
  });

  it("passes loading and unknown through", () => {
    expect(riderStandingOf({ kind: "loading" })).toBe("loading");
    expect(riderStandingOf({ kind: "unknown" })).toBe("unknown");
  });
});

describe("needsPlaceStep", () => {
  const base = { signedIn: true, loading: false, hasPlace: false, skipped: false, readFailed: false };

  it("asks only when the place is known to be missing", () => {
    expect(needsPlaceStep(base)).toBe(true);
    expect(needsPlaceStep({ ...base, hasPlace: true })).toBe(false);
    expect(needsPlaceStep({ ...base, skipped: true })).toBe(false);
    expect(needsPlaceStep({ ...base, loading: true })).toBe(false);
    expect(needsPlaceStep({ ...base, signedIn: false })).toBe(false);
  });

  it("does not ask again when the saved place couldn't be read", () => {
    expect(needsPlaceStep({ ...base, readFailed: true })).toBe(false);
  });
});
