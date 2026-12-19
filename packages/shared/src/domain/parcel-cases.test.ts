import { describe, expect, it } from "vitest";

import {
  CancelCaseKind,
  CancelCaseOutcome,
  ParcelCaseOutcome,
  anyCancelCaseOutcomeLabel,
  cancelCaseNeedsAmount,
  cancelCaseOutcomesFor,
} from "./cancel-cases";

// 20251225090000_padeliver_parcel_cases.sql
describe("parcel cases (Padeliver cancelled after Head to pickup)", () => {
  it("kinds match errand_cancel_cases_kind_check", () => {
    expect(Object.values(CancelCaseKind)).toEqual(["goods", "parcel"]);
  });

  it("parcel outcomes match the values admin_resolve_cancel_case accepts", () => {
    expect(Object.values(ParcelCaseOutcome)).toEqual([
      "parcel_returned_to_seller",
      "parcel_delivered",
      "parcel_not_picked_up",
    ]);
  });

  it("each kind offers only its own outcomes", () => {
    expect(cancelCaseOutcomesFor(CancelCaseKind.Parcel)).toEqual(Object.values(ParcelCaseOutcome));
    expect(cancelCaseOutcomesFor(CancelCaseKind.Goods)).toEqual(Object.values(CancelCaseOutcome));
  });

  it("every outcome of either kind has a label", () => {
    for (const kind of Object.values(CancelCaseKind)) {
      for (const outcome of cancelCaseOutcomesFor(kind)) {
        expect(anyCancelCaseOutcomeLabel(outcome)).toBeTruthy();
      }
    }
    expect(anyCancelCaseOutcomeLabel(ParcelCaseOutcome.ReturnedToSeller)).toBe("Parcel returned to the seller");
    expect(anyCancelCaseOutcomeLabel(CancelCaseOutcome.NothingBought)).toBe("Nothing was bought");
  });

  it("a parcel case never takes an amount", () => {
    for (const outcome of Object.values(ParcelCaseOutcome)) {
      expect(cancelCaseNeedsAmount(outcome)).toBe(false);
    }
  });
});
