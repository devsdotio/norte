import { describe, expect, it } from "vitest";

import { CUSTOMER_PUSH_KINDS, PUSH_KINDS, RIDER_PUSH_KINDS, isPushKind, pushAudience, pushRoute } from "./push";

const ERRAND = "11111111-2222-4333-8444-555555555555";

describe("push kinds (F5.6, ADR-032)", () => {
  it("splits every kind between riders and customers, with no overlap", () => {
    expect([...RIDER_PUSH_KINDS, ...CUSTOMER_PUSH_KINDS].sort()).toEqual([...PUSH_KINDS].sort());
    for (const k of RIDER_PUSH_KINDS) expect(pushAudience(k)).toBe("rider");
    for (const k of CUSTOMER_PUSH_KINDS) expect(pushAudience(k)).toBe("customer");
  });

  it("covers the ADR-032 events", () => {
    expect(RIDER_PUSH_KINDS).toEqual(
      expect.arrayContaining(["job_picked", "job_cancelled", "topup_approved", "topup_rejected", "kyc_approved", "kyc_resubmit", "kyc_rejected"]),
    );
    expect(CUSTOMER_PUSH_KINDS).toEqual(
      expect.arrayContaining(["rider_accepted", "rider_unavailable", "shopping", "picking_up", "on_the_way", "delivered", "errand_cancelled"]),
    );
  });

  it("recognises only known kinds", () => {
    expect(isPushKind("job_picked")).toBe(true);
    expect(isPushKind("JOB_PICKED")).toBe(false);
    expect(isPushKind(undefined)).toBe(false);
    expect(isPushKind(42)).toBe(false);
  });
});

describe("pushRoute", () => {
  it("opens the customer's errand for errand updates", () => {
    for (const k of CUSTOMER_PUSH_KINDS) {
      expect(pushRoute({ kind: k, errandId: ERRAND }, "customer")).toBe(`/request?errand=${ERRAND}`);
    }
  });

  it("opens Activity when an errand update carries no valid errand id", () => {
    expect(pushRoute({ kind: "delivered" }, "customer")).toBe("/(customer)/(tabs)/activity");
    expect(pushRoute({ kind: "delivered", errandId: "x'); drop table" }, "customer")).toBe("/(customer)/(tabs)/activity");
  });

  it("opens Jobs, Commission credit or the rider gate for rider pushes", () => {
    expect(pushRoute({ kind: "job_picked", errandId: ERRAND }, "rider")).toBe("/(rider)/jobs");
    expect(pushRoute({ kind: "job_cancelled", errandId: ERRAND }, "rider")).toBe("/(rider)/jobs");
    expect(pushRoute({ kind: "topup_approved" }, "rider")).toBe("/(rider)/credit");
    expect(pushRoute({ kind: "topup_rejected" }, "rider")).toBe("/(rider)/credit");
    for (const k of ["kyc_approved", "kyc_resubmit", "kyc_rejected"] as const) {
      expect(pushRoute({ kind: k }, "rider")).toBe("/(rider)/gate");
    }
  });

  it("ignores a push meant for the other app, or an unknown kind", () => {
    expect(pushRoute({ kind: "job_picked", errandId: ERRAND }, "customer")).toBeNull();
    expect(pushRoute({ kind: "delivered", errandId: ERRAND }, "rider")).toBeNull();
    expect(pushRoute({ kind: "something_new" }, "customer")).toBeNull();
    expect(pushRoute(null, "rider")).toBeNull();
  });
});
