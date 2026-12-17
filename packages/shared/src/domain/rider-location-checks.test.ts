import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { PHASE1_BOGO } from "../config/pilot-bogo";
import { LOCATION_PUSH_RULES } from "./location-fix";

const SQL = readFileSync(
  join(__dirname, "../../../../supabase/migrations/20251220090000_rider_location_checks.sql"),
  "utf8",
);

describe("riderZoneBufferMeters", () => {
  it("is the distance rider_checked_point allows outside the zone", () => {
    expect(PHASE1_BOGO.riderZoneBufferMeters).toBe(1000);
    expect(SQL).toContain(`ST_DWithin(v_zone.boundary, v_point, ${PHASE1_BOGO.riderZoneBufferMeters})`);
  });
});

describe("riderLocationMinWriteSeconds", () => {
  it("is the gap rider_update_location skips", () => {
    expect(SQL).toContain(`last_location_at > now() - interval '${PHASE1_BOGO.riderLocationMinWriteSeconds} seconds'`);
  });

  it("is shorter than the app's own send interval, so routine updates are not skipped", () => {
    expect(PHASE1_BOGO.riderLocationMinWriteSeconds * 1000).toBeLessThan(LOCATION_PUSH_RULES.minIntervalMs);
  });
});
