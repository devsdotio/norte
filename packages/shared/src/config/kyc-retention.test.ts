import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { PHASE1_BOGO } from "./pilot-bogo";

const migration = readFileSync(
  fileURLToPath(new URL("../../../../supabase/migrations/20260108090000_kyc_retention.sql", import.meta.url)),
  "utf8",
);

describe("KYC retention (F1.16)", () => {
  it("purges KYC the same number of months after deactivation as PHASE1_BOGO says", () => {
    const months = [...migration.matchAll(/interval '(\d+) months'/g)].map((m) => Number(m[1]));
    expect(months.length).toBeGreaterThan(0);
    expect(new Set(months)).toEqual(new Set([PHASE1_BOGO.kycRetentionMonthsAfterDeactivation]));
  });

  it("only removes files from the kyc-documents bucket", () => {
    const buckets = new Set([...migration.matchAll(/bucket_id = '([a-z-]+)'/g)].map((m) => m[1]));
    expect(buckets).toEqual(new Set(["kyc-documents"]));
  });
});
