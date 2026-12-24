import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { PHASE1_BOGO } from "./pilot-bogo";

const migration = readFileSync(
  fileURLToPath(new URL("../../../../supabase/migrations/20260107090000_photo_retention.sql", import.meta.url)),
  "utf8",
);
const edgeFunction = readFileSync(
  fileURLToPath(new URL("../../../../supabase/functions/purge-photos/purge.ts", import.meta.url)),
  "utf8",
);

describe("order photo retention (F7.7)", () => {
  it("keeps order photos 90 days, the same number the purge uses in SQL", () => {
    expect(PHASE1_BOGO.orderPhotoRetentionDays).toBe(90);
    const days = [...migration.matchAll(/interval '(\d+) days'/g)].map((m) => Number(m[1]));
    expect(days.length).toBeGreaterThan(0);
    expect(new Set(days)).toEqual(new Set([PHASE1_BOGO.orderPhotoRetentionDays]));
  });

  it("purges only the four order-photo buckets, in SQL and in the Edge Function", () => {
    const buckets = ["errand-receipts", "job-proofs", "errand-item-photos", "errand-chat"];
    for (const b of buckets) {
      expect(migration).toContain(`'${b}'`);
      expect(edgeFunction).toContain(`"${b}"`);
    }
    expect(migration).not.toMatch(/bucket_id in \([^)]*kyc/);
    expect(edgeFunction).not.toContain("kyc-documents");
  });
});
