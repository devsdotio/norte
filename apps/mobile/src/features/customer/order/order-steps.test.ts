import { RequestKind, SettlementMode } from "@norte/shared";
import { describe, expect, it } from "vitest";

import {
  ORDER_STEPS,
  REVIEW_STEP,
  firstIncompleteStep,
  orderButtonAmount,
  orderStepField,
  orderStepIssue,
  parseBudgetPhp,
  stepAfter,
  stepBefore,
  type OrderDraft,
} from "./order-steps";
import { placeNeedsReview } from "./order-steps";

const pin = { lat: 11.05, lng: 124.0 };

const complete: OrderDraft = {
  description: "2 kg rice",
  budget: "250",
  dropoffPin: pin,
  dropoffLandmark: "Blue gate beside Bogo Plaza",
  storeMode: "any",
  storePin: null,
};

describe("parseBudgetPhp", () => {
  it("reads pesos with thousands commas", () => {
    expect(parseBudgetPhp("1,250")).toBe(1250);
    expect(parseBudgetPhp("99.5")).toBe(99.5);
  });

  it("is null for nothing, zero or text", () => {
    expect(parseBudgetPhp("")).toBeNull();
    expect(parseBudgetPhp("0")).toBeNull();
    expect(parseBudgetPhp("-5")).toBeNull();
    expect(parseBudgetPhp("abc")).toBeNull();
  });
});

describe("orderStepIssue", () => {
  it("lets a complete draft through every step", () => {
    for (let s = 0; s < ORDER_STEPS.length; s++) {
      expect(orderStepIssue(s as 0 | 1 | 2 | 3, complete)).toBeNull();
    }
  });

  it("step 1 needs items and a budget", () => {
    expect(orderStepIssue(0, { ...complete, description: "ab" })?.message).toMatch(/what to buy/);
    expect(orderStepIssue(0, { ...complete, budget: "" })?.message).toMatch(/budget/);
  });

  it("step 2 needs a drop-off pin and a landmark", () => {
    expect(orderStepIssue(1, { ...complete, dropoffPin: null })?.message).toMatch(/where we bring it/);
    expect(orderStepIssue(1, { ...complete, dropoffLandmark: "  " })?.message).toMatch(/landmark/);
  });

  it("step 3 needs a store pin only when the customer chose a store", () => {
    expect(orderStepIssue(2, { ...complete, storeMode: "pin", storePin: null })?.message).toMatch(/Pin the store/);
    expect(orderStepIssue(2, { ...complete, storeMode: "pin", storePin: pin })).toBeNull();
    expect(orderStepIssue(2, { ...complete, storeMode: "any", storePin: null })).toBeNull();
  });

  it("a step only checks its own question", () => {
    expect(orderStepIssue(0, { ...complete, dropoffPin: null })).toBeNull();
  });

  it("the review names the first unfinished step", () => {
    expect(orderStepIssue(REVIEW_STEP, { ...complete, dropoffLandmark: "", storeMode: "pin" })).toEqual({
      message: expect.stringMatching(/landmark/),
      step: 1,
    });
  });
});

describe("firstIncompleteStep", () => {
  it("is the review when nothing is missing (Order again lands there)", () => {
    expect(firstIncompleteStep(complete)).toBe(REVIEW_STEP);
  });

  it("is the earliest step with something missing", () => {
    expect(firstIncompleteStep({ ...complete, budget: "" })).toBe(0);
    expect(firstIncompleteStep({ ...complete, dropoffPin: null, storeMode: "pin" })).toBe(1);
    expect(firstIncompleteStep({ ...complete, storeMode: "pin" })).toBe(2);
  });
});

describe("stepAfter / stepBefore", () => {
  it("Continue moves one step at a time", () => {
    expect(stepAfter(0, false)).toBe(1);
    expect(stepAfter(2, false)).toBe(REVIEW_STEP);
    expect(stepAfter(REVIEW_STEP, false)).toBe(REVIEW_STEP);
  });

  it("after an Edit from the review, Continue goes straight back to it", () => {
    expect(stepAfter(0, true)).toBe(REVIEW_STEP);
    expect(stepAfter(1, true)).toBe(REVIEW_STEP);
  });

  it("Back moves one step, and leaves the form only from the first", () => {
    expect(stepBefore(REVIEW_STEP)).toBe(2);
    expect(stepBefore(1)).toBe(0);
    expect(stepBefore(0)).toBeNull();
  });
});

describe("item photos on the order (F2.1)", () => {
  it("takes a photo instead of a typed list", () => {
    const photoOnly: OrderDraft = { ...complete, description: "", photoCount: 1 };
    expect(orderStepIssue(0, photoOnly)).toBeNull();
    expect(orderStepIssue(0, { ...photoOnly, photoCount: 0 })?.step).toBe(0);
  });

  it("waits on the review for a photo still uploading", () => {
    const issue = orderStepIssue(REVIEW_STEP, { ...complete, photoCount: 1, photosPending: "uploading" });
    expect(issue).toEqual({ message: expect.stringMatching(/still uploading/), step: REVIEW_STEP });
  });

  it("sends the customer back to step 1 for a photo that failed", () => {
    const issue = orderStepIssue(REVIEW_STEP, { ...complete, photoCount: 1, photosPending: "failed" });
    expect(issue?.step).toBe(0);
    expect(issue?.message).toMatch(/didn't upload/);
  });

  it("never holds Continue on step 1 while a photo uploads", () => {
    expect(orderStepIssue(0, { ...complete, photosPending: "uploading" })).toBeNull();
  });
});

describe("placeNeedsReview (F9.1: never place on a fee the customer hasn't seen)", () => {
  const q = { feeCentavos: 6000, discountCentavos: 2000, serviceFeeCentavos: 0 };
  it("places when the fresh quote costs what was shown", () => {
    expect(placeNeedsReview(q, { ...q })).toBe(false);
  });
  it("stops when nothing was shown yet", () => {
    expect(placeNeedsReview(null, q)).toBe(true);
  });
  it("stops when the voucher dropped off the new quote", () => {
    expect(placeNeedsReview(q, { ...q, discountCentavos: 0 })).toBe(true);
  });
  it("stops when the fee or service fee moved", () => {
    expect(placeNeedsReview(q, { ...q, feeCentavos: 6200 })).toBe(true);
    expect(placeNeedsReview(q, { ...q, serviceFeeCentavos: 500 })).toBe(true);
  });
});

describe("paying the store yourself", () => {
  it("needs a store: the customer can't pay one the rider picks", () => {
    const pays: OrderDraft = { ...complete, paysStore: true };
    expect(orderStepIssue(2, pays)?.message).toMatch(/store you'll pay/);
    expect(firstIncompleteStep(pays)).toBe(2);
    expect(orderStepIssue(2, { ...pays, storeMode: "pin", storePin: pin })).toBeNull();
  });
});

describe("orderStepField (where the error shows)", () => {
  it("names the budget only once the items are there", () => {
    expect(orderStepField(0, { ...complete, budget: "" })).toBe("budget");
    expect(orderStepField(0, { ...complete, description: "", budget: "" })).toBeNull();
  });
  it("names the landmark only once there is a pin", () => {
    expect(orderStepField(1, { ...complete, dropoffLandmark: "" })).toBe("landmark");
    expect(orderStepField(1, { ...complete, dropoffPin: null, dropoffLandmark: "" })).toBeNull();
  });
  it("is null when nothing is missing", () => {
    expect(orderStepField(0, complete)).toBeNull();
    expect(orderStepField(1, complete)).toBeNull();
  });
});

describe("orderButtonAmount", () => {
  const quote = { feeCentavos: 5_500, discountCentavos: 0, serviceFeeCentavos: 1_000, fareBasis: "store_to_dropoff" as const };
  const pabili = { kind: RequestKind.Pabili, settlementMode: SettlementMode.RiderFrontsCod, budgetPhp: 850, quote };

  it("is an estimate while the receipt can still change it", () => {
    expect(orderButtonAmount(pabili)).toBe("Est. ₱915");
    expect(orderButtonAmount({ ...pabili, quote: { ...quote, discountCentavos: 2_000 } })).toBe("Est. ₱895");
  });

  it("counts the items too when each rider's fee differs", () => {
    expect(orderButtonAmount({ ...pabili, quote: { ...quote, fareBasis: "rider_store_dropoff" } })).toBe("from ₱915");
  });

  it("is a plain amount when only fixed fees are paid at the door", () => {
    expect(orderButtonAmount({ ...pabili, settlementMode: SettlementMode.CustomerPaidSeller })).toBe("₱65");
    const padeliver = { ...pabili, kind: RequestKind.Padeliver, budgetPhp: null, quote: { ...quote, serviceFeeCentavos: 0 } };
    expect(orderButtonAmount(padeliver)).toBe("₱55");
  });

  it("guesses nothing without a price or a budget", () => {
    expect(orderButtonAmount({ ...pabili, quote: null })).toBeUndefined();
    expect(orderButtonAmount({ ...pabili, budgetPhp: null })).toBe("+ ₱55 delivery");
  });
});
