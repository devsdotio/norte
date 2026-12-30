import { DistanceBasis, FARE_LIMITS, distanceFareCentavos, validateFareConfig, type DistanceFareShape } from "./fares";
import { RideType } from "./rides";

/**
 * F4.5 Pasakay: the official fare, entered by ops per zone and ride type from the
 * ordinance (tricycle) or LTFRB circular (motorcycle). The database mirrors this
 * math; both are tested against `ride-fare-cases.json`.
 */
export type RideFareConfig = DistanceFareShape & {
  /** Tricycle fares are per passenger; a motorcycle fare is for the ride. */
  perPassenger: boolean;
  /** Tricycle special trip: added once to the distance price. null = not offered. */
  specialTripFeeCentavos: number | null;
  /** The ordinance or circular the fare comes from, with its date. */
  sourceReference: string;
};

export type RideFareInput = {
  type: RideType;
  meters: number;
  passengers: number;
  /** From the tricycle ride profile. */
  passengerLimit: number;
  trip: "regular" | "special";
  /** Seniors, PWDs and students among the passengers. */
  discountedPassengers: number;
  discountPermille: number;
};

export type RideFare = { grossCentavos: number; discountCentavos: number; fareCentavos: number };

const SOURCE_REFERENCE_MAX_CHARS = 200;

/** An empty list means the config is valid. */
export function validateRideFareConfig(type: RideType, c: RideFareConfig): string[] {
  // The distance price follows the delivery fare rules; the other delivery-only fields are filled with valid blanks.
  const errors: string[] = Object.values(
    validateFareConfig({
      ...c,
      minFeeCentavos: 0,
      maxFeeCentavos: null,
      distanceBasis: DistanceBasis.StoreToDropoff,
      noStoreFeeCentavos: 0,
      roadFactorPermille: 1_000,
      serviceFeeBands: [],
    }),
  );

  if (type === RideType.Motorcycle) {
    if (c.perPassenger) errors.push("A motorcycle fare is per ride, not per passenger.");
    if (c.specialTripFeeCentavos !== null) errors.push("A motorcycle has no special trip.");
  } else {
    if (!c.perPassenger) errors.push("A tricycle fare is per passenger.");
    const special = c.specialTripFeeCentavos;
    if (special !== null && (!Number.isInteger(special) || special < 0 || special > FARE_LIMITS.maxFeeCentavos)) {
      errors.push("Enter a special-trip fee from ₱0 to ₱10,000, or leave it empty.");
    }
  }

  const source = c.sourceReference.trim();
  if (source.length === 0 || source.length > SOURCE_REFERENCE_MAX_CHARS) {
    errors.push(`Name the ordinance or circular, in ${SOURCE_REFERENCE_MAX_CHARS} characters or fewer.`);
  }

  return errors;
}

/**
 * The fare for one booking, or null when it can't be priced: too far, the wrong
 * number of passengers, or a special trip that isn't offered.
 */
export function computeRideFare(c: RideFareConfig, input: RideFareInput): RideFare | null {
  const { type, passengers, discountedPassengers, discountPermille } = input;
  // ride_fare_for raises on a discount outside 0–1000 permille; here it is no fare.
  if (!Number.isInteger(discountPermille) || discountPermille < 0 || discountPermille > 1000) return null;
  const unit = distanceFareCentavos(c, input.meters);
  if (unit === null) return null;

  const limit = type === RideType.Motorcycle ? 1 : input.passengerLimit;
  if (!Number.isInteger(passengers) || passengers < 1 || passengers > limit) return null;
  if (!Number.isInteger(discountedPassengers) || discountedPassengers < 0 || discountedPassengers > passengers) return null;

  let grossCentavos: number;
  /** One passenger's share of the gross, which the discount applies to. */
  let share: number;
  if (input.trip === "special") {
    if (type === RideType.Motorcycle || c.specialTripFeeCentavos === null) return null;
    grossCentavos = c.specialTripFeeCentavos + unit;
    share = Math.floor(grossCentavos / passengers);
  } else {
    grossCentavos = type === RideType.Tricycle ? unit * passengers : unit;
    share = unit;
  }

  const discountCentavos = Math.floor((share * discountPermille) / 1000) * discountedPassengers;
  return { grossCentavos, discountCentavos, fareCentavos: grossCentavos - discountCentavos };
}

/** Norte's cut of the discounted fare, rounded half away from zero like SQL `round()`. */
export function rideCommissionCentavos(fareCentavos: number, commissionPermille: number): number {
  return Math.round((fareCentavos * commissionPermille) / 1000);
}
