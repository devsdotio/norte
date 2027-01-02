import { describe, expect, it } from "vitest";
import { PHASE1_BOGO } from "../config/pilot-bogo";
import { SettlementMode } from "./enums";
import {
  CUSTOMER_PRIVACY_NOTICE,
  CUSTOMER_PRIVACY_VERSION,
  defaultPaymentChoice,
  isOverGoodsCap,
  nextPaymentChoice,
  newCustomerGoodsLimit,
  trackRecordLabel,
  validateCustomerName,
} from "./customer-trust";
import { customerNeedsPinReview } from "./proof";

const settings = { goodsCapCentavos: 30000, untilDelivered: 2 };

describe("newCustomerGoodsLimit", () => {
  it("caps goods while the customer has fewer deliveries than the threshold", () => {
    expect(newCustomerGoodsLimit(0, settings)).toBe(30000);
    expect(newCustomerGoodsLimit(1, settings)).toBe(30000);
  });

  it("lifts the cap at the threshold", () => {
    expect(newCustomerGoodsLimit(2, settings)).toBeNull();
    expect(newCustomerGoodsLimit(5, settings)).toBeNull();
  });

  it("never caps when the threshold is zero", () => {
    expect(newCustomerGoodsLimit(0, { ...settings, untilDelivered: 0 })).toBeNull();
  });
});

describe("trackRecordLabel", () => {
  const base = { deliveredCount: 0, atFaultCancelCount: 0, wrongPinReports: 0 };

  it("labels a brand-new customer", () => {
    expect(trackRecordLabel(base)).toEqual({ text: "New customer", warning: null });
  });

  it("shows the delivered count", () => {
    expect(trackRecordLabel({ ...base, deliveredCount: 5 }).text).toBe("5 delivered");
    expect(trackRecordLabel({ ...base, deliveredCount: 1 }).text).toBe("1 delivered");
  });

  it("warns about no-shows, singular and plural", () => {
    expect(trackRecordLabel({ ...base, atFaultCancelCount: 2 }).warning).toBe("· 2 no-shows");
    expect(trackRecordLabel({ ...base, atFaultCancelCount: 1 }).warning).toBe("· 1 no-show");
  });
});

describe("validateCustomerName", () => {
  it("trims and accepts a normal name", () => {
    expect(validateCustomerName("  Ana  ")).toEqual({ ok: true, name: "Ana" });
  });

  it("rejects too short or blank names", () => {
    expect(validateCustomerName("A").ok).toBe(false);
    expect(validateCustomerName("   ").ok).toBe(false);
  });

  it("refuses a name without letters, and keeps letters of any alphabet", () => {
    expect(validateCustomerName("09171234567").ok).toBe(false);
    expect(validateCustomerName("- 12").ok).toBe(false);
    expect(validateCustomerName("Ñoño 2nd").ok).toBe(true);
  });

  it("enforces the 60 character maximum", () => {
    expect(validateCustomerName("a".repeat(61)).ok).toBe(false);
    expect(validateCustomerName("a".repeat(60)).ok).toBe(true);
  });
});

describe("pilot defaults and privacy notice", () => {
  it("has the locked new-customer defaults", () => {
    expect(PHASE1_BOGO.newCustomerGoodsCapPhp).toBe(300);
    expect(PHASE1_BOGO.newCustomerUntilDelivered).toBe(2);
  });

  it("exposes a versioned privacy notice", () => {
    expect(CUSTOMER_PRIVACY_VERSION).toBe("2026-12-05");
    expect(CUSTOMER_PRIVACY_NOTICE.length).toBeGreaterThan(0);
  });
});

describe("customerNeedsPinReview threshold", () => {
  it("accepts an explicit threshold", () => {
    expect(customerNeedsPinReview(3, 4)).toBe(false);
  });

  it("keeps the pilot default", () => {
    expect(customerNeedsPinReview(2)).toBe(true);
  });
});

describe("isOverGoodsCap", () => {
  it("is over only when the errand has a cap and the total is above it", () => {
    expect(isOverGoodsCap(35_000, 30_000)).toBe(true);
    expect(isOverGoodsCap(30_000, 30_000)).toBe(false);
    expect(isOverGoodsCap(29_999, 30_000)).toBe(false);
    expect(isOverGoodsCap(1_000_000, null)).toBe(false);
  });
});

describe("defaultPaymentChoice", () => {
  const CAP = Math.round(PHASE1_BOGO.newCustomerGoodsCapPhp * 100);

  it("keeps cash on delivery at the limit", () => {
    expect(defaultPaymentChoice(CAP, CAP)).toBe(SettlementMode.RiderFrontsCod);
  });

  it("suggests paying the store over the limit", () => {
    expect(defaultPaymentChoice(CAP + 1, CAP)).toBe(SettlementMode.CustomerPaidSeller);
  });

  it("keeps cash on delivery once the customer has no limit", () => {
    expect(defaultPaymentChoice(CAP * 100, null)).toBe(SettlementMode.RiderFrontsCod);
  });
});

describe("nextPaymentChoice", () => {
  const COD = SettlementMode.RiderFrontsCod;
  const STORE = SettlementMode.CustomerPaidSeller;

  it("keeps the choice while the limit is unknown", () => {
    expect(nextPaymentChoice({ current: STORE, touched: true, prevOver: null, over: null })).toBe(STORE);
  });

  it("keeps the choice when a reload fails after the limit was known", () => {
    expect(nextPaymentChoice({ current: STORE, touched: true, prevOver: false, over: null })).toBe(STORE);
  });

  it("keeps the customer's pick when the limit loads late", () => {
    expect(nextPaymentChoice({ current: COD, touched: true, prevOver: null, over: true })).toBe(COD);
    expect(nextPaymentChoice({ current: STORE, touched: true, prevOver: null, over: false })).toBe(STORE);
  });

  it("suggests paying the store when the limit loads and the budget is over it", () => {
    expect(nextPaymentChoice({ current: COD, touched: false, prevOver: null, over: true })).toBe(STORE);
  });

  it("re-suggests when the budget crosses the limit, even after a pick", () => {
    expect(nextPaymentChoice({ current: COD, touched: true, prevOver: false, over: true })).toBe(STORE);
    expect(nextPaymentChoice({ current: STORE, touched: true, prevOver: true, over: false })).toBe(COD);
  });

  it("keeps the choice while the budget stays on one side", () => {
    expect(nextPaymentChoice({ current: STORE, touched: true, prevOver: false, over: false })).toBe(STORE);
  });
});
