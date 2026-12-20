import { describe, expect, it } from "vitest";

import {
  CUSTOMER_PUSH_KINDS,
  EITHER_SIDE_PUSH_KINDS,
  PUSH_KINDS,
  RIDER_PUSH_KINDS,
  isPushKind,
  pushAudience,
  pushRoute,
  pushTarget,
  showPushInForeground,
} from "./push";

const ERRAND = "11111111-2222-4333-8444-555555555555";

describe("push kinds (F5.6, ADR-032)", () => {
  it("splits every kind between riders and customers, with no overlap", () => {
    expect([...RIDER_PUSH_KINDS, ...CUSTOMER_PUSH_KINDS, ...EITHER_SIDE_PUSH_KINDS].sort()).toEqual([...PUSH_KINDS].sort());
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
    expect(pushRoute({ kind: "job_picked", errandId: ERRAND }, "rider")).toBe("/(rider)/(tabs)/jobs");
    expect(pushRoute({ kind: "job_cancelled", errandId: ERRAND }, "rider")).toBe("/(rider)/(tabs)/jobs");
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

describe("showPushInForeground", () => {
  it("keeps the rider's in-app pick alert instead of a banner for a pick (F5.6 part 1)", () => {
    expect(showPushInForeground({ kind: "job_picked" }, "rider")).toBe(false);
  });

  it("shows other pushes for this app as a banner while it is open", () => {
    expect(showPushInForeground({ kind: "job_cancelled" }, "rider")).toBe(true);
    expect(showPushInForeground({ kind: "topup_approved" }, "rider")).toBe(true);
    expect(showPushInForeground({ kind: "delivered" }, "customer")).toBe(true);
  });

  it("shows nothing for an unknown kind or no data", () => {
    expect(showPushInForeground({ kind: "nope" }, "customer")).toBe(false);
    expect(showPushInForeground(undefined, "customer")).toBe(false);
  });

  it("shows job_picked only off the rider side", () => {
    expect(showPushInForeground({ kind: "job_picked" }, "customer")).toBe(true);
    expect(showPushInForeground({ kind: "job_picked" }, "rider")).toBe(false);
    expect(showPushInForeground({ kind: "delivered" }, "rider")).toBe(true);
  });
});

describe("pushTarget", () => {
  it("job_picked opens the rider side and Jobs", () => {
    expect(pushTarget({ kind: "job_picked" }, true)).toEqual({ side: "rider", route: "/(rider)/(tabs)/jobs" });
  });

  it("delivered opens the customer side and the errand", () => {
    const data = { kind: "delivered", errandId: ERRAND };
    expect(pushTarget(data, false)).toEqual({ side: "customer", route: pushRoute(data, "customer") });
    expect(pushTarget(data, true)?.side).toBe("customer");
  });

  it("ignores a rider push for an account without a rider row", () => {
    expect(pushTarget({ kind: "job_picked" }, false)).toBeNull();
  });

  it("ignores an unknown kind", () => {
    expect(pushTarget({ kind: "nope" }, true)).toBeNull();
    expect(pushTarget(null, true)).toBeNull();
  });
});

describe("chat messages (F5.5)", () => {
  const forRider = { kind: "message", side: "rider", errandId: ERRAND };
  const forCustomer = { kind: "message", side: "customer", errandId: ERRAND };

  it("takes its side from the push", () => {
    expect(pushAudience("message", "rider")).toBe("rider");
    expect(pushAudience("message", "customer")).toBe("customer");
    expect(pushAudience("message")).toBeNull();
    expect(pushAudience("message", "admin")).toBeNull();
  });

  it("opens the thread on that side", () => {
    expect(pushTarget(forRider, true)).toEqual({ side: "rider", route: `/job-chat?errand=${ERRAND}` });
    expect(pushTarget(forCustomer, true)).toEqual({ side: "customer", route: `/chat?errand=${ERRAND}` });
    expect(pushTarget(forRider, false)).toBeNull();
    expect(pushTarget({ kind: "message", errandId: ERRAND }, true)).toBeNull();
  });

  it("opens the Messages tab when there is no valid errand id", () => {
    expect(pushRoute({ ...forRider, errandId: "nope" }, "rider")).toBe("/(rider)/(tabs)/rider-messages");
    expect(pushRoute({ ...forCustomer, errandId: undefined }, "customer")).toBe("/(customer)/(tabs)/messages");
  });

  it("shows no banner only for the thread on screen", () => {
    expect(showPushInForeground(forRider, "rider", ERRAND)).toBe(false);
    expect(showPushInForeground(forRider, "rider", "22222222-2222-4333-8444-555555555555")).toBe(true);
    expect(showPushInForeground(forRider, "rider")).toBe(true);
    expect(showPushInForeground({ kind: "delivered", errandId: ERRAND }, "customer", ERRAND)).toBe(true);
  });
});

describe("budget pushes (F6.5)", () => {
  it("a rider's request goes to the customer and opens the errand", () => {
    expect(pushAudience("budget_request")).toBe("customer");
    expect(pushRoute({ kind: "budget_request", errandId: ERRAND }, "customer")).toBe(`/request?errand=${ERRAND}`);
  });

  it("opens the errand's tracker when the rider arrives (ADR-051)", () => {
    expect(pushAudience("rider_arrived")).toBe("customer");
    expect(pushRoute({ kind: "rider_arrived", errandId: ERRAND }, "customer")).toBe(`/request?errand=${ERRAND}`);
    expect(pushRoute({ kind: "rider_arrived", errandId: ERRAND }, "rider")).toBeNull();
  });

  it("the answer goes to the rider and opens Jobs", () => {
    expect(pushAudience("budget_answer")).toBe("rider");
    expect(pushRoute({ kind: "budget_answer", errandId: ERRAND }, "rider")).toBe("/(rider)/(tabs)/jobs");
  });
});

describe("Fastest rider offers (F2.8, ADR-027)", () => {
  it("a job offer goes to the rider, opens Jobs and keeps the in-app alert instead of a banner", () => {
    expect(pushAudience("job_offer")).toBe("rider");
    expect(pushRoute({ kind: "job_offer", errandId: ERRAND }, "rider")).toBe("/(rider)/(tabs)/jobs");
    expect(pushRoute({ kind: "job_offer", errandId: ERRAND }, "customer")).toBeNull();
    expect(showPushInForeground({ kind: "job_offer" }, "rider")).toBe(false);
    expect(showPushInForeground({ kind: "job_offer" }, "customer")).toBe(true);
  });
});
