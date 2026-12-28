import type { HttpStats, JobRun, PushStats, ReconcileRun, OnlineStats } from "./monitoring-format";

/** F7.8: one live read of admin_monitoring_snapshot() (20260109090000). */
export type MonitoringSnapshot = {
  /** Database time of the read. */
  asOf: string;
  jobs: JobRun[];
  push: PushStats;
  payments: OnlineStats;
  /** Null when pg_net isn't installed. */
  http: HttpStats | null;
};

class SnapshotShapeError extends Error {
  constructor(field: string) {
    super(`The monitoring snapshot is missing or has a bad "${field}".`);
  }
}

type Json = Record<string, unknown>;

function obj(v: unknown, field: string): Json {
  if (v === null || typeof v !== "object" || Array.isArray(v)) throw new SnapshotShapeError(field);
  return v as Json;
}
function count(v: unknown, field: string): number {
  const n = typeof v === "string" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 0) throw new SnapshotShapeError(field);
  return n;
}
function time(v: unknown, field: string): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== "string" || Number.isNaN(new Date(v).getTime())) throw new SnapshotShapeError(field);
  return v;
}
function text(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

function run(v: unknown, field: string): ReconcileRun | null {
  if (v === null || v === undefined) return null;
  const r = obj(v, field);
  const startedAt = time(r.started_at, `${field}.started_at`);
  if (!startedAt) throw new SnapshotShapeError(`${field}.started_at`);
  return {
    startedAt,
    finishedAt: time(r.finished_at, `${field}.finished_at`),
    checked: count(r.checked, `${field}.checked`),
    mismatches: count(r.mismatches, `${field}.mismatches`),
    error: text(r.error),
  };
}

/**
 * Checks every field instead of trusting the shape: a value that isn't what the page expects stops the page with an
 * error, rather than showing a wrong or zero number.
 */
export function parseMonitoringSnapshot(raw: unknown): MonitoringSnapshot {
  const s = obj(raw, "snapshot");
  const asOf = time(s.as_of, "as_of");
  if (!asOf) throw new SnapshotShapeError("as_of");

  if (!Array.isArray(s.jobs)) throw new SnapshotShapeError("jobs");
  const jobs: JobRun[] = s.jobs.map((item, i) => {
    const j = obj(item, `jobs[${i}]`);
    const name = text(j.name);
    const schedule = text(j.schedule);
    if (!name || !schedule || typeof j.active !== "boolean") throw new SnapshotShapeError(`jobs[${i}]`);
    return {
      name,
      schedule,
      active: j.active,
      lastStatus: text(j.last_status),
      lastStartedAt: time(j.last_started_at, `jobs[${i}].last_started_at`),
      lastFinishedAt: time(j.last_finished_at, `jobs[${i}].last_finished_at`),
      lastMessage: text(j.last_message),
      runs24h: count(j.runs_24h, `jobs[${i}].runs_24h`),
      failed24h: count(j.failed_24h, `jobs[${i}].failed_24h`),
      lastFailedAt: time(j.last_failed_at, `jobs[${i}].last_failed_at`),
      lastFailureMessage: text(j.last_failure_message),
    };
  });

  const p = obj(s.push, "push");
  const push: PushStats = {
    waiting: count(p.waiting, "push.waiting"),
    retrying: count(p.retrying, "push.retrying"),
    oldestWaitingAt: time(p.oldest_waiting_at, "push.oldest_waiting_at"),
    sent24h: count(p.sent_24h, "push.sent_24h"),
    noDevice24h: count(p.no_device_24h, "push.no_device_24h"),
    gaveUp24h: count(p.gave_up_24h, "push.gave_up_24h"),
  };

  const x = obj(s.payments, "payments");
  const hooks = obj(x.webhooks_24h, "payments.webhooks_24h");
  const webhooks24h: Record<string, number> = {};
  for (const [outcome, n] of Object.entries(hooks)) webhooks24h[outcome] = count(n, `payments.webhooks_24h.${outcome}`);
  const payments: OnlineStats = {
    lastSweep: run(x.last_sweep, "payments.last_sweep"),
    lastDaily: run(x.last_daily, "payments.last_daily"),
    openFindings: count(x.open_findings, "payments.open_findings"),
    webhooks24h,
  };

  let http: HttpStats | null = null;
  if (s.http !== null && s.http !== undefined) {
    const h = obj(s.http, "http");
    if (!Array.isArray(h.latest_failures)) throw new SnapshotShapeError("http.latest_failures");
    http = {
      oldestKeptAt: time(h.oldest_kept_at, "http.oldest_kept_at"),
      calls: count(h.calls, "http.calls"),
      failed: count(h.failed, "http.failed"),
      latestFailures: h.latest_failures.map((item, i) => {
        const f = obj(item, `http.latest_failures[${i}]`);
        const at = time(f.at, `http.latest_failures[${i}].at`);
        if (!at) throw new SnapshotShapeError(`http.latest_failures[${i}].at`);
        return {
          at,
          statusCode: f.status_code === null || f.status_code === undefined ? null : count(f.status_code, "status_code"),
          timedOut: f.timed_out === true,
          error: text(f.error),
        };
      }),
    };
  }

  return { asOf, jobs, push, payments, http };
}

/** Supabase dashboard pages for function logs the snapshot can't show (they need an account-wide token). */
export function supabaseLogLinks(): { name: string; href: string }[] {
  const ref = projectRef();
  if (!ref) return [];
  return ["send-sms", "kyc-upload", "delete-account", "send-push", "purge-photos", "paymongo-webhook", "paymongo-topup", "paymongo-reconcile"].map(
    (name) => ({ name, href: `https://supabase.com/dashboard/project/${ref}/functions/${name}/logs` }),
  );
}

export function projectRef(url = process.env.NEXT_PUBLIC_SUPABASE_URL): string | null {
  if (!url) return null;
  try {
    const host = new URL(url).hostname;
    const m = /^([a-z0-9]{20})\.supabase\.co$/.exec(host);
    return m ? m[1]! : null;
  } catch {
    return null;
  }
}
