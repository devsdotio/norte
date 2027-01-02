import { describe, expect, it } from "vitest";

import { bestDay, weekNote } from "./week-note";

describe("weekNote", () => {
  it("invites the first delivery in an empty week", () => {
    expect(bestDay([0, 0, 0, 0, 0, 0, 0])).toBeNull();
    expect(weekNote([0, 0, 0, 0, 0, 0, 0], 2)).toMatch(/first delivery/);
  });

  it("names the best day and what is missing today", () => {
    expect(weekNote([5_000, 24_500, 0, 5_000, 0, 0, 0], 3)).toBe("Tuesday is your best day. ₱195 more today matches it.");
  });

  it("says so when today leads or ties", () => {
    expect(weekNote([5_000, 0, 9_000, 0, 0, 0, 0], 2)).toBe("Today is your best day this week.");
    expect(weekNote([9_000, 0, 9_000, 0, 0, 0, 0], 2)).toBe("Today is your best day this week.");
  });
});
