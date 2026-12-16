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

/**
 * Norte's commission on the delivery fee (ADR-010, locked in PHASE1_LOCKED.md). The one app-side copy of the rate:
 * `PHASE1_BOGO.commissionRateOnDelivery` reads it, and commission-rate.test.ts fails if the database
 * (`commission_for_delivery_fee`) or the e2e scripts ever use another one.
 */
export const PILOT_PLATFORM_COMMISSION_RATE = 0.12;

export function computePlatformCommissionOnDeliveryPhp(
  deliveryFeePhp: number,
  rate = PILOT_PLATFORM_COMMISSION_RATE,
): number {
  return Math.round(deliveryFeePhp * rate);
}

/** F2.6 — platform commission on the delivery fee, in centavos. Mirrors `rider_settle_errand`. */
export function commissionOnDeliveryCentavos(
  deliveryFeeCentavos: number,
  rate = PILOT_PLATFORM_COMMISSION_RATE,
): number {
  return Math.round(deliveryFeeCentavos * rate);
}

/**
 * Goods the customer pays the rider for at the door: only on a `rider_fronts_cod`
 * Pabili (the rider bought them). Pay-the-store, prefunded and Padeliver errands: 0.
 * Mirrors `rider_settle_errand`. Feed the result to `doorSettlementDueCentavos`.
 */
export function doorGoodsCentavos(input: {
  kind: RequestKind;
  settlementMode: SettlementMode;
  goodsCentavos: number;
}): number {
  return input.kind === RequestKind.Pabili && input.settlementMode === SettlementMode.RiderFrontsCod
    ? input.goodsCentavos
    : 0;
}

/**
 * F2.6 — cash the customer owes at the door, in centavos.
 * Goods are only collected for `rider_fronts_cod` Pabili (prefunded goods are already paid).
 */
export function doorSettlementDueCentavos(input: {
  goodsCentavos: number;
  deliveryFeeCentavos: number;
  /** Pabili service fee (ADR-029), 100% to the rider. */
  serviceFeeCentavos?: number;
  tipCentavos?: number;
}): number {
  return (
    input.goodsCentavos + input.deliveryFeeCentavos + (input.serviceFeeCentavos ?? 0) + (input.tipCentavos ?? 0)
  );
}

/** F2.6 — change handed back to the customer; never negative. */
export function doorChangeCentavos(
  cashCollectedCentavos: number,
  dueCentavos: number,
): number {
  return Math.max(0, cashCollectedCentavos - dueCentavos);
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