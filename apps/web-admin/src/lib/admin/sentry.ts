import "server-only";

import { assertAdmin } from "@/lib/admin/session";

import {
  SENTRY_ISSUE_LIMIT,
  sentryErrorMessage,
  sentryReason,
  parseSentryIssues,
  sentryIssuesUrl,
  type SentryEnvironment,
  type SentryResult,
} from "./sentry-issues";

/** Sentry's US region, where the norte-wv organization lives. */
const DEFAULT_SENTRY_API = "https://us.sentry.io";

/**
 * F7.8: unresolved problems seen in the last 24 hours, read live from Sentry (no cache).
 * Needs SENTRY_API_TOKEN (server-only, read scopes: event:read, project:read) in the admin's environment.
 */
export async function fetchSentryProblems(env: SentryEnvironment): Promise<SentryResult> {
  await assertAdmin();
  const token = process.env.SENTRY_API_TOKEN?.trim();
  if (!token) return { state: "not_configured" };

  const url = sentryIssuesUrl(process.env.SENTRY_API_URL?.trim() || DEFAULT_SENTRY_API, env);
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return { state: "error", message: "Couldn't reach Sentry. Refresh to try again." };
  }
  if (!response.ok) {
    const reason = sentryReason(await response.text().catch(() => ""));
    return { state: "error", message: sentryErrorMessage(response.status, reason) };
  }

  try {
    const now = new Date();
    const { problems, skipped } = parseSentryIssues(await response.json(), now);
    if (skipped > 0) {
      return { state: "error", message: `Sentry sent ${skipped} problem(s) the page couldn't read, so none are shown.` };
    }
    return { state: "ok", problems, capped: problems.length >= SENTRY_ISSUE_LIMIT, readAt: now.toISOString() };
  } catch {
    return { state: "error", message: "Sentry sent an answer the page couldn't read." };
  }
}
