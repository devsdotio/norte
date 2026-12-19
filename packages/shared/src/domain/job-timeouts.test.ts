import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { PHASE1_BOGO } from "../config/pilot-bogo";
import { ErrandStatus } from "./enums";
import { isErrandStuck, STUCK_JOB_STATUSES } from "./job-timeouts";

// Line endings normalised: git may check the migration out with CRLF.
const SQL = readFileSync(join(__dirname, "../../../../supabase/migrations/20251221090000_job_timeouts.sql"), "utf8").replace(/\r\n/g, "\n");
// expire_stale_jobs as it is today (only the give-back statuses changed).
const CURRENT_SQL = readFileSync(join(__dirname, "../../../../supabase/migrations/20251223090000_padeliver_no_giveback_after_pickup.sql"), "utf8").replace(/\r\n/g, "\n");

const NOW = new Date("2026-12-16T12:00:00Z");
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();

describe("timeouts in the sweep", () => {
  it("gives back a job accepted and not started after acceptedJobTimeoutMinutes", () => {
    expect(PHASE1_BOGO.acceptedJobTimeoutMinutes).toBe(30);
    expect(CURRENT_SQL).toContain(
      `where status = 'confirmed'\n      and status_changed_at <= now() - interval '${PHASE1_BOGO.acceptedJobTimeoutMinutes} minutes'`,
    );
  });

  it("cancels a request nobody picked after unpickedErrandTimeoutMinutes", () => {
    expect(PHASE1_BOGO.unpickedErrandTimeoutMinutes).toBe(120);
    expect(SQL).toContain(
      `where status = 'awaiting_rider'\n      and status_changed_at <= now() - interval '${PHASE1_BOGO.unpickedErrandTimeoutMinutes} minutes'`,
    );
  });

  it("takes a rider offline after riderStaleOfflineMinutes without a location", () => {
    expect(PHASE1_BOGO.riderStaleOfflineMinutes).toBe(30);
    expect(SQL).toContain(`<= now() - interval '${PHASE1_BOGO.riderStaleOfflineMinutes} minutes'\n      and p.updated_at`);
  });

  it("takes nobody offline sooner than they stop being offered", () => {
    expect(PHASE1_BOGO.riderStaleOfflineMinutes).toBeGreaterThanOrEqual(PHASE1_BOGO.riderLocationMaxAgeMinutes);
  });

  it("never gives back or cancels a job with goods or a parcel in hand", () => {
    for (const s of STUCK_JOB_STATUSES) expect(CURRENT_SQL).not.toMatch(new RegExp(`where status (=|in \\([^)]*)'${s}'`));
  });
});

describe("isErrandStuck", () => {
  it("flags shopping and delivering jobs with no status change for stuckJobAfterMinutes", () => {
    expect(PHASE1_BOGO.stuckJobAfterMinutes).toBe(120);
    expect(isErrandStuck(ErrandStatus.Purchasing, ago(120), NOW)).toBe(true);
    expect(isErrandStuck(ErrandStatus.InTransit, ago(300), NOW)).toBe(true);
    expect(isErrandStuck(ErrandStatus.Disputed, ago(121), NOW)).toBe(true);
  });

  it("flags a Padeliver pickup that stopped moving: the parcel may be in hand", () => {
    expect(isErrandStuck(ErrandStatus.PickingUp, ago(120), NOW)).toBe(true);
    expect(isErrandStuck(ErrandStatus.PickingUp, ago(119), NOW)).toBe(false);
  });

  it("does not flag them sooner", () => {
    expect(isErrandStuck(ErrandStatus.Purchasing, ago(119), NOW)).toBe(false);
    expect(isErrandStuck(ErrandStatus.InTransit, ago(0), NOW)).toBe(false);
  });

  it("never flags other statuses: the server handles those, or they are finished", () => {
    const others = Object.values(ErrandStatus).filter((s) => !STUCK_JOB_STATUSES.includes(s));
    for (const s of others) expect(isErrandStuck(s, ago(10_000), NOW)).toBe(false);
  });

  it("ignores a missing or broken time", () => {
    expect(isErrandStuck(ErrandStatus.Purchasing, null, NOW)).toBe(false);
    expect(isErrandStuck(ErrandStatus.Purchasing, "not a date", NOW)).toBe(false);
  });
});
