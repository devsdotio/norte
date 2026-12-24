import { computeDeliveryFeeCentavos, distanceBasisLabels, pricingModelLabels, type FareConfig } from "@norte/shared";

import { peso } from "../../components/credit/money";

/** Distances the review and the editor's preview price, in km. */
export const FARE_REVIEW_KM: readonly number[] = [1, 2, 3, 5, 8, 10, 15, 20];

/** A fare change's reason, trimmed: 10–500 characters (`admin_set_zone_fare` checks the same). */
export const FARE_REASON_MIN = 10;
export const FARE_REASON_MAX = 500;

/** Reason length as Postgres `char_length` counts it (code points, after trimming), so the counter and the database agree. */
export function fareReasonLength(note: string): number {
  return [...note.trim()].length;
}

/** null = not served at that distance. */
/**
 * Who a fare version is credited to in the history: the admin's display name, "An admin" when the
 * saving admin has no name set, and "Set by migration" only when no one is recorded (`created_by` null).
 */
export function fareVersionAuthor(createdById: string | null, displayName: string | null | undefined): string {
  const name = displayName?.trim();
  if (name) return name;
  return createdById ? "An admin" : "Set by migration";
}

export type FareReviewRow = { km: number; oldCentavos: number | null; newCentavos: number | null; diffCentavos: number | null };
export type FareRuleChange = { label: string; oldText: string; newText: string; changed: boolean };
export type FareReviewWarning = "big_change" | "zero_fee" | "shorter_max_distance";

const km = (meters: number) => `${(meters / 1000).toLocaleString("en-PH", { maximumFractionDigits: 3 })} km`;
const list = (items: string[]) => items.join(" · ") || "none";

/** Every `FareConfig` field as ops reads it. Each text is exact, so different text means a different value. */
const RULES: Record<keyof FareConfig, [label: string, text: (c: FareConfig) => string]> = {
  pricingModel: ["Pricing model", (c) => pricingModelLabels[c.pricingModel]],
  baseFeeCentavos: ["Base fee", (c) => peso(c.baseFeeCentavos)],
  perKmCentavos: ["Per km", (c) => peso(c.perKmCentavos)],
  includedMeters: ["Included distance", (c) => km(c.includedMeters)],
  bands: ["Distance bands", (c) => list(c.bands.map((b) => `up to ${km(b.upToMeters)} ${peso(b.feeCentavos)}`))],
  minFeeCentavos: ["Minimum fee", (c) => peso(c.minFeeCentavos)],
  maxFeeCentavos: ["Maximum fee", (c) => (c.maxFeeCentavos == null ? "no cap" : peso(c.maxFeeCentavos))],
  roundingStepCentavos: ["Round up to", (c) => peso(c.roundingStepCentavos)],
  maxDistanceMeters: ["Longest delivery", (c) => km(c.maxDistanceMeters)],
  distanceBasis: ["Distance measured from", (c) => distanceBasisLabels[c.distanceBasis]],
  roadFactorPermille: ["Road factor", (c) => String(c.roadFactorPermille / 1000)],
  noStoreFeeCentavos: ["Pabili, any nearby store", (c) => peso(c.noStoreFeeCentavos)],
  serviceFeeBands: [
    "Service fee bands",
    (c) => list(c.serviceFeeBands.map((b) => `over ${peso(b.overCentavos)}: ${peso(b.feeCentavos)}`)),
  ],
};

/** What a fare change does, for the review step before it is saved (F7.5). */
export function fareChangeReview(
  oldConfig: FareConfig,
  newConfig: FareConfig,
): { rows: FareReviewRow[]; rules: FareRuleChange[]; warnings: FareReviewWarning[]; changed: boolean } {
  const rows = FARE_REVIEW_KM.map((k): FareReviewRow => {
    const oldCentavos = computeDeliveryFeeCentavos(oldConfig, k * 1000);
    const newCentavos = computeDeliveryFeeCentavos(newConfig, k * 1000);
    const diffCentavos = oldCentavos == null || newCentavos == null ? null : newCentavos - oldCentavos;
    return { km: k, oldCentavos, newCentavos, diffCentavos };
  });

  const rules = Object.values(RULES).map(([label, text]): FareRuleChange => {
    const oldText = text(oldConfig);
    const newText = text(newConfig);
    return { label, oldText, newText, changed: oldText !== newText };
  });

  const warnings: FareReviewWarning[] = [];
  // 50% or more of the old fee, either way.
  if (rows.some((r) => r.oldCentavos != null && r.oldCentavos > 0 && r.diffCentavos != null && Math.abs(r.diffCentavos) * 2 >= r.oldCentavos)) {
    warnings.push("big_change");
  }
  // At a review distance, or on the shortest trip (0 m), which the review distances can miss.
  if (rows.some((r) => r.newCentavos === 0) || computeDeliveryFeeCentavos(newConfig, 0) === 0) {
    warnings.push("zero_fee");
  }
  if (newConfig.maxDistanceMeters < oldConfig.maxDistanceMeters) warnings.push("shorter_max_distance");

  return { rows, rules, warnings, changed: rules.some((r) => r.changed) };
}
