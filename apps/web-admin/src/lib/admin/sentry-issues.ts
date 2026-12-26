/**
 * F7.8 — Sentry problems for the Monitoring page. Pure: parsing and wording only; the fetch is in sentry.ts.
 *
 * Source: GET /api/0/organizations/{org}/issues/?project=…&statsPeriod=24h&groupStatsPeriod=24h&query=is:unresolved
 * &sort=date — unresolved problems seen in the last 24 hours, latest first. Events in the last 24 hours are the sum
 * of each problem's hourly `stats["24h"]`; "people affected" is Sentry's all-time `lifetime.userCount`. Counts the
 * API didn't give are shown as unknown, never as 0.
 */

export const SENTRY_ORG = "norte-wv";
export const SENTRY_PROJECT = "norte-mobile";
export const SENTRY_ISSUE_LIMIT = 25;

export type SentryEnvironment = "all" | "production";

export type SentryProblem = {
  id: string;
  shortId: string;
  title: string;
  /** Where in the app it happened (Sentry's culprit), when known. */
  where: string | null;
  kind: "crash" | "error" | "warning" | "other";
  /** Not caught by the app's own error handling. */
  unhandled: boolean;
  firstSeen: string;
  lastSeen: string;
  /** Null when Sentry sent no hourly stats. */
  events24h: number | null;
  /** All time; null when Sentry didn't say. */
  peopleAllTime: number | null;
  newIn24h: boolean;
  link: string;
};

export type SentryResult =
  | { state: "ok"; problems: SentryProblem[]; capped: boolean; readAt: string }
  | { state: "not_configured" }
  | { state: "error"; message: string };

/** Sentry's short reason from an error answer ({"detail": "..."}), cut to 200 characters; null if there isn't one. */
export function sentryReason(body: string): string | null {
  try {
    const parsed: unknown = JSON.parse(body);
    const detail = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>).detail : undefined;
    return typeof detail === "string" && detail.trim() !== "" ? detail.trim().slice(0, 200) : null;
  } catch {
    return null;
  }
}

/** What to tell the admin when Sentry says no, with Sentry's own reason when it gave one. */
export function sentryErrorMessage(status: number, reason: string | null): string {
  const said = reason ? ` Sentry said: "${reason}"` : "";
  if (status === 401) {
    return `Sentry didn't accept the token (401).${said} Check that SENTRY_API_TOKEN is the integration's token from its Tokens section, not the Client ID or Client Secret.`;
  }
  if (status === 403) {
    return `The token can't read problems (403).${said} Give the integration Issue & Event: Read and Project: Read, then save.`;
  }
  if (status === 404) return `Sentry couldn't find the norte-wv organization or the norte-mobile project (404).${said}`;
  return `Sentry answered ${status}.${said} Refresh to try again.`;
}

export function sentryIssuesUrl(base: string, env: SentryEnvironment): string {
  const params = new URLSearchParams({
    project: SENTRY_PROJECT,
    statsPeriod: "24h",
    groupStatsPeriod: "24h",
    query: "is:unresolved",
    sort: "date",
    limit: String(SENTRY_ISSUE_LIMIT),
  });
  if (env === "production") params.set("environment", "production");
  return `${base.replace(/\/+$/, "")}/api/0/organizations/${SENTRY_ORG}/issues/?${params.toString()}`;
}

type Json = Record<string, unknown>;

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

function nonNegInt(v: unknown): number | null {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isInteger(n) && n >= 0 ? n : null;
}

/** Sum of the hourly buckets, or null if any bucket is malformed (a partial sum would be wrong). */
export function sumStats(stats: unknown): number | null {
  if (!Array.isArray(stats)) return null;
  let total = 0;
  for (const bucket of stats) {
    if (!Array.isArray(bucket) || bucket.length < 2) return null;
    const n = nonNegInt(bucket[1]);
    if (n === null) return null;
    total += n;
  }
  return total;
}

function kindOf(level: string | null): SentryProblem["kind"] {
  if (level === "fatal") return "crash";
  if (level === "error") return "error";
  if (level === "warning") return "warning";
  return "other";
}

/** Problems Sentry returned, skipping (and counting) entries without the fields the page needs. */
export function parseSentryIssues(raw: unknown, now: Date): { problems: SentryProblem[]; skipped: number } {
  if (!Array.isArray(raw)) throw new Error("Sentry sent an unexpected answer.");
  const dayAgo = now.getTime() - 24 * 60 * 60 * 1000;
  const problems: SentryProblem[] = [];
  let skipped = 0;
  for (const item of raw) {
    if (item === null || typeof item !== "object") {
      skipped += 1;
      continue;
    }
    const i = item as Json;
    const id = str(i.id);
    const title = str(i.title);
    const firstSeen = str(i.firstSeen);
    const lastSeen = str(i.lastSeen);
    const link = str(i.permalink);
    if (!id || !title || !firstSeen || !lastSeen || !link || Number.isNaN(new Date(firstSeen).getTime())) {
      skipped += 1;
      continue;
    }
    const stats = i.stats && typeof i.stats === "object" ? (i.stats as Json)["24h"] : undefined;
    const lifetime = i.lifetime && typeof i.lifetime === "object" ? (i.lifetime as Json) : null;
    problems.push({
      id,
      shortId: str(i.shortId) ?? id,
      title,
      where: str(i.culprit),
      kind: kindOf(str(i.level)),
      unhandled: i.isUnhandled === true,
      firstSeen,
      lastSeen,
      events24h: sumStats(stats),
      peopleAllTime: lifetime ? nonNegInt(lifetime.userCount) : null,
      newIn24h: new Date(firstSeen).getTime() >= dayAgo,
      link,
    });
  }
  return { problems, skipped };
}

export const PROBLEM_KIND_LABEL: Record<SentryProblem["kind"], string> = {
  crash: "App crashed",
  error: "Error",
  warning: "Warning",
  other: "Problem",
};

/** The headline sentence over the list, e.g. "3 problems in the last 24 hours (1 new), 42 times in all." */
export function sentrySummary(problems: SentryProblem[], capped: boolean): string {
  if (problems.length === 0) return "No problems reported in the last 24 hours.";
  const n = problems.length;
  const fresh = problems.filter((p) => p.newIn24h).length;
  const known = problems.every((p) => p.events24h !== null);
  const events = problems.reduce((sum, p) => sum + (p.events24h ?? 0), 0);
  const head = `${capped ? "At least " : ""}${n} problem${n === 1 ? "" : "s"} in the last 24 hours`;
  const newPart = fresh > 0 ? ` (${fresh} new)` : "";
  const eventsPart = known && !capped ? `, ${events.toLocaleString("en-US")} time${events === 1 ? "" : "s"} in all` : "";
  return `${head}${newPart}${eventsPart}.`;
}
