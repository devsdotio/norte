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
export function availableFloatCentavos(
  declaredCentavos: number,
  reservedCentavos: number,
  tier: VehicleTier,
): number {
  const effective = Math.min(declaredCentavos, tierCapCentavos(tier));
  return Math.max(0, effective - reservedCentavos);
}