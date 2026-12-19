import { describe, expect, it } from "vitest";

import {
  RECENT_ORDERS_KEPT,
  RECENT_ORDER_LABEL_MAX,
  parseRecentOrders,
  recentOrderLabel,
  rememberOrder,
  type RecentOrder,
} from "./recent-orders";

const order = (description: string, budgetPhp = 200, orderedAt = "2026-12-19T08:00:00Z"): RecentOrder => ({
  description,
  budgetPhp,
  category: "grocery",
  orderedAt,
});

describe("rememberOrder", () => {
  it("puts the newest order first", () => {
    const list = rememberOrder([order("eggs")], order("rice"));
    expect(list.map((o) => o.description)).toEqual(["rice", "eggs"]);
  });

  it("keeps one entry for the same items, ignoring case and spacing, with the newest budget", () => {
    const list = rememberOrder([order("2 kg  Rice", 150), order("eggs")], order(" 2 kg rice ", 300));
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ description: "2 kg rice", budgetPhp: 300 });
  });

  it(`keeps at most ${RECENT_ORDERS_KEPT}`, () => {
    let list: RecentOrder[] = [];
    for (let i = 0; i < RECENT_ORDERS_KEPT + 3; i++) list = rememberOrder(list, order(`item ${i}`));
    expect(list).toHaveLength(RECENT_ORDERS_KEPT);
    expect(list[0]?.description).toBe(`item ${RECENT_ORDERS_KEPT + 2}`);
  });

  it("doesn't remember an order with no items or no budget", () => {
    const start = [order("eggs")];
    expect(rememberOrder(start, order("   "))).toEqual(start);
    expect(rememberOrder(start, order("rice", 0))).toEqual(start);
    expect(rememberOrder(start, order("rice", Number.NaN))).toEqual(start);
  });

  it("doesn't change the list it was given", () => {
    const start = [order("eggs")];
    rememberOrder(start, order("rice"));
    expect(start).toEqual([order("eggs")]);
  });
});

describe("parseRecentOrders", () => {
  it("reads what rememberOrder stored", () => {
    const list = rememberOrder([order("eggs")], order("rice"));
    expect(parseRecentOrders(JSON.stringify(list))).toEqual(list);
  });

  it("returns nothing for missing or broken storage", () => {
    expect(parseRecentOrders(null)).toEqual([]);
    expect(parseRecentOrders("")).toEqual([]);
    expect(parseRecentOrders("{not json")).toEqual([]);
    expect(parseRecentOrders('{"description":"rice"}')).toEqual([]);
  });

  it("drops entries that aren't orders", () => {
    const raw = JSON.stringify([order("rice"), { description: "", budgetPhp: 5 }, { description: "x", budgetPhp: -1 }, 7]);
    expect(parseRecentOrders(raw).map((o) => o.description)).toEqual(["rice"]);
  });

  it(`never returns more than ${RECENT_ORDERS_KEPT}`, () => {
    const raw = JSON.stringify(Array.from({ length: 9 }, (_, i) => order(`item ${i}`)));
    expect(parseRecentOrders(raw)).toHaveLength(RECENT_ORDERS_KEPT);
  });
});

describe("recentOrderLabel", () => {
  it("puts the items on one line", () => {
    expect(recentOrderLabel({ description: "rice\n eggs" })).toBe("rice eggs");
  });

  it(`cuts long lists to ${RECENT_ORDER_LABEL_MAX} characters`, () => {
    const label = recentOrderLabel({ description: "1 sack Dinorado rice and 2 trays of eggs and bread" });
    expect(label.length).toBeLessThanOrEqual(RECENT_ORDER_LABEL_MAX);
    expect(label.endsWith("…")).toBe(true);
  });
});
