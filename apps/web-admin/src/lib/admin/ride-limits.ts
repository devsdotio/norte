import { RideType } from "@norte/shared";

/*
 * F4.1 / F4.5 — the passenger-ride limits the admin forms and `rides.ts` share. No server imports, so client
 * components can use them. The RPCs (20260120090000, 20260121090000) check the same again.
 */

/** Ride types in the order the admin shows them. */
export const RIDE_TYPES: readonly RideType[] = [RideType.Tricycle, RideType.Motorcycle];

export const rideTypeLabels: Record<RideType, string> = {
  tricycle: "Tricycle",
  motorcycle: "Motorcycle taxi",
};

/** 1000 permille = 100%: the most a discount can take off (`admin_set_ride_discount`). */
export const RIDE_DISCOUNT_PERMILLE_MAX = 1_000;

/** The fare preview in the fare dialog and on the zone card. */
export const RIDE_FARE_PREVIEW_METERS = 3_000;

/** A rejection needs a reason the rider can act on (`admin_review_ride_permit`). */
export const RIDE_PERMIT_REJECT_NOTE_MIN = 10;
export const RIDE_PERMIT_NOTE_MAX = 500;

/** A permit can be approved only once its image loaded; with no image link, ops can still reject it. */
export function ridePermitCanApprove(permit: { imageUrl: string | null }): boolean {
  return Boolean(permit.imageUrl);
}

/** Permille as the percent ops read: 120 → "12%", 125 → "12.5%". */
export function permilleToPercentText(permille: number): string {
  return `${permille / 10}%`;
}

/**
 * A percent typed by ops, as permille: whole or one decimal place, from 0 to `maxPermille / 10`.
 * Blank or anything else gives an error to show beside Save.
 */
export function parsePercentToPermille(text: string, maxPermille: number): { permille: number } | { error: string } {
  const max = maxPermille / 10;
  const problem = `Enter a percentage from 0 to ${max}, with at most one decimal place.`;
  const trimmed = text.trim().replace(/%$/, "").trim();
  if (!/^\d+(\.\d)?$/.test(trimmed)) return { error: problem };
  const permille = Math.round(Number(trimmed) * 10);
  if (permille < 0 || permille > maxPermille) return { error: problem };
  return { permille };
}
