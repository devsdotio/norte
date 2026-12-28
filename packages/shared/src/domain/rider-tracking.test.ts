import { describe, expect, it } from "vitest";

import { ErrandStatus, RequestKind } from "./enums";
import { LOCATION_PUSH_RULES } from "./location-fix";
import {
  RIDER_FIX_MAX_AGE_SECONDS,
  RIDER_TRACKING_POLL_MS,
  isRiderFixStale,
  isRiderTrackable,
  isTrackingOver,
  riderFixAgeLabel,
} from "./rider-tracking";

const ALL = Object.values(ErrandStatus);

describe("isRiderTrackable (mirrors customer_rider_position)", () => {
  it("Pabili: heading to the store, at the store, to the drop-off", () => {
    expect(ALL.filter((s) => isRiderTrackable(RequestKind.Pabili, s))).toEqual([
      ErrandStatus.Confirmed,
      ErrandStatus.Purchasing,
      ErrandStatus.InTransit,
    ]);
  });

  it("Padeliver: only once the rider heads to the pickup (not while just confirmed)", () => {
    expect(ALL.filter((s) => isRiderTrackable(RequestKind.Padeliver, s))).toEqual([
      ErrandStatus.PickingUp,
      ErrandStatus.InTransit,
    ]);
    expect(isRiderTrackable(RequestKind.Padeliver, ErrandStatus.Confirmed)).toBe(false);
  });

  it("never before a rider confirms or after the errand ends", () => {
    for (const kind of [RequestKind.Pabili, RequestKind.Padeliver]) {
      for (const s of [
        ErrandStatus.Draft,
        ErrandStatus.AwaitingRider,
        ErrandStatus.AwaitingConfirm,
        ErrandStatus.Delivered,
        ErrandStatus.Cancelled,
        ErrandStatus.Disputed,
      ]) {
        expect(isRiderTrackable(kind, s)).toBe(false);
      }
    }
  });

  it("an unknown kind is not tracked", () => {
    expect(isRiderTrackable("sakay" as RequestKind, ErrandStatus.InTransit)).toBe(false);
  });
});

describe("isTrackingOver", () => {
  it("delivered, cancelled and disputed end tracking; every other status does not", () => {
    expect(ALL.filter(isTrackingOver)).toEqual([ErrandStatus.Delivered, ErrandStatus.Cancelled, ErrandStatus.Disputed]);
  });
});

describe("pace and staleness", () => {
  it("polls at the rider's send pace", () => {
    expect(RIDER_TRACKING_POLL_MS).toBe(LOCATION_PUSH_RULES.minIntervalMs);
    expect(RIDER_TRACKING_POLL_MS).toBe(15_000);
  });

  it("a fix is stale past 30 s, not at it", () => {
    expect(isRiderFixStale(30)).toBe(false);
    expect(isRiderFixStale(31)).toBe(true);
    expect(isRiderFixStale(0)).toBe(false);
  });

  it("labels the age in seconds, then minutes", () => {
    expect(riderFixAgeLabel(0)).toBe("Updated 0s ago");
    expect(riderFixAgeLabel(45.9)).toBe("Updated 45s ago");
    expect(riderFixAgeLabel(59)).toBe("Updated 59s ago");
    expect(riderFixAgeLabel(60)).toBe("Updated 1 min ago");
    expect(riderFixAgeLabel(RIDER_FIX_MAX_AGE_SECONDS)).toBe("Updated 10 min ago");
    expect(riderFixAgeLabel(-5)).toBe("Updated 0s ago");
    expect(riderFixAgeLabel(Number.NaN)).toBe("Updated 0s ago");
  });
});
