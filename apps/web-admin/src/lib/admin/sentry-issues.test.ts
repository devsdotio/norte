import { describe, expect, it } from "vitest";

import {
  parseSentryIssues,
  sentryErrorMessage,
  sentryIssuesUrl,
  sentryReason,
  sentrySummary,
  sumStats,
} from "./sentry-issues";

const NOW = new Date("2026-12-26T13:00:00Z");

function issue(over: Record<string, unknown> = {}) {
  return {
    id: "101",
    shortId: "NORTE-MOBILE-1",
    title: "TypeError: Cannot read property 'lat' of undefined",
    culprit: "app/(customer)/request",
    level: "error",
    isUnhandled: true,
    firstSeen: "2026-12-26T10:00:00Z",
    lastSeen: "2026-12-26T12:50:00Z",
    permalink: "https://norte-wv.sentry.io/issues/101/",
    count: "999",
    userCount: 99,
    lifetime: { count: "999", userCount: 4 },
    stats: { "24h": [[1798270000, 2], [1798273600, 3]] },
    ...over,
  };
}

describe("sentryIssuesUrl", () => {
  it("asks for this project's unresolved problems in the last 24 hours, latest first", () => {
    const url = new URL(sentryIssuesUrl("https://us.sentry.io/", "all"));
    expect(url.pathname).toBe("/api/0/organizations/norte-wv/issues/");
    expect(url.searchParams.get("project")).toBe("norte-mobile");
    expect(url.searchParams.get("statsPeriod")).toBe("24h");
    expect(url.searchParams.get("groupStatsPeriod")).toBe("24h");
    expect(url.searchParams.get("query")).toBe("is:unresolved");
    expect(url.searchParams.get("sort")).toBe("date");
    expect(url.searchParams.has("environment")).toBe(false);
  });
  it("adds the production filter only when asked", () => {
    expect(new URL(sentryIssuesUrl("https://us.sentry.io", "production")).searchParams.get("environment")).toBe("production");
  });
});

describe("sumStats", () => {
  it("adds the hourly buckets", () => {
    expect(sumStats([[1, 2], [2, 3], [3, 0]])).toBe(5);
    expect(sumStats([])).toBe(0);
  });
  it("gives up on any bad bucket rather than show a partial total", () => {
    expect(sumStats([[1, 2], [2, "x"]])).toBeNull();
    expect(sumStats([[1, -1]])).toBeNull();
    expect(sumStats(undefined)).toBeNull();
  });
});

describe("parseSentryIssues", () => {
  it("takes events from the 24-hour buckets and people from the lifetime count", () => {
    const { problems, skipped } = parseSentryIssues([issue()], NOW);
    expect(skipped).toBe(0);
    expect(problems[0]).toMatchObject({
      id: "101",
      shortId: "NORTE-MOBILE-1",
      kind: "error",
      unhandled: true,
      events24h: 5,
      peopleAllTime: 4,
      newIn24h: true,
      where: "app/(customer)/request",
    });
  });
  it("keeps unknown counts unknown", () => {
    const [p] = parseSentryIssues([issue({ stats: undefined, lifetime: undefined })], NOW).problems;
    expect(p?.events24h).toBeNull();
    expect(p?.peopleAllTime).toBeNull();
  });
  it("marks fatal as a crash and older problems as not new", () => {
    const [p] = parseSentryIssues([issue({ level: "fatal", firstSeen: "2026-12-20T10:00:00Z" })], NOW).problems;
    expect(p?.kind).toBe("crash");
    expect(p?.newIn24h).toBe(false);
  });
  it("counts entries it can't read instead of guessing", () => {
    expect(parseSentryIssues([issue(), { id: "2" }, null], NOW)).toMatchObject({ skipped: 2 });
    expect(() => parseSentryIssues({ detail: "nope" }, NOW)).toThrow();
  });
});

describe("sentrySummary", () => {
  it("states the window, the new ones and the total", () => {
    const { problems } = parseSentryIssues(
      [issue(), issue({ id: "102", firstSeen: "2026-12-01T00:00:00Z", stats: { "24h": [[1, 1]] } })],
      NOW,
    );
    expect(sentrySummary(problems, false)).toBe("2 problems in the last 24 hours (1 new), 6 times in all.");
  });
  it("says 'at least' and drops the total when the list was cut off", () => {
    const { problems } = parseSentryIssues([issue()], NOW);
    expect(sentrySummary(problems, true)).toBe("At least 1 problem in the last 24 hours (1 new).");
  });
  it("drops the total when any count is unknown", () => {
    const { problems } = parseSentryIssues([issue({ stats: undefined })], NOW);
    expect(sentrySummary(problems, false)).toBe("1 problem in the last 24 hours (1 new).");
  });
  it("says so plainly when there are none", () => {
    expect(sentrySummary([], false)).toBe("No problems reported in the last 24 hours.");
  });
});

describe("Sentry error answers", () => {
  it("reads Sentry's reason and nothing else", () => {
    expect(sentryReason('{"detail":"Invalid token"}')).toBe("Invalid token");
    expect(sentryReason("<html>oops</html>")).toBeNull();
    expect(sentryReason('{"detail":""}')).toBeNull();
  });
  it("says what to check for each refusal", () => {
    expect(sentryErrorMessage(401, "Invalid token")).toBe(
      'Sentry didn\'t accept the token (401). Sentry said: "Invalid token" Check that SENTRY_API_TOKEN is the integration\'s token from its Tokens section, not the Client ID or Client Secret.',
    );
    expect(sentryErrorMessage(403, null)).toContain("Issue & Event: Read and Project: Read");
    expect(sentryErrorMessage(404, null)).toContain("norte-wv");
    expect(sentryErrorMessage(502, null)).toBe("Sentry answered 502. Refresh to try again.");
  });
});
