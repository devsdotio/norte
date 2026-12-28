/**
 * F7.8 — plain-language wording for the Monitoring page. Pure functions: every sentence is computed from the snapshot
 * values and the time of the read, so the page never says more than the data does.
 */
import type { UiTone } from "@norte/shared";

import { PILOT_TIME_ZONE } from "./dashboard-series";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Manila is UTC+8 all year (no daylight saving). */
const MANILA_OFFSET_MIN = 8 * 60;

export type Health = { tone: UiTone; label: string; detail?: string };

/* ------------------------------------------------------------------ times */

/** "just now", "5 minutes ago", "3 hours ago", "2 days ago"; "in 4 minutes" for a time ahead of `now`. */
export function timeAgo(iso: string | null | undefined, now: Date): string {
  if (!iso) return "never";
  const at = new Date(iso).getTime();
  if (Number.isNaN(at)) return "unknown time";
  const diff = now.getTime() - at;
  const ahead = diff < 0;
  const ms = Math.abs(diff);
  if (ms < 45_000) return "just now";
  const [n, unit] =
    ms < HOUR ? [Math.round(ms / MINUTE), "minute"] : ms < DAY ? [Math.round(ms / HOUR), "hour"] : [Math.round(ms / DAY), "day"];
  const amount = `${n} ${unit}${n === 1 ? "" : "s"}`;
  return ahead ? `in ${amount}` : `${amount} ago`;
}

/** How long since `iso`: "20 minutes", "3 hours" ("under a minute" when very recent). */
export function durationSince(iso: string | null | undefined, now: Date): string {
  const ago = timeAgo(iso, now);
  if (ago === "just now") return "under a minute";
  return ago.endsWith(" ago") ? ago.slice(0, -4) : ago;
}

/** "Dec 26, 9:48 PM" in Manila time. */
export function manilaClock(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: PILOT_TIME_ZONE,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
}

/* --------------------------------------------------------------- schedules */

export type ScheduleText = { text: string; /** Expected gap between runs, when the schedule is regular. */ everyMs: number | null };

function clock(minutesOfDay: number): string {
  const m = ((minutesOfDay % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  const min = m % 60;
  const suffix = h < 12 ? "AM" : "PM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(min).padStart(2, "0")} ${suffix}`;
}

/** pg_cron schedules (UTC) in words, Manila time for daily jobs. Anything else is shown as written. */
export function describeSchedule(schedule: string): ScheduleText {
  const s = schedule.trim();
  if (s === "* * * * *") return { text: "Every minute", everyMs: MINUTE };
  const everyN = /^\*\/(\d{1,2}) \* \* \* \*$/.exec(s);
  if (everyN) {
    const n = Number(everyN[1]);
    if (n >= 1 && n <= 59) return { text: `Every ${n} minutes`, everyMs: n * MINUTE };
  }
  const daily = /^(\d{1,2}) (\d{1,2}) \* \* \*$/.exec(s);
  if (daily) {
    const minute = Number(daily[1]);
    const hour = Number(daily[2]);
    if (minute <= 59 && hour <= 23) {
      return { text: `Daily at ${clock(hour * 60 + minute + MANILA_OFFSET_MIN)} Manila`, everyMs: DAY };
    }
  }
  return { text: `Schedule ${s} (UTC)`, everyMs: null };
}

/* -------------------------------------------------------------------- jobs */

/** What each scheduled job is for, in words. Jobs not listed show their own name. */
export const JOB_INFO: Record<string, { title: string; what: string }> = {
  "expire-job-offers": {
    title: "Expire fastest-rider offers",
    what: "Closes offers riders didn't answer in time, so the customer's request moves to the next rider.",
  },
  "expire-stale-rider-confirms": {
    title: "Expire unanswered rider picks",
    what: "Puts a request back to waiting when the picked rider didn't confirm within the time limit.",
  },
  "expire-stale-jobs": {
    title: "Job timeouts",
    what: "Gives back jobs a rider left untouched for 30 minutes, cancels requests no rider took in 2 hours, and sets idle riders offline.",
  },
  "push-dispatch": { title: "Send notifications", what: "Sends waiting push notifications to phones." },
  "push-purge": { title: "Clean up sent notifications", what: "Deletes notification records finished more than 7 days ago." },
  "expire-customer-vouchers": { title: "Expire vouchers", what: "Marks customer vouchers past their end date as expired." },
  "purge-delivery-quotes": { title: "Clean up fare quotes", what: "Deletes old delivery fee quotes." },
  "payment-sweep": {
    title: "Check waiting GCash payments",
    what: "Asks PayMongo about checkouts not closed yet, so a lost webhook can't leave a rider uncredited, and closes ones that ended.",
  },
  "payment-daily": {
    title: "Daily payment check",
    what: "Checks yesterday's credited payments against PayMongo and lists any difference on the Top-ups page.",
  },
  "photo-purge": { title: "Remove old order photos", what: "Removes order and chat photos 90 days after the errand ended." },
  "kyc-purge": { title: "Remove old rider KYC", what: "Removes KYC files and details 12 months after a rider was deactivated." },
  "cron-history-purge": { title: "Clean up job history", what: "Keeps the last 14 days of this job history." },
};

export type JobRun = {
  name: string;
  schedule: string;
  active: boolean;
  lastStatus: string | null;
  lastStartedAt: string | null;
  lastFinishedAt: string | null;
  lastMessage: string | null;
  runs24h: number;
  failed24h: number;
  lastFailedAt: string | null;
  lastFailureMessage: string | null;
};

const RUNNING = new Set(["starting", "running", "sending", "connecting"]);
/** Slack on top of two missed runs before a job counts as late. */
const LATE_SLACK_MS = 2 * MINUTE;

export function jobHealth(job: JobRun, now: Date): Health {
  if (!job.active) return { tone: "neutral", label: "Paused", detail: "This job is switched off." };
  if (!job.lastStartedAt) {
    return { tone: "warning", label: "No runs yet", detail: "No run is recorded in the last 14 days." };
  }
  if (job.lastStatus === "failed") {
    return {
      tone: "danger",
      label: "Last run failed",
      detail: `Failed ${timeAgo(job.lastStartedAt, now)}${job.lastMessage ? `: ${job.lastMessage}` : "."}`,
    };
  }
  if (job.lastStatus && RUNNING.has(job.lastStatus)) {
    return { tone: "info", label: "Running now", detail: `Started ${timeAgo(job.lastStartedAt, now)}.` };
  }
  const { everyMs, text } = describeSchedule(job.schedule);
  const sinceLast = now.getTime() - new Date(job.lastStartedAt).getTime();
  if (everyMs !== null && sinceLast > everyMs * 2 + LATE_SLACK_MS) {
    return {
      tone: "warning",
      label: "Late",
      detail: `Last ran ${timeAgo(job.lastStartedAt, now)}, but it should run ${text.toLowerCase()}.`,
    };
  }
  if (job.failed24h > 0) {
    return {
      tone: "warning",
      label: "Recovered",
      detail: `${job.failed24h} of ${job.runs24h} runs failed in the last 24 hours; the latest run worked.`,
    };
  }
  return { tone: "success", label: "OK" };
}

/** The jobs needing a look first (failed, late, no runs), then the rest by name. */
export function sortJobs(jobs: JobRun[], now: Date): JobRun[] {
  const rank: Record<UiTone, number> = { danger: 0, warning: 1, info: 2, accent: 3, neutral: 4, success: 5 };
  return [...jobs].sort(
    (a, b) => rank[jobHealth(a, now).tone] - rank[jobHealth(b, now).tone] || a.name.localeCompare(b.name),
  );
}

/* ------------------------------------------------------------------- push */

export type PushStats = {
  waiting: number;
  retrying: number;
  oldestWaitingAt: string | null;
  sent24h: number;
  noDevice24h: number;
  gaveUp24h: number;
};

/** Notifications waiting longer than this mean sending is stuck (push-dispatch runs every minute). */
export const PUSH_BACKLOG_MS = 10 * MINUTE;

export function pushHealth(p: PushStats, now: Date): Health {
  if (p.oldestWaitingAt && now.getTime() - new Date(p.oldestWaitingAt).getTime() > PUSH_BACKLOG_MS) {
    return {
      tone: "danger",
      label: "Backing up",
      detail: `${p.waiting} waiting; the oldest has waited ${durationSince(p.oldestWaitingAt, now)}.`,
    };
  }
  if (p.gaveUp24h > 0) {
    return {
      tone: "warning",
      label: "Some not delivered",
      detail: `${p.gaveUp24h} notification${p.gaveUp24h === 1 ? "" : "s"} gave up after 5 tries in the last 24 hours.`,
    };
  }
  return { tone: "success", label: "OK" };
}

/* --------------------------------------------------------------- payments */

export type ReconcileRun = {
  startedAt: string;
  finishedAt: string | null;
  checked: number;
  mismatches: number;
  error: string | null;
};

export type OnlineStats = {
  lastSweep: ReconcileRun | null;
  lastDaily: ReconcileRun | null;
  openFindings: number;
  /** Webhook events received in the last 24 hours, by outcome. */
  webhooks24h: Record<string, number>;
};

/** The sweep runs every 10 minutes; past this it has missed two. */
const SWEEP_LATE_MS = 25 * MINUTE;

export function paymentsHealth(x: OnlineStats, now: Date): Health {
  if (!x.lastSweep) return { tone: "neutral", label: "Not started", detail: "No payment check has run yet." };
  if (x.lastSweep.error) return { tone: "danger", label: "Check failed", detail: x.lastSweep.error };
  if (x.lastDaily?.error) return { tone: "danger", label: "Daily check failed", detail: x.lastDaily.error };
  if (now.getTime() - new Date(x.lastSweep.startedAt).getTime() > SWEEP_LATE_MS) {
    return { tone: "warning", label: "Late", detail: `The last payment check ran ${timeAgo(x.lastSweep.startedAt, now)}.` };
  }
  if (x.openFindings > 0) {
    return {
      tone: "warning",
      label: "Needs a look",
      detail: `${x.openFindings} payment difference${x.openFindings === 1 ? "" : "s"} waiting on the Top-ups page.`,
    };
  }
  return { tone: "success", label: "OK" };
}

/** Webhook outcomes in words; unlisted outcomes keep their code. */
/** Outcomes recorded by paymongo-webhook (webhook.ts) and payment_settle_topup (20260111090000). */
export const WEBHOOK_OUTCOME_LABEL: Record<string, string> = {
  credited: "Paid and credited to a rider",
  review: "Held for review (amount or reference didn't match)",
  failed: "Payment failed",
  expired: "Payment link expired",
  cancelled: "Payment cancelled",
  unchanged: "Already handled before",
  unknown: "Not a Norte payment (ignored)",
  ignored: "Event type Norte doesn't use",
  error: "Couldn't process; PayMongo retries it",
  not_processed: "Not processed yet",
};

/* ------------------------------------------------------------------- http */

export type HttpFailure = { at: string; statusCode: number | null; timedOut: boolean; error: string | null };
export type HttpStats = { oldestKeptAt: string | null; calls: number; failed: number; latestFailures: HttpFailure[] };

export function httpFailureText(f: HttpFailure): string {
  if (f.timedOut) return "Timed out";
  if (f.error) return f.error;
  return f.statusCode !== null ? `Answered ${f.statusCode}` : "Failed";
}

export function httpHealth(h: HttpStats): Health {
  if (h.calls === 0) return { tone: "neutral", label: "No recent calls" };
  if (h.failed > 0) {
    return { tone: "warning", label: `${h.failed} failed`, detail: `${h.failed} of ${h.calls} calls failed.` };
  }
  return { tone: "success", label: "OK" };
}

/** Plural helper for counts in sentences. */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}
