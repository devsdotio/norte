import { describe, expect, it } from "vitest";

import { CancelCaseOutcome, cancelCaseNeedsAmount, cancelCaseOutcomeLabel } from "./cancel-cases";

describe("cancel case outcomes", () => {
  it("match the values admin_resolve_cancel_case accepts", () => {
    expect(Object.values(CancelCaseOutcome)).toEqual([
      "rider_paid_back",
      "rider_kept_goods",
      "goods_returned",
      "nothing_bought",
    ]);
  });

  it("each has a label", () => {
    for (const outcome of Object.values(CancelCaseOutcome)) {
      expect(cancelCaseOutcomeLabel[outcome]).toBeTruthy();
    }
  });

  it("only a pay-back takes an amount", () => {
    expect(cancelCaseNeedsAmount(CancelCaseOutcome.RiderPaidBack)).toBe(true);
    expect(cancelCaseNeedsAmount(CancelCaseOutcome.RiderKeptGoods)).toBe(false);
    expect(cancelCaseNeedsAmount(CancelCaseOutcome.GoodsReturned)).toBe(false);
    expect(cancelCaseNeedsAmount(CancelCaseOutcome.NothingBought)).toBe(false);
  });
});
