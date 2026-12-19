import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { PHASE1_BOGO } from "../config/pilot-bogo";
import { ErrandStatus } from "./enums";
import { RIDER_RELEASE_REASONS, RIDER_RELEASE_REASON_LABELS, riderReleasable } from "./rider-release";

const SQL = readFileSync(
  join(__dirname, "../../../../supabase/migrations/20251217090000_rider_release_and_freshness.sql"),
  "utf8",
);
// rider_release_errand as it is today (only the status check changed).
const CURRENT_SQL = readFileSync(join(__dirname, "../../../../supabase/migrations/20251223090000_padeliver_no_giveback_after_pickup.sql"), "utf8");

describe("riderReleasable", () => {
  it("is true only before the rider starts: confirmed", () => {
    const allowed = Object.values(ErrandStatus).filter(riderReleasable);
    expect(allowed).toEqual([ErrandStatus.Confirmed]);
  });

  it("matches the statuses rider_release_errand accepts", () => {
    expect(CURRENT_SQL).toContain("if v_row.status <> 'confirmed' then");
  });
});

describe("RIDER_RELEASE_REASONS", () => {
  it("are the codes the database accepts, each with a label", () => {
    const list = RIDER_RELEASE_REASONS.map((r) => `'${r}'`).join(", ");
    expect(SQL).toContain(`reason text not null check (reason in (${list}))`);
    expect(SQL).toContain(`p_reason not in (${list})`);
    for (const r of RIDER_RELEASE_REASONS) expect(RIDER_RELEASE_REASON_LABELS[r].length).toBeGreaterThan(0);
  });
});

describe("riderLocationMaxAgeMinutes", () => {
  it("is the limit rider_location_is_fresh uses", () => {
    expect(PHASE1_BOGO.riderLocationMaxAgeMinutes).toBe(10);
    expect(SQL).toContain(`p_at > now() - interval '${PHASE1_BOGO.riderLocationMaxAgeMinutes} minutes'`);
  });
});
