import { describe, expect, it } from "vitest";

import { friendlyError } from "./friendly-errors";
import { discountLabel, voucherStatusLabel, voucherTitle } from "./voucher-labels";

describe("voucher copy", () => {
  it("names each kind", () => {
    expect(voucherTitle({ kind: "welcome", faceCentavos: 2000, percentOff: null })).toBe("Welcome promo · ₱20 off");
    expect(voucherTitle({ kind: "come_back", faceCentavos: 1000, percentOff: null })).toBe("Come-back promo · ₱10 off");
    expect(voucherTitle({ kind: "every_tenth", faceCentavos: 6000, percentOff: null })).toBe(
      "10th order · free delivery up to ₱60",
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
});
