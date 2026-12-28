import { describe, expect, it } from "vitest";

import { topupsToday, type TopupTodayDbRow } from "./topups-today";

// 2026-12-23 10:00 in Bogo (UTC+8).
const NOW = new Date("2026-12-23T02:00:00Z");

const online = (over: Partial<TopupTodayDbRow> = {}): TopupTodayDbRow => ({
  method: "paymongo",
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
  it("adds PayMongo paid today (with fees) and manual reviewed today", () => {
    expect(topupsToday([online(), online({ paid_amount_centavos: 60_000, fee_centavos: null }), manual()], NOW)).toEqual({
      onlineCentavos: 110_000,
      onlineFeesCentavos: 1_150,
      onlineCount: 2,
      manualCentavos: 20_000,
      manualCount: 1,
    });
  });

  it("uses the Manila day, not UTC", () => {
    // 2026-12-22 23:30 UTC is 2026-12-23 07:30 in Bogo: today.
    expect(topupsToday([online({ paid_at: "2026-12-22T23:30:00Z" })], NOW).onlineCount).toBe(1);
    // 2026-12-22 15:59 UTC is 2026-12-22 23:59 in Bogo: yesterday.
    expect(topupsToday([manual({ reviewed_at: "2026-12-22T15:59:00Z" })], NOW).manualCount).toBe(0);
  });

  it("skips rows that aren't approved or have no time", () => {
    const totals = topupsToday(
      [online({ status: "review" }), online({ paid_at: null }), manual({ status: "rejected" }), manual({ reviewed_at: null })],
      NOW,
    );
    expect(totals).toEqual({ onlineCentavos: 0, onlineFeesCentavos: 0, onlineCount: 0, manualCentavos: 0, manualCount: 0 });
  });
});
