import Link from "next/link";
import { RefreshCw } from "lucide-react";

import { AdminHeader } from "@/components/admin/header";
import { AppProblems, BackendCalls, BackgroundJobs, Notifications, Payments } from "@/components/monitoring/sections";
import { buttonClass } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { fetchMonitoringSnapshot, type MonitoringSnapshot } from "@/lib/admin/monitoring";
import { jobHealth, manilaClock } from "@/lib/admin/monitoring-format";
import { supabaseLogLinks } from "@/lib/admin/monitoring-snapshot";
import { fetchSentryProblems } from "@/lib/admin/sentry";
import type { SentryEnvironment, SentryResult } from "@/lib/admin/sentry-issues";
import { friendlyAdminError } from "@/lib/friendly-error";

/** Every visit reads Sentry and the database again: nothing on this page is cached. */
export const dynamic = "force-dynamic";

export default async function MonitoringPage({
  searchParams,
}: {
  searchParams: Promise<{ env?: string | string[] }>;
}) {
  const params = await searchParams;
  const env: SentryEnvironment = params.env === "production" ? "production" : "all";

  // Separate reads: Sentry being down doesn't hide the database checks, and the other way round.
  const [dbRead, sentryRead] = await Promise.allSettled([fetchMonitoringSnapshot(), fetchSentryProblems(env)]);
  let snapshot: MonitoringSnapshot | null = null;
  let dbError: string | null = null;
  if (dbRead.status === "fulfilled") snapshot = dbRead.value;
  else dbError = friendlyAdminError(dbRead.reason, "We couldn't read the database checks. Refresh the page to try again.");
  const sentry: SentryResult =
    sentryRead.status === "fulfilled"
      ? sentryRead.value
      : { state: "error", message: "Couldn't read Sentry. Refresh to try again." };

  const now = snapshot ? new Date(snapshot.asOf) : null;
  const jobsNeedingLook =
    snapshot && now
      ? snapshot.jobs.filter((j) => ["danger", "warning"].includes(jobHealth(j, now).tone)).length
      : null;
  const refreshHref = env === "production" ? "/monitoring?env=production" : "/monitoring";

  return (
    <>
      <AdminHeader
        section="Admin"
        title="Monitoring"
        actions={
          <Link href={refreshHref} prefetch={false} className={buttonClass("outline", "sm")}>
            <RefreshCw aria-hidden className="h-4 w-4" /> Refresh
          </Link>
        }
        stats={[
          {
            label: "App problems",
            value: sentry.state === "ok" ? `${sentry.capped ? "≥" : ""}${sentry.problems.length}` : "—",
            note: sentry.state === "ok" ? "last 24 hours" : sentry.state === "not_configured" ? "Sentry not connected" : "couldn't read Sentry",
            tone: sentry.state === "ok" && sentry.problems.length > 0 ? "accent" : "default",
          },
          {
            label: "Jobs needing a look",
            value: jobsNeedingLook === null ? "—" : String(jobsNeedingLook),
            note: snapshot ? `of ${snapshot.jobs.length} scheduled jobs` : "couldn't read the database",
            tone: jobsNeedingLook ? "accent" : "default",
          },
          {
            label: "Notifications waiting",
            value: snapshot ? snapshot.push.waiting.toLocaleString("en-US") : "—",
            note: "right now",
          },
          {
            label: "Checked at",
            value: snapshot ? manilaClock(snapshot.asOf) : "—",
            note: "Manila time, database clock",
          },
        ]}
      />

      <p className="mb-4 text-sm text-ink-muted">
        Everything here is read live when the page opens, straight from Sentry and the database. Nothing is stored or
        estimated: when a source can&apos;t be read, the page says so instead of showing a number.
      </p>

      <AppProblems result={sentry} env={env} />

      {dbError || !snapshot ? (
        <Notice tone="danger" title="Couldn't read the database checks, so no numbers are shown">
          {dbError ?? "No data came back."}
        </Notice>
      ) : (
        <>
          <BackgroundJobs jobs={snapshot.jobs} asOf={snapshot.asOf} />
          <div className="grid gap-4 xl:grid-cols-2">
            <Notifications push={snapshot.push} asOf={snapshot.asOf} />
            <Payments stats={snapshot.payments} asOf={snapshot.asOf} />
          </div>
          <BackendCalls http={snapshot.http} asOf={snapshot.asOf} logLinks={supabaseLogLinks()} />
        </>
      )}
    </>
  );
}
