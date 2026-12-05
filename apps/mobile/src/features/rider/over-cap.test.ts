import { describe, expect, it } from "vitest";

import { isOverGoodsCap, newCustomerSpendLine, overCapConfirmMessage } from "./over-cap";

describe("isOverGoodsCap", () => {
  it("is over only when the errand has a cap and the total is above it", () => {
    expect(isOverGoodsCap(35_000, 30_000)).toBe(true);
    expect(isOverGoodsCap(30_000, 30_000)).toBe(false);
    expect(isOverGoodsCap(29_999, 30_000)).toBe(false);
    expect(isOverGoodsCap(1_000_000, null)).toBe(false);
  });
});

describe("new-customer copy for riders", () => {
  it("shows the cap on the job card", () => {
    expect(newCustomerSpendLine(30_000)).toBe("New customer: spend up to ₱300");
  });

  it("warns before an over-limit receipt is sent", () => {
    expect(overCapConfirmMessage(30_000)).toBe(
      "This is over the ₱300 limit for a new customer. If the customer doesn't pay, Norte can't cover the difference.",
    );
  });
});
