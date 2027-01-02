import { ErrandStatus } from "@norte/shared";
import { describe, expect, it } from "vitest";

import type { ActivityErrand } from "@/lib/errands";

import { activityFilters, groupPast, matchesFilter } from "./activity-list";

const errand = (id: string, status: ErrandStatus, createdAt = "2027-01-02T04:00:00Z") =>
  ({ id, status, createdAt }) as ActivityErrand;

describe("activityFilters", () => {
  it("offers only filters with something in them, with the count", () => {
    const list = [
      errand("1", ErrandStatus.Purchasing),
      errand("2", ErrandStatus.Delivered),
      errand("3", ErrandStatus.Delivered),
    ];
    expect(activityFilters(list, new Set(["2"])).map((f) => f.label)).toEqual([
      "All",
      "In progress · 1",
      "To rate · 1",
      "Delivered · 2",
    ]);
    expect(list.filter((e) => matchesFilter(e, "rate", new Set(["2"]))).map((e) => e.id)).toEqual(["2"]);
  });

  it("offers none when every filter would show the same list", () => {
    expect(activityFilters([], new Set())).toEqual([]);
    expect(activityFilters([errand("1", ErrandStatus.Delivered)], new Set())).toEqual([]);
  });
});

describe("groupPast", () => {
  it("splits by the day in Bogo, not UTC, and skips empty groups", () => {
    const now = new Date("2027-01-02T04:00:00Z"); // noon in Bogo; its day began 2027-01-01T16:00Z
    const groups = groupPast(
      [
        errand("today", ErrandStatus.Delivered, "2027-01-01T16:00:00Z"),
        errand("yesterday", ErrandStatus.Delivered, "2027-01-01T15:59:00Z"),
        errand("old", ErrandStatus.Cancelled, "2026-12-26T15:59:00Z"),
      ],
      now,
    );
    expect(groups.map((g) => [g.title, g.errands.map((e) => e.id)])).toEqual([
      ["Today", ["today"]],
      ["Last 7 days", ["yesterday"]],
      ["Earlier", ["old"]],
    ]);
    expect(groupPast([], now)).toEqual([]);
  });
});
