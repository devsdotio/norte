import { ErrandStatus, RequestKind } from "@norte/shared";
import { describe, expect, it } from "vitest";

import {
  fixAgeSeconds,
  nextTrackingView,
  parsePositionRows,
  riderDistanceLabel,
  staleLabel,
  trackingCaption,
  trackingMode,
  type RiderFix,
  type TrackingView,
} from "./rider-tracking-core";

const T0 = 1_800_000_000_000;
const on = { focused: true, appActive: true };

describe("trackingMode", () => {
  it("polls while the screen is focused, the app is open and the rider is on the way", () => {
    expect(trackingMode({ ...on, kind: RequestKind.Pabili, status: ErrandStatus.Confirmed })).toBe("poll");
    expect(trackingMode({ ...on, kind: RequestKind.Pabili, status: ErrandStatus.InTransit })).toBe("poll");
    expect(trackingMode({ ...on, kind: RequestKind.Padeliver, status: ErrandStatus.PickingUp })).toBe("poll");
  });

  it("pauses off screen or in the background", () => {
    const s = { kind: RequestKind.Pabili, status: ErrandStatus.InTransit };
    expect(trackingMode({ ...s, focused: false, appActive: true })).toBe("paused");
    expect(trackingMode({ ...s, focused: true, appActive: false })).toBe("paused");
  });

  it("stops on delivered or cancelled, even focused", () => {
    expect(trackingMode({ ...on, kind: RequestKind.Pabili, status: ErrandStatus.Delivered })).toBe("off");
    expect(trackingMode({ ...on, kind: RequestKind.Padeliver, status: ErrandStatus.Cancelled })).toBe("off");
    expect(trackingMode({ ...on, kind: RequestKind.Pabili, status: ErrandStatus.Disputed })).toBe("off");
  });

  it("is off before the rider sets out (a background app doesn't make it 'paused')", () => {
    expect(trackingMode({ ...on, kind: RequestKind.Pabili, status: ErrandStatus.AwaitingRider })).toBe("off");
    expect(trackingMode({ ...on, kind: RequestKind.Padeliver, status: ErrandStatus.Confirmed })).toBe("off");
    expect(trackingMode({ focused: false, appActive: false, kind: RequestKind.Padeliver, status: ErrandStatus.Confirmed })).toBe("off");
  });
});

describe("nextTrackingView", () => {
  const fix = { lng: 124.0, lat: 11.05, ageSeconds: 4 };

  it("loading → live on the first fix, stamped with when it came", () => {
    expect(nextTrackingView({ state: "loading" }, { ok: true, fix }, T0)).toEqual({
      state: "live",
      fix: { ...fix, receivedAtMs: T0 },
      failing: false,
    });
  });

  it("no fix from the server → none (the empty state), even after a live fix", () => {
    expect(nextTrackingView({ state: "loading" }, { ok: true, fix: null }, T0)).toEqual({ state: "none" });
    const live: TrackingView = { state: "live", fix: { ...fix, receivedAtMs: T0 }, failing: false };
    expect(nextTrackingView(live, { ok: true, fix: null }, T0)).toEqual({ state: "none" });
  });

  it("a failed ask keeps the last fix and says so; the first one failing is an error", () => {
    const live: TrackingView = { state: "live", fix: { ...fix, receivedAtMs: T0 }, failing: false };
    expect(nextTrackingView(live, { ok: false }, T0 + 15_000)).toEqual({ ...live, failing: true });
    expect(nextTrackingView({ state: "loading" }, { ok: false }, T0)).toEqual({ state: "error" });
    expect(nextTrackingView({ state: "none" }, { ok: false }, T0)).toEqual({ state: "none" });
  });

  it("a later success clears the failure", () => {
    const failing: TrackingView = { state: "live", fix: { ...fix, receivedAtMs: T0 }, failing: true };
    const next = nextTrackingView(failing, { ok: true, fix: { ...fix, lng: 124.001 } }, T0 + 15_000);
    expect(next).toEqual({ state: "live", fix: { ...fix, lng: 124.001, receivedAtMs: T0 + 15_000 }, failing: false });
  });
});

describe("fix age and the stale label", () => {
  const fix: RiderFix = { lng: 124, lat: 11, ageSeconds: 10, receivedAtMs: T0 };

  it("keeps counting after the answer came", () => {
    expect(fixAgeSeconds(fix, T0)).toBe(10);
    expect(fixAgeSeconds(fix, T0 + 25_000)).toBe(35);
    // A clock that went backwards never makes the fix younger than the server said.
    expect(fixAgeSeconds(fix, T0 - 5_000)).toBe(10);
  });

  it("no label while fresh, 'Updated Xs ago' once stale", () => {
    expect(staleLabel(fix, T0 + 20_000)).toBeNull();
    expect(staleLabel(fix, T0 + 21_000)).toBe("Updated 31s ago");
    expect(staleLabel(fix, T0 + 170_000)).toBe("Updated 3 min ago");
  });
});

describe("parsePositionRows", () => {
  it("reads the one row the RPC returns", () => {
    expect(parsePositionRows([{ lng: 124.005, lat: 11.052, age_seconds: 12 }])).toEqual({
      lng: 124.005,
      lat: 11.052,
      ageSeconds: 12,
    });
  });

  it("no row, junk or an impossible point is no fix", () => {
    expect(parsePositionRows([])).toBeNull();
    expect(parsePositionRows(null)).toBeNull();
    expect(parsePositionRows([{ lng: "x", lat: 11, age_seconds: 1 }])).toBeNull();
    expect(parsePositionRows([{ lng: 200, lat: 11, age_seconds: 1 }])).toBeNull();
  });

  it("a missing or negative age counts as fresh", () => {
    expect(parsePositionRows([{ lng: 124, lat: 11, age_seconds: null }])?.ageSeconds).toBe(0);
    expect(parsePositionRows([{ lng: 124, lat: 11, age_seconds: -3 }])?.ageSeconds).toBe(0);
  });
});

describe("trackingCaption", () => {
  const fix: RiderFix = { lng: 124, lat: 11, ageSeconds: 5, receivedAtMs: T0 };

  it("loading, error and empty states", () => {
    expect(trackingCaption({ state: "loading" }, T0, false)).toEqual({ text: "Finding your rider…", tone: "muted" });
    expect(trackingCaption({ state: "error" }, T0, false).tone).toBe("warning");
    expect(trackingCaption({ state: "none" }, T0, false).text).toBe("Waiting for your rider's location…");
    expect(trackingCaption({ state: "none" }, T0, true).text).toBe("Your rider shows here once they head to the pickup.");
  });

  it("live while fresh, the age once stale, a warning while asks fail", () => {
    expect(trackingCaption({ state: "live", fix, failing: false }, T0 + 10_000, false)).toEqual({ text: "Live", tone: "live" });
    expect(trackingCaption({ state: "live", fix, failing: false }, T0 + 40_000, false)).toEqual({
      text: "Updated 45s ago",
      tone: "muted",
    });
    expect(trackingCaption({ state: "live", fix, failing: true }, T0, false).tone).toBe("warning");
  });
});

describe("riderDistanceLabel", () => {
  const dropoffPoint = { lng: 124, lat: 11.05 };
  const pickupPoint = { lng: 124, lat: 11.06 };
  const errand = { kind: RequestKind.Pabili, status: ErrandStatus.InTransit, pickupPoint, dropoffPoint };
  /** One metre north is about 1 / 111,195 of a degree. */
  const at = (metersNorth: number, over: Partial<RiderFix> = {}): TrackingView => ({
    state: "live",
    failing: false,
    fix: { lng: 124, lat: 11.05 + metersNorth / 111_195, ageSeconds: 3, receivedAtMs: T0, ...over },
  });

  it("rounds to what a straight line can honestly say", () => {
    expect(riderDistanceLabel(errand, at(40), T0)).toBe("Less than 100 m away");
    expect(riderDistanceLabel(errand, at(832), T0)).toBe("About 850 m away");
    expect(riderDistanceLabel(errand, at(985), T0)).toBe("About 1.0 km away");
    expect(riderDistanceLabel(errand, at(2_340), T0)).toBe("About 2.3 km away");
  });

  it("measures to the store or pickup before the rider has the items", () => {
    expect(riderDistanceLabel({ ...errand, status: ErrandStatus.Confirmed }, at(812), T0)).toBe("About 300 m from the store");
    expect(
      riderDistanceLabel({ ...errand, kind: RequestKind.Padeliver, status: ErrandStatus.PickingUp }, at(812), T0),
    ).toBe("About 300 m from the pickup");
  });

  it("says nothing when it would mislead", () => {
    expect(riderDistanceLabel({ ...errand, status: ErrandStatus.Purchasing }, at(500), T0)).toBeNull();
    expect(riderDistanceLabel({ ...errand, dropoffPoint: null }, at(500), T0)).toBeNull();
    expect(riderDistanceLabel(errand, { state: "loading" }, T0)).toBeNull();
    expect(riderDistanceLabel(errand, { ...at(500), failing: true } as TrackingView, T0)).toBeNull();
    expect(riderDistanceLabel(errand, at(500), T0 + 80_000)).not.toBeNull();
    expect(riderDistanceLabel(errand, at(500), T0 + 90_000)).toBeNull();
  });
});
