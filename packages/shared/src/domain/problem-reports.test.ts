import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { PHASE1_BOGO } from "../config/pilot-bogo";
import { ErrandStatus } from "./enums";
import {
  PROBLEM_KINDS,
  PROBLEM_OUTCOMES,
  PROBLEM_REPORTS,
  ProblemKind,
  ProblemOutcome,
  canReportProblem,
  checkProblemReport,
  checkProblemResolution,
  isProblemKind,
  isProblemOutcome,
  problemKindLabel,
  problemOutcomeLabel,
  problemReportDeadline,
} from "./problem-reports";

const DELIVERED = new Date("2026-12-28T10:00:00Z");
const hours = (h: number) => new Date(DELIVERED.getTime() + h * 3600_000);

describe("problem report window", () => {
  it("is the 48 hours set in PHASE1_BOGO", () => {
    expect(PHASE1_BOGO.problemReportWindowHours).toBe(48);
    expect(PROBLEM_REPORTS.windowHours).toBe(48);
  });

  it("closes 48 hours after delivery", () => {
    expect(problemReportDeadline(DELIVERED)?.toISOString()).toBe("2026-12-30T10:00:00.000Z");
    expect(problemReportDeadline(DELIVERED.toISOString())?.toISOString()).toBe("2026-12-30T10:00:00.000Z");
    expect(problemReportDeadline(null)).toBeNull();
    expect(problemReportDeadline("not a date")).toBeNull();
  });

  it("lets a customer report a delivered errand inside the window, once", () => {
    const base = { status: ErrandStatus.Delivered, deliveredAt: DELIVERED, hasReport: false };
    expect(canReportProblem({ ...base, now: hours(1) })).toBe(true);
    expect(canReportProblem({ ...base, now: hours(48) })).toBe(true);
    expect(canReportProblem({ ...base, now: hours(48.01) })).toBe(false);
    expect(canReportProblem({ ...base, hasReport: true, now: hours(1) })).toBe(false);
  });

  it("refuses errands that weren't delivered or have no delivery time", () => {
    for (const status of [ErrandStatus.Cancelled, ErrandStatus.InTransit, ErrandStatus.Disputed]) {
      expect(canReportProblem({ status, deliveredAt: DELIVERED, hasReport: false, now: hours(1) })).toBe(false);
    }
    expect(canReportProblem({ status: ErrandStatus.Delivered, deliveredAt: null, hasReport: false, now: hours(1) })).toBe(false);
  });
});

describe("kinds and outcomes", () => {
  it("has a label for every kind and outcome, and recognises only those", () => {
    for (const k of PROBLEM_KINDS) {
      expect(isProblemKind(k.value)).toBe(true);
      expect(problemKindLabel(k.value)).toBe(k.label);
    }
    for (const o of PROBLEM_OUTCOMES) {
      expect(isProblemOutcome(o.value)).toBe(true);
      expect(problemOutcomeLabel(o.value)).toBe(o.label);
      expect(problemOutcomeLabel(o.value, "customer")).toBe(o.customerLabel);
    }
    expect(isProblemKind("MISSING_ITEM")).toBe(false);
    expect(isProblemOutcome(undefined)).toBe(false);
    expect(problemKindLabel("x")).toBe("Problem");
    expect(problemOutcomeLabel("x")).toBe("Closed");
  });

  it("matches the server's check constraints", () => {
    expect(PROBLEM_KINDS.map((k) => k.value)).toEqual(["missing_item", "wrong_item", "damaged", "overcharged", "other"]);
    expect(PROBLEM_OUTCOMES.map((o) => o.value)).toEqual([
      "rider_refunded",
      "rider_fixed",
      "no_fault_found",
      "customer_mistake",
    ]);
  });
});

describe("checkProblemReport", () => {
  it("needs a kind and a short note", () => {
    expect(checkProblemReport({ kind: null, note: "Missing rice", amountCentavos: null }).error).toBe("Choose what went wrong.");
    expect(checkProblemReport({ kind: "missing_item", note: "  no ", amountCentavos: null }).error).toMatch(/a little/);
    expect(checkProblemReport({ kind: "missing_item", note: "x".repeat(501), amountCentavos: null }).error).toMatch(/under 500/);
  });

  it("trims the note and drops an amount that isn't for an overcharge", () => {
    expect(checkProblemReport({ kind: "missing_item", note: "  No rice in the bag ", amountCentavos: 5000 })).toEqual({
      report: { kind: ProblemKind.MissingItem, note: "No rice in the bag", amountCentavos: null },
    });
  });

  it("needs a positive whole-centavo amount for an overcharge", () => {
    const base = { kind: "overcharged", note: "Paid 50 too much" };
    expect(checkProblemReport({ ...base, amountCentavos: null }).error).toMatch(/how much/);
    expect(checkProblemReport({ ...base, amountCentavos: 0 }).error).toMatch(/how much/);
    expect(checkProblemReport({ ...base, amountCentavos: 12.5 }).error).toMatch(/how much/);
    expect(checkProblemReport({ ...base, amountCentavos: 5000 })).toEqual({
      report: { kind: ProblemKind.Overcharged, note: "Paid 50 too much", amountCentavos: 5000 },
    });
  });
});

describe("checkProblemResolution", () => {
  const note = "Called both, rider paid back";
  it("needs an outcome and a reason", () => {
    expect(checkProblemResolution({ outcome: null, refundedCentavos: null, note }).error).toBe("Choose what happened.");
    expect(checkProblemResolution({ outcome: "no_fault_found", refundedCentavos: null, note: "short" }).error).toMatch(/10/);
    expect(checkProblemResolution({ outcome: "no_fault_found", refundedCentavos: null, note }).error).toBeUndefined();
  });

  it("asks for an amount on a refund and only on a refund", () => {
    expect(checkProblemResolution({ outcome: ProblemOutcome.RiderRefunded, refundedCentavos: null, note }).error).toMatch(/paid back/);
    expect(checkProblemResolution({ outcome: ProblemOutcome.RiderRefunded, refundedCentavos: 5000, note }).error).toBeUndefined();
    expect(checkProblemResolution({ outcome: ProblemOutcome.RiderFixed, refundedCentavos: 5000, note }).error).toMatch(/Only a refund/);
  });
});

describe("the server mirrors these rules", () => {
  const sql = readFileSync(
    fileURLToPath(new URL("../../../../supabase/migrations/20260114090000_errand_problem_reports.sql", import.meta.url)),
    "utf8",
  );

  it("uses the same window, photo cap and note lengths", () => {
    expect(sql).toContain(`interval '${PROBLEM_REPORTS.windowHours} hours'`);
    expect(sql).toContain(`cardinality(photo_paths) <= ${PROBLEM_REPORTS.photosMax}`);
    expect(sql).toContain(`char_length(note) between ${PROBLEM_REPORTS.noteMinChars} and ${PROBLEM_REPORTS.noteMaxChars}`);
    expect(sql).toContain(
      `char_length(resolution_note) between ${PROBLEM_REPORTS.resolutionMinChars} and ${PROBLEM_REPORTS.resolutionMaxChars}`,
    );
  });

  it("accepts the same kinds and outcomes", () => {
    const kinds = PROBLEM_KINDS.map((k) => `'${k.value}'`).join(", ");
    const outcomes = PROBLEM_OUTCOMES.map((o) => `'${o.value}'`).join(", ");
    expect(sql).toContain(`kind in (${kinds})`);
    expect(sql).toContain(`outcome in (${outcomes})`);
  });
});
