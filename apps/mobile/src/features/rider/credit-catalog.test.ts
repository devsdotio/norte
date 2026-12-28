import { describe, expect, it } from "vitest";

import {
  creditHistoryLine,
  creditSummaryDetail,
  needsCreditToGoOnline,
  openTopupCount,
  topupAmountCentavos,
  topupStatusForRider,
} from "./credit-catalog";

const summary = { availableCentavos: 25_000, heldCentavos: 0, minOnlineCentavos: 20_000, pendingTopupCentavos: 0 };

describe("rider credit wording", () => {
  it("says when a top-up is needed to go online", () => {
    expect(needsCreditToGoOnline(summary)).toBe(false);
    expect(needsCreditToGoOnline({ ...summary, availableCentavos: 19_999 })).toBe(true);
  });

  it("explains held and waiting amounts", () => {
    expect(creditSummaryDetail(summary)).toBe("Available");
    expect(creditSummaryDetail({ ...summary, heldCentavos: 660, pendingTopupCentavos: 50_000 })).toBe(
      "Available · ₱6.60 held for jobs · ₱500 waiting for approval",
    );
  });

  it("signs history amounts", () => {
    expect(creditHistoryLine({ entry: "topup", amountCentavos: 50_000, reason: null })).toEqual({
      label: "Top-up",
      amount: "+₱500",
      detail: null,
    });
    expect(creditHistoryLine({ entry: "commission", amountCentavos: -660, reason: null }).amount).toBe("−₱6.60");
  });

  it("names top-up states in the rider's terms", () => {
    expect(topupStatusForRider("pending").label).toMatch(/waiting/i);
    expect(topupStatusForRider("rejected").tone).toBe("danger");
  });

  it("reads the amount the rider typed", () => {
    expect(topupAmountCentavos("500")).toBe(50_000);
    expect(topupAmountCentavos("1,000.50")).toBe(100_050);
    expect(topupAmountCentavos("-5")).toBeNaN();
    expect(topupAmountCentavos("")).toBeNaN();
  });
});

describe("Top-ups tab count", () => {
  it("counts only top-ups that are still open", () => {
    expect(openTopupCount([])).toBe(0);
    expect(
      openTopupCount([
        { status: "pending" },
        { status: "review" },
        { status: "approved" },
        { status: "cancelled" },
        { status: "expired" },
      ]),
    ).toBe(2);
  });
});

describe("Pay with GCash status pills (F6.3)", () => {
  it("uses the shared words for each method", () => {
    expect(topupStatusForRider("pending", "paymongo")).toEqual({ label: "Waiting for payment", tone: "muted" });
    expect(topupStatusForRider("pending", "gcash_manual").label).toBe("Waiting for approval");
    expect(topupStatusForRider("approved", "paymongo")).toEqual({ label: "Added", tone: "blue" });
    expect(topupStatusForRider("failed", "paymongo").tone).toBe("danger");
    expect(topupStatusForRider("expired", "paymongo")).toEqual({ label: "Expired", tone: "muted" });
    expect(topupStatusForRider("review", "paymongo").label).toBe("Being checked by Norte");
  });
});
