import { describe, expect, it } from "vitest";

import { newCustomerSpendLine, overCapConfirmMessage } from "./over-cap";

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
