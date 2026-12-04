import { GovernmentIdType, KycStatus, VehicleTier, submitKycKindsForTier } from "@norte/shared";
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
});
