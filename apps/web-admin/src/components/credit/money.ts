import { centavosToPhp } from "@norte/shared";

/** ₱1,234.50 */
export function peso(centavos: number): string {
  return `₱${centavosToPhp(centavos).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/** Whole or decimal pesos typed by ops → centavos; NaN when it isn't a number. */
export function pesoInputToCentavos(input: string): number {
  const cleaned = input.replace(/[₱,\s]/g, "");
  if (!/^[+-]?\d+(\.\d{1,2})?$/.test(cleaned)) return Number.NaN;
  return Math.round(Number.parseFloat(cleaned) * 100);
}

export function when(iso: string): string {
  return new Date(iso).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });
}
