import { describe, expect, it } from "vitest";

import { LOCATION_PUSH_RULES, betterFix, shouldPushFix, type GpsFix } from "./location-fix";

const T0 = 1_000_000;
const here = { lng: 124.0057, lat: 11.0517 };
// ~111 m north of `here`.
const north = { lng: 124.0057, lat: 11.0527 };
const fix = (p: { lng: number; lat: number }, atMs: number, accuracyMeters: number | null = 10): GpsFix => ({
  ...p,
  atMs,
  accuracyMeters,
});

describe("shouldPushFix", () => {
  it("sends the first good fix and holds a vague first one", () => {
    expect(shouldPushFix(fix(here, T0), null)).toEqual({ push: true, reason: "first" });
    expect(shouldPushFix(fix(here, T0, 400), null)).toEqual({ push: false, reason: "vague" });
    expect(shouldPushFix(fix(here, T0, null), null)).toEqual({ push: true, reason: "first" });
  });

  it("sends a vague first fix once the rider has been online too long without a better one", () => {
    const later = T0 + LOCATION_PUSH_RULES.staleAfterMs;
    expect(shouldPushFix(fix(here, later - 1, 150), null, LOCATION_PUSH_RULES, T0)).toEqual({
      push: false,
      reason: "vague",
    });
    expect(shouldPushFix(fix(here, later, 150), null, LOCATION_PUSH_RULES, T0)).toEqual({
      push: true,
      reason: "stale",
    });
  });

  it("never sends faster than the rate limit", () => {
    const last = { ...here, atMs: T0 };
    expect(shouldPushFix(fix(north, T0 + 5_000), last)).toEqual({ push: false, reason: "rate" });
    expect(60_000 / LOCATION_PUSH_RULES.minIntervalMs).toBeLessThanOrEqual(4);
  });

  it("sends a real move as soon as the rate allows", () => {
    const last = { ...here, atMs: T0 };
    expect(shouldPushFix(fix(north, T0 + 15_000), last)).toEqual({ push: true, reason: "moved" });
  });

  it("skips standing still, but sends a heartbeat", () => {
    const last = { ...here, atMs: T0 };
    expect(shouldPushFix(fix(here, T0 + 30_000), last)).toEqual({ push: false, reason: "still" });
    expect(shouldPushFix(fix(here, T0 + LOCATION_PUSH_RULES.heartbeatMs), last)).toEqual({
      push: true,
      reason: "heartbeat",
    });
  });

  it("holds vague fixes and GPS jumps until the pin would go stale", () => {
    const last = { ...here, atMs: T0 };
    expect(shouldPushFix(fix(north, T0 + 20_000, 300), last)).toEqual({ push: false, reason: "vague" });
    const far = { lng: 124.2, lat: 11.2 }; // ~27 km in 20 s
    expect(shouldPushFix(fix(far, T0 + 20_000), last)).toEqual({ push: false, reason: "jump" });
    const later = T0 + LOCATION_PUSH_RULES.staleAfterMs;
    expect(shouldPushFix(fix(north, later, 300), last)).toEqual({ push: true, reason: "stale" });
  });

  it("refuses broken fixes", () => {
    expect(shouldPushFix(fix({ lng: Number.NaN, lat: 11 }, T0), null)).toEqual({ push: false, reason: "invalid" });
    expect(shouldPushFix(fix({ lng: 200, lat: 11 }, T0), null)).toEqual({ push: false, reason: "invalid" });
  });
});

describe("betterFix", () => {
  it("keeps the more accurate of two close fixes", () => {
    const a = fix(here, T0, 50);
    const b = fix(north, T0 + 2_000, 8);
    expect(betterFix(a, b)).toBe(b);
    expect(betterFix(b, fix(here, T0 + 3_000, 60))).toBe(b);
  });

  it("prefers a much newer fix over an old precise one", () => {
    const old = fix(here, T0, 5);
    const fresh = fix(north, T0 + 30_000, 40);
    expect(betterFix(old, fresh)).toBe(fresh);
  });

  it("takes the new fix when there is none yet", () => {
    const b = fix(here, T0);
    expect(betterFix(null, b)).toBe(b);
  });
});
