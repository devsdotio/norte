import { describe, expect, it } from "vitest";

import { PHASE1_BOGO } from "../config/pilot-bogo";
import {
  CREDIT_ADJUST_MAX_CENTAVOS,
  CREDIT_REASON_MAX_CHARS,
  CreditEntry,
  TopupStatus,
  canGoOnlineWithCredit,
  creditAdjustmentProblem,
  creditBalanceCentavos,
  creditCoversJob,
  creditEntryLabel,
  creditHoldForDeliveryFee,
  isCreditEntry,
  isTopupStatus,
  isValidGcashReference,
  normalizeGcashReference,
  topupRequestProblem,
  topupStatusAdminLabel,
} from "./credit";

const limits = { minCentavos: 10_000, maxCentavos: 500_000 };

describe("credit ledger", () => {
  it("entry and status values match the database", () => {
    expect(Object.values(CreditEntry)).toEqual(["topup", "hold", "release", "commission", "adjustment", "promo"]);
    expect(Object.values(TopupStatus)).toEqual(["pending", "approved", "rejected", "expired", "failed", "cancelled", "review"]);
    for (const entry of Object.values(CreditEntry)) expect(creditEntryLabel[entry]).toBeTruthy();
    for (const status of Object.values(TopupStatus)) expect(topupStatusAdminLabel[status]).toBeTruthy();
  });

  it("balance is the sum of the rows through a whole job", () => {
    const topup = { amountCentavos: 30_000 };
    const hold = { amountCentavos: -660 };
    expect(creditBalanceCentavos([topup, hold])).toBe(29_340);
    // Delivered: release + commission. Same balance, hold closed.
    expect(creditBalanceCentavos([topup, hold, { amountCentavos: 660 }, { amountCentavos: -660 }])).toBe(29_340);
    // Cancelled instead: the release gives it back.
    expect(creditBalanceCentavos([topup, hold, { amountCentavos: 660 }])).toBe(30_000);
    expect(creditBalanceCentavos([])).toBe(0);
  });

  it("holds 12% of the delivery fee, like the commission at settlement", () => {
    expect(creditHoldForDeliveryFee(5500)).toBe(660);
    expect(creditHoldForDeliveryFee(0)).toBe(0);
  });
});

describe("credit guards", () => {
  it("needs the minimum to go online", () => {
    const min = PHASE1_BOGO.commissionWalletMinBalancePhp * 100;
    expect(canGoOnlineWithCredit(min, min)).toBe(true);
    expect(canGoOnlineWithCredit(min - 1, min)).toBe(false);
  });

  it("needs enough credit for the job's commission", () => {
    expect(creditCoversJob(660, 5500)).toBe(true);
    expect(creditCoversJob(659, 5500)).toBe(false);
  });
});

describe("top-up requests", () => {
  it("accepts a GCash reference with spaces or dashes", () => {
    expect(normalizeGcashReference("1234 567 890123")).toBe("1234567890123");
    expect(isValidGcashReference("1234-567-890123")).toBe(true);
    expect(isValidGcashReference("12345")).toBe(false);
    expect(isValidGcashReference("ABC1234567890")).toBe(false);
  });

  it("explains what is wrong with a request", () => {
    expect(topupRequestProblem(20_000, "1234567890123", limits)).toBeNull();
    expect(topupRequestProblem(0, "1234567890123", limits)).toMatch(/amount/i);
    expect(topupRequestProblem(5_000, "1234567890123", limits)).toMatch(/at least ₱100/);
    expect(topupRequestProblem(600_000, "1234567890123", limits)).toMatch(/at most ₱5,000/);
    expect(topupRequestProblem(20_000, "12", limits)).toMatch(/reference number/i);
  });

  it("defaults follow PHASE1_BOGO", () => {
    expect(PHASE1_BOGO.creditTopupMinPhp).toBeLessThan(PHASE1_BOGO.creditTopupMaxPhp);
  });
});

describe("ops credit adjustments", () => {
  it("needs a nonzero amount within the cap and a reason", () => {
    expect(creditAdjustmentProblem(50_000, "GCash sent outside the app")).toBeNull();
    expect(creditAdjustmentProblem(-50_000, "Refunded unused credit")).toBeNull();
    expect(creditAdjustmentProblem(0, "GCash sent outside the app")).toMatch(/amount/i);
    expect(creditAdjustmentProblem(CREDIT_ADJUST_MAX_CENTAVOS + 1, "GCash sent outside the app")).toMatch(/at most/i);
    expect(creditAdjustmentProblem(50_000, "too short")).toMatch(/at least 10/);
    expect(creditAdjustmentProblem(50_000, "x".repeat(CREDIT_REASON_MAX_CHARS + 1))).toMatch(/under 500/);
  });
});

describe("credit value guards", () => {
  it("recognise stored statuses and entries", () => {
    expect(isTopupStatus("approved")).toBe(true);
    expect(isTopupStatus("paid")).toBe(false);
    expect(isCreditEntry("commission")).toBe(true);
    expect(isCreditEntry("bonus")).toBe(false);
  });
});
