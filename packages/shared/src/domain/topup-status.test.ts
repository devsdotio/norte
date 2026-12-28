import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { TopupStatus } from "./credit";
import { TopupMethod, isOnlineTopupMethod, isTopupMethod, topupStatusLabel } from "./topup-status";

const migration = readFileSync(
  fileURLToPath(new URL("../../../../supabase/migrations/20260104090000_topup_methods.sql", import.meta.url)),
  "utf8",
);
const paymongoMigration = readFileSync(
  fileURLToPath(new URL("../../../../supabase/migrations/20260111090000_paymongo_topups.sql", import.meta.url)),
  "utf8",
);

describe("top-up methods (F6.3)", () => {
  it("match the rider_credit_topups.method check", () => {
    expect(Object.values(TopupMethod)).toEqual(["gcash_manual", "xendit", "paymongo"]);
    expect(paymongoMigration).toContain("check (method in ('gcash_manual', 'xendit', 'paymongo'))");
    expect(isTopupMethod("xendit")).toBe(true);
    expect(isTopupMethod("paymongo")).toBe(true);
    expect(isTopupMethod("card")).toBe(false);
  });

  it("only a manual GCash reference is checked by hand", () => {
    expect(isOnlineTopupMethod(TopupMethod.Paymongo)).toBe(true);
    expect(isOnlineTopupMethod(TopupMethod.Xendit)).toBe(true);
    expect(isOnlineTopupMethod(TopupMethod.GcashManual)).toBe(false);
  });

  it("statuses match the rider_credit_topups.status check", () => {
    const list = Object.values(TopupStatus)
      .map((s) => `'${s}'`)
      .join(", ");
    expect(migration).toContain(`check (status in (${list}))`);
  });
});

describe("topupStatusLabel (F6.3)", () => {
  const expected: Record<TopupMethod, Record<TopupStatus, string>> = {
    paymongo: {
      pending: "Waiting for payment",
      approved: "Added",
      rejected: "Not approved",
      expired: "Expired",
      failed: "Failed",
      cancelled: "Cancelled",
      review: "Being checked by Norte",
    },
    xendit: {
      pending: "Waiting for payment",
      approved: "Added",
      rejected: "Not approved",
      expired: "Expired",
      failed: "Failed",
      cancelled: "Cancelled",
      review: "Being checked by Norte",
    },
    gcash_manual: {
      pending: "Waiting for approval",
      approved: "Added",
      rejected: "Not approved",
      expired: "Expired",
      failed: "Failed",
      cancelled: "Cancelled",
      review: "Being checked by Norte",
    },
  };

  for (const method of Object.values(TopupMethod)) {
    for (const status of Object.values(TopupStatus)) {
      it(`${method} · ${status} → ${expected[method][status]}`, () => {
        expect(topupStatusLabel(status, method)).toBe(expected[method][status]);
      });
    }
  }
});
