import { describe, expect, it } from "vitest";

import { RIDER_LOCATION_FRESH_MS, riderPresenceState } from "./match";

describe("riderPresenceState (ADR-032: matching needs a location under 5 minutes old)", () => {
  const now = new Date("2026-12-10T05:00:00Z");
  const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();

  it("uses a 5-minute window, the same as the matching RPCs", () => {
    expect(RIDER_LOCATION_FRESH_MS).toBe(300_000);
  });

  it("is offline when the rider is not online, whatever the location", () => {
    expect(riderPresenceState({ online: false, lastLocationAt: ago(1_000) }, now)).toBe("offline");
    expect(riderPresenceState({ online: false, lastLocationAt: null }, now)).toBe("offline");
  });

  it("is online with a fresh location", () => {
    expect(riderPresenceState({ online: true, lastLocationAt: ago(0) }, now)).toBe("online");
    expect(riderPresenceState({ online: true, lastLocationAt: ago(RIDER_LOCATION_FRESH_MS - 1) }, now)).toBe("online");
  });

  it("is stale at exactly 5 minutes and after, like `> now() - interval '5 minutes'`", () => {
    expect(riderPresenceState({ online: true, lastLocationAt: ago(RIDER_LOCATION_FRESH_MS) }, now)).toBe("stale");
    expect(riderPresenceState({ online: true, lastLocationAt: ago(4 * 24 * 3_600_000) }, now)).toBe("stale");
  });

  it("is stale when online with no location or an unreadable one", () => {
    expect(riderPresenceState({ online: true, lastLocationAt: null }, now)).toBe("stale");
    expect(riderPresenceState({ online: true, lastLocationAt: "not a date" }, now)).toBe("stale");
  });

  it("accepts a Date", () => {
    expect(riderPresenceState({ online: true, lastLocationAt: new Date(now.getTime() - 60_000) }, now)).toBe("online");
  });
});
