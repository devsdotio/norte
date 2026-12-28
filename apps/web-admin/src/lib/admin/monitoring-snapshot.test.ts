import { describe, expect, it } from "vitest";

import { parseMonitoringSnapshot, projectRef } from "./monitoring-snapshot";

/** Shaped like admin_monitoring_snapshot() returns it (20260109090000). */
function raw() {
  return {
    as_of: "2026-12-26T13:00:00+00:00",
    jobs: [
      {
        name: "push-dispatch",
        schedule: "* * * * *",
        active: true,
        last_status: "succeeded",
        last_started_at: "2026-12-26T12:59:00+00:00",
        last_finished_at: "2026-12-26T12:59:01+00:00",
        last_message: "1 row",
        runs_24h: 1440,
        failed_24h: 0,
        last_failed_at: null,
        last_failure_message: null,
      },
    ],
    push: { waiting: 1, retrying: 0, oldest_waiting_at: "2026-12-26T12:58:00+00:00", sent_24h: 12, no_device_24h: 2, gave_up_24h: 0 },
    payments: {
      last_sweep: { started_at: "2026-12-26T12:50:00+00:00", finished_at: "2026-12-26T12:50:01+00:00", checked: 0, mismatches: 0, error: null },
      last_daily: null,
      open_findings: 0,
      webhooks_24h: { credited: 1, unknown: 2 },
    },
    http: {
      oldest_kept_at: "2026-12-26T07:00:00+00:00",
      calls: 10,
      failed: 1,
      latest_failures: [{ at: "2026-12-26T12:00:00+00:00", status_code: 500, timed_out: false, error: null }],
    },
  } as Record<string, unknown>;
}

describe("parseMonitoringSnapshot", () => {
  it("maps every field as the database sent it", () => {
    const s = parseMonitoringSnapshot(raw());
    expect(s.asOf).toBe("2026-12-26T13:00:00+00:00");
    expect(s.jobs[0]).toMatchObject({ name: "push-dispatch", runs24h: 1440, failed24h: 0, lastStatus: "succeeded" });
    expect(s.push).toEqual({
      waiting: 1,
      retrying: 0,
      oldestWaitingAt: "2026-12-26T12:58:00+00:00",
      sent24h: 12,
      noDevice24h: 2,
      gaveUp24h: 0,
    });
    expect(s.payments.webhooks24h).toEqual({ credited: 1, unknown: 2 });
    expect(s.payments.lastDaily).toBeNull();
    expect(s.http?.latestFailures[0]).toEqual({ at: "2026-12-26T12:00:00+00:00", statusCode: 500, timedOut: false, error: null });
  });

  it("keeps http null when pg_net isn't there", () => {
    expect(parseMonitoringSnapshot({ ...raw(), http: null }).http).toBeNull();
  });

  it("refuses a missing count instead of showing 0", () => {
    const bad = raw();
    bad.push = { ...(bad.push as object), sent_24h: null };
    expect(() => parseMonitoringSnapshot(bad)).toThrow(/push\.sent_24h/);
  });

  it("refuses negative, fractional or non-numeric counts", () => {
    for (const v of [-1, 1.5, "abc"]) {
      const bad = raw();
      bad.push = { ...(bad.push as object), waiting: v };
      expect(() => parseMonitoringSnapshot(bad)).toThrow(/push\.waiting/);
    }
  });

  it("refuses a bad time and a job without a name", () => {
    expect(() => parseMonitoringSnapshot({ ...raw(), as_of: "yesterday" })).toThrow(/as_of/);
    const bad = raw();
    bad.jobs = [{ ...(bad.jobs as object[])[0], name: "" }];
    expect(() => parseMonitoringSnapshot(bad)).toThrow(/jobs\[0\]/);
  });

  it("accepts counts sent as numeric strings (bigint)", () => {
    const r = raw();
    r.push = { ...(r.push as object), sent_24h: "12" };
    expect(parseMonitoringSnapshot(r).push.sent24h).toBe(12);
  });
});

describe("projectRef", () => {
  it("reads the ref from the Supabase URL and nothing else", () => {
    expect(projectRef("https://lwyyudnjzzbkcdeueupz.supabase.co")).toBe("lwyyudnjzzbkcdeueupz");
    expect(projectRef("http://127.0.0.1:54321")).toBeNull();
    expect(projectRef(undefined)).toBeNull();
  });
});
