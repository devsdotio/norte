import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { ErrandStatus } from "./enums";
import {
  RATINGS,
  canRateErrand,
  checkRating,
  formatRatingAverage,
  isLowRating,
  isStars,
  ratingPrompt,
  ratingSummaryVisible,
  ratingTagCodes,
  ratingWord,
  tagsForStars,
} from "./ratings";

const SQL = readFileSync(
  join(__dirname, "../../../../supabase/migrations/20251214090000_errand_ratings.sql"),
  "utf8",
);

describe("stars (F7.3, ADR-040)", () => {
  it("accepts whole numbers 1 to 5 only", () => {
    expect([1, 2, 3, 4, 5].every(isStars)).toBe(true);
    expect([0, 6, 2.5, Number.NaN, -1].some(isStars)).toBe(false);
  });

  it("names each score and asks the matching question", () => {
    expect([1, 2, 3, 4, 5].map(ratingWord)).toEqual(["Poor", "Fair", "Okay", "Good", "Great"]);
    expect(ratingWord(0)).toBeNull();
    expect(ratingPrompt(0)).toBe("Tap a star to rate");
    expect(ratingPrompt(5)).toBe("What went well?");
    expect(ratingPrompt(2)).toBe("What went wrong?");
  });

  it("flags 2 stars or below for ops", () => {
    expect(isLowRating(2)).toBe(true);
    expect(isLowRating(3)).toBe(false);
  });
});

describe("tagsForStars", () => {
  it("offers praise for 4–5 and problems for 1–3", () => {
    expect(tagsForStars("customer", 5).map((t) => t.code)).toContain("on_time");
    expect(tagsForStars("customer", 3).map((t) => t.code)).toContain("late");
    expect(tagsForStars("rider", 4).map((t) => t.code)).toContain("exact_cash");
    expect(tagsForStars("rider", 1).map((t) => t.code)).toContain("kept_waiting");
    expect(tagsForStars("customer", 0)).toEqual([]);
  });

  it("matches the codes the server accepts, by mood", () => {
    const fn = SQL.slice(SQL.indexOf("function public.errand_rating_tag_allowed"), SQL.indexOf("$$;", SQL.indexOf("function public.errand_rating_tag_allowed")));
    const lines = fn.split("\n").filter((l) => l.includes("then p_tag"));
    const codes = (line: string) => (line.match(/'[a-z_]+'/g) ?? []).map((c) => c.slice(1, -1)).filter((c) => c !== "customer" && c !== "rider");
    expect(lines.map(codes)).toEqual([
      tagsForStars("customer", 5).map((t) => t.code),
      tagsForStars("customer", 1).map((t) => t.code),
      tagsForStars("rider", 5).map((t) => t.code),
      tagsForStars("rider", 1).map((t) => t.code),
    ]);
    expect(ratingTagCodes("customer")).toHaveLength(8);
  });
});

describe("checkRating", () => {
  it("needs a score", () => {
    expect(checkRating("customer", { stars: 0, tags: [], comment: "" })).toEqual({ error: "Tap a star to rate." });
  });

  it("keeps known tags of the current mood once, and trims the note", () => {
    const result = checkRating("customer", {
      stars: 5,
      tags: ["on_time", "late", "on_time", "made_up", "friendly"],
      comment: "  salamat  ",
    });
    expect(result).toEqual({ rating: { stars: 5, tags: ["on_time", "friendly"], comment: "salamat" } });
  });

  it("sends a blank note as none and refuses a long one", () => {
    expect(checkRating("rider", { stars: 3, tags: [], comment: "   " })).toEqual({
      rating: { stars: 3, tags: [], comment: null },
    });
    const long = "x".repeat(RATINGS.commentMaxChars + 1);
    expect(checkRating("rider", { stars: 3, tags: [], comment: long })).toHaveProperty("error");
  });

  it("counts an emoji as one character, like Postgres", () => {
    const fits = "😀".repeat(RATINGS.commentMaxChars);
    expect(checkRating("customer", { stars: 4, tags: [], comment: fits })).toHaveProperty("rating");
  });
});

describe("canRateErrand", () => {
  const now = new Date("2026-12-14T08:00:00Z");
  it("allows delivered errands within 7 days", () => {
    expect(canRateErrand({ status: ErrandStatus.Delivered, deliveredAt: "2026-12-08T08:00:00Z", now })).toBe(true);
    expect(canRateErrand({ status: ErrandStatus.Delivered, deliveredAt: "2026-12-07T07:59:00Z", now })).toBe(false);
  });

  it("refuses anything not delivered, or with no delivery time", () => {
    expect(canRateErrand({ status: ErrandStatus.Cancelled, deliveredAt: "2026-12-13T08:00:00Z", now })).toBe(false);
    expect(canRateErrand({ status: ErrandStatus.InTransit, deliveredAt: null, now })).toBe(false);
    expect(canRateErrand({ status: ErrandStatus.Delivered, deliveredAt: "nope", now })).toBe(false);
  });
});

describe("averages", () => {
  it("show only from 5 ratings", () => {
    expect(ratingSummaryVisible(4)).toBe(false);
    expect(ratingSummaryVisible(5)).toBe(true);
  });

  it("format to one decimal within 1..5", () => {
    expect(formatRatingAverage(4.66)).toBe("4.7");
    expect(formatRatingAverage(5)).toBe("5.0");
    expect(formatRatingAverage(7)).toBe("5.0");
  });

  it("match the server's numbers", () => {
    expect(SQL).toContain(`having count(*) >= ${RATINGS.minCountToShow}`);
    expect(SQL).toContain(`interval '${RATINGS.windowDays} days'`);
    expect(SQL).toContain(`char_length(comment) between 1 and ${RATINGS.commentMaxChars}`);
    expect(SQL).toContain(`cardinality(tags) <= ${RATINGS.maxTags}`);
  });
});
