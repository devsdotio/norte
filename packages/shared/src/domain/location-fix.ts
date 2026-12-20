import { PHASE1_BOGO } from "../config/pilot-bogo";
import { haversineMeters } from "./geo";

/**
 * Which rider GPS fixes are worth sending (F6.1). The phone watches the position continuously; this decides which
 * fixes go to `rider_update_location`, so the map stays fresh and accurate without spending writes:
 *
 * - never more often than `minIntervalMs` (docs/SCALABILITY.md: about 4 location updates per minute per rider);
 * - a heartbeat at least every `heartbeatMs`, even standing still, so an online rider never looks stale;
 * - a move of `minMoveMeters` or more is sent as soon as the rate allows;
 * - a vague fix (accuracy worse than `maxAccuracyMeters`) or an impossible jump (faster than `maxSpeedMps`) is
 *   held back, unless nothing better has come for `staleAfterMs` (a stale pin is worse than a rough one).
 */
export type GpsFix = {
  lng: number;
  lat: number;
  /** Radius in meters of the phone's 68% confidence circle; null when the phone doesn't say. */
  accuracyMeters: number | null;
  /** When the phone took the fix (ms since epoch). */
  atMs: number;
};

export type SentFix = { lng: number; lat: number; atMs: number };

export type LocationPushRules = {
  minIntervalMs: number;
  heartbeatMs: number;
  minMoveMeters: number;
  maxAccuracyMeters: number;
  maxSpeedMps: number;
  staleAfterMs: number;
};

export const LOCATION_PUSH_RULES: LocationPushRules = {
  minIntervalMs: 15_000,
  heartbeatMs: PHASE1_BOGO.riderLocationRefreshSeconds * 1000,
  minMoveMeters: 25,
  maxAccuracyMeters: 100,
  // ~144 km/h: no motorcycle in town; anything faster is a GPS jump.
  maxSpeedMps: 40,
  staleAfterMs: 3 * PHASE1_BOGO.riderLocationRefreshSeconds * 1000,
};

export type PushDecision =
  | { push: true; reason: "first" | "moved" | "heartbeat" | "stale" }
  | { push: false; reason: "rate" | "vague" | "jump" | "still" | "invalid" };

function validFix(f: GpsFix): boolean {
  return (
    Number.isFinite(f.lng) &&
    Number.isFinite(f.lat) &&
    Math.abs(f.lng) <= 180 &&
    Math.abs(f.lat) <= 90 &&
    Number.isFinite(f.atMs) &&
    (f.accuracyMeters == null || (Number.isFinite(f.accuracyMeters) && f.accuracyMeters >= 0))
  );
}

/**
 * Whether to send `fix`, given the last fix that was sent (null: none yet since going online at `onlineSinceMs`).
 */
export function shouldPushFix(
  fix: GpsFix,
  last: SentFix | null,
  rules: LocationPushRules = LOCATION_PUSH_RULES,
  onlineSinceMs?: number,
): PushDecision {
  if (!validFix(fix)) return { push: false, reason: "invalid" };
  const vague = fix.accuracyMeters != null && fix.accuracyMeters > rules.maxAccuracyMeters;

  if (!last) {
    // Going online: the first fix is sent unless it's vague. A vague one waits for a better one, but not past
    // `staleAfterMs` — a phone that stays vague (indoors) would otherwise never send and the rider would drop offline.
    if (!vague) return { push: true, reason: "first" };
    const stale = onlineSinceMs != null && fix.atMs - onlineSinceMs >= rules.staleAfterMs;
    return stale ? { push: true, reason: "stale" } : { push: false, reason: "vague" };
  }

  const elapsed = fix.atMs - last.atMs;
  if (elapsed < rules.minIntervalMs) return { push: false, reason: "rate" };

  const stale = elapsed >= rules.staleAfterMs;
  if (vague) return stale ? { push: true, reason: "stale" } : { push: false, reason: "vague" };

  const moved = haversineMeters(last, fix);
  if (moved / (elapsed / 1000) > rules.maxSpeedMps) {
    return stale ? { push: true, reason: "stale" } : { push: false, reason: "jump" };
  }
  if (moved >= rules.minMoveMeters) return { push: true, reason: "moved" };
  if (elapsed >= rules.heartbeatMs) return { push: true, reason: "heartbeat" };
  return { push: false, reason: "still" };
}

/**
 * The better of two fixes waiting to be sent: the more accurate one, unless the other is much newer (a fix older than
 * `maxAgeMs` than its rival loses, so a precise but old reading never hides a newer position).
 */
export function betterFix(a: GpsFix | null, b: GpsFix, maxAgeMs = 20_000): GpsFix {
  if (!a || !validFix(a)) return b;
  if (!validFix(b)) return a;
  if (b.atMs - a.atMs > maxAgeMs) return b;
  if (a.atMs - b.atMs > maxAgeMs) return a;
  const accA = a.accuracyMeters ?? Number.POSITIVE_INFINITY;
  const accB = b.accuracyMeters ?? Number.POSITIVE_INFINITY;
  return accB <= accA ? b : a;
}
