import {
  ErrandStatus,
  RequestKind,
  formatDistance,
  haversineMeters,
  isRiderFixStale,
  isRiderTrackable,
  isTrackingOver,
  riderFixAgeLabel,
  type LatLng,
} from "@norte/shared";

/**
 * F5.3 — the rules behind `useRiderPosition` (rider-tracking.ts), kept free of React Native so they can be tested.
 */

/** poll: ask now and every 15 s. paused: not now (screen hidden or app in the background), resume later. off: done. */
export type TrackingMode = "poll" | "paused" | "off";

export function trackingMode(opts: {
  focused: boolean;
  appActive: boolean;
  kind: RequestKind;
  status: ErrandStatus;
}): TrackingMode {
  if (isTrackingOver(opts.status) || !isRiderTrackable(opts.kind, opts.status)) return "off";
  if (!opts.focused || !opts.appActive) return "paused";
  return "poll";
}

/** A fix as the app keeps it: the server's age, plus when the answer came, so the age can keep counting. */
export type RiderFix = { lng: number; lat: number; ageSeconds: number; receivedAtMs: number };

/**
 * What the map shows:
 * - loading: the first answer hasn't come yet;
 * - live: the rider's last fix (`failing`: the last ask failed, the fix is kept);
 * - none: the server has no recent fix to show (the rider hasn't sent one since the job started);
 * - error: the first ask failed and there is no fix to keep.
 */
export type TrackingView =
  | { state: "loading" }
  | { state: "live"; fix: RiderFix; failing: boolean }
  | { state: "none" }
  | { state: "error" };

export type PositionResult =
  | { ok: true; fix: { lng: number; lat: number; ageSeconds: number } | null }
  | { ok: false };

export function nextTrackingView(prev: TrackingView, result: PositionResult, nowMs: number): TrackingView {
  if (!result.ok) {
    if (prev.state === "live") return { ...prev, failing: true };
    // A known "no fix" stays: one failed ask doesn't turn it into an error.
    if (prev.state === "none") return prev;
    return { state: "error" };
  }
  if (!result.fix) return { state: "none" };
  return { state: "live", fix: { ...result.fix, receivedAtMs: nowMs }, failing: false };
}

/** The fix's age now: the server's age when it answered, plus the time since. */
export function fixAgeSeconds(fix: RiderFix, nowMs: number): number {
  return Math.max(0, fix.ageSeconds + Math.max(0, nowMs - fix.receivedAtMs) / 1000);
}

/** "Updated Xs ago" once the fix is stale; null while it is fresh (the map shows nothing then). */
export function staleLabel(fix: RiderFix, nowMs: number): string | null {
  const age = fixAgeSeconds(fix, nowMs);
  return isRiderFixStale(age) ? riderFixAgeLabel(age) : null;
}

/** A rider standing still sends about once a minute, so a fix this old can still be where they are. */
const DISTANCE_MAX_AGE_SECONDS = 90;

/**
 * "About 850 m away": a straight line from the rider's last fix to where they are heading, so it is rounded and never
 * called a travel distance. Null when it would mislead: an old fix, a failed ask, or a rider inside the store.
 */
export function riderDistanceLabel(
  errand: { kind: RequestKind; status: ErrandStatus; pickupPoint: LatLng | null; dropoffPoint: LatLng | null },
  view: TrackingView,
  nowMs: number,
): string | null {
  if (view.state !== "live" || view.failing || fixAgeSeconds(view.fix, nowMs) > DISTANCE_MAX_AGE_SECONDS) return null;
  const toCustomer = errand.status === ErrandStatus.InTransit;
  if (!toCustomer && errand.status !== ErrandStatus.Confirmed && errand.status !== ErrandStatus.PickingUp) return null;
  const target = toCustomer ? errand.dropoffPoint : errand.pickupPoint;
  if (!target) return null;
  const meters = haversineMeters(view.fix, target);
  const far = meters < 100 ? "Less than 100 m" : `About ${formatDistance(meters < 1000 ? Math.round(meters / 50) * 50 : meters)}`;
  if (toCustomer) return `${far} away`;
  return `${far} from the ${errand.kind === RequestKind.Padeliver ? "pickup" : "store"}`;
}

/** Parses the RPC's rows (none or one). Anything malformed counts as no fix. */
export function parsePositionRows(data: unknown): { lng: number; lat: number; ageSeconds: number } | null {
  const row = Array.isArray(data) ? (data[0] as Record<string, unknown> | undefined) : undefined;
  if (!row) return null;
  const lng = Number(row.lng);
  const lat = Number(row.lat);
  const age = Number(row.age_seconds);
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lng) > 180 || Math.abs(lat) > 90) return null;
  return { lng, lat, ageSeconds: Number.isFinite(age) && age > 0 ? age : 0 };
}

/** The line over the map: what the customer is looking at. */
export type TrackingCaption = { text: string; tone: "live" | "muted" | "warning" };

export function trackingCaption(view: TrackingView, nowMs: number, waitingForPickup: boolean): TrackingCaption {
  switch (view.state) {
    case "loading":
      return { text: "Finding your rider…", tone: "muted" };
    case "error":
      return { text: "Couldn't load your rider's location. Trying again…", tone: "warning" };
    case "none":
      return waitingForPickup
        ? { text: "Your rider shows here once they head to the pickup.", tone: "muted" }
        : { text: "Waiting for your rider's location…", tone: "muted" };
    case "live": {
      if (view.failing) return { text: "Can't reach Norte. Showing your rider's last spot.", tone: "warning" };
      const stale = staleLabel(view.fix, nowMs);
      return stale ? { text: stale, tone: "muted" } : { text: "Live", tone: "live" };
    }
  }
}
