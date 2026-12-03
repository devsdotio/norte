import { VehicleTier } from "../domain/enums";
import type { FareRates } from "../domain/fares";
import {
  DEFAULT_FLOAT_RESERVE_MULTIPLIER,
  DEFAULT_TIER_CASH_CAP_PHP,
} from "../domain/payments";

/**
 * Locked Phase 1 (Bogo) parameters — change only via PR + `docs/PHASE1_LOCKED.md`.
 */
export const PHASE1_BOGO = {
  zoneSlug: "bogo-city",
  /**
   * Default fare-zone rates (F3.3): the base fee covers the first
   * `deliveryFeeIncludedKm` road km, then `deliveryFeePerKmPhp` per km,
   * rounded up to ₱5. Each fare zone (`fare_zones`) can override them.
   */
  deliveryFeeBasePhp: 55,
  deliveryFeeIncludedKm: 3,
  deliveryFeePerKmPhp: 7,
  floatReserveMultiplier: DEFAULT_FLOAT_RESERVE_MULTIPLIER,
  tierCashCapPhp: { ...DEFAULT_TIER_CASH_CAP_PHP },
  /** Platform commission on delivery fee only during pilot */
  commissionRateOnDelivery: 0.12,
  commissionWalletMinBalancePhp: 200,
  /** Rider must confirm within this window after customer selects */
  riderConfirmTimeoutSeconds: 300,
  /** Rider decline → customer re-picks (no auto-dispatch) */
  autoReassignOnDecline: false,
  /** Foreground GPS refresh while rider is online (seconds). See docs/SCALABILITY.md */
  riderLocationRefreshSeconds: 60,
  /** KYC images kept after a rider is deactivated (docs/COMPLIANCE.md). */
  kycRetentionMonthsAfterDeactivation: 12,
  /** Riders handle cash and goods on the road. Mirrored in `rider_save_identity`. */
  riderMinAgeYears: 18,
} as const;

export function tierCapForVehicle(tier: VehicleTier): number {
  return PHASE1_BOGO.tierCashCapPhp[tier];
}
/** Pilot default rates as centavos / metres, for `computeDeliveryFare`. */
export function pilotFareRates(): FareRates {
  return {
    baseFeeCentavos: PHASE1_BOGO.deliveryFeeBasePhp * 100,
    includedMeters: PHASE1_BOGO.deliveryFeeIncludedKm * 1000,
    perKmCentavos: PHASE1_BOGO.deliveryFeePerKmPhp * 100,
  };
}
