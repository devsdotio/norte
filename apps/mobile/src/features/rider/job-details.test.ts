import { ErrandStatus, RequestKind, SettlementMode } from "@norte/shared";
import { describe, expect, it } from "vitest";

import { hasBudget, jobDetailsKey, planJobDetailReads, type DetailJob } from "./job-details";

const job = (id: string, over: Partial<DetailJob> = {}): DetailJob => ({
  id,
  kind: RequestKind.Pabili,
  status: ErrandStatus.Purchasing,
  settlementMode: SettlementMode.RiderFrontsCod,
  ...over,
});

const padeliver = (id: string, over: Partial<DetailJob> = {}) =>
  job(id, { kind: RequestKind.Padeliver, status: ErrandStatus.PickingUp, settlementMode: SettlementMode.CustomerPaidSeller, ...over });

describe("planJobDetailReads", () => {
  it("reads everything for jobs it hasn't seen", () => {
    const plan = planJobDetailReads([job("a"), padeliver("b")], {}, new Set());
    expect(plan.full).toEqual(["a", "b"]);
    expect(plan.budgetOnly).toEqual([]);
    expect(plan.sellerOnly).toEqual([]);
  });

  it("reads nothing again on a refresh where no job changed, beyond what the customer can change", () => {
    const a = job("a", { status: ErrandStatus.InTransit });
    const loaded = { a: jobDetailsKey(a) };
    expect(planJobDetailReads([a], loaded, new Set())).toEqual({ full: [], budgetOnly: [], sellerOnly: [] });
  });

  it("re-reads a job in full when its status moves", () => {
    const before = job("a", { status: ErrandStatus.Purchasing });
    const after = job("a", { status: ErrandStatus.InTransit });
    expect(planJobDetailReads([after], { a: jobDetailsKey(before) }, new Set()).full).toEqual(["a"]);
  });

  it("keeps reading the budget request while the rider is shopping, so a customer's answer shows up", () => {
    const a = job("a");
    expect(planJobDetailReads([a], { a: jobDetailsKey(a) }, new Set()).budgetOnly).toEqual(["a"]);
  });

  it("keeps reading the seller proof on a Padeliver until one arrives, then stops", () => {
    const b = padeliver("b");
    const loaded = { b: jobDetailsKey(b) };
    expect(planJobDetailReads([b], loaded, new Set()).sellerOnly).toEqual(["b"]);
    expect(planJobDetailReads([b], loaded, new Set(["b"])).sellerOnly).toEqual([]);
  });

  it("ignores jobs that are no longer in hand", () => {
    const a = job("a", { status: ErrandStatus.InTransit });
    const plan = planJobDetailReads([a], { a: jobDetailsKey(a), gone: "gone:in_transit" }, new Set());
    expect(plan).toEqual({ full: [], budgetOnly: [], sellerOnly: [] });
  });
});

describe("hasBudget", () => {
  it("is a Pabili being bought with money the customer pays back", () => {
    expect(hasBudget(job("a"))).toBe(true);
    expect(hasBudget(job("a", { status: ErrandStatus.InTransit }))).toBe(false);
    expect(hasBudget(job("a", { settlementMode: SettlementMode.CustomerPaidSeller }))).toBe(false);
    expect(hasBudget(padeliver("b"))).toBe(false);
  });
});
