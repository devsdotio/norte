import { describe, expect, it } from "vitest";

import { friendlyError } from "./friendly-errors";
import { discountLabel, errandVoucherDiscount, riderSplitLabel, voucherStatusLabel, voucherTitle, welcomeGift } from "./voucher-labels";

describe("voucher copy", () => {
  it("names each kind", () => {
    expect(voucherTitle({ kind: "welcome", faceCentavos: 2000, percentOff: null })).toBe("Welcome promo · up to ₱20 off");
    expect(voucherTitle({ kind: "come_back", faceCentavos: 1000, percentOff: null })).toBe("Come-back promo · up to ₱10 off");
    expect(voucherTitle({ kind: "every_tenth", faceCentavos: 6000, percentOff: null })).toBe(
      "10th order · 40% off, up to ₱60",
    );
    expect(voucherTitle({ kind: "promo_code", faceCentavos: 6000, percentOff: 50 })).toBe(
      "Holiday promo · 50% off, up to ₱60",
    );
  });
  it("labels the discount line on the fee", () => {
    expect(discountLabel("welcome")).toBe("Welcome promo");
    expect(discountLabel("promo_code")).toBe("Promo code");
  });
  it("says what each status means to the customer", () => {
    expect(voucherStatusLabel("issued")).toBe("Ready to use");
    expect(voucherStatusLabel("reserved")).toBe("On your current order");
    expect(voucherStatusLabel("spent")).toBe("Used");
  });
  it("shows the voucher refusal as written", () => {
    expect(friendlyError("Your promo changed, please check the fee again", "x")).toBe(
      "Your promo changed, please check the fee again.",
    );
  });
  it("falls back to a plain label for a kind the app doesn't know", () => {
    expect(discountLabel(null)).toBe("Voucher");
    expect(discountLabel("new_kind" as never)).toBe("Voucher");
  });
  it("shows a voucher past its end as expired before the server sweeps it", () => {
    const now = new Date("2026-12-21T10:00:00Z");
    expect(voucherStatusLabel("issued", "2026-12-21T09:59:00Z", now)).toBe("Expired");
    expect(voucherStatusLabel("released", "2026-12-21T09:59:00Z", now)).toBe("Expired");
    expect(voucherStatusLabel("issued", "2026-12-22T00:00:00Z", now)).toBe("Ready to use");
    expect(voucherStatusLabel("spent", "2026-12-21T09:59:00Z", now)).toBe("Used");
  });
  it("works out the discount on an errand the way the server does", () => {
    const fee = 6000;
    expect(errandVoucherDiscount([], fee)).toBeNull();
    expect(errandVoucherDiscount([{ kind: "welcome", status: "reserved", faceCentavos: 2000, percentOff: null, appliedCentavos: null }], fee)).toEqual({ kind: "welcome", discountCentavos: 2000 });
    // Non-holiday: at most 40% of the fee.
    expect(errandVoucherDiscount([{ kind: "welcome", status: "reserved", faceCentavos: 2000, percentOff: null, appliedCentavos: null }], 3000)).toEqual({ kind: "welcome", discountCentavos: 1200 });
    // Spent: what the server applied.
    expect(errandVoucherDiscount([{ kind: "promo_code", status: "spent", faceCentavos: 6000, percentOff: 50, appliedCentavos: 2500 }], fee)).toEqual({ kind: "promo_code", discountCentavos: 2500 });
    // A released voucher is no longer on the errand.
    expect(errandVoucherDiscount([{ kind: "welcome", status: "released", faceCentavos: 2000, percentOff: null, appliedCentavos: null }], fee)).toBeNull();
  });
});

describe("welcome gift", () => {
  const v = (id: string, kind: "welcome" | "come_back", status: "issued" | "spent" = "issued") => ({
    id, kind, status, faceCentavos: 2000, percentOff: null, appliedCentavos: null,
    expiresAt: "2027-01-20T00:00:00Z", errandId: null,
  });
  it("sums up the unused welcome vouchers", () => {
    expect(welcomeGift([v("a", "welcome"), v("b", "welcome"), v("c", "come_back")])).toEqual({
      count: 2,
      faceCentavos: 2000,
      headline: "₱20 off × 2",
      detail: "Up to ₱20 off the delivery fee on your next 2 orders. Use by Jan 20.",
    });
  });
  it("says one order when only one is left", () => {
    expect(welcomeGift([v("a", "welcome"), v("b", "welcome", "spent")])?.detail).toBe(
      "Up to ₱20 off the delivery fee on your next order. Use by Jan 20.",
    );
  });
  it("is nothing without an unused welcome voucher", () => {
    expect(welcomeGift([v("c", "come_back")])).toBeNull();
  });
});

describe("riderSplitLabel (ADR-039: cash and credit before accepting)", () => {
  it("splits the rider's pay when the customer has a voucher", () => {
    expect(riderSplitLabel(5500, 2000)).toBe("₱35 cash + ₱20 Norte credit");
  });
  it("says nothing without a voucher and never goes past the fees", () => {
    expect(riderSplitLabel(5500, 0)).toBeNull();
    expect(riderSplitLabel(1500, 2000)).toBe("₱0 cash + ₱15 Norte credit");
  });
});
