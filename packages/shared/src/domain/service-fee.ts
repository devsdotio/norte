/**
 * F2.9 / ADR-029 — Pabili service fee by item budget, set per zone by ops.
 *
 * Bands live on the zone's fare version (`zone_fare_config.service_fee_bands`),
 * so an errand keeps the fee of the version it was quoted on. The server
 * prices it with `public.service_fee_for_goods()`; this mirrors it for the
 * admin editor and the apps. 100% goes to the rider; commission is on the
 * delivery fee only.
 */

export type ServiceFeeBand = {
  /** The fee applies when the item budget is MORE than this. */
  overCentavos: number;
  feeCentavos: number;
};

export const SERVICE_FEE_LIMITS = {
  maxBands: 10,
  maxFeeCentavos: 100_000, // ₱1,000
  maxOverCentavos: 10_000_000, // ₱100,000
} as const;

/**
 * The service fee for an item budget: the fee of the highest band the budget
 * is over, or 0 (no bands, or under the first). Padeliver has none.
 */
export function serviceFeeCentavos(bands: readonly ServiceFeeBand[], goodsCentavos: number): number {
  let fee = 0;
  for (const band of bands) {
    if (goodsCentavos > band.overCentavos) fee = band.feeCentavos;
  }
  return fee;
}

/** Same rules as `admin_set_zone_fare`; null when the bands are fine. */
export function serviceFeeBandsProblem(bands: readonly ServiceFeeBand[]): string | null {
  if (bands.length > SERVICE_FEE_LIMITS.maxBands) return `Use at most ${SERVICE_FEE_LIMITS.maxBands} service fee bands.`;
  for (let i = 0; i < bands.length; i += 1) {
    const b = bands[i]!;
    if (!Number.isInteger(b.overCentavos) || b.overCentavos < 0 || b.overCentavos > SERVICE_FEE_LIMITS.maxOverCentavos) {
      return "Each band starts at a budget from ₱0 to ₱100,000.";
    }
    if (!Number.isInteger(b.feeCentavos) || b.feeCentavos < 0 || b.feeCentavos > SERVICE_FEE_LIMITS.maxFeeCentavos) {
      return "Each service fee is from ₱0 to ₱1,000.";
    }
    if (i > 0 && b.overCentavos <= bands[i - 1]!.overCentavos) {
      return "Each band must start at a larger budget than the one before.";
    }
  }
  return null;
}

function peso(centavos: number): string {
  const php = centavos / 100;
  return `₱${php.toLocaleString("en-PH", { minimumFractionDigits: Number.isInteger(php) ? 0 : 2, maximumFractionDigits: 2 })}`;
}

/** "No service fee", or "₱10 over ₱500, ₱20 over ₱1,500". */
export function describeServiceFee(bands: readonly ServiceFeeBand[]): string {
  const charged = bands.filter((b) => b.feeCentavos > 0);
  if (charged.length === 0) return "No service fee";
  return bands.map((b) => `${peso(b.feeCentavos)} over ${peso(b.overCentavos)}`).join(", ");
}
