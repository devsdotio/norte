import { SettlementMode, RequestKind, VehicleTier } from "./enums";

/** Admin-configurable; defaults for Bogo pilot — docs/PAYMENTS.md */
export const DEFAULT_TIER_CASH_CAP_PHP: Record<VehicleTier, number> = {
  [VehicleTier.MicroMobility]: 500,
  [VehicleTier.MotoFleet]: 1_500,
  [VehicleTier.LocalUtility]: 2_500,
  [VehicleTier.FourWheel]: 5_000,
};

/** Reserve extra headroom when locking rider float on accept */
export const DEFAULT_FLOAT_RESERVE_MULTIPLIER = 1.1;

/** @deprecated Use PHASE1_BOGO.deliveryFeeBasePhp from config/pilot-bogo.ts */
export const DEFAULT_BOGO_DELIVERY_FEE_MIN_PHP = 50;
/** @deprecated Use PHASE1_BOGO.deliveryFeeBasePhp */
export const DEFAULT_BOGO_DELIVERY_FEE_MAX_PHP = 60;

/** Pilot default — locked in PHASE1_BOGO */
export const PILOT_PLATFORM_COMMISSION_RATE = 0.12;

export function computePlatformCommissionOnDeliveryPhp(
  deliveryFeePhp: number,
  rate = PILOT_PLATFORM_COMMISSION_RATE,
): number {
  return Math.round(deliveryFeePhp * rate);
}

export type SettlementInput = {
  requestKind: RequestKind;
  estimatedGoodsPhp: number;
  riderAvailableFloatPhp: number;
  requiresAdvancePayment: boolean;
  customerPrefersPrefund: boolean;
};

/**
 * Chooses settlement mode before rider confirm. Server must re-validate.
 */
export function resolveSettlementMode(input: SettlementInput): SettlementMode {
  if (input.requestKind === RequestKind.Padeliver) {
    return SettlementMode.CustomerPaidSeller;
  }

  const needsPrefund =
    input.requiresAdvancePayment ||
    input.customerPrefersPrefund ||
    !riderMeetsFloatForPabili(
      input.riderAvailableFloatPhp,
      input.estimatedGoodsPhp,
    );

  if (needsPrefund) {
    return SettlementMode.CustomerPrefundRider;
  }

  return SettlementMode.RiderFrontsCod;
}

export function computeFloatReservePhp(
  estimatedGoodsPhp: number,
  multiplier = DEFAULT_FLOAT_RESERVE_MULTIPLIER,
): number {
  return Math.ceil(estimatedGoodsPhp * multiplier);
}

export function riderMeetsFloatForPabili(
  availableFloatPhp: number,
  estimatedGoodsPhp: number,
  multiplier = DEFAULT_FLOAT_RESERVE_MULTIPLIER,
): boolean {
  return availableFloatPhp >= computeFloatReservePhp(estimatedGoodsPhp, multiplier);
}

export function effectiveCashLimitPhp(
  declaredCashOnHandPhp: number,
  tierCapPhp: number,
  verificationBoostPhp = 0,
): number {
  return Math.min(declaredCashOnHandPhp, tierCapPhp + verificationBoostPhp);
}