import Link from "next/link";
import { ExternalLink } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardTitle } from "@/components/ui/card";
import { EmptyState, Notice } from "@/components/ui/notice";
import { TableFrame, tableBody, tableHead } from "@/components/ui/table";
import {
  JOB_INFO,
  WEBHOOK_OUTCOME_LABEL,
  describeSchedule,
  durationSince,
  httpFailureText,
  httpHealth,
  jobHealth,
  manilaClock,
  plural,
  pushHealth,
  sortJobs,
  timeAgo,
  paymentsHealth,
  type Health,
  type HttpStats,
  type JobRun,
  type PushStats,
  type OnlineStats,
} from "@/lib/admin/monitoring-format";
import {
  PROBLEM_KIND_LABEL,
  sentrySummary,
  type SentryEnvironment,
  type SentryResult,
} from "@/lib/admin/sentry-issues";

function HealthBadge({ health }: { health: Health }) {
  return <Badge tone={health.tone}>{health.label}</Badge>;
}

function SectionHead({ title, health, children }: { title: string; health?: Health; children?: React.ReactNode }) {
  return (
    <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
      <CardTitle>{title}</CardTitle>
      <div className="flex items-center gap-2">
        {children}
        {health ? <HealthBadge health={health} /> : null}
      </div>
    </div>
  );
}

function Fact({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl bg-surface-lavender px-4 py-3 shadow-well">
      <p className="text-xs font-semibold text-ink-muted">{label}</p>
      <p className="mt-0.5 text-lg font-semibold text-ink">{value}</p>
      {hint ? <p className="text-xs text-ink-muted">{hint}</p> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ Sentry */

export function AppProblems({ result, env }: { result: SentryResult; env: SentryEnvironment }) {
  const tab = (value: SentryEnvironment, label: string) => (
    <Link
      href={value === "all" ? "/monitoring" : "/monitoring?env=production"}
      aria-current={env === value ? "page" : undefined}
      className={
        env === value
          ? "rounded-full bg-info px-3 py-1 text-xs font-semibold text-white"
          : "rounded-full px-3 py-1 text-xs font-semibold text-ink-muted hover:bg-surface-muted"
      }
    >
      {label}
    </Link>
  );

  return (
    <Card className="mb-4">
      <SectionHead title="App problems">
        <nav aria-label="Which builds" className="flex gap-1">
          {tab("all", "All builds")}
          {tab("production", "Store builds only")}
        </nav>
      </SectionHead>
      <p className="mb-3 text-xs text-ink-muted">
        Crashes and errors from the Norte app on riders&apos; and customers&apos; phones, from Sentry. Unresolved problems
        seen in the last 24 hours, latest first. Phone numbers, names and locations are removed on the phone before
        anything is sent.
      </p>

      {result.state === "not_configured" ? (
        <Notice tone="info" title="Sentry isn't connected to this page yet">
          Add a read-only Sentry token as <code>SENTRY_API_TOKEN</code> in Vercel (Settings → Environment Variables), then
          redeploy. Until then, see problems at{" "}
          <a className="font-semibold underline" href="https://norte-wv.sentry.io/issues/" target="_blank" rel="noreferrer">
            norte-wv.sentry.io
          </a>
          .
        </Notice>
      ) : result.state === "error" ? (
        <Notice tone="danger" title="Couldn't read Sentry, so no numbers are shown">
          {result.message}
        </Notice>
      ) : (
        <>
          <p className="text-sm font-semibold text-ink">{sentrySummary(result.problems, result.capped)}</p>
          <p className="text-xs text-ink-muted">Read from Sentry at {manilaClock(result.readAt)} Manila.</p>
          {result.problems.length === 0 ? (
            <EmptyState art="verified" title="Nothing to fix">New crashes and errors show up here within a minute or two.</EmptyState>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {result.problems.map((p) => (
                <li key={p.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={p.kind === "crash" ? "danger" : p.kind === "error" ? "warning" : "neutral"}>
                        {PROBLEM_KIND_LABEL[p.kind]}
                      </Badge>
                      {p.newIn24h ? <Badge tone="accent">New today</Badge> : null}
                      {p.unhandled ? <span className="text-xs text-ink-muted">Not caught by the app</span> : null}
                    </div>
                    <p className="mt-1 break-words text-sm font-semibold text-ink">{p.title}</p>
                    <p className="text-xs text-ink-muted">
                      {p.where ? `In ${p.where} · ` : ""}
                      {p.events24h === null ? "times in the last 24 hours unknown" : `${plural(p.events24h, "time")} in the last 24 hours`}
                      {" · "}
                      {p.peopleAllTime === null ? "people affected unknown" : `${plural(p.peopleAllTime, "person", "people")} affected so far`}
                      {" · "}last seen {timeAgo(p.lastSeen, new Date(result.readAt))}
                    </p>
                  </div>
                  <a
                    href={p.link}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-info-ink underline"
                  >
                    {p.shortId} <ExternalLink aria-hidden className="h-3 w-3" />
                  </a>
                </li>
              ))}
            </ul>
          )}
          {result.capped ? (
            <p className="mt-2 text-xs text-ink-muted">
              Showing the latest {result.problems.length}. See the rest in Sentry.
            </p>
          ) : null}
        </>
      )}
    </Card>
  );
}

/* -------------------------------------------------------------------- jobs */

export function BackgroundJobs({ jobs, asOf }: { jobs: JobRun[]; asOf: string }) {
  const now = new Date(asOf);
  const sorted = sortJobs(jobs, now);
  const attention = sorted.filter((j) => {
    const t = jobHealth(j, now).tone;
    return t === "danger" || t === "warning";
  }).length;

  return (
    <Card className="mb-4">
      <SectionHead
        title="Background jobs"
        health={
          jobs.length === 0
            ? { tone: "warning", label: "None found" }
            : attention > 0
              ? { tone: "warning", label: `${attention} need a look` }
              : { tone: "success", label: "All OK" }
        }
      />
      <p className="mb-1 text-xs text-ink-muted">
        The scheduled tasks the database runs by itself. Times are from the database&apos;s own run history (kept 14 days).
      </p>
      {jobs.length === 0 ? (
        <EmptyState title="No scheduled jobs found">The database reported no scheduled jobs.</EmptyState>
      ) : (
        <TableFrame minWidth={760} label="Background jobs">
          <thead className={tableHead}>
            <tr>
              <th>Job</th>
              <th>Runs</th>
              <th>Last run</th>
              <th>Last 24 hours</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody className={tableBody}>
            {sorted.map((j) => {
              const info = JOB_INFO[j.name];
              const health = jobHealth(j, now);
              return (
                <tr key={j.name} className="align-top">
                  <td className="max-w-xs">
                    <p className="font-semibold">{info?.title ?? j.name}</p>
                    <p className="text-xs text-ink-muted">{info?.what ?? "No description for this job yet."}</p>
                  </td>
                  <td className="whitespace-nowrap text-xs">{describeSchedule(j.schedule).text}</td>
                  <td className="whitespace-nowrap text-xs">
                    {j.lastStartedAt ? (
                      <>
                        <p>{timeAgo(j.lastStartedAt, now)}</p>
                        <p className="text-ink-muted">{manilaClock(j.lastStartedAt)}</p>
                      </>
                    ) : (
                      "No run in 14 days"
                    )}
                  </td>
                  <td className="whitespace-nowrap text-xs">
                    {plural(j.runs24h, "run")}
                    {j.failed24h > 0 ? <p className="font-semibold text-danger">{plural(j.failed24h, "failure")}</p> : null}
                  </td>
                  <td className="max-w-xs text-xs">
                    <HealthBadge health={health} />
                    {health.detail ? <p className="mt-1 break-words text-ink-muted">{health.detail}</p> : null}
                    {health.tone !== "danger" && j.lastFailedAt ? (
                      <p className="mt-1 break-words text-ink-muted">
                        Last failure {timeAgo(j.lastFailedAt, now)}
                        {j.lastFailureMessage ? `: ${j.lastFailureMessage}` : ""}
                      </p>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </TableFrame>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------- push */

export function Notifications({ push, asOf }: { push: PushStats; asOf: string }) {
  const now = new Date(asOf);
  const health = pushHealth(push, now);
  return (
    <Card>
      <SectionHead title="Push notifications" health={health} />
      <p className="mb-3 text-xs text-ink-muted">Job, status and top-up notifications sent to phones.</p>
      {health.detail ? <p className="mb-3 text-sm text-ink">{health.detail}</p> : null}
      <div className="grid grid-cols-2 gap-3">
        <Fact
          label="Waiting to send"
          value={push.waiting.toLocaleString("en-US")}
          hint={push.oldestWaitingAt ? `oldest ${timeAgo(push.oldestWaitingAt, now)}` : "none waiting"}
        />
        <Fact label="Retrying" value={push.retrying.toLocaleString("en-US")} hint="after a failed try" />
        <Fact label="Sent" value={push.sent24h.toLocaleString("en-US")} hint="last 24 hours" />
        <Fact label="No phone to send to" value={push.noDevice24h.toLocaleString("en-US")} hint="last 24 hours" />
        <Fact label="Gave up after 5 tries" value={push.gaveUp24h.toLocaleString("en-US")} hint="last 24 hours" />
      </div>
    </Card>
  );
}

/* --------------------------------------------------------------- payments */

export function Payments({ stats, asOf }: { stats: OnlineStats; asOf: string }) {
  const now = new Date(asOf);
  const health = paymentsHealth(stats, now);
  const hooks = Object.entries(stats.webhooks24h).sort((a, b) => b[1] - a[1]);
  const run = (label: string, r: OnlineStats["lastSweep"], cadence: string) => (
    <Fact
      label={label}
      value={r ? timeAgo(r.startedAt, now) : "Not run yet"}
      hint={
        r
          ? r.error
            ? `failed: ${r.error}`
            : `${plural(r.checked, "payment")} checked, ${plural(r.mismatches, "difference")}`
          : cadence
      }
    />
  );
  return (
    <Card>
      <SectionHead title="Online payments (PayMongo)" health={health} />
      <p className="mb-3 text-xs text-ink-muted">The automatic checks on rider top-ups paid online through PayMongo.</p>
      {health.detail ? <p className="mb-3 text-sm text-ink">{health.detail}</p> : null}
      <div className="grid grid-cols-2 gap-3">
        {run("Last check of waiting payments", stats.lastSweep, "runs every 10 minutes")}
        {run("Last daily check", stats.lastDaily, "runs daily at 3:00 AM Manila")}
        <Fact label="Differences to resolve" value={stats.openFindings.toLocaleString("en-US")} hint="on the Top-ups page" />
      </div>
      <h3 className="mb-1 mt-4 text-sm font-semibold text-ink">Payment messages from PayMongo, last 24 hours</h3>
      {hooks.length === 0 ? (
        <p className="text-sm text-ink-muted">None received.</p>
      ) : (
        <ul className="text-sm text-ink">
          {hooks.map(([outcome, n]) => (
            <li key={outcome} className="flex justify-between border-b border-line py-1 last:border-0">
              <span>{WEBHOOK_OUTCOME_LABEL[outcome] ?? outcome}</span>
              <span className="font-semibold">{n.toLocaleString("en-US")}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs">
        <Link href="/topups" className="font-semibold underline">
          Open Top-ups
        </Link>
      </p>
    </Card>
  );
}

/* ------------------------------------------------------------------- http */

export function BackendCalls({
  http,
  asOf,
  logLinks,
}: {
  http: HttpStats | null;
  asOf: string;
  logLinks: { name: string; href: string }[];
}) {
  const now = new Date(asOf);
  return (
    <Card className="mt-4">
      <SectionHead title="Backend functions" health={http ? httpHealth(http) : undefined} />
      <p className="mb-3 text-xs text-ink-muted">
        Calls the database makes to Norte&apos;s server functions (notifications, photo and KYC clean-up, payment checks).
        The database keeps these answers for a few hours only.
      </p>
      {http === null ? (
        <p className="text-sm text-ink-muted">This database doesn&apos;t record these calls.</p>
      ) : (
        <>
          <p className="text-sm text-ink">
            {http.calls === 0
              ? "No calls recorded right now."
              : `${plural(http.calls, "call")} in the last ${durationSince(http.oldestKeptAt, now)}, ${plural(http.failed, "failure")}.`}
          </p>
          {http.latestFailures.length > 0 ? (
            <ul className="mt-2 text-sm">
              {http.latestFailures.map((f, i) => (
                <li key={`${f.at}-${i}`} className="border-b border-line py-1 last:border-0">
                  <span className="font-semibold text-danger">{httpFailureText(f)}</span>{" "}
                  <span className="text-xs text-ink-muted">
                    {timeAgo(f.at, now)} · {manilaClock(f.at)}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      )}
      {logLinks.length > 0 ? (
        <>
          <h3 className="mb-1 mt-4 text-sm font-semibold text-ink">Full function logs (Supabase)</h3>
          <p className="mb-2 text-xs text-ink-muted">
            Sign-in codes, KYC uploads and account deletions run from the app, not the database, so their logs are only in
            Supabase.
          </p>
          <ul className="flex flex-wrap gap-2">
            {logLinks.map((l) => (
              <li key={l.name}>
                <a
                  href={l.href}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-full bg-surface-lavender px-3 py-1 text-xs font-semibold text-ink shadow-chip hover:bg-surface-muted"
                >
                  {l.name} <ExternalLink aria-hidden className="h-3 w-3" />
                </a>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </Card>
  );
}
