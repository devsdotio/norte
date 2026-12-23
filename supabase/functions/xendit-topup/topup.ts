/**
 * xendit-topup (F6.3): starts a rider's GCash top-up through Xendit.
 *
 *   POST {amountCentavos} with the rider's JWT → 200 {topupId, checkoutUrl} or 4xx/5xx {error}.
 *
 * 1. `rider_start_xendit_topup` runs **as the rider** (their Authorization header + the anon key): it checks the
 *    rider, the switch and the limits, and returns the unpaid row (an existing one on a re-tap of the same amount).
 * 2. A row with a checkout already is returned as it is. Otherwise Xendit is asked for a GCash payment request,
 *    with `Idempotency-key` = the row's `xendit_reference_id`, so a second call for the same row gets the same
 *    request back.
 * 3. `xendit_attach_payment_request` (service key) stores the request id, checkout URL and expiry; the row is then
 *    re-read as the rider and its checkout returned only if it is still pending.
 *
 * Xendit failing → `xendit_mark_start_failed` (a short generic reason: the rider can read it) and 502.
 * Another call already attaching the same row (a double tap: attach says `already attached`, or Xendit answers 409
 * for the shared Idempotency-key) → the row is re-read as the rider; it never ends `failed` from here.
 *
 * Logs ids and statuses only. No dependencies, like send-push: tested with `pnpm test:functions`.
 */

import { checkKey, createGcashPaymentRequest, XenditError, type XenditEnv } from "../_shared/xendit.ts";

export const FETCH_TIMEOUT_MS = 10_000;
export const DESCRIPTION = "Norte commission credit";

export const ERRORS = {
  amount: "Enter an amount.",
  unauthorized: "Unauthorized.",
  xendit: "GCash isn't answering. Try again in a minute.",
  settingUp: "Your GCash payment is still being set up. Try again in a few seconds.",
  ended: "That payment has ended. Tap Pay with GCash to start again.",
  generic: "Something went wrong starting your payment. Try again.",
} as const;

export type TopupEnv = XenditEnv & {
  supabaseUrl?: string;
  serviceRoleKey?: string;
  /** Sent as `apikey` with the rider's JWT, so PostgREST runs the call as the rider. */
  anonKey?: string;
  /** Where Xendit sends the rider back: `${returnBaseUrl}/pay/return?topup=<id>&status=…`. */
  returnBaseUrl?: string;
};

export type TopupDeps = {
  env: TopupEnv;
  fetch: typeof fetch;
  log: (message: string) => void;
};

type TopupRow = {
  id: string;
  status: string;
  xendit_reference_id: string | null;
  xendit_payment_request_id: string | null;
  checkout_url: string | null;
  expires_at: string | null;
  amount_centavos: number;
};

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const TAG = "[xendit-topup]";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "content-type": "application/json" },
  });
}

type Rest = { ok: boolean; status: number; body: unknown };

/** PostgREST call; never throws. `status` 0 means no answer. */
async function rest(
  deps: TopupDeps,
  path: string,
  auth: { apikey: string; authorization: string },
  init: { method?: string; body?: unknown } = {},
): Promise<Rest> {
  try {
    const res = await deps.fetch(`${deps.env.supabaseUrl}/rest/v1/${path}`, {
      method: init.method ?? "GET",
      headers: {
        apikey: auth.apikey,
        authorization: auth.authorization,
        accept: "application/json",
        ...(init.body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const text = await res.text();
    let body: unknown = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = null;
      }
    }
    return { ok: res.ok, status: res.status, body };
  } catch {
    return { ok: false, status: 0, body: null };
  }
}

function service(deps: TopupDeps) {
  const key = deps.env.serviceRoleKey!;
  return { apikey: key, authorization: `Bearer ${key}` };
}

function errorMessage(body: unknown): string | null {
  const message = body && typeof body === "object" ? (body as { message?: unknown }).message : null;
  return typeof message === "string" && message.trim() !== "" ? message : null;
}

function asRow(body: unknown): TopupRow | null {
  const value = Array.isArray(body) ? body[0] : body;
  if (!value || typeof value !== "object") return null;
  const r = value as Partial<TopupRow>;
  return typeof r.id === "string" && typeof r.status === "string" ? (r as TopupRow) : null;
}

/** The row as the rider sees it now: its checkout if it is still pending and has one. */
async function reread(deps: TopupDeps, rider: { apikey: string; authorization: string }, id: string) {
  const res = await rest(
    deps,
    `rider_credit_topups?id=eq.${encodeURIComponent(id)}&select=id,status,checkout_url`,
    rider,
  );
  const row = res.ok ? asRow(res.body) : null;
  deps.log(`${TAG} ${id} re-read: ${res.status} ${row?.status ?? "no row"}`);
  if (row && row.status !== "pending") return json({ error: ERRORS.ended }, 409);
  if (row?.checkout_url) return json({ topupId: id, checkoutUrl: row.checkout_url });
  return json({ error: ERRORS.settingUp }, 409);
}

function returnUrl(base: string, id: string, status: "success" | "failure"): string {
  return `${base.replace(/\/+$/, "")}/pay/return?topup=${encodeURIComponent(id)}&status=${status}`;
}

export async function handleTopup(request: Request, deps: TopupDeps): Promise<Response> {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });

  const { env } = deps;
  const keyProblem = checkKey(env);
  if (keyProblem || !env.supabaseUrl || !env.serviceRoleKey || !env.anonKey || !env.returnBaseUrl?.trim()) {
    deps.log(`${TAG} not configured: ${keyProblem ?? "SUPABASE_URL, keys or TOPUP_RETURN_BASE_URL missing"}`);
    return json({ error: "not configured" }, 500);
  }
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const authorization = request.headers.get("authorization") ?? "";
  if (!/^Bearer \S+/.test(authorization)) return json({ error: ERRORS.unauthorized }, 401);
  const rider = { apikey: env.anonKey, authorization };

  let amount: unknown;
  try {
    const body = await request.json();
    amount = body && typeof body === "object" && !Array.isArray(body) ? body.amountCentavos : undefined;
  } catch {
    amount = undefined;
  }
  if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount <= 0) {
    return json({ error: ERRORS.amount }, 400);
  }

  // 1. As the rider: the RPC checks who they are, the switch and the limits.
  const start = await rest(deps, "rpc/rider_start_xendit_topup", rider, {
    method: "POST",
    body: { p_amount_centavos: amount },
  });
  if (!start.ok) {
    deps.log(`${TAG} rider_start_xendit_topup refused: ${start.status}`);
    if (start.status === 401) return json({ error: ERRORS.unauthorized }, 401);
    const message = errorMessage(start.body);
    if (start.status >= 400 && start.status < 500 && message) return json({ error: message }, 400);
    return json({ error: ERRORS.generic }, 502);
  }
  const row = asRow(start.body);
  if (!row) {
    deps.log(`${TAG} rider_start_xendit_topup returned no row`);
    return json({ error: ERRORS.generic }, 502);
  }
  const id = row.id;

  if (row.status !== "pending") {
    deps.log(`${TAG} ${id} is ${row.status}`);
    return json({ error: ERRORS.ended }, 409);
  }
  if (row.checkout_url) {
    deps.log(`${TAG} ${id} reused`);
    return json({ topupId: id, checkoutUrl: row.checkout_url });
  }
  // Another call attached Xendit's request but the checkout isn't visible yet.
  if (row.xendit_payment_request_id) return await reread(deps, rider, id);
  if (!row.xendit_reference_id || !row.expires_at) {
    deps.log(`${TAG} ${id} has no reference or expiry`);
    return json({ error: ERRORS.generic }, 502);
  }

  // 2. Xendit. Same Idempotency-key for the same row, so a concurrent call gets the same request.
  let payment;
  try {
    payment = await createGcashPaymentRequest(deps, {
      referenceId: row.xendit_reference_id,
      amountCentavos: Number(row.amount_centavos),
      successUrl: returnUrl(env.returnBaseUrl, id, "success"),
      failureUrl: returnUrl(env.returnBaseUrl, id, "failure"),
      expiresAt: row.expires_at,
      description: DESCRIPTION,
    });
  } catch (e) {
    // 409: another call holds the same Idempotency-key (a double tap). Its row isn't ours to fail.
    if (e instanceof XenditError && e.status === 409) {
      deps.log(`${TAG} ${id} create answered 409: another call is creating it`);
      return await reread(deps, rider, id);
    }
    const reason = e instanceof XenditError ? `xendit ${e.status}` : "xendit error";
    deps.log(`${TAG} ${id} create failed: ${reason}`);
    await markStartFailed(deps, id, reason);
    return json({ error: ERRORS.xendit }, 502);
  }
  deps.log(`${TAG} ${id} payment request ${payment.id}: ${payment.status}`);
  if (!payment.checkoutUrl || !payment.checkoutUrl.startsWith("https://")) {
    deps.log(`${TAG} ${id} payment request ${payment.id} has no https checkout`);
    await markStartFailed(deps, id, "xendit no checkout");
    return json({ error: ERRORS.xendit }, 502);
  }

  // 3. Service key: store what Xendit returned.
  const attach = await rest(deps, "rpc/xendit_attach_payment_request", service(deps), {
    method: "POST",
    body: {
      p_topup_id: id,
      p_payment_request_id: payment.id,
      p_checkout_url: payment.checkoutUrl,
      p_expires_at: payment.expiresAt ?? row.expires_at,
    },
  });
  if (!attach.ok) {
    if (errorMessage(attach.body) === "already attached") {
      deps.log(`${TAG} ${id} already attached by another call`);
      return await reread(deps, rider, id);
    }
    // Left pending: a re-tap within 30 s gets the same Xendit request back; later, a new row replaces it.
    deps.log(`${TAG} ${id} attach failed: ${attach.status}`);
    return json({ error: ERRORS.generic }, 502);
  }
  // A concurrent tap may have cancelled or failed the row meanwhile (attach records whatever the status):
  // hand out the checkout only if the row is still pending.
  return await reread(deps, rider, id);
}

async function markStartFailed(deps: TopupDeps, id: string, reason: string): Promise<void> {
  const res = await rest(deps, "rpc/xendit_mark_start_failed", service(deps), {
    method: "POST",
    body: { p_topup_id: id, p_error: reason },
  });
  if (!res.ok) deps.log(`${TAG} ${id} xendit_mark_start_failed failed: ${res.status}`);
}
