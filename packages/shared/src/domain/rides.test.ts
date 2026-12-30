import { describe, expect, it } from "vitest";

import {
  RidePermitKind,
  RideType,
  TRICYCLE_MAX_PASSENGERS,
  manilaToday,
  requiredRidePermitKinds,
  rideApplicationNeedsReview,
  ridePermitKindHints,
  ridePermitKindLabels,
  ridePermitNeedsExpiry,
  rideEligibility,
  type RideEligibilityInput,
  type RidePermit,
} from "./rides";

const TODAY = "2026-12-30";

const approved = (type: RideType, isUnitOwner = true): RidePermit[] =>
  requiredRidePermitKinds(type, isUnitOwner).map((kind) => ({
    kind,
    status: "approved",
    expiresOn: ridePermitNeedsExpiry(kind) ? "2027-06-30" : null,
  }));

const driver = (over: Partial<RideEligibilityInput> = {}): RideEligibilityInput => ({
  type: RideType.Tricycle,
  kycApproved: true,
  riderActive: true,
  isUnitOwner: true,
  franchiseZoneId: "bogo",
  zoneId: "bogo",
  permits: approved(RideType.Tricycle),
  todayManila: TODAY,
  ...over,
});

const withPermit = (kind: RidePermitKind, over: Partial<RidePermit>): RidePermit[] =>
  approved(RideType.Tricycle).map((p) => (p.kind === kind ? { ...p, ...over } : p));

describe("requiredRidePermitKinds", () => {
  it("lists the tricycle permits, with operator authorisation only for a rented unit", () => {
    const owner = ["mtop", "toda_membership", "vehicle_or", "vehicle_cr", "professional_license", "ppai_insurance"];
    expect(requiredRidePermitKinds("tricycle", true)).toEqual(owner);
    expect(requiredRidePermitKinds("tricycle", false)).toEqual([...owner, "operator_authorization"]);
  });

  it("lists the motorcycle permits, never MTOP or TODA", () => {
    for (const owner of [true, false]) {
      expect(requiredRidePermitKinds("motorcycle", owner)).toEqual([
        "ltfrb_registration",
        "professional_license",
        "vehicle_or",
        "vehicle_cr",
        "passenger_helmet",
        "ppai_insurance",
      ]);
    }
  });

  it("needs an expiry date on everything but the helmet photo and the operator authorisation", () => {
    const without = Object.values(RidePermitKind).filter((k) => !ridePermitNeedsExpiry(k));
    expect(without.sort()).toEqual(["operator_authorization", "passenger_helmet"]);
  });

  it("has a label and a hint for every kind", () => {
    for (const kind of Object.values(RidePermitKind)) {
      expect(ridePermitKindLabels[kind]).toBeTruthy();
      expect(ridePermitKindHints[kind]).toBeTruthy();
    }
  });
});

describe("rideEligibility", () => {
  const ok = { eligible: true, reason: "ok", missing: [], expired: [], pending: [] };

  it("passes when every required permit is approved and in date", () => {
    expect(rideEligibility(driver())).toEqual(ok);
    expect(rideEligibility(driver({ type: "motorcycle", permits: approved("motorcycle"), franchiseZoneId: null }))).toEqual(ok);
  });

  it("is still valid on the day it expires", () => {
    expect(rideEligibility(driver({ permits: withPermit("ppai_insurance", { expiresOn: TODAY }) }))).toEqual(ok);
  });

  it("is expired from the next day", () => {
    const r = rideEligibility(driver({ permits: withPermit("ppai_insurance", { expiresOn: "2026-12-29" }) }));
    expect(r).toMatchObject({ eligible: false, reason: "permits", expired: ["ppai_insurance"], missing: [], pending: [] });
  });

  it("does not accept an approved permit that has no expiry date but needs one", () => {
    const r = rideEligibility(driver({ permits: withPermit("mtop", { expiresOn: null }) }));
    expect(r).toMatchObject({ eligible: false, expired: ["mtop"] });
  });

  it("refuses a driver whose KYC is not approved", () => {
    expect(rideEligibility(driver({ kycApproved: false }))).toMatchObject({ eligible: false, reason: "kyc" });
  });

  it("refuses an inactive rider", () => {
    expect(rideEligibility(driver({ riderActive: false }))).toMatchObject({ eligible: false, reason: "inactive" });
  });

  it("keeps a tricycle inside its franchise zone", () => {
    for (const franchiseZoneId of ["elsewhere", null]) {
      expect(rideEligibility(driver({ franchiseZoneId }))).toMatchObject({ eligible: false, reason: "zone" });
    }
  });

  it("lists pending permits", () => {
    const r = rideEligibility(driver({ permits: withPermit("mtop", { status: "pending" }) }));
    expect(r).toMatchObject({ eligible: false, reason: "permits", pending: ["mtop"], missing: [], expired: [] });
  });

  it("lists a permit with no upload, or a rejected one, as missing", () => {
    const none = driver({ permits: approved("tricycle").filter((p) => p.kind !== "mtop") });
    expect(rideEligibility(none)).toMatchObject({ eligible: false, reason: "permits", missing: ["mtop"] });
    const rejected = driver({ permits: withPermit("mtop", { status: "rejected" }) });
    expect(rideEligibility(rejected)).toMatchObject({ eligible: false, missing: ["mtop"] });
  });

  it("asks a driver who rents the unit for the operator authorisation", () => {
    expect(rideEligibility(driver({ isUnitOwner: false }))).toMatchObject({ missing: ["operator_authorization"] });
  });
});

describe("manilaToday", () => {
  it("gives the date in Manila, not UTC", () => {
    expect(manilaToday(new Date("2026-12-30T16:30:00Z"))).toBe("2026-12-31");
    expect(manilaToday(new Date("2026-12-30T15:59:59Z"))).toBe("2026-12-30");
  });
});

describe("TRICYCLE_MAX_PASSENGERS", () => {
  it("matches rider_apply_ride_type's 1 to 6 passengers", () => {
    expect(TRICYCLE_MAX_PASSENGERS).toBe(6);
  });
});

describe("rideApplicationNeedsReview (mirrors rider_apply_ride_type's reset)", () => {
  const trike = { isUnitOwner: true, franchiseZoneId: "zone-1", passengerLimit: 3 };
  const moto = { isUnitOwner: true, franchiseZoneId: null, passengerLimit: 1 };

  it("an identical application keeps the approvals", () => {
    expect(rideApplicationNeedsReview(RideType.Tricycle, trike, { ...trike })).toBe(false);
    expect(rideApplicationNeedsReview(RideType.Motorcycle, moto, { ...moto })).toBe(false);
  });

  it("a tricycle's ownership, town or passenger limit sends its permits back to review", () => {
    expect(rideApplicationNeedsReview(RideType.Tricycle, trike, { ...trike, isUnitOwner: false })).toBe(true);
    expect(rideApplicationNeedsReview(RideType.Tricycle, trike, { ...trike, franchiseZoneId: "zone-2" })).toBe(true);
    expect(rideApplicationNeedsReview(RideType.Tricycle, trike, { ...trike, passengerLimit: 4 })).toBe(true);
  });

  it("a motorcycle ownership flip changes no motorcycle permit, so it keeps the approvals", () => {
    expect(requiredRidePermitKinds(RideType.Motorcycle, true)).toEqual(requiredRidePermitKinds(RideType.Motorcycle, false));
    expect(rideApplicationNeedsReview(RideType.Motorcycle, moto, { ...moto, isUnitOwner: false })).toBe(false);
  });
});
