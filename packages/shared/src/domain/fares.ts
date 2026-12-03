/**
 * Delivery fare (F3.3). A municipality is split into fare zones (groups of
 * barangays); the drop-off barangay's zone sets the rates:
 *
 *   fee = base (covers the first `includedMeters` of road)
 *       + perKm × road km beyond that, pro-rated by the metre
 *   then rounded UP to the next ₱5 so cash change stays simple.
 *
 * Road distance is straight-line × 1.3 until there is a routing service.
 * Integer centavo maths throughout, mirrored by `public.delivery_fare_centavos`
 * in Postgres — keep the two in step.
 */

export type FareRates = {
  baseFeeCentavos: number;
  includedMeters: number;
  perKmCentavos: number;
};

/** Straight-line → road estimate (13/10), integer-exact like the SQL. */
export const ROAD_DISTANCE_FACTOR_NUM = 13;
export const ROAD_DISTANCE_FACTOR_DEN = 10;

/** Fees round up to this step (₱5). */
export const FARE_ROUND_TO_CENTAVOS = 500;

export function roadMetersFromStraight(straightMeters: number): number {
  if (!Number.isFinite(straightMeters) || straightMeters <= 0) return 0;
  return Math.ceil((Math.ceil(straightMeters) * ROAD_DISTANCE_FACTOR_NUM) / ROAD_DISTANCE_FACTOR_DEN);
}

export type FareBreakdown = {
  /** Estimated road metres the fee was priced on (0 when unknown). */
  roadMeters: number;
  baseFeeCentavos: number;
  /** Pro-rated per-km part before rounding. */
  distanceCentavos: number;
  /** What the customer pays. */
  totalCentavos: number;
};

/**
 * Price one trip. `straightMeters` null means the distance is unknown (no
 * drop-off pin): the customer pays the zone's base fee only.
 */
export function computeDeliveryFare(rates: FareRates, straightMeters: number | null): FareBreakdown {
  const roadMeters = straightMeters == null ? 0 : roadMetersFromStraight(straightMeters);
  const extraMeters = Math.max(0, roadMeters - rates.includedMeters);
  const distanceCentavos = Math.ceil((extraMeters * rates.perKmCentavos) / 1000);
  const raw = rates.baseFeeCentavos + distanceCentavos;
  const totalCentavos = Math.ceil(raw / FARE_ROUND_TO_CENTAVOS) * FARE_ROUND_TO_CENTAVOS;
  return { roadMeters, baseFeeCentavos: rates.baseFeeCentavos, distanceCentavos, totalCentavos };
}

/** "₱55 for the first 3 km, then ₱7/km" — for rate cards and hints. */
export function describeFareRates(rates: FareRates): string {
  const km = rates.includedMeters / 1000;
  const kmLabel = Number.isInteger(km) ? String(km) : km.toFixed(1);
  const base = `₱${formatPesos(rates.baseFeeCentavos)}`;
  if (rates.perKmCentavos <= 0) return `${base} flat`;
  return `${base} for the first ${kmLabel} km, then ₱${formatPesos(rates.perKmCentavos)}/km`;
}

function formatPesos(centavos: number): string {
  const php = centavos / 100;
  return Number.isInteger(php) ? String(php) : php.toFixed(2);
}

export type FareRatesInputError =
  | "base_fee_invalid"
  | "included_km_invalid"
  | "per_km_invalid";

/** Admin input bounds, mirrored by `admin_save_fare_zone`. */
export const FARE_LIMITS = {
  maxBaseFeeCentavos: 100_000, // ₱1,000
  maxIncludedMeters: 50_000, // 50 km
  maxPerKmCentavos: 10_000, // ₱100/km
} as const;

export function validateFareRates(rates: FareRates): FareRatesInputError | null {
  const isInt = Number.isInteger;
  if (!isInt(rates.baseFeeCentavos) || rates.baseFeeCentavos < 0 || rates.baseFeeCentavos > FARE_LIMITS.maxBaseFeeCentavos)
    return "base_fee_invalid";
  if (!isInt(rates.includedMeters) || rates.includedMeters < 0 || rates.includedMeters > FARE_LIMITS.maxIncludedMeters)
    return "included_km_invalid";
  if (!isInt(rates.perKmCentavos) || rates.perKmCentavos < 0 || rates.perKmCentavos > FARE_LIMITS.maxPerKmCentavos)
    return "per_km_invalid";
  return null;
}
