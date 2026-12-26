import { LOCATION_PUSH_RULES } from "@norte/shared";
import { describe, expect, it, vi } from "vitest";

import {
  bestOfBatch,
  handleBackgroundLocations,
  headlessMayContinue,
  isStopError,
  reconcileBackground,
  wantsBackgroundLocation,
  type BackgroundDeps,
  type BackgroundState,
  type NativeLocation,
} from "./background-location-core";

const T0 = 1_800_000_000_000;

function loc(lat: number, lng: number, accuracy: number | null, atMs: number): NativeLocation {
  return { coords: { latitude: lat, longitude: lng, accuracy }, timestamp: atMs };
}

function deps(over: Partial<BackgroundDeps> = {}, now = T0) {
  const pushed: [number, number][] = [];
  const d: BackgroundDeps = {
    push: async (lng, lat) => {
      pushed.push([lng, lat]);
      return {};
    },
    stop: vi.fn(async () => {}),
    nowMs: () => now,
    ...over,
  };
  return { d, pushed };
}

describe("background rider location (F5.3)", () => {
  it("sends the most accurate fix of a batch", () => {
    const best = bestOfBatch([loc(11.05, 124.0, 60, T0 - 2000), loc(11.051, 124.001, 8, T0 - 1000), loc(11.052, 124.0, 30, T0)]);
    expect(best).toMatchObject({ lat: 11.051, lng: 124.001, accuracyMeters: 8 });
    expect(bestOfBatch([])).toBeNull();
  });

  it("sends the first good fix and remembers it", async () => {
    const state: BackgroundState = { lastSent: null, sinceMs: T0 - 5000 };
    const { d, pushed } = deps();
    expect(await handleBackgroundLocations([loc(11.05, 124.0, 10, T0)], state, d)).toBe("sent");
    expect(pushed).toEqual([[124.0, 11.05]]);
    expect(state.lastSent).toEqual({ lng: 124.0, lat: 11.05, atMs: T0 });
  });

  it("follows the foreground rate limit and heartbeat", async () => {
    const state: BackgroundState = { lastSent: { lng: 124.0, lat: 11.05, atMs: T0 }, sinceMs: T0 - 60_000 };
    // Standing still, 5 s later: nothing to send.
    const early = deps({}, T0 + 5_000);
    expect(await handleBackgroundLocations([loc(11.05, 124.0, 10, T0 + 5_000)], state, early.d)).toBe("skipped");
    expect(early.pushed).toEqual([]);
    // Still standing, a heartbeat later: sent so the pin stays fresh.
    const beat = T0 + LOCATION_PUSH_RULES.heartbeatMs;
    const later = deps({}, beat);
    expect(await handleBackgroundLocations([loc(11.05, 124.0, 10, beat)], state, later.d)).toBe("sent");
  });

  it("holds back a vague fix", async () => {
    const state: BackgroundState = { lastSent: { lng: 124.0, lat: 11.05, atMs: T0 }, sinceMs: T0 - 60_000 };
    const { d, pushed } = deps({}, T0 + 20_000);
    expect(await handleBackgroundLocations([loc(11.06, 124.01, 900, T0 + 20_000)], state, d)).toBe("skipped");
    expect(pushed).toEqual([]);
  });

  it("stops the service when the server says the rider is no longer online", async () => {
    const state: BackgroundState = { lastSent: null, sinceMs: T0 };
    const { d } = deps({ push: async () => ({ error: "go online before updating location", stop: true }) });
    expect(await handleBackgroundLocations([loc(11.05, 124.0, 10, T0)], state, d)).toBe("stopped");
    expect(d.stop).toHaveBeenCalledOnce();
    expect(state.lastSent).toBeNull();
  });

  it("keeps going after a passing failure, and never throws", async () => {
    const state: BackgroundState = { lastSent: null, sinceMs: T0 };
    const failed = deps({ push: async () => ({ error: "Network request failed" }) });
    expect(await handleBackgroundLocations([loc(11.05, 124.0, 10, T0)], state, failed.d)).toBe("failed");
    expect(failed.d.stop).not.toHaveBeenCalled();
    const thrown = deps({
      push: async () => {
        throw new Error("boom");
      },
    });
    expect(await handleBackgroundLocations([loc(11.05, 124.0, 10, T0)], state, thrown.d)).toBe("failed");
    expect(state.lastSent).toBeNull();
  });

  it("knows which server answers mean stop", () => {
    expect(isStopError("go online before updating location")).toBe(true);
    expect(isStopError("not authenticated")).toBe(true);
    expect(isStopError("JWT expired")).toBe(true);
    expect(isStopError("Network request failed")).toBe(false);
    expect(isStopError("rider is outside the zone")).toBe(false);
  });

  it("runs only for an online, approved Android rider who allowed it", () => {
    const base = { platform: "android", online: true, kycApproved: true, permission: "granted" as const };
    expect(wantsBackgroundLocation(base)).toBe(true);
    expect(wantsBackgroundLocation({ ...base, platform: "ios" })).toBe(false);
    expect(wantsBackgroundLocation({ ...base, online: false })).toBe(false);
    expect(wantsBackgroundLocation({ ...base, kycApproved: false })).toBe(false);
    expect(wantsBackgroundLocation({ ...base, permission: "denied" })).toBe(false);
    expect(wantsBackgroundLocation({ ...base, permission: "unknown" })).toBe(false);
  });

  it("starts or stops only on a change", () => {
    expect(reconcileBackground(true, false)).toBe("start");
    expect(reconcileBackground(false, true)).toBe("stop");
    expect(reconcileBackground(true, true)).toBe("none");
    expect(reconcileBackground(false, false)).toBe("none");
  });
});

describe("background location after Android restarts the app (F5.3)", () => {
  const lease = { confirmedAtMs: T0 - 60 * 60_000, build: "42" };
  const base = { foregroundSeen: false, lease, build: "42", nowMs: T0, uptimeMs: 5 * 60 * 60_000 };

  it("keeps sending in a runtime the rider opened", () => {
    expect(headlessMayContinue({ ...base, foregroundSeen: true, lease: null })).toBe(true);
  });

  it("keeps sending after a process restart on the same build with no reboot", () => {
    expect(headlessMayContinue(base)).toBe(true);
  });

  it("stops after a reboot: the phone has been up for less time than since the lease", () => {
    expect(headlessMayContinue({ ...base, uptimeMs: 10 * 60_000 })).toBe(false);
  });

  it("stops after an app update, or with no lease or uptime", () => {
    expect(headlessMayContinue({ ...base, build: "43" })).toBe(false);
    expect(headlessMayContinue({ ...base, lease: null })).toBe(false);
    expect(headlessMayContinue({ ...base, uptimeMs: null })).toBe(false);
  });
});
