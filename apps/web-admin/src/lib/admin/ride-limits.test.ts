import { PHASE1_BOGO } from "@norte/shared";
import { describe, expect, it } from "vitest";

import { RIDE_DISCOUNT_PERMILLE_MAX, parsePercentToPermille, permilleToPercentText, ridePermitCanApprove } from "./ride-limits";

describe("ridePermitCanApprove", () => {
  it("allows approval only when the permit image loaded", () => {
    expect(ridePermitCanApprove({ imageUrl: "https://signed.test/a.jpg" })).toBe(true);
    expect(ridePermitCanApprove({ imageUrl: null })).toBe(false);
    expect(ridePermitCanApprove({ imageUrl: "" })).toBe(false);
  });
});

describe("parsePercentToPermille (commission and discount fields)", () => {
  const max = PHASE1_BOGO.rideCommissionPermilleMax;

  it("reads whole and one-decimal percents as permille", () => {
    expect(parsePercentToPermille("12", max)).toEqual({ permille: 120 });
    expect(parsePercentToPermille(" 12.5% ", max)).toEqual({ permille: 125 });
    expect(parsePercentToPermille("0", max)).toEqual({ permille: 0 });
    // 0.1 × 10 must not round to anything but 1.
    expect(parsePercentToPermille("0.1", max)).toEqual({ permille: 1 });
  });

  it("accepts the maximum and refuses one step over", () => {
    expect(parsePercentToPermille(String(max / 10), max)).toEqual({ permille: max });
    expect(parsePercentToPermille(String(max / 10 + 0.1), max)).toHaveProperty("error");
    expect(parsePercentToPermille("100", RIDE_DISCOUNT_PERMILLE_MAX)).toEqual({ permille: 1000 });
    expect(parsePercentToPermille("100.1", RIDE_DISCOUNT_PERMILLE_MAX)).toHaveProperty("error");
  });

  it("refuses blank, negative, two decimals and words", () => {
    for (const text of ["", "  ", "-1", "12.25", "twelve", "1e2"]) {
      expect(parsePercentToPermille(text, max)).toHaveProperty("error");
    }
  });

  it("shows permille as percent", () => {
    expect(permilleToPercentText(120)).toBe("12%");
    expect(permilleToPercentText(125)).toBe("12.5%");
  });
});
