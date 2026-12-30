import { PHASE1_BOGO } from "../config/pilot-bogo";
import { serviceFeeBandsProblem, type ServiceFeeBand } from "./service-fee";

/**
 * F7.5 / ADR-026 — distance-based delivery fees, configured per zone by ops.
 *
 * Postgres prices every real quote with `public.fare_for_distance()`; this file
 * mirrors it so web-admin can preview a config and the apps can explain a fee.
 * Both are tested against the same cases in `fare-cases.json`.
 */
export const PricingModel = {
  Flat: "flat",
  PerKm: "per_km",
  Bands: "bands",
} as const;
export type PricingModel = (typeof PricingModel)[keyof typeof PricingModel];

export const DistanceBasis = {
  /** Pabili: store pin → drop-off. Padeliver: pickup → drop-off. */
  StoreToDropoff: "store_to_dropoff",
  /** Adds the picked rider's road distance to the store / pickup. */
  RiderStoreDropoff: "rider_store_dropoff",
} as const;
export type DistanceBasis = (typeof DistanceBasis)[keyof typeof DistanceBasis];

/** Where a quote's distance came from (`delivery_quotes.distance_source`). */
export const DistanceSource = {
  /** Straight line × road factor, in PostGIS (ADR-025). */
  Estimate: "estimate",
  Osrm: "osrm",
  Google: "google",
  /** Pabili with "any nearby store": nothing to measure. */
  None: "none",
} as const;
export type DistanceSource = (typeof DistanceSource)[keyof typeof DistanceSource];

export const pricingModelLabels: Record<PricingModel, string> = {
  flat: "Flat fee",
  per_km: "Base + per km",
  bands: "Distance bands",
};

export const distanceBasisLabels: Record<DistanceBasis, string> = {
  store_to_dropoff: "Store (or pickup) → drop-off",
  rider_store_dropoff: "Rider → store (or pickup) → drop-off",
};

export type FareBand = {
  /** Inclusive upper bound of the band. */
  upToMeters: number;
  feeCentavos: number;
};

export type FareConfig = {
  pricingModel: PricingModel;
  /** Flat fee, or the fee that covers `includedMeters` on per-km. */
  baseFeeCentavos: number;
  includedMeters: number;
  /** Per extra kilometre, charged pro rata per metre. */
  perKmCentavos: number;
  /** Ascending `upToMeters`; the last band reaches `maxDistanceMeters`. */
  bands: FareBand[];
  minFeeCentavos: number;
  /** null = no cap. */
  maxFeeCentavos: number | null;
  /** Fees round UP to a multiple of this (100 = to the peso, 500 = to ₱5). */
  roundingStepCentavos: number;
  /** Beyond this, no quote is given. */
  maxDistanceMeters: number;
  distanceBasis: DistanceBasis;
  /** Pabili with "any nearby store" (no store pin). */
  noStoreFeeCentavos: number;
  /** Straight-line × this / 1000 when road distance is unavailable. */
  roadFactorPermille: number;
  /** Pabili service fee by item budget (ADR-029); [] = no service fee. */
  serviceFeeBands: ServiceFeeBand[];
};

export const FARE_LIMITS = {
  maxFeeCentavos: 1_000_000, // ₱10,000
  maxRoundingStepCentavos: 10_000, // ₱100
  minMaxDistanceMeters: 1_000,
  maxMaxDistanceMeters: 100_000,
  maxBands: 10,
  minRoadFactorPermille: 1_000,
  maxRoadFactorPermille: 2_000,
} as const;

/** What every zone starts with: today's flat fee, so nothing changes until ops edits it. */
export function defaultFareConfig(baseFeePhp: number = PHASE1_BOGO.deliveryFeeBasePhp): FareConfig {
  const base = Math.round(baseFeePhp * 100);
  return {
    pricingModel: PricingModel.Flat,
    baseFeeCentavos: base,
    includedMeters: 0,
    perKmCentavos: 0,
    bands: [],
    minFeeCentavos: 0,
    maxFeeCentavos: null,
    roundingStepCentavos: 100,
    maxDistanceMeters: 20_000,
    distanceBasis: DistanceBasis.StoreToDropoff,
    noStoreFeeCentavos: base,
    roadFactorPermille: 1_300,
    serviceFeeBands: [],
  };
}

/** The parts of a fare config that price a distance. Ride fares use the same shapes (`ride-fares.ts`). */
export type DistanceFareShape = Pick<
  FareConfig,
  "pricingModel" | "baseFeeCentavos" | "includedMeters" | "perKmCentavos" | "bands" | "roundingStepCentavos" | "maxDistanceMeters"
>;

/**
 * Price by model, rounded up to the step, before any minimum or maximum; null
 * beyond the max distance or past the last band.
 */
export function distanceFareCentavos(config: DistanceFareShape, meters: number): number | null {
  if (!Number.isInteger(meters) || meters < 0) {
    throw new Error("distance must be a whole number of metres, 0 or more");
  }
  if (meters > config.maxDistanceMeters) return null;

  let fee: number;
  switch (config.pricingModel) {
    case PricingModel.Flat:
      fee = config.baseFeeCentavos;
      break;
    case PricingModel.PerKm: {
      const extra = Math.max(0, meters - config.includedMeters);
      fee = config.baseFeeCentavos + Math.ceil((extra * config.perKmCentavos) / 1000);
      break;
    }
    case PricingModel.Bands: {
      const band = config.bands.find((b) => meters <= b.upToMeters);
      if (!band) return null;
      fee = band.feeCentavos;
      break;
    }
  }

  const step = config.roundingStepCentavos;
  return Math.ceil(fee / step) * step;
}

/**
 * The fee for a road distance, in centavos, or null when the distance is
 * beyond what this zone serves. Mirrors `public.fare_for_distance()`:
 * price by model → round up to the step → apply minimum → apply maximum.
 */
export function computeDeliveryFeeCentavos(config: FareConfig, meters: number): number | null {
  let fee = distanceFareCentavos(config, meters);
  if (fee === null) return null;
  fee = Math.max(fee, config.minFeeCentavos);
  if (config.maxFeeCentavos != null) fee = Math.min(fee, config.maxFeeCentavos);
  return fee;
}

export type FareConfigErrors = Partial<Record<keyof FareConfig | "form", string>>;

function isCount(value: number, max: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= max;
}

/** Same rules as `admin_set_zone_fare`; the server refuses anything this refuses. */
export function validateFareConfig(c: FareConfig): FareConfigErrors {
  const e: FareConfigErrors = {};
  const money = FARE_LIMITS.maxFeeCentavos;

  if (!Object.values(PricingModel).includes(c.pricingModel)) e.pricingModel = "Choose a pricing model.";
  if (!Object.values(DistanceBasis).includes(c.distanceBasis)) e.distanceBasis = "Choose how distance is measured.";
  if (!isCount(c.baseFeeCentavos, money)) e.baseFeeCentavos = "Enter a fee from ₱0 to ₱10,000.";
  if (!isCount(c.includedMeters, FARE_LIMITS.maxMaxDistanceMeters)) {
    e.includedMeters = "Enter the distance the base fee covers, up to 100 km.";
  }
  if (!isCount(c.perKmCentavos, money)) e.perKmCentavos = "Enter a per-km rate from ₱0 to ₱10,000.";
  if (!isCount(c.minFeeCentavos, money)) e.minFeeCentavos = "Enter a minimum from ₱0 to ₱10,000.";
  if (c.maxFeeCentavos != null) {
    if (!isCount(c.maxFeeCentavos, money)) e.maxFeeCentavos = "Enter a maximum up to ₱10,000, or leave it empty.";
    else if (c.maxFeeCentavos < c.minFeeCentavos) e.maxFeeCentavos = "The maximum must be at least the minimum.";
  }
  if (!Number.isInteger(c.roundingStepCentavos) || c.roundingStepCentavos < 1 || c.roundingStepCentavos > FARE_LIMITS.maxRoundingStepCentavos) {
    e.roundingStepCentavos = "Round to between ₱0.01 and ₱100.";
  }
  if (
    !Number.isInteger(c.maxDistanceMeters) ||
    c.maxDistanceMeters < FARE_LIMITS.minMaxDistanceMeters ||
    c.maxDistanceMeters > FARE_LIMITS.maxMaxDistanceMeters
  ) {
    e.maxDistanceMeters = "Set a maximum distance from 1 km to 100 km.";
  }
  if (!isCount(c.noStoreFeeCentavos, money)) e.noStoreFeeCentavos = "Enter a fee from ₱0 to ₱10,000.";
  if (
    !Number.isInteger(c.roadFactorPermille) ||
    c.roadFactorPermille < FARE_LIMITS.minRoadFactorPermille ||
    c.roadFactorPermille > FARE_LIMITS.maxRoadFactorPermille
  ) {
    e.roadFactorPermille = "Use a road factor from 1.0 to 2.0.";
  }

  if (c.pricingModel === PricingModel.Bands) {
    if (c.bands.length === 0 || c.bands.length > FARE_LIMITS.maxBands) {
      e.bands = `Add 1 to ${FARE_LIMITS.maxBands} bands.`;
    } else if (
      c.bands.some(
        (b, i) =>
          !isCount(b.upToMeters, FARE_LIMITS.maxMaxDistanceMeters) ||
          b.upToMeters === 0 ||
          !isCount(b.feeCentavos, money) ||
          (i > 0 && b.upToMeters <= c.bands[i - 1]!.upToMeters),
      )
    ) {
      e.bands = "Each band needs a larger distance than the one before, and a fee up to ₱10,000.";
    } else if (c.bands[c.bands.length - 1]!.upToMeters < c.maxDistanceMeters) {
      e.bands = "The last band must reach the maximum distance.";
    }
  } else if (c.bands.length > 0) {
    e.bands = "Bands are only used by the distance-bands model.";
  }

  const serviceProblem = serviceFeeBandsProblem(c.serviceFeeBands ?? []);
  if (serviceProblem) e.serviceFeeBands = serviceProblem;

  return e;
}

function peso(centavos: number): string {
  const php = centavos / 100;
  return `₱${php.toLocaleString("en-PH", { minimumFractionDigits: Number.isInteger(php) ? 0 : 2, maximumFractionDigits: 2 })}`;
}

function km(meters: number): string {
  return `${(meters / 1000).toLocaleString("en-PH", { maximumFractionDigits: 1 })} km`;
}

/**
 * Distance used for pricing while no road router is wired (ADR-025): the
 * straight line between the pins × the zone's road factor, rounded up to the
 * metre. Mirrors `public.estimate_road_meters` (which measures the straight
 * line with PostGIS; the app only uses this for previews).
 */
/**
 * Distance used to price a store → drop-off leg: under `PHASE1_BOGO.shortTripMeters`
 * counts as 0 m, so pins placed on top of each other price as the zone's
 * shortest trip (never below its minimum). Mirrors `public.pricing_meters()`.
 */
export function pricingMeters(meters: number): number {
  return meters < PHASE1_BOGO.shortTripMeters ? 0 : meters;
}

export function estimateRoadMeters(straightLineMeters: number, roadFactorPermille: number): number {
  return Math.ceil((straightLineMeters * roadFactorPermille) / 1000);
}

/** One sentence ops and customers can read, e.g. "₱55 for the first 2 km, then ₱10 per km". */
export function describeFare(c: FareConfig): string {
  let main: string;
  switch (c.pricingModel) {
    case PricingModel.Flat:
      main = `${peso(c.baseFeeCentavos)} per delivery`;
      break;
    case PricingModel.PerKm:
      main =
        c.includedMeters > 0
          ? `${peso(c.baseFeeCentavos)} for the first ${km(c.includedMeters)}, then ${peso(c.perKmCentavos)} per km`
          : `${peso(c.baseFeeCentavos)} plus ${peso(c.perKmCentavos)} per km`;
      break;
    case PricingModel.Bands:
      main = c.bands.map((b) => `up to ${km(b.upToMeters)}: ${peso(b.feeCentavos)}`).join(", ");
      break;
  }
  const limits: string[] = [];
  if (c.minFeeCentavos > 0) limits.push(`minimum ${peso(c.minFeeCentavos)}`);
  if (c.maxFeeCentavos != null) limits.push(`maximum ${peso(c.maxFeeCentavos)}`);
  limits.push(`up to ${km(c.maxDistanceMeters)}`);
  return `${main} (${limits.join(", ")}).`;
}
