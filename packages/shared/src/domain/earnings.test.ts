import { describe, expect, it } from "vitest";

import {
  manilaDayStart,
  manilaWeekStart,
  manilaWeekday,
  riderEarnedCentavos,
  riderJobPayCentavos,
  summarizeEarnings,
  weekEarningsByDay,
} from "./earnings";

const job = (createdAt: string, over: Partial<Parameters<typeof riderEarnedCentavos>[0]> = {}) => ({
  deliveryFeeCentavos: 5_500,
  serviceFeeCentavos: 1_000,
  tipCentavos: 0,
  commissionCentavos: 660,
  createdAt,
  ...over,
});

describe("riderEarnedCentavos (F6.4)", () => {
  it("is delivery + service fee + tip, less Norte's commission", () => {
    expect(riderEarnedCentavos(job("2026-12-12T00:00:00Z", { tipCentavos: 2_000 }))).toBe(7_840);
  });

  it("never counts goods: that money only passes through the rider", () => {
    const withGoods = { ...job("2026-12-12T00:00:00Z"), goodsCentavos: 90_000 };
    expect(riderEarnedCentavos(withGoods)).toBe(5_840);
  });
});

describe("riderJobPayCentavos", () => {
  it("promises before the job what the rider is told they earned after it", () => {
    expect(riderJobPayCentavos({ deliveryFeeCentavos: 5_500, serviceFeeCentavos: 1_000 })).toBe(5_840);
  });
});

describe("Philippine day and week", () => {
  it("starts the day at midnight in Manila, not UTC", () => {
    // 00:30 on the 12th in Manila is still the 11th in UTC.
    expect(manilaDayStart(new Date("2026-12-11T16:30:00Z")).toISOString()).toBe("2026-12-11T16:00:00.000Z");
    expect(manilaDayStart(new Date("2026-12-11T15:59:59Z")).toISOString()).toBe("2026-12-10T16:00:00.000Z");
  });

  it("starts the week on Monday", () => {
    // Saturday 12 Dec 2026 → Monday 7 Dec.
    expect(manilaWeekStart(new Date("2026-12-12T04:00:00Z")).toISOString()).toBe("2026-12-06T16:00:00.000Z");
    // Sunday night still belongs to the week that began on Monday the 7th.
    expect(manilaWeekStart(new Date("2026-12-13T15:59:59Z")).toISOString()).toBe("2026-12-06T16:00:00.000Z");
    // Monday 00:00 in Manila opens the next one.
    expect(manilaWeekStart(new Date("2026-12-13T16:00:00Z")).toISOString()).toBe("2026-12-13T16:00:00.000Z");
  });
});

describe("weekEarningsByDay", () => {
  const now = new Date("2026-12-12T04:00:00Z"); // Saturday noon in Manila

  it("puts each job on its Philippine day, Monday first, and leaves out other weeks", () => {
    const rows = [
      job("2026-12-06T15:59:59Z"), // last Sunday
      job("2026-12-06T16:00:00Z"), // Monday, 00:00
      job("2026-12-11T15:59:59Z"), // Friday, 23:59:59
      job("2026-12-11T16:00:00Z"), // Saturday, 00:00
      job("2026-12-12T03:00:00Z"), // Saturday
      job("2026-12-13T16:00:00Z"), // next Monday
    ];
    expect(weekEarningsByDay(rows, now)).toEqual([5_840, 0, 0, 0, 5_840, 11_680, 0]);
    expect(weekEarningsByDay(rows, now).reduce((a, b) => a + b)).toBe(
      summarizeEarnings(rows.slice(0, 5), now).week.earnedCentavos,
    );
  });

  it("knows which day it is in Manila", () => {
    expect(manilaWeekday(now)).toBe(5);
    expect(manilaWeekday(new Date("2026-12-13T15:59:59Z"))).toBe(6);
    expect(manilaWeekday(new Date("2026-12-13T16:00:00Z"))).toBe(0);
  });
});

describe("summarizeEarnings", () => {
  const now = new Date("2026-12-12T04:00:00Z"); // Saturday noon in Manila

  it("splits today from the rest of the week and leaves out last week", () => {
    const rows = [
      job("2026-12-11T16:00:00Z"), // today, 00:00
      job("2026-12-11T15:59:59Z"), // yesterday, 23:59:59
      job("2026-12-06T16:00:00Z"), // Monday, 00:00
      job("2026-12-06T15:59:59Z"), // last Sunday
    ];
    expect(summarizeEarnings(rows, now)).toEqual({
      today: { earnedCentavos: 5_840, jobs: 1 },
      week: { earnedCentavos: 17_520, jobs: 3 },
    });
  });

  it("is zero with no jobs", () => {
    expect(summarizeEarnings([], now)).toEqual({
      today: { earnedCentavos: 0, jobs: 0 },
      week: { earnedCentavos: 0, jobs: 0 },
    });
  });
});
