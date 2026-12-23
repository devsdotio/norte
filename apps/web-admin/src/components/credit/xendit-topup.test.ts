import { describe, expect, it } from "vitest";

import { canCreditReview, topupStatusTone } from "./xendit-topup";

const paid = { paidAmountCentavos: 60_000, paidCurrency: "PHP", flag: "paid amount differs from the request" };

describe("canCreditReview", () => {
  it("allows a PHP payment with a different amount", () => {
    expect(canCreditReview(paid)).toBe(true);
  });

  it("refuses what admin_resolve_topup_review refuses", () => {
    expect(canCreditReview({ ...paid, paidAmountCentavos: null })).toBe(false);
    expect(canCreditReview({ ...paid, paidCurrency: "USD" })).toBe(false);
    expect(canCreditReview({ ...paid, paidCurrency: null })).toBe(false);
    expect(canCreditReview({ ...paid, flag: "reference_id differs" })).toBe(false);
  });
});

describe("topupStatusTone", () => {
  it("gives every status a tone", () => {
    expect(topupStatusTone("approved")).toBe("success");
    expect(topupStatusTone("review")).toBe("warning");
    expect(topupStatusTone("failed")).toBe("danger");
    expect(topupStatusTone("expired")).toBe("neutral");
  });
});
