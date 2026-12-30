import {
  GovernmentIdType,
  KycStatus,
  PHASE1_BOGO,
  RequestKind,
  SettlementMode,
  VehicleTier,
  phpToCentavos,
  submitKycKindsForTier,
} from "@norte/shared";
import { describe, expect, it, vi } from "vitest";

// No artificial network delays in tests.
vi.mock("./mode", () => ({ PROTOTYPE_MODE: true, protoDelay: () => Promise.resolve() }));

const proto = await import("./backend");

async function submitTier1Application() {
  expect(await proto.registerRider(VehicleTier.MicroMobility)).toEqual({});
  expect(
    await proto.saveRiderIdentity({
      firstName: "Juan",
      middleName: null,
      lastName: "Dela Cruz",
      birthdate: "1995-05-20",
      governmentIdType: GovernmentIdType.PhilSys,
      governmentIdNumber: "1234-5678-9012-3456",
    }),
  ).toEqual({});
  await proto.acceptKycConsent();
  for (const kind of submitKycKindsForTier(VehicleTier.MicroMobility)) {
    expect(await proto.uploadKycDocument({ kind })).toEqual({});
  }
  expect(await proto.submitRiderKyc()).toEqual({});
}

describe("prototype backend", () => {
  it("never approves an application by itself, and keeps a pending rider from working", async () => {
    await submitTier1Application();

    // Long after submitting (it used to auto-approve after 5 s).
    vi.setSystemTime(Date.now() + 60 * 60 * 1000);
    expect((await proto.fetchOwnRiderProfile())?.kycStatus).toBe(KycStatus.Pending);
    expect((await proto.declareRiderCashPhp(100)).error).toMatch(/approved/);
    expect((await proto.setRiderOnline({ online: true })).error).toMatch(/approved/);

    proto.simulateOpsApproval();
    expect((await proto.fetchOwnRiderProfile())?.kycStatus).toBe(KycStatus.Approved);
    expect((await proto.declareRiderCashPhp(100)).error).toBeUndefined();
    expect((await proto.setRiderOnline({ online: true })).error).toBeUndefined();
    vi.useRealTimers();
  });

  it("keeps top-ups waiting until ops approves them (ADR-028)", async () => {
    const before = await proto.fetchCreditSummary();
    expect(await proto.requestTopup(50_000, "1234567890123")).toEqual({});
    expect((await proto.requestTopup(50_000, "1234567890123")).error).toMatch(/already sent/);
    expect((await proto.fetchCreditSummary()).pendingTopupCentavos).toBe(50_000);
    expect((await proto.fetchCreditSummary()).availableCentavos).toBe(before.availableCentavos);

    proto.simulateTopupApproval();
    const after = await proto.fetchCreditSummary();
    expect(after.availableCentavos).toBe(before.availableCentavos + 50_000);
    expect(after.pendingTopupCentavos).toBe(0);
    expect((await proto.fetchCreditHistory())[0]?.entry).toBe("topup");
  });
});

describe("prototype backend: new-customer cap (F1.2)", () => {
  it("records the cap on a new customer's rider-fronted Pabili and refuses an over-cap receipt until confirmed", async () => {
    const dropoff = { lng: 124.0045, lat: 11.0505 };
    const quote = (await proto.quoteDelivery({ kind: RequestKind.Pabili, dropoff, estimatedGoodsCentavos: 25_000 })).quote;
    const created = await proto.createPabiliErrand({
      quoteId: quote!.id,
      description: "Rice",
      category: "grocery",
      estimatedGoodsCentavos: 25_000,
      dropoffLandmark: "Plaza",
      settlementMode: SettlementMode.RiderFrontsCod,
    });
    const errand = created.errand!;
    expect(errand.goodsCapCentavos).toBe(phpToCentavos(PHASE1_BOGO.newCustomerGoodsCapPhp));
    expect((await proto.fetchErrandCustomer(errand.id))?.record.deliveredCount).toBe(0);

    const refused = await proto.submitErrandReceipt({ errandId: errand.id, goodsTotalCentavos: 35_000 });
    expect(refused.kind).toBe("over_limit");
    expect(refused.errand).toBeUndefined();

    const confirmed = await proto.submitErrandReceipt({
      errandId: errand.id,
      goodsTotalCentavos: 35_000,
      confirmOverCap: true,
    });
    expect(confirmed.error).toBeUndefined();
    expect(confirmed.errand?.id).toBe(errand.id);
  });

  it("records no cap when the customer pays the store", async () => {
    const dropoff = { lng: 124.0045, lat: 11.0505 };
    const quote = (await proto.quoteDelivery({ kind: RequestKind.Pabili, dropoff, estimatedGoodsCentavos: 80_000 })).quote;
    const created = await proto.createPabiliErrand({
      quoteId: quote!.id,
      description: "Groceries",
      category: "grocery",
      estimatedGoodsCentavos: 80_000,
      dropoffLandmark: "Plaza",
      settlementMode: SettlementMode.CustomerPaidSeller,
    });
    expect(created.errand?.goodsCapCentavos).toBeNull();
  });

  it("refuses customer_prefund_rider like the server", async () => {
    const dropoff = { lng: 124.0045, lat: 11.0505 };
    const quote = (await proto.quoteDelivery({ kind: RequestKind.Pabili, dropoff, estimatedGoodsCentavos: 10_000 })).quote;
    const created = await proto.createPabiliErrand({
      quoteId: quote!.id,
      description: "Groceries",
      category: "grocery",
      estimatedGoodsCentavos: 10_000,
      dropoffLandmark: "Plaza",
      settlementMode: SettlementMode.CustomerPrefundRider,
    });
    expect(created.error).toBe("This payment option isn't available yet.");
  });
});

describe("prototype backend: Pay with GCash (F6.3)", () => {
  it("returns a fake checkout, then finds it paid after one check", async () => {
    const before = await proto.fetchCreditSummary();
    const started = await proto.startOnlineTopup(30_000);
    expect(started.error).toBeUndefined();
    expect(started.checkoutUrl).toMatch(/^https:\/\//);
    const id = started.topupId!;

    const first = await proto.fetchTopup(id);
    expect(first.row?.status).toBe("pending");
    expect(first.row?.method).toBe("paymongo");
    expect((await proto.fetchCreditSummary()).availableCentavos).toBe(before.availableCentavos);

    const second = await proto.fetchTopup(id);
    expect(second.row?.status).toBe("approved");
    expect((await proto.fetchCreditSummary()).availableCentavos).toBe(before.availableCentavos + 30_000);
    // Paid once only.
    await proto.fetchTopup(id);
    expect((await proto.fetchCreditSummary()).availableCentavos).toBe(before.availableCentavos + 30_000);
  });

  it("reopens the same checkout for the same amount and replaces it for another", async () => {
    const a = await proto.startOnlineTopup(20_000);
    expect(await proto.startOnlineTopup(20_000)).toEqual(a);
    const b = await proto.startOnlineTopup(25_000);
    expect(b.topupId).not.toBe(a.topupId);
    expect((await proto.fetchTopup(a.topupId!)).row?.status).toBe("cancelled");
    const open = (await proto.fetchOwnTopups()).filter((t) => t.method === "paymongo" && t.status === "pending");
    expect(open).toHaveLength(1);
  });

  it("cancels an unpaid payment, never counts it as waiting, and refuses amounts out of range", async () => {
    const started = await proto.startOnlineTopup(15_000);
    expect((await proto.fetchCreditSummary()).pendingTopupCentavos).toBe(0);
    expect(await proto.cancelOnlineTopup(started.topupId!)).toEqual({});
    expect((await proto.fetchTopup(started.topupId!)).row?.status).toBe("cancelled");
    expect((await proto.startOnlineTopup(100)).error).toMatch(/at least/);
    expect((await proto.startOnlineTopup(10_000_000)).error).toMatch(/at most/);
  });
});

describe("prototype backend: passenger rides (F4.1)", () => {
  it("applies for tricycle rides, then lists the profile and a pending permit after a fake upload", async () => {
    if ((await proto.fetchOwnRiderProfile())?.kycStatus !== KycStatus.Approved) {
      if (!(await proto.fetchOwnRiderProfile())) await submitTier1Application();
      proto.simulateOpsApproval();
    }
    const [zone] = await proto.fetchFranchiseZones();
    const applied = await proto.applyRideType({
      rideType: "tricycle",
      isUnitOwner: false,
      franchiseZoneId: zone!.id,
      passengerLimit: 4,
    });
    expect(applied.error).toBeUndefined();

    const before = await proto.fetchMyRidePermits();
    expect(before.profiles).toEqual([
      expect.objectContaining({ rideType: "tricycle", isUnitOwner: false, franchiseZoneId: zone!.id, passengerLimit: 4 }),
    ]);
    expect(before.permits).toEqual([]);

    expect(
      await proto.uploadRidePermit({ rideType: "tricycle", kind: "mtop", expiresOn: "2099-01-31", uri: "prototype://photo.jpg" }),
    ).toEqual({});
    expect((await proto.uploadRidePermit({ rideType: "tricycle", kind: "mtop", expiresOn: null, uri: "x" })).error).toMatch(
      /expires/,
    );
    expect(
      (await proto.uploadRidePermit({ rideType: "motorcycle", kind: "passenger_helmet", expiresOn: null, uri: "x" })).error,
    ).toMatch(/Apply for motorcycle/);
    const after = await proto.fetchMyRidePermits();
    expect(after.permits).toEqual([expect.objectContaining({ kind: "mtop", status: "pending", expiresOn: "2099-01-31" })]);
  });

  it("stores a motorcycle ownership-only change without sending its permits back to review", async () => {
    if ((await proto.fetchOwnRiderProfile())?.kycStatus !== KycStatus.Approved) {
      if (!(await proto.fetchOwnRiderProfile())) await submitTier1Application();
      proto.simulateOpsApproval();
    }
    await proto.applyRideType({ rideType: "motorcycle", isUnitOwner: true, franchiseZoneId: null, passengerLimit: 1 });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-30T01:00:00Z"));
    await proto.uploadRidePermit({ rideType: "motorcycle", kind: "passenger_helmet", expiresOn: null, uri: "x" });
    const before = (await proto.fetchMyRidePermits()).permits.find((p) => p.rideType === "motorcycle")!;

    vi.setSystemTime(new Date("2026-12-30T02:00:00Z"));
    const changed = await proto.applyRideType({ rideType: "motorcycle", isUnitOwner: false, franchiseZoneId: null, passengerLimit: 1 });
    expect(changed.profile?.isUnitOwner).toBe(false);
    // The prototype has no admin review; a reset would move uploadedAt on, as rider_apply_ride_type does.
    const after = (await proto.fetchMyRidePermits()).permits.find((p) => p.rideType === "motorcycle");
    vi.useRealTimers();
    expect(after).toEqual(before);
  });
});
