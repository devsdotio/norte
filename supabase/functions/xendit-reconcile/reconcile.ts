/**
 * xendit-reconcile (F6.3): the sweep and the daily reconciliation. Called by pg_cron through
 * `xendit_reconcile_dispatch()` (20260104110000), never by an app.
 *
 *   POST {kind: "sweep"} | {kind: "daily", day?: "YYYY-MM-DD"}
 *   Authorization: Bearer <RECONCILE_SECRET>  → 200 {runId, checked, mismatches, errors}
 *
 * Sweep: every unpaid Xendit top-up older than 5 minutes, and every cancelled/expired/failed one from the last day
 * (`xendit_pending_for_sweep`, newest first), is fetched from Xendit and
 * settled with the fetched values, as the webhook would. It catches lost notifications.
 *
 * Daily, for the Manila day D (default: yesterday), D 00:00+08:00 to D+1 00:00+08:00:
 *   - a Xendit success whose top-up isn't approved → settled first (credits a cancelled/expired row that was paid);
 *     still not credited → `xendit_paid_not_credited` (no top-up id when Norte doesn't know the payment; a top-up in
 *     `review` gets only its `open_review` item; a `rejected` one is flagged, ops adjusts by hand);
 *   - an approved top-up paid that day that Xendit has no success for (and still doesn't when asked), unless the
 *     payment already has a `reversed` item → `credited_not_paid`;
 *   - Xendit's amount ≠ what Norte credited (`paid_amount_centavos` when set, else `amount_centavos`) → `amount_mismatch`;
 *   - a reversed / voided / refunded transaction → `reversed`;
 *   - every top-up in `review`, any date → `open_review`;
 *   - Xendit's fee for each matched success → `xendit_record_fee` (Norte's cost, never deducted).
 *
 * Every run opens a `xendit_reconciliation_runs` row and closes it, with counts and a short error text, whatever
 * fails. One failed call never stops the rest. Items are idempotent in SQL (one open item per kind and payment).
 *
 * Logs counts, kinds and payment request ids only: never tokens, keys or bodies.
 * No dependencies, like send-push: tested with `pnpm test:functions`.
 */

import { tokensMatch } from "../_shared/token.ts";
import {
  checkKey,
  getPaymentRequest,
  listPaymentTransactions,
  MAX_PAGES,
  type PaymentRequest,
  XenditError,
  type XenditEnv,
  type XenditTransaction,
} from "../_shared/xendit.ts";

export const FETCH_TIMEOUT_MS = 10_000;
/** Unpaid top-ups younger than this are left to the webhook. */
export const SWEEP_AGE_MINUTES = 5;
const SWEEP_AGE = `${SWEEP_AGE_MINUTES} minutes`;
/** Xendit and PostgREST calls in flight at once. */
export const CONCURRENCY = 5;
const PAGE_SIZE = 1000;
const ID_CHUNK = 100;
const TOPUP_COLUMNS = "id,status,amount_centavos,paid_amount_centavos,xendit_payment_request_id,paid_at,created_at";

/** Transaction statuses: Xendit's /transactions says SUCCESS; the others are accepted in case it changes. */
const SUCCESS = new Set(["SUCCESS", "SUCCEEDED", "COMPLETED"]);
const REVERSED = new Set(["REVERSED", "VOIDED", "REFUNDED"]);

export type ReconcileEnv = XenditEnv & {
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

type Topup = {
  id: string;
  status: string;
  amount_centavos: number;
  paid_amount_centavos: number | null;
  xendit_payment_request_id: string | null;
  paid_at: string | null;
  created_at: string;
};

/** What Norte credited for an approved top-up (see the amount_mismatch check). */
function creditedCentavos(t: Topup): number {
  return t.paid_amount_centavos != null ? Number(t.paid_amount_centavos) : Number(t.amount_centavos);
}

const TAG = "[xendit-reconcile]";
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

/** PostgREST with the service key; never throws. `status` 0 means no answer. */
async function rest(deps: ReconcileDeps, path: string, body?: unknown): Promise<Rest> {
  const key = deps.env.serviceRoleKey!;
  try {
    const res = await deps.fetch(`${deps.env.supabaseUrl}/rest/v1/${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        apikey: key,
        authorization: `Bearer ${key}`,
        accept: "application/json",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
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

const rpc = (deps: ReconcileDeps, name: string, body: unknown) => rest(deps, `rpc/${name}`, body);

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
    paymentRequestId: string | null,
    topupId: string | null,
    xenditCentavos: number | null,
    norteCentavos: number | null,
  ) {
    this.mismatches++;
    const res = await rpc(this.deps, "xendit_add_reconciliation_item", {
      p_run_id: this.id,
      p_kind: kind,
      p_payment_request_id: paymentRequestId,
      p_topup_id: topupId,
      p_xendit_amount_centavos: xenditCentavos,
      p_norte_amount_centavos: norteCentavos,
    });
    if (!res.ok) this.error(`item ${kind} ${paymentRequestId ?? topupId} ${res.status}`);
  }
}

function xenditReason(e: unknown): string {
  return `xendit ${e instanceof XenditError ? e.status : 0}`;
}

/** Fetch from Xendit, then settle with the fetched values. Returns settle's answer, or null after recording an error. */
async function fetchAndSettle(run: Run, paymentRequestId: string): Promise<string | null> {
  let payment: PaymentRequest;
  try {
    payment = await getPaymentRequest(run.deps, paymentRequestId);
  } catch (e) {
    run.error(`${xenditReason(e)} ${paymentRequestId}`);
    return null;
  }
  if (payment.id !== paymentRequestId) {
    run.error(`id mismatch ${paymentRequestId}`);
    return null;
  }
  const settled = await rpc(run.deps, "xendit_settle_topup", {
    p_payment_request_id: payment.id,
    p_status: payment.status,
    p_amount_centavos: payment.amountCentavos,
    p_currency: payment.currency,
    p_reference_id: payment.referenceId,
  });
  if (!settled.ok || typeof settled.body !== "string") {
    run.error(`settle ${settled.status} ${paymentRequestId}`);
    return null;
  }
  return settled.body;
}

// ---------------------------------------------------------------------------
// Sweep
// ---------------------------------------------------------------------------

async function sweep(run: Run): Promise<void> {
  const res = await rpc(run.deps, "xendit_pending_for_sweep", { p_older_than: SWEEP_AGE });
  if (!res.ok || !Array.isArray(res.body)) {
    run.error(`pending list ${res.status}`);
    return;
  }
  const ids = res.body
    .map((r) => (r && typeof r === "object" ? (r as Record<string, unknown>).payment_request_id : null))
    .filter((id): id is string => typeof id === "string" && id !== "");
  await forEachLimit(ids, CONCURRENCY, async (id) => {
    run.checked.add(id);
    const outcome = await fetchAndSettle(run, id);
    if (outcome === "review") run.mismatches++;
  });
}

// ---------------------------------------------------------------------------
// Daily
// ---------------------------------------------------------------------------

/** Every page of a PostgREST list of Xendit top-ups, or null after recording an error. */
async function readTopups(run: Run, filter: string): Promise<Topup[] | null> {
  const all: Topup[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const path =
      `rider_credit_topups?method=eq.xendit&${filter}&select=${TOPUP_COLUMNS}` +
      `&order=id&limit=${PAGE_SIZE}&offset=${page * PAGE_SIZE}`;
    const res = await rest(run.deps, path);
    if (!res.ok || !Array.isArray(res.body)) {
      run.error(`top-up list ${res.status}`);
      return null;
    }
    all.push(...(res.body as Topup[]));
    if (res.body.length < PAGE_SIZE) return all;
  }
  run.error(`more than ${MAX_PAGES} pages of top-ups`);
  return null;
}

/** PostgREST `in.(…)` value; ids that would need escaping are left out (settle still sees them as unknown). */
const SAFE_ID = /^[A-Za-z0-9_-]+$/;
function inList(ids: string[]): string {
  return encodeURIComponent(`in.(${ids.map((id) => `"${id}"`).join(",")})`);
}

async function topupsByPaymentRequest(run: Run, ids: string[]): Promise<Topup[] | null> {
  const safe = ids.filter((id) => SAFE_ID.test(id));
  const all: Topup[] = [];
  for (let i = 0; i < safe.length; i += ID_CHUNK) {
    const rows = await readTopups(run, `xendit_payment_request_id=${inList(safe.slice(i, i + ID_CHUNK))}`);
    if (!rows) return null;
    all.push(...rows);
  }
  return all;
}

async function recordFee(run: Run, paymentRequestId: string, feeCentavos: number) {
  const res = await rpc(run.deps, "xendit_record_fee", {
    p_payment_request_id: paymentRequestId,
    p_fee_centavos: feeCentavos,
  });
  if (!res.ok) run.error(`fee ${res.status} ${paymentRequestId}`);
}

async function daily(run: Run, start: string, end: string): Promise<void> {
  const { deps } = run;

  // Xendit's side. A failed list is recorded; the open reviews are still listed below.
  let transactions: XenditTransaction[] | null = null;
  try {
    transactions = await listPaymentTransactions(deps, start, end);
  } catch (e) {
    run.error(`${xenditReason(e)} transaction list`);
  }

  if (transactions) {
    const byPayment = new Map<string, XenditTransaction[]>();
    for (const t of transactions) {
      if (!t.paymentRequestId) continue; // not a payment request (another product on the account)
      const list = byPayment.get(t.paymentRequestId) ?? [];
      list.push(t);
      byPayment.set(t.paymentRequestId, list);
    }

    // Norte's side: paid that day, or named by Xendit that day.
    const paid = await readTopups(
      run,
      `paid_at=gte.${encodeURIComponent(start)}&paid_at=lt.${encodeURIComponent(end)}`,
    );
    const named = await topupsByPaymentRequest(run, [...byPayment.keys()]);
    if (paid && named) {
      const topups = new Map<string, Topup>();
      for (const t of [...paid, ...named]) {
        if (t.xendit_payment_request_id) topups.set(t.xendit_payment_request_id, t);
      }
      await compare(run, byPayment, topups);
    }
  }

  // Open reviews, any date.
  const reviews = await readTopups(run, "status=eq.review");
  for (const t of reviews ?? []) {
    run.checked.add(t.xendit_payment_request_id ?? t.id);
    await run.item("open_review", t.xendit_payment_request_id, t.id, t.paid_amount_centavos, t.amount_centavos);
  }
}

async function compare(run: Run, byPayment: Map<string, XenditTransaction[]>, topups: Map<string, Topup>) {
  /** Payments with a `reversed` item: not also flagged `credited_not_paid`. */
  const reversedIds = new Set<string>();

  // Every payment Xendit listed.
  await forEachLimit([...byPayment.entries()], CONCURRENCY, async ([id, txs]) => {
    run.checked.add(id);
    let topup = topups.get(id) ?? null;
    const success = txs.find((t) => SUCCESS.has(t.status.toUpperCase()));
    const reversed = txs.find((t) => REVERSED.has(t.status.toUpperCase()));

    if (reversed) {
      reversedIds.add(id);
      await run.item("reversed", id, topup?.id ?? null, reversed.amountCentavos, topup?.amount_centavos ?? null);
    }
    if (!success) return;

    // Xendit charged the fee whether or not Norte credited the payment, and this day's run is the only one that sees
    // the transaction: record it for every payment Norte knows, before any branching.
    let feeRecorded = false;
    const fee = async () => {
      if (feeRecorded) return;
      feeRecorded = true;
      await recordFee(run, id, success.feeCentavos);
    };
    if (topup) await fee();

    // A payment in review is handled there (its `open_review` item is written below), not flagged twice.
    if (topup?.status === "review") return;

    if (topup?.status !== "approved") {
      const outcome = await fetchAndSettle(run, id);
      if (outcome !== null && outcome !== "unknown") await fee(); // a row Norte didn't have when it read
      if (outcome === "review") return; // settle sent it to review just now: `open_review` below
      let credited = outcome === "credited";
      if (outcome === "unchanged" && topup) {
        // Approved (or sent to review) since it was read?
        const now = await topupsByPaymentRequest(run, [id]);
        if (now?.[0]?.status === "review") return;
        if (now?.[0]?.status === "approved") {
          topup = now[0];
          credited = true;
        }
      }
      if (!credited) {
        await run.item(
          "xendit_paid_not_credited",
          id,
          outcome === "unknown" ? null : topup?.id ?? null,
          success.amountCentavos,
          outcome === "unknown" ? null : topup?.amount_centavos ?? null,
        );
        return;
      }
    }
    if (!topup) return;

    // Credited rows only, against what Norte credited. Settle credits `amount_centavos` only when Xendit's amount
    // equals it (and then copies it into `paid_amount_centavos`); ops resolving a review credits
    // `paid_amount_centavos`, which may differ from what was asked. So the credited figure is
    // `paid_amount_centavos` when set, else `amount_centavos`.
    const credited = creditedCentavos(topup);
    if (success.amountCentavos !== credited) {
      await run.item("amount_mismatch", id, topup.id, success.amountCentavos, credited);
    }
  });

  // Every credit Norte gave that day that Xendit has no success for.
  const missing = [...topups.values()].filter(
    (t) =>
      t.status === "approved" &&
      t.xendit_payment_request_id &&
      !reversedIds.has(t.xendit_payment_request_id) &&
      !(byPayment.get(t.xendit_payment_request_id) ?? []).some((x) => SUCCESS.has(x.status.toUpperCase())),
  );
  await forEachLimit(missing, CONCURRENCY, async (t) => {
    const id = t.xendit_payment_request_id!;
    run.checked.add(id);
    // Paid just before the day began (the list is by Xendit's time): ask Xendit before flagging it.
    try {
      const payment = await getPaymentRequest(run.deps, id);
      if (payment.id === id && payment.status === "SUCCEEDED") return;
    } catch (e) {
      if (!(e instanceof XenditError && e.status === 404)) {
        run.error(`${xenditReason(e)} ${id}`);
        return;
      }
    }
    await run.item("credited_not_paid", id, t.id, null, t.amount_centavos);
  });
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
  // Only finished Manila days: today's (or a future) list would be incomplete. YYYY-MM-DD compares as text.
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

  const opened = await rpc(deps, "xendit_open_reconciliation_run", {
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
    if (job.kind === "sweep") await sweep(run);
    else await daily(run, period.start, period.end);
  } catch {
    run.error("unexpected failure");
  } finally {
    const closed = await rpc(deps, "xendit_close_reconciliation_run", {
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
