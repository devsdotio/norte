import { ErrandStatus, RequestKind } from "./enums";
import { LOCATION_PUSH_RULES } from "./location-fix";

/**
 * F5.3 — the customer follows their own rider on the errand map.
 *
 * The app polls `customer_rider_position` (migration 20260113090000) while the errand screen is open. The server
 * answers only for the errand's customer, with a rider assigned, in these steps — the rider is heading to the store
 * or pickup, or to the drop-off. Mirrors the SQL; change both together.
 */
export const RIDER_TRACKING_STATUSES: Readonly<Record<RequestKind, readonly ErrandStatus[]>> = {
  // confirmed: heading to the store; purchasing: at the store; in_transit: to the drop-off.
  [RequestKind.Pabili]: [ErrandStatus.Confirmed, ErrandStatus.Purchasing, ErrandStatus.InTransit],
  // A confirmed Padeliver hasn't left yet: the rider taps "Head to pickup" (picking_up).
  [RequestKind.Padeliver]: [ErrandStatus.PickingUp, ErrandStatus.InTransit],
};

/** The errand is in a step where the customer sees their rider on the map. */
export function isRiderTrackable(kind: RequestKind, status: ErrandStatus): boolean {
  return RIDER_TRACKING_STATUSES[kind]?.includes(status) ?? false;
}

/** The errand is over: tracking stops for good (no more polls on this screen visit). */
export function isTrackingOver(status: ErrandStatus): boolean {
  return status === ErrandStatus.Delivered || status === ErrandStatus.Cancelled || status === ErrandStatus.Disputed;
}

/** Poll at the rider's send pace: a moving rider sends a fix at most every 15 s (`shouldPushFix`). */
export const RIDER_TRACKING_POLL_MS = LOCATION_PUSH_RULES.minIntervalMs;

/**
 * A fix older than this gets "Updated Xs ago" on the map: two of the rider's 15 s send windows went by without
 * one (a rider standing still sends about once a minute, so a waiting rider shows this too).
 */
export const RIDER_FIX_STALE_AFTER_SECONDS = 30;

/** The server hides fixes older than this (the SQL's 10 minutes). */
export const RIDER_FIX_MAX_AGE_SECONDS = 600;

export function isRiderFixStale(ageSeconds: number): boolean {
  return ageSeconds > RIDER_FIX_STALE_AFTER_SECONDS;
}

/** "Updated 45s ago", "Updated 3 min ago". Whole seconds under a minute, whole minutes after. */
export function riderFixAgeLabel(ageSeconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(ageSeconds) ? ageSeconds : 0));
  if (s < 60) return `Updated ${s}s ago`;
  return `Updated ${Math.floor(s / 60)} min ago`;
}
