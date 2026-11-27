import { VehicleTier } from "./enums";
import { DEFAULT_TIER_CASH_CAP_PHP } from "./payments";

export const CENTAVOS_PER_PESO = 100;

export function phpToCentavos(php: number): number {
  return Math.round(php * CENTAVOS_PER_PESO);
}

export function centavosToPhp(centavos: number): number {
  return centavos / CENTAVOS_PER_PESO;
}

export function tierCapCentavos(tier: VehicleTier): number {
  return phpToCentavos(DEFAULT_TIER_CASH_CAP_PHP[tier]);
}

/** Mirrors `public.rider_available_float_centavos` in Postgres. */
/** 110% goods reserve — matches `public.float_reserve_centavos`. */
export function floatReserveCentavos(estimatedGoodsCentavos: number): number {
  return Math.ceil((estimatedGoodsCentavos * 11) / 10);
}

export function availableFloatCentavos(
  declaredCentavos: number,
  reservedCentavos: number,
  tier: VehicleTier,
): number {
  const effective = Math.min(declaredCentavos, tierCapCentavos(tier));
  return Math.max(0, effective - reservedCentavos);
}