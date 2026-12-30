/**
 * F4.1 / F4.5 Pasakay: ride types, the permits a driver needs for each, and who
 * may take a ride. The database mirrors the eligibility rule
 * (`rider_ride_eligible`).
 */
export const RideType = {
  Tricycle: "tricycle",
  Motorcycle: "motorcycle",
} as const;
export type RideType = (typeof RideType)[keyof typeof RideType];

export const RidePermitKind = {
  Mtop: "mtop",
  TodaMembership: "toda_membership",
  OperatorAuthorization: "operator_authorization",
  LtfrbRegistration: "ltfrb_registration",
  ProfessionalLicense: "professional_license",
  VehicleOr: "vehicle_or",
  VehicleCr: "vehicle_cr",
  PassengerHelmet: "passenger_helmet",
  PpaiInsurance: "ppai_insurance",
} as const;
export type RidePermitKind = (typeof RidePermitKind)[keyof typeof RidePermitKind];

export const ridePermitKindLabels: Record<RidePermitKind, string> = {
  mtop: "MTOP (operator's permit)",
  toda_membership: "TODA membership certificate",
  operator_authorization: "Operator authorisation",
  ltfrb_registration: "LTFRB rider registration",
  professional_license: "Professional driver's licence",
  vehicle_or: "Official receipt (OR)",
  vehicle_cr: "Certificate of registration (CR)",
  passenger_helmet: "Passenger helmet",
  ppai_insurance: "Passenger insurance (PPAI)",
};

export const ridePermitKindHints: Record<RidePermitKind, string> = {
  mtop: "The tricycle franchise from your city or town.",
  toda_membership: "The certificate from your TODA.",
  operator_authorization: "Signed by the operator, if you don't own the tricycle.",
  ltfrb_registration: "Proof that you're a registered rider under Norte's LTFRB authorisation.",
  professional_license: "Your LTO professional licence.",
  vehicle_or: "The latest LTO official receipt of the vehicle.",
  vehicle_cr: "The LTO certificate of registration of the vehicle.",
  passenger_helmet: "A photo of the spare helmet for your passenger.",
  ppai_insurance: "The certificate of your passenger insurance.",
};

/** A tricycle carries 1 to this many passengers; mirrored in `rider_apply_ride_type`. A motorcycle carries 1. */
export const TRICYCLE_MAX_PASSENGERS = 6;

export function requiredRidePermitKinds(type: RideType, isUnitOwner: boolean): RidePermitKind[] {
  if (type === RideType.Tricycle) {
    const kinds: RidePermitKind[] = ["mtop", "toda_membership", "vehicle_or", "vehicle_cr", "professional_license", "ppai_insurance"];
    return isUnitOwner ? kinds : [...kinds, "operator_authorization"];
  }
  return ["ltfrb_registration", "professional_license", "vehicle_or", "vehicle_cr", "passenger_helmet", "ppai_insurance"];
}

/** The application facts a ride type's permits were reviewed against (rider_ride_profiles). */
export type RideApplicationFacts = {
  isUnitOwner: boolean;
  franchiseZoneId: string | null;
  passengerLimit: number;
};

/**
 * Whether a changed application sends this ride type's permits back to review; mirrors `rider_apply_ride_type`.
 * Another franchise town or passenger limit always does; ownership only for a tricycle, because it changes no
 * motorcycle requirement (`requiredRidePermitKinds`).
 */
export function rideApplicationNeedsReview(type: RideType, current: RideApplicationFacts, next: RideApplicationFacts): boolean {
  return (
    current.franchiseZoneId !== next.franchiseZoneId ||
    current.passengerLimit !== next.passengerLimit ||
    (type === RideType.Tricycle && current.isUnitOwner !== next.isUnitOwner)
  );
}

export function ridePermitNeedsExpiry(kind: RidePermitKind): boolean {
  return kind !== RidePermitKind.PassengerHelmet && kind !== RidePermitKind.OperatorAuthorization;
}

export type RidePermit = {
  kind: RidePermitKind;
  status: "pending" | "approved" | "rejected";
  /** YYYY-MM-DD; valid through that day in Asia/Manila. */
  expiresOn: string | null;
};

export type RideEligibilityInput = {
  type: RideType;
  kycApproved: boolean;
  riderActive: boolean;
  isUnitOwner: boolean;
  /** The town that franchised the tricycle; motorcycles ignore it. */
  franchiseZoneId: string | null;
  zoneId: string;
  /** The driver's permits for `type` only: both types have a vehicle OR/CR, for different vehicles. */
  permits: RidePermit[];
  /** `manilaToday(new Date())`. */
  todayManila: string;
};

export type RideEligibility = {
  eligible: boolean;
  /** Required kinds with no upload, or a rejected one. */
  missing: RidePermitKind[];
  /** Approved, but past the expiry date or lacking one it needs. */
  expired: RidePermitKind[];
  /** Waiting for review. */
  pending: RidePermitKind[];
  /** The first thing that stops the driver. */
  reason: "ok" | "kyc" | "inactive" | "zone" | "permits";
};

export function rideEligibility(input: RideEligibilityInput): RideEligibility {
  const missing: RidePermitKind[] = [];
  const expired: RidePermitKind[] = [];
  const pending: RidePermitKind[] = [];

  for (const kind of requiredRidePermitKinds(input.type, input.isUnitOwner)) {
    const permit = input.permits.find((p) => p.kind === kind);
    if (!permit || permit.status === "rejected") missing.push(kind);
    else if (permit.status === "pending") pending.push(kind);
    else if (permit.expiresOn === null ? ridePermitNeedsExpiry(kind) : permit.expiresOn < input.todayManila) expired.push(kind);
  }

  let reason: RideEligibility["reason"] = "ok";
  if (!input.kycApproved) reason = "kyc";
  else if (!input.riderActive) reason = "inactive";
  else if (input.type === RideType.Tricycle && input.franchiseZoneId !== input.zoneId) reason = "zone";
  else if (missing.length + expired.length + pending.length > 0) reason = "permits";

  return { eligible: reason === "ok", missing, expired, pending, reason };
}

/** The date in the Philippines (UTC+8, no daylight saving), as YYYY-MM-DD. */
export function manilaToday(now: Date): string {
  return new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
