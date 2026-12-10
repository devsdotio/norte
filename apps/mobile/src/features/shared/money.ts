import { centavosToPhp } from "@norte/shared";

/** ₱1,250 for whole pesos, ₱812.50 when there are centavos. */
export function peso(php: number): string {
  const hasCents = Math.round(php * 100) % 100 !== 0;
  return `₱${php.toLocaleString("en-PH", {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

/** Same as `peso`, from integer centavos. */
export function pesoFromCentavos(centavos: number): string {
  return peso(centavosToPhp(centavos));
}
