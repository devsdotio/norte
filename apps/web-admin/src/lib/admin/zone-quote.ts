import {
  commissionOnDeliveryCentavos,
  computeDeliveryFeeCentavos,
  riderJobPayCentavos,
  serviceFeeCentavos,
  type FareConfig,
} from "@norte/shared";

import { peso } from "../../components/credit/money";

export type QuoteKind = "shop" | "delivery";

export type SimulatedQuote =
  | { served: false; maxDistanceKm: number }
  | {
      served: true;
      deliveryFeeCentavos: number;
      serviceFeeCentavos: number;
      customerTotalFeesCentavos: number;
      commissionCentavos: number;
      riderPayCentavos: number;
    };

/**
 * Simulates a quote using the exact `@norte/shared` pricing, service fee,
 * commission, and rider earnings rules. Returns null for invalid distance.
 */
export function simulateZoneQuote(
  config: FareConfig,
  input: { distanceKm: number; goodsBudgetPhp: number | null; kind: QuoteKind },
): SimulatedQuote | null {
  if (!Number.isFinite(input.distanceKm) || input.distanceKm < 0) return null;

  const deliveryFeeCentavos = computeDeliveryFeeCentavos(config, Math.round(input.distanceKm * 1000));
  if (deliveryFeeCentavos == null) {
    return { served: false, maxDistanceKm: config.maxDistanceMeters / 1000 };
  }

  const goodsCentavos =
    input.kind === "shop" &&
    input.goodsBudgetPhp != null &&
    Number.isFinite(input.goodsBudgetPhp) &&
    input.goodsBudgetPhp > 0
      ? Math.round(input.goodsBudgetPhp * 100)
      : 0;

  const feeService = input.kind === "shop" ? serviceFeeCentavos(config.serviceFeeBands, goodsCentavos) : 0;
  const commissionCentavos = commissionOnDeliveryCentavos(deliveryFeeCentavos);
  const riderPayCentavos = riderJobPayCentavos({
    deliveryFeeCentavos,
    serviceFeeCentavos: feeService,
  });

  return {
    served: true,
    deliveryFeeCentavos,
    serviceFeeCentavos: feeService,
    customerTotalFeesCentavos: deliveryFeeCentavos + feeService,
    commissionCentavos,
    riderPayCentavos,
  };
}

/** Sensible, strictly ascending default when adding a new distance band row. */
export function nextDistanceBandDefault(
  bands: readonly { upToKm: string; fee: string }[],
  maxKmText: string,
  fallbackFeeText: string,
): { upToKm: string; fee: string } {
  const last = bands.at(-1);
  if (!last) {
    const fallbackKm = Number(maxKmText);
    const upToKm = Number.isFinite(fallbackKm) && fallbackKm > 0 ? String(Math.min(3, fallbackKm)) : "3";
    return { upToKm, fee: fallbackFeeText.trim() || "40" };
  }

  const lastKm = Number(last.upToKm);
  const lastFee = Number(last.fee);
  if (Number.isFinite(lastKm) && lastKm > 0 && Number.isFinite(lastFee) && lastFee >= 0) {
    return { upToKm: String(lastKm + 2), fee: String(lastFee + 10) };
  }

  const fallbackKm = Number(maxKmText);
  return {
    upToKm: Number.isFinite(fallbackKm) && fallbackKm > 0 ? String(fallbackKm) : "",
    fee: fallbackFeeText.trim() || "",
  };
}

/** Sensible, strictly ascending default when adding a new service fee band row. */
export function nextServiceFeeBandDefault(
  bands: readonly { over: string; fee: string }[],
): { over: string; fee: string } {
  const last = bands.at(-1);
  if (!last) return { over: "500", fee: "10" };

  const lastOver = Number(last.over);
  const lastFee = Number(last.fee);
  if (Number.isFinite(lastOver) && lastOver >= 0 && Number.isFinite(lastFee) && lastFee >= 0) {
    return { over: String(lastOver + 500), fee: String(lastFee + 10) };
  }

  return { over: "500", fee: "10" };
}

/** Compact one-line summary of fare limits for collapsed accordion headers. */
export function summarizeFareLimits(config: FareConfig): string {
  const maxKm = (config.maxDistanceMeters / 1000).toLocaleString("en-PH", { maximumFractionDigits: 2 });
  const cap = config.maxFeeCentavos == null ? "No cap" : `Max ${peso(config.maxFeeCentavos)}`;
  return `Max ${maxKm} km · Round ${peso(config.roundingStepCentavos)} · Min ${peso(config.minFeeCentavos)} · ${cap}`;
}
