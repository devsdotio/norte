import { describe, expect, it } from "vitest";

import { topupsToday, type TopupTodayDbRow } from "./topups-today";

// 2026-12-23 10:00 in Bogo (UTC+8).
const NOW = new Date("2026-12-23T02:00:00Z");

const xendit = (over: Partial<TopupTodayDbRow> = {}): TopupTodayDbRow => ({
  method: "xendit",
  status: "approved",
  amount_centavos: 50_000,
  paid_amount_centavos: 50_000,
  fee_centavos: 1_150,
  paid_at: "2026-12-23T01:00:00Z",
  reviewed_at: null,
  ...over,
});
const manual = (over: Partial<TopupTodayDbRow> = {}): TopupTodayDbRow => ({
  method: "gcash_manual",
  status: "approved",
  amount_centavos: 20_000,
  paid_amount_centavos: null,
  fee_centavos: null,
  paid_at: null,
  reviewed_at: "2026-12-23T01:30:00Z",
  ...over,
});

describe("topupsToday", () => {
  it("adds Xendit paid today (with fees) and manual reviewed today", () => {
    expect(topupsToday([xendit(), xendit({ paid_amount_centavos: 60_000, fee_centavos: null }), manual()], NOW)).toEqual({
      xenditCentavos: 110_000,
      xenditFeesCentavos: 1_150,
      xenditCount: 2,
      manualCentavos: 20_000,
      manualCount: 1,
    });
  });

  it("uses the Manila day, not UTC", () => {
    // 2026-12-22 23:30 UTC is 2026-12-23 07:30 in Bogo: today.
    expect(topupsToday([xendit({ paid_at: "2026-12-22T23:30:00Z" })], NOW).xenditCount).toBe(1);
    // 2026-12-22 15:59 UTC is 2026-12-22 23:59 in Bogo: yesterday.
    expect(topupsToday([manual({ reviewed_at: "2026-12-22T15:59:00Z" })], NOW).manualCount).toBe(0);
  });

  it("skips rows that aren't approved or have no time", () => {
    const totals = topupsToday(
      [xendit({ status: "review" }), xendit({ paid_at: null }), manual({ status: "rejected" }), manual({ reviewed_at: null })],
      NOW,
    );
    expect(totals).toEqual({ xenditCentavos: 0, xenditFeesCentavos: 0, xenditCount: 0, manualCentavos: 0, manualCount: 0 });
  });
});
