import { describe, expect, it } from "vitest";

import {
  EMPTY_RATING_SUMMARY,
  groupRatingsByRatee,
  groupRatingsByRater,
  ratingStarsTone,
  ratingSummaryTone,
  ratingTagInfo,
  summarizeRatings,
  type RatingHistoryEntry,
} from "./rating-history";

function makeEntry(overrides: Partial<RatingHistoryEntry> = {}): RatingHistoryEntry {
  return {
    id: "1",
    errandId: "e1",
    errandKind: "pabili",
    errandDescription: "2 kg rice",
    raterRole: "customer",
    raterId: "c1",
    raterName: "Ana Cruz",
    raterPhone: "639171234567",
    rateeId: "r1",
    rateeName: "Ben Reyes",
    rateePhone: "639181234567",
    stars: 5,
    tags: ["on_time"],
    comment: null,
    createdAt: "2026-12-20T04:00:00Z",
    ...overrides,
  };
}

describe("rating-history helpers (F7.3)", () => {
  it("resolves tag labels and sentiment for both roles and unknown codes", () => {
    expect(ratingTagInfo("customer", "on_time")).toEqual({ label: "On time", negative: false });
    expect(ratingTagInfo("customer", "wrong_items")).toEqual({ label: "Wrong items", negative: true });
    expect(ratingTagInfo("rider", "exact_cash")).toEqual({ label: "Exact cash", negative: false });
    expect(ratingTagInfo("rider", "kept_waiting")).toEqual({ label: "Kept me waiting", negative: true });
    expect(ratingTagInfo("customer", "legacy_code")).toEqual({ label: "legacy code", negative: false });
  });

  it("returns an empty summary for no entries", () => {
    expect(summarizeRatings([])).toEqual(EMPTY_RATING_SUMMARY);
  });

  it("aggregates full-set stats while capping displayed entries newest-first", () => {
    const entries: RatingHistoryEntry[] = [
      makeEntry({ id: "1", stars: 5, tags: ["on_time", "friendly"], comment: "Super fast", createdAt: "2026-12-20T01:00:00Z" }),
      makeEntry({ id: "2", stars: 4, tags: ["on_time"], comment: "   ", createdAt: "2026-12-21T01:00:00Z" }),
      makeEntry({ id: "3", stars: 2, tags: ["late"], comment: "Arrived 20 min late", createdAt: "2026-12-22T01:00:00Z" }),
    ];

    const summary = summarizeRatings(entries, 2);
    expect(summary.count).toBe(3);
    expect(summary.average).toBeCloseTo(11 / 3);
    expect(summary.lowCount).toBe(1);
    expect(summary.withNotesCount).toBe(2);
    // [5★, 4★, 3★, 2★, 1★]
    expect(summary.breakdown).toEqual([1, 1, 0, 1, 0]);
    expect(summary.topTags).toEqual([
      { code: "on_time", label: "On time", count: 2, negative: false },
      { code: "friendly", label: "Friendly", count: 1, negative: false },
      { code: "late", label: "Late", count: 1, negative: true },
    ]);
    expect(summary.entries.map((e) => e.id)).toEqual(["3", "2"]);
  });

  it("groups ratings by ratee and by rater", () => {
    const entries = [
      makeEntry({ id: "1", raterId: "c1", rateeId: "r1", stars: 5 }),
      makeEntry({ id: "2", raterId: "c2", rateeId: "r1", stars: 4 }),
      makeEntry({ id: "3", raterId: "c1", rateeId: "r2", stars: 2 }),
    ];

    const byRatee = groupRatingsByRatee(entries);
    expect(byRatee.get("r1")?.count).toBe(2);
    expect(byRatee.get("r2")?.lowCount).toBe(1);

    const byRater = groupRatingsByRater(entries);
    expect(byRater.get("c1")?.count).toBe(2);
    expect(byRater.get("c2")?.count).toBe(1);
  });

  it("assigns summary and star tones consistently", () => {
    expect(ratingSummaryTone({ average: 4.8, lowCount: 0 })).toBe("success");
    expect(ratingSummaryTone({ average: 4.3, lowCount: 0 })).toBe("default");
    expect(ratingSummaryTone({ average: 4.0, lowCount: 0 })).toBe("warning");
    expect(ratingSummaryTone({ average: 4.6, lowCount: 1 })).toBe("warning");
    expect(ratingSummaryTone({ average: 4.5, lowCount: 2 })).toBe("danger");
    expect(ratingSummaryTone({ average: 3.1, lowCount: 0 })).toBe("danger");

    expect(ratingStarsTone(5)).toBe("success");
    expect(ratingStarsTone(4)).toBe("success");
    expect(ratingStarsTone(3)).toBe("warning");
    expect(ratingStarsTone(2)).toBe("danger");
    expect(ratingStarsTone(1)).toBe("danger");
  });
});
