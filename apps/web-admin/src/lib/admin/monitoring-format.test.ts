import { describe, expect, it } from "vitest";

import {
  describeSchedule,
  durationSince,
  httpFailureText,
  httpHealth,
  jobHealth,
  manilaClock,
  pushHealth,
  sortJobs,
  timeAgo,
  paymentsHealth,
  type JobRun,
  type PushStats,
  type OnlineStats,
} from "./monitoring-format";

const NOW = new Date("2026-12-26T13:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
const MIN = 60_000;

function job(over: Partial<JobRun> = {}): JobRun {
  return {
    name: "push-dispatch",
    schedule: "* * * * *",
    active: true,
    lastStatus: "succeeded",
    lastStartedAt: ago(30_000),
    lastFinishedAt: ago(29_000),
    lastMessage: "1 row",
    runs24h: 1440,
    failed24h: 0,
    lastFailedAt: null,
    lastFailureMessage: null,
    ...over,
  };
}

describe("timeAgo", () => {
  it("words the gap and rounds to the nearest unit", () => {
    expect(timeAgo(ago(10_000), NOW)).toBe("just now");
    expect(timeAgo(ago(MIN), NOW)).toBe("1 minute ago");
    expect(timeAgo(ago(5 * MIN), NOW)).toBe("5 minutes ago");
    expect(timeAgo(ago(3 * 60 * MIN), NOW)).toBe("3 hours ago");
    expect(timeAgo(ago(2 * 24 * 60 * MIN), NOW)).toBe("2 days ago");
    expect(timeAgo(new Date(NOW.getTime() + 4 * MIN).toISOString(), NOW)).toBe("in 4 minutes");
  });
  it("never invents a time", () => {
    expect(timeAgo(null, NOW)).toBe("never");
    expect(timeAgo("not a date", NOW)).toBe("unknown time");
  });
});

describe("durationSince", () => {
  it("words a length of time without 'ago'", () => {
    expect(durationSince(ago(20 * MIN), NOW)).toBe("20 minutes");
    expect(durationSince(ago(5_000), NOW)).toBe("under a minute");
    expect(durationSince(null, NOW)).toBe("never");
  });
});

describe("manilaClock", () => {
  it("shows Manila time (UTC+8)", () => {
    expect(manilaClock("2026-12-26T13:48:00Z")).toBe("Dec 26, 9:48 PM");
    expect(manilaClock("2026-12-26T19:17:00Z")).toBe("Dec 27, 3:17 AM");
    expect(manilaClock(null)).toBe("—");
  });
});

describe("describeSchedule", () => {
  it("reads the schedules Norte uses", () => {
    expect(describeSchedule("* * * * *")).toEqual({ text: "Every minute", everyMs: MIN });
    expect(describeSchedule("*/10 * * * *")).toEqual({ text: "Every 10 minutes", everyMs: 10 * MIN });
    expect(describeSchedule("17 19 * * *").text).toBe("Daily at 3:17 AM Manila");
    expect(describeSchedule("0 19 * * *").text).toBe("Daily at 3:00 AM Manila");
    expect(describeSchedule("41 3 * * *").text).toBe("Daily at 11:41 AM Manila");
    expect(describeSchedule("0 16 * * *").text).toBe("Daily at 12:00 AM Manila");
  });
  it("shows an unusual schedule as written, with no expected interval", () => {
    expect(describeSchedule("0 9 * * 1")).toEqual({ text: "Schedule 0 9 * * 1 (UTC)", everyMs: null });
  });
});

describe("jobHealth", () => {
  it("is OK when the latest run worked on time", () => {
    expect(jobHealth(job(), NOW)).toEqual({ tone: "success", label: "OK" });
  });
  it("is failed when the latest run failed, with its message", () => {
    const h = jobHealth(job({ lastStatus: "failed", lastMessage: "ERROR: boom" }), NOW);
    expect(h.tone).toBe("danger");
    expect(h.detail).toContain("ERROR: boom");
  });
  it("is late after two missed runs plus slack, not before", () => {
    expect(jobHealth(job({ lastStartedAt: ago(3 * MIN) }), NOW).tone).toBe("success");
    expect(jobHealth(job({ lastStartedAt: ago(5 * MIN) }), NOW).label).toBe("Late");
    const daily = job({ schedule: "17 19 * * *", lastStartedAt: ago(30 * 60 * MIN) });
    expect(jobHealth(daily, NOW).tone).toBe("success");
    expect(jobHealth({ ...daily, lastStartedAt: ago(49 * 60 * MIN) }, NOW).label).toBe("Late");
  });
  it("says recovered when earlier runs failed but the latest worked", () => {
    const h = jobHealth(job({ failed24h: 2, runs24h: 1440 }), NOW);
    expect(h.label).toBe("Recovered");
    expect(h.detail).toBe("2 of 1440 runs failed in the last 24 hours; the latest run worked.");
  });
  it("reports paused, running and never-run jobs as such", () => {
    expect(jobHealth(job({ active: false }), NOW).label).toBe("Paused");
    expect(jobHealth(job({ lastStatus: "running" }), NOW).label).toBe("Running now");
    expect(jobHealth(job({ lastStartedAt: null, lastStatus: null }), NOW).label).toBe("No runs yet");
  });
  it("sorts problems first", () => {
    const sorted = sortJobs(
      [job({ name: "b-ok" }), job({ name: "a-late", lastStartedAt: ago(60 * MIN) }), job({ name: "c-failed", lastStatus: "failed" })],
      NOW,
    ).map((j) => j.name);
    expect(sorted).toEqual(["c-failed", "a-late", "b-ok"]);
  });
});

describe("pushHealth", () => {
  const base: PushStats = { waiting: 0, retrying: 0, oldestWaitingAt: null, sent24h: 10, noDevice24h: 0, gaveUp24h: 0 };
  it("is OK with nothing stuck or given up", () => {
    expect(pushHealth(base, NOW).tone).toBe("success");
    expect(pushHealth({ ...base, waiting: 3, oldestWaitingAt: ago(2 * MIN) }, NOW).tone).toBe("success");
  });
  it("flags a backlog older than 10 minutes", () => {
    const h = pushHealth({ ...base, waiting: 3, oldestWaitingAt: ago(11 * MIN) }, NOW);
    expect(h.label).toBe("Backing up");
    expect(h.detail).toBe("3 waiting; the oldest has waited 11 minutes.");
  });
  it("flags notifications that gave up", () => {
    expect(pushHealth({ ...base, gaveUp24h: 1 }, NOW).detail).toBe(
      "1 notification gave up after 5 tries in the last 24 hours.",
    );
  });
});

describe("paymentsHealth", () => {
  const run = { startedAt: ago(4 * MIN), finishedAt: ago(4 * MIN), checked: 0, mismatches: 0, error: null };
  const base: OnlineStats = { lastSweep: run, lastDaily: null, openFindings: 0, webhooks24h: {} };
  it("is OK after a recent clean sweep", () => {
    expect(paymentsHealth(base, NOW).tone).toBe("success");
  });
  it("says not started before the first sweep", () => {
    expect(paymentsHealth({ ...base, lastSweep: null }, NOW).label).toBe("Not started");
  });
  it("shows a failed check, a late sweep and open findings", () => {
    expect(paymentsHealth({ ...base, lastSweep: { ...run, error: "401" } }, NOW).tone).toBe("danger");
    expect(paymentsHealth({ ...base, lastSweep: { ...run, startedAt: ago(40 * MIN) } }, NOW).label).toBe("Late");
    expect(paymentsHealth({ ...base, openFindings: 2 }, NOW).detail).toBe("2 payment differences waiting on the Top-ups page.");
  });
});

describe("http", () => {
  it("words failures and health", () => {
    expect(httpFailureText({ at: ago(0), statusCode: 500, timedOut: false, error: null })).toBe("Answered 500");
    expect(httpFailureText({ at: ago(0), statusCode: null, timedOut: true, error: null })).toBe("Timed out");
    expect(httpHealth({ oldestKeptAt: null, calls: 0, failed: 0, latestFailures: [] }).label).toBe("No recent calls");
    expect(httpHealth({ oldestKeptAt: null, calls: 10, failed: 2, latestFailures: [] }).detail).toBe("2 of 10 calls failed.");
  });
});
