import { describe, expect, it } from "vitest";

import { entryRoute, needsPlaceStep, RIDER_STEP_HREFS, type EntryState } from "./entry-route";

const customer: EntryState = {
  flavor: "customer",
  authLoading: false,
  signedIn: true,
  profile: { kind: "step", name: false, consent: false },
  place: { loading: false, needsPlace: false },
  rider: { kind: "loading" },
  riderNeedsLock: false,
};

const rider: EntryState = {
  ...customer,
  flavor: "rider",
  // The rider app never reads the customer profile or place.
  profile: { kind: "loading" },
  place: { loading: false, needsPlace: false },
  rider: { kind: "step", step: "home" },
};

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
        expect(
          entryRoute({ ...rider, rider: { kind: "step", step: step as keyof typeof RIDER_STEP_HREFS } }),
        ).toEqual({ kind: "go", href });
      }
    });

    it("falls back to the gate when the state couldn't be read", () => {
      expect(entryRoute({ ...rider, rider: { kind: "unknown" } })).toEqual({ kind: "go", href: "/(rider)/gate" });
    });

    it("sends a rider with no app lock to set a PIN before any step (F1.12)", () => {
      for (const step of Object.keys(RIDER_STEP_HREFS)) {
        expect(
          entryRoute({ ...rider, riderNeedsLock: true, rider: { kind: "step", step: step as keyof typeof RIDER_STEP_HREFS } }),
        ).toEqual({ kind: "go", href: "/(auth)/set-pin?mode=required" });
      }
      expect(entryRoute({ ...rider, riderNeedsLock: true, rider: { kind: "unknown" } })).toEqual({
        kind: "go",
        href: "/(auth)/set-pin?mode=required",
      });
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
      ).toEqual({ kind: "go", href: "/(rider)/home" });
    });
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
