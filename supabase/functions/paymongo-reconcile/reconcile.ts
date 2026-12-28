/**
 * paymongo-reconcile (F6.3, ADR-066): the sweep and the daily reconciliation. Called by pg_cron through
 * `payment_reconcile_dispatch()` (20260111090000), never by an app.
 *
 *   POST {kind: "sweep"} | {kind: "daily", day?: "YYYY-MM-DD"}
 *   Authorization: Bearer <RECONCILE_SECRET>  → 200 {runId, checked, mismatches, errors}
 *
 * Sweep (every 10 minutes): every PayMongo checkout not yet closed at PayMongo (`payment_pending_for_sweep`: unpaid
 * ones older than 5 minutes, and every cancelled / expired / failed one) is fetched and settled with what PayMongo
 * says, as the webhook would. It catches lost notifications, and credits a payment made after Norte closed the row.
 * A PayMongo session never expires on its own, so one that is past its expiry, or no longer pending at Norte, is
 * expired at PayMongo here (POST …/expire) and then settled as EXPIRED, which marks it closed. PayMongo refuses to
 * expire a session that is paid or has a payment in progress: it is fetched again and settled, or left for the next
 * sweep; one still in progress a day after Norte's expiry is reported as an error. PayMongo answering 404 for a
 * session (a key of another account or mode) closes it as GONE (pending → expired) with an `unknown_at_provider`
 * finding; a session PayMongo calls paid whose payment can't be read gets a `paid_not_credited` finding, never credit.
 *
 * Daily, for the Manila day D (default: yesterday), D 00:00+08:00 to D+1 00:00+08:00
 * (`payment_topups_for_daily`):
 *   - every PayMongo top-up credited that day is fetched again:
 *       no paid payment any more (or PayMongo doesn't know it) → `credited_not_paid`;
 *       refunded → `reversed`;
 *       PayMongo's amount ≠ what Norte credited → `amount_mismatch`;
 *       PayMongo's fee → `payment_record_fee` when Norte has none yet (Norte's cost, never deducted);
 *   - every top-up in `review`, any date → `open_review`.
 * (A paid session Norte didn't credit is the sweep's job: it is never closed until settled.)
 *
 * Every run opens a `payment_reconciliation_runs` row and closes it, with counts and a short error text, whatever
 * fails. One failed call never stops the rest. Items are idempotent in SQL (one open item per kind and payment).
 *
 * Logs counts, kinds and session ids only: never secrets, keys or bodies.
 * No dependencies, like send-push: tested with `pnpm test:functions`.
 */

import { tokensMatch } from "../_shared/token.ts";
import {
  type CheckoutSession,
  checkKey,
  expireCheckoutSession,
  getCheckoutSession,
  PaymongoError,
  type PaymongoEnv,
  sessionOutcome,
} from "../_shared/paymongo.ts";

export const FETCH_TIMEOUT_MS = 10_000;
/** Unpaid top-ups younger than this are left to the webhook. */
export const SWEEP_AGE_MINUTES = 5;
const SWEEP_AGE = `${SWEEP_AGE_MINUTES} minutes`;
/** PayMongo and PostgREST calls in flight at once. */
export const CONCURRENCY = 5;

export type ReconcileEnv = PaymongoEnv & {
  reconcileSecret?: string;
  supabaseUrl?: string;
  serviceRoleKey?: string;
};

export type ReconcileDeps = {
  env: ReconcileEnv;
  fetch: typeof fetch;
  log: (message: string) => void;
  now?: () => Date;
};

type SweepRow = { topup_id: string; provider_payment_id: string; status: string; expires_at: string | null };
type DailyRow = {
  topup_id: string;
  provider_payment_id: string;
  status: string;
  credited_centavos: number;
  fee_centavos: number | null;
};

const TAG = "[paymongo-reconcile]";
const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000; // Asia/Manila has no daylight saving.

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/** Yesterday's date in Manila, as YYYY-MM-DD, whatever the host's time zone. */
export function manilaYesterday(now: Date): string {
  const manila = new Date(now.getTime() + MANILA_OFFSET_MS);
  manila.setUTCDate(manila.getUTCDate() - 1);
  return manila.toISOString().slice(0, 10);
}

/** [D 00:00+08:00, D+1 00:00+08:00) as UTC ISO strings. */
export function manilaDayWindow(day: string): { start: string; end: string } {
  const start = Date.parse(`${day}T00:00:00.000Z`) - MANILA_OFFSET_MS;
  return { start: new Date(start).toISOString(), end: new Date(start + 24 * 60 * 60 * 1000).toISOString() };
}

function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const t = Date.parse(`${value}T00:00:00.000Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === value;
}

type Rest = { ok: boolean; status: number; body: unknown };

/** PostgREST RPC with the service key; never throws. `status` 0 means no answer. */
async function rpc(deps: ReconcileDeps, name: string, body: unknown): Promise<Rest> {
  const key = deps.env.serviceRoleKey!;
  try {
    const res = await deps.fetch(`${deps.env.supabaseUrl}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: {
        apikey: key,
        authorization: `Bearer ${key}`,
        accept: "application/json",
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const raw = await res.text();
    let parsed: unknown = null;
    if (raw) {
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = null;
      }
    }
    return { ok: res.ok, status: res.status, body: parsed };
  } catch {
    return { ok: false, status: 0, body: null };
  }
}

/** Runs `fn` over `items`, at most `limit` at a time. `fn` must not throw (failures are recorded by the caller). */
async function forEachLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/** One run's counters. `errors` holds short reasons, never bodies. */
class Run {
  checked = new Set<string>();
  mismatches = 0;
  errors: string[] = [];
  readonly deps: ReconcileDeps;
  readonly id: string;

  constructor(deps: ReconcileDeps, id: string) {
    this.deps = deps;
    this.id = id;
  }

  error(reason: string) {
    this.errors.push(reason);
    this.deps.log(`${TAG} ${reason}`);
  }

  errorText(): string | null {
    if (this.errors.length === 0) return null;
    const unique = [...new Set(this.errors)].slice(0, 5).join("; ");
    const n = this.errors.length;
    return `${n} error${n === 1 ? "" : "s"}: ${unique}`.slice(0, 1000);
  }

  async item(
    kind: string,
    paymentId: string | null,
    topupId: string | null,
    providerCentavos: number | null,
    norteCentavos: number | null,
  ) {
    this.mismatches++;
    const res = await rpc(this.deps, "payment_add_reconciliation_item", {
      p_run_id: this.id,
      p_kind: kind,
      p_provider_payment_id: paymentId,
      p_topup_id: topupId,
      p_provider_amount_centavos: providerCentavos,
      p_norte_amount_centavos: norteCentavos,
    });
    if (!res.ok) this.error(`item ${kind} ${paymentId ?? topupId} ${res.status}`);
  }
}

function reason(e: unknown): string {
  return `paymongo ${e instanceof PaymongoError ? e.status : 0}`;
}

function rows<T>(body: unknown, key: keyof T): T[] {
  if (!Array.isArray(body)) return [];
  return body.filter(
    (r): r is T => !!r && typeof r === "object" && typeof (r as Record<string, unknown>)[key as string] === "string",
  );
}

/** Settle with what a fetched session says. Returns settle's answer, or null after recording an error. */
async function settle(run: Run, session: CheckoutSession, status = sessionOutcome(session)): Promise<string | null> {
  const res = await rpc(run.deps, "payment_settle_topup", {
    p_provider_payment_id: session.id,
    p_status: status,
    p_amount_centavos: session.paid?.amountCentavos ?? null,
    p_currency: session.paid?.currency ?? null,
    p_reference_id: session.referenceNumber,
    p_charge_id: session.paid?.id ?? null,
    p_paid_via: session.paid?.via ?? null,
    p_fee_centavos: session.paid?.feeCentavos ?? null,
  });
  if (!res.ok || typeof res.body !== "string") {
    run.error(`settle ${res.status} ${session.id}`);
    return null;
  }
  return res.body;
}

/** The session, "gone" when PayMongo doesn't know it (404), or null after recording an error. */
async function fetchSession(run: Run, id: string): Promise<CheckoutSession | "gone" | null> {
  try {
    const session = await getCheckoutSession(run.deps, id);
    if (session.id !== id) {
      run.error(`id mismatch ${id}`);
      return null;
    }
    return session;
  } catch (e) {
    if (e instanceof PaymongoError && e.status === 404) return "gone";
    run.error(`${reason(e)} ${id}`);
    return null;
  }
}

/** Settle a fetched session in the sweep: paid, refunded, expired, or flagged when its payment can't be read. */
async function settleFetched(run: Run, row: SweepRow, session: CheckoutSession): Promise<void> {
  if (session.paidUnreadable) {
    run.error(`paid but unreadable ${session.id}`);
    await run.item("paid_not_credited", session.id, row.topup_id, null, null);
    return;
  }
  const outcome = await settle(run, session);
  if (outcome === "review") run.mismatches++;
}

/** A day after Norte's expiry a payment still "in progress" at PayMongo is worth a look. */
const IN_PROGRESS_ALARM_MS = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Sweep
// ---------------------------------------------------------------------------

async function sweepOne(run: Run, row: SweepRow, now: Date): Promise<void> {
  const id = row.provider_payment_id;
  run.checked.add(id);
  const session = await fetchSession(run, id);
  if (!session) return;
  if (session === "gone") {
    // Not at this PayMongo account or mode: close it so the sweep stops asking, and tell ops.
    const res = await rpc(run.deps, "payment_settle_topup", {
      p_provider_payment_id: id,
      p_status: "GONE",
      p_amount_centavos: null,
      p_currency: null,
      p_reference_id: null,
    });
    if (!res.ok || typeof res.body !== "string") run.error(`settle ${res.status} ${id}`);
    await run.item("unknown_at_provider", id, row.topup_id, null, null);
    return;
  }

  // Paid, or already expired at PayMongo: settle what it says (paid is credited even after Norte closed the row).
  if (session.paid || session.paidUnreadable || session.status === "expired") {
    await settleFetched(run, row, session);
    return;
  }

  // Still open at PayMongo. Leave it while Norte still offers it; otherwise close it at PayMongo.
  const pastExpiry = row.expires_at !== null && Date.parse(row.expires_at) <= now.getTime();
  if (row.status === "pending" && !pastExpiry) return;

  try {
    const expired = await expireCheckoutSession(run.deps, id);
    if (expired.id !== id) {
      run.error(`id mismatch ${id}`);
      return;
    }
    // Norte's row: pending → expired; cancelled / failed stay; the session is marked closed. Only when PayMongo
    // really says so: an answer still open is left for the next sweep.
    if (sessionOutcome(expired) === "PENDING" && !expired.paidUnreadable) {
      run.deps.log(`${TAG} ${id} still open after expire: next sweep`);
      return;
    }
    await settleFetched(run, row, expired);
  } catch (e) {
    if (!(e instanceof PaymongoError && e.status === 400)) {
      run.error(`${reason(e)} expire ${id}`);
      return;
    }
    // 400: paid or expired meanwhile, or a payment in progress. Ask again.
    const again = await fetchSession(run, id);
    if (!again || again === "gone") {
      if (again === "gone") run.error(`gone after expire ${id}`);
      return;
    }
    if (again.paid || again.paidUnreadable || again.status === "expired") {
      await settleFetched(run, row, again);
      return;
    }
    const overdue = row.expires_at !== null && now.getTime() - Date.parse(row.expires_at) > IN_PROGRESS_ALARM_MS;
    if (overdue) run.error(`payment in progress for over a day ${id}`);
    else run.deps.log(`${TAG} ${id} has a payment in progress: next sweep`);
  }
}

async function sweep(run: Run, now: Date): Promise<void> {
  const res = await rpc(run.deps, "payment_pending_for_sweep", { p_older_than: SWEEP_AGE });
  if (!res.ok || !Array.isArray(res.body)) {
    run.error(`pending list ${res.status}`);
    return;
  }
  await forEachLimit(rows<SweepRow>(res.body, "provider_payment_id"), CONCURRENCY, (row) => sweepOne(run, row, now));
}

// ---------------------------------------------------------------------------
// Daily
// ---------------------------------------------------------------------------

async function dailyOne(run: Run, row: DailyRow): Promise<void> {
  const id = row.provider_payment_id;
  run.checked.add(id);
  if (row.status === "review") {
    await run.item("open_review", id, row.topup_id, null, Number(row.credited_centavos));
    return;
  }
  if (row.status !== "approved") return;

  let session: CheckoutSession;
  try {
    session = await getCheckoutSession(run.deps, id);
  } catch (e) {
    if (e instanceof PaymongoError && e.status === 404) {
      await run.item("credited_not_paid", id, row.topup_id, null, Number(row.credited_centavos));
      return;
    }
    run.error(`${reason(e)} ${id}`);
    return;
  }
  if (session.id !== id) {
    run.error(`id mismatch ${id}`);
    return;
  }
  const credited = Number(row.credited_centavos);
  if (!session.paid) {
    await run.item("credited_not_paid", id, row.topup_id, null, credited);
    return;
  }
  if (session.paid.refunded) {
    await run.item("reversed", id, row.topup_id, session.paid.amountCentavos, credited);
  }
  if (session.paid.amountCentavos !== credited) {
    await run.item("amount_mismatch", id, row.topup_id, session.paid.amountCentavos, credited);
  }
  if (row.fee_centavos === null && session.paid.feeCentavos !== null) {
    const res = await rpc(run.deps, "payment_record_fee", {
      p_provider_payment_id: id,
      p_fee_centavos: session.paid.feeCentavos,
    });
    if (!res.ok) run.error(`fee ${res.status} ${id}`);
  }
}

async function daily(run: Run, start: string, end: string): Promise<void> {
  const res = await rpc(run.deps, "payment_topups_for_daily", { p_from: start, p_to: end });
  if (!res.ok || !Array.isArray(res.body)) {
    run.error(`daily list ${res.status}`);
    return;
  }
  await forEachLimit(rows<DailyRow>(res.body, "provider_payment_id"), CONCURRENCY, (row) => dailyOne(run, row));
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

type Job = { kind: "sweep" } | { kind: "daily"; day: string };

function readJob(body: unknown, now: Date): Job | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  if (b.kind === "sweep") return { kind: "sweep" };
  if (b.kind !== "daily") return null;
  if (b.day === undefined || b.day === null) return { kind: "daily", day: manilaYesterday(now) };
  // Only finished Manila days. YYYY-MM-DD compares as text.
  return isDay(b.day) && b.day <= manilaYesterday(now) ? { kind: "daily", day: b.day } : null;
}

export async function handleReconcile(request: Request, deps: ReconcileDeps): Promise<Response> {
  const { env } = deps;
  if (!env.reconcileSecret) {
    deps.log(`${TAG} not configured: RECONCILE_SECRET missing`);
    return json({ error: "not configured" }, 500);
  }
  const keyProblem = checkKey(env);
  if (keyProblem || !env.supabaseUrl || !env.serviceRoleKey) {
    deps.log(`${TAG} not configured: ${keyProblem ?? "SUPABASE_URL or the service key missing"}`);
    return json({ error: "not configured" }, 500);
  }
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const header = request.headers.get("authorization") ?? "";
  const offered = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : null;
  if (offered === null || !(await tokensMatch(offered, env.reconcileSecret))) {
    deps.log(`${TAG} wrong or missing bearer`);
    return json({ error: "Unauthorized." }, 401);
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return json({ error: "Body is not JSON." }, 400);
  }
  const now = deps.now?.() ?? new Date();
  const job = readJob(payload, now);
  if (!job) return json({ error: 'Body must be {kind:"sweep"} or {kind:"daily", day?: "YYYY-MM-DD"}.' }, 400);

  const period =
    job.kind === "daily"
      ? manilaDayWindow(job.day)
      : { start: new Date(now.getTime() - SWEEP_AGE_MINUTES * 60 * 1000).toISOString(), end: now.toISOString() };

  const opened = await rpc(deps, "payment_open_reconciliation_run", {
    p_kind: job.kind,
    p_period_start: period.start,
    p_period_end: period.end,
  });
  if (!opened.ok || typeof opened.body !== "string") {
    deps.log(`${TAG} ${job.kind} could not open a run: ${opened.status}`);
    return json({ error: "Could not open a reconciliation run." }, 500);
  }

  const run = new Run(deps, opened.body);
  try {
    if (job.kind === "sweep") await sweep(run, now);
    else await daily(run, period.start, period.end);
  } catch {
    run.error("unexpected failure");
  } finally {
    const closed = await rpc(deps, "payment_close_reconciliation_run", {
      p_run_id: run.id,
      p_checked: run.checked.size,
      p_mismatches: run.mismatches,
      p_error: run.errorText(),
    });
    if (!closed.ok) deps.log(`${TAG} ${job.kind} ${run.id} close failed: ${closed.status}`);
  }

  deps.log(
    `${TAG} ${job.kind} ${run.id}: checked ${run.checked.size}, mismatches ${run.mismatches}, errors ${run.errors.length}`,
  );
  return json({ runId: run.id, checked: run.checked.size, mismatches: run.mismatches, errors: run.errors.length });
}
