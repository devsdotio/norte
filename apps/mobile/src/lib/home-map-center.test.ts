import { PHASE1_BOGO } from "@norte/shared";
import { describe, expect, it } from "vitest";

import { pickHomeMapCenter } from "./home-map-center";

const nearBogo = { lng: 124.01, lat: 11.05 };
const manila = { lng: 120.98, lat: 14.6 };
const pin = { lng: 124.003, lat: 11.049 };

describe("pickHomeMapCenter", () => {
  it("centres on the phone's position near the zone", () => {
    expect(pickHomeMapCenter({ gps: nearBogo, placePin: pin })).toEqual({ center: nearBogo, source: "gps" });
  });

  it("uses the saved pin when the phone is far away or not shared", () => {
    expect(pickHomeMapCenter({ gps: manila, placePin: pin })).toEqual({ center: pin, source: "place" });
    expect(pickHomeMapCenter({ gps: null, placePin: pin })).toEqual({ center: pin, source: "place" });
  });

  it("falls back to the zone centre", () => {
    expect(pickHomeMapCenter({ gps: null, placePin: null })).toEqual({
      center: PHASE1_BOGO.mapCenter,
      source: "zone",
    });
  });
});
