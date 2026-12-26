import { LOCATION_PUSH_RULES, betterFix, shouldPushFix, type GpsFix, type SentFix } from "@norte/shared";

/**
 * Background rider location (F5.3): the pure part, so it can be tested without a phone. The native part
 * (`rider-background-location.ts`) runs an Android foreground service while the rider is online and hands each batch
 * of fixes to `handleBackgroundLocations`, which sends at most one through the same rules as the foreground watcher
 * (`shouldPushFix`: rate limit, heartbeat, no vague fixes or GPS jumps).
 */

/** What expo-location hands the task: only the fields this needs. */
export type NativeLocation = {
  coords: { longitude: number; latitude: number; accuracy: number | null };
  timestamp: number;
};

export type BackgroundState = { lastSent: SentFix | null; sinceMs: number };

export type BackgroundDeps = {
  /** rider_update_location. `stop` when the server says the rider isn't online (or isn't signed in) any more. */
  push(lng: number, lat: number): Promise<{ error?: string; stop?: boolean }>;
  /** Stops the location service (the rider went offline elsewhere: another phone, sign-out, ops). */
  stop(): Promise<void>;
  nowMs(): number;
};

export type BackgroundOutcome = "sent" | "skipped" | "stopped" | "failed";

/** The best fix of a batch, as the foreground watcher would pick it (most accurate of the recent ones). */
export function bestOfBatch(locations: readonly NativeLocation[]): GpsFix | null {
  let best: GpsFix | null = null;
  for (const l of locations) {
    best = betterFix(best, {
      lng: l.coords.longitude,
      lat: l.coords.latitude,
      accuracyMeters: l.coords.accuracy,
      atMs: l.timestamp,
    });
  }
  return best;
}

/** One batch from the background service: send its best fix if the rules say so. Never throws. */
export async function handleBackgroundLocations(
  locations: readonly NativeLocation[],
  state: BackgroundState,
  deps: BackgroundDeps,
): Promise<BackgroundOutcome> {
  const best = bestOfBatch(locations);
  if (!best) return "skipped";
  const now = deps.nowMs();
  const decision = shouldPushFix(
    { ...best, atMs: Math.max(best.atMs, now) },
    state.lastSent,
    LOCATION_PUSH_RULES,
    state.sinceMs,
  );
  if (!decision.push) return "skipped";
  try {
    const result = await deps.push(best.lng, best.lat);
    if (result.stop) {
      await deps.stop();
      return "stopped";
    }
    if (result.error) return "failed";
    state.lastSent = { lng: best.lng, lat: best.lat, atMs: deps.nowMs() };
    return "sent";
  } catch {
    return "failed";
  }
}

/** Server answers that mean "this rider isn't sharing any more": stop the service instead of retrying all day. */
export function isStopError(message: string): boolean {
  return /go online before|not authenticated|JWT expired|invalid JWT|account (was|has been) deleted/i.test(message);
}

export type BackgroundPermission = "granted" | "denied" | "unknown";

/** Whether the background service should be running now. Android only for the pilot (decided 2026-12-25). */
export function wantsBackgroundLocation(input: {
  platform: string;
  online: boolean;
  kycApproved: boolean;
  permission: BackgroundPermission;
}): boolean {
  return input.platform === "android" && input.online && input.kycApproved && input.permission === "granted";
}

/** What to do to get from what's running to what's wanted. */
export function reconcileBackground(wanted: boolean, running: boolean): "start" | "stop" | "none" {
  if (wanted && !running) return "start";
  if (!wanted && running) return "stop";
  return "none";
}

/**
 * What the app last confirmed while it was open: the service was running, at this time, on this build. Written by the
 * foreground runtime only; read by a runtime Android started in the background.
 */
export type BackgroundLease = { confirmedAtMs: number; build: string };

/**
 * May a JS runtime that Android started without opening the app (process restarted, phone rebooted, app updated) keep
 * sending? Android restores location tasks after a reboot or update without the foreground service, so without its
 * "you're online" notification: in that case stop, and the app restarts the service properly when the rider opens it.
 *
 * - a runtime the rider has opened: always yes;
 * - no lease, or a different build (the app was updated since): no;
 * - the phone has been up for less time than has passed since the lease: it may have rebooted since. `uptimeMs`
 *   leaves out deep sleep on Android, so this can also stop after a long sleep; stopping is the safe side.
 */
export function headlessMayContinue(input: {
  foregroundSeen: boolean;
  lease: BackgroundLease | null;
  build: string;
  nowMs: number;
  uptimeMs: number | null;
}): boolean {
  if (input.foregroundSeen) return true;
  const { lease } = input;
  if (!lease || lease.build !== input.build) return false;
  if (input.uptimeMs == null) return false;
  return input.uptimeMs >= input.nowMs - lease.confirmedAtMs;
}
