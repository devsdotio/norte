/**
 * paymongo-topup (F6.3, ADR-066): starts a rider's online top-up through a PayMongo Checkout Session
 * (GCash, Maya or QR Ph).
 *
 *   POST {amountCentavos} with the rider's JWT → 200 {topupId, checkoutUrl} or 4xx/5xx {error}.
 *
 * 1. `rider_start_online_topup` runs **as the rider** (their Authorization header + the anon key): it checks the
 *    rider, the switch and the limits, and returns the unpaid row (an existing one on a re-tap of the same amount).
 * 2. A row with a checkout already is returned as it is. Otherwise PayMongo is asked for a checkout session, with
 *    `Idempotency-Key` = the row's `provider_reference_id`, so a second call for the same row gets the same session.
 * 3. `payment_attach_checkout` (service key) stores the session id and checkout URL; the row is then re-read as the
 *    rider and its checkout returned only if it is still pending. The session has no expiry of its own: the sweep
 *    expires it at PayMongo once the row's expires_at passes.
 *
 * PayMongo failing → `payment_mark_start_failed` (a short generic reason: the rider can read it) and 502.
 * Another call already attaching the same row (a double tap: attach says `already attached`, or PayMongo answers
 * 409 for the shared Idempotency-Key) → the row is re-read as the rider; it never ends `failed` from here.
 *
 * Logs ids and statuses only. No dependencies, like send-push: tested with `pnpm test:functions`.
 */

import { checkKey, createCheckoutSession, PaymongoError, type PaymongoEnv } from "../_shared/paymongo.ts";

export const FETCH_TIMEOUT_MS = 10_000;
export const DESCRIPTION = "Norte commission credit";

export const ERRORS = {
  amount: "Enter an amount.",
  unauthorized: "Unauthorized.",
  provider: "Online payment isn't answering. Try again in a minute.",
  settingUp: "Your payment is still being set up. Try again in a few seconds.",
  ended: "That payment has ended. Tap Pay online to start again.",
  generic: "Something went wrong starting your payment. Try again.",
} as const;

export type TopupEnv = PaymongoEnv & {
  supabaseUrl?: string;
  serviceRoleKey?: string;
  /** Sent as `apikey` with the rider's JWT, so PostgREST runs the call as the rider. */
  anonKey?: string;
  /** Where PayMongo sends the rider back: `${returnBaseUrl}/pay/return?topup=<id>&status=…`. */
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
  provider_reference_id: string | null;
  provider_payment_id: string | null;
  checkout_url: string | null;
  expires_at: string | null;
  amount_centavos: number;
};

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const TAG = "[paymongo-topup]";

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

function returnUrl(base: string, id: string, status: "success" | "cancel"): string {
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
  const start = await rest(deps, "rpc/rider_start_online_topup", rider, {
    method: "POST",
    body: { p_amount_centavos: amount },
  });
  if (!start.ok) {
    deps.log(`${TAG} rider_start_online_topup refused: ${start.status}`);
    if (start.status === 401) return json({ error: ERRORS.unauthorized }, 401);
    const message = errorMessage(start.body);
    if (start.status >= 400 && start.status < 500 && message) return json({ error: message }, 400);
    return json({ error: ERRORS.generic }, 502);
  }
  const row = asRow(start.body);
  if (!row) {
    deps.log(`${TAG} rider_start_online_topup returned no row`);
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
  // Another call attached the session but the checkout isn't visible yet.
  if (row.provider_payment_id) return await reread(deps, rider, id);
  if (!row.provider_reference_id || !row.expires_at) {
    deps.log(`${TAG} ${id} has no reference or expiry`);
    return json({ error: ERRORS.generic }, 502);
  }

  // 2. PayMongo. Same Idempotency-Key for the same row, so a concurrent call gets the same session.
  let session;
  try {
    session = await createCheckoutSession(deps, {
      referenceNumber: row.provider_reference_id,
      topupId: id,
      amountCentavos: Number(row.amount_centavos),
      successUrl: returnUrl(env.returnBaseUrl, id, "success"),
      cancelUrl: returnUrl(env.returnBaseUrl, id, "cancel"),
      description: DESCRIPTION,
    });
  } catch (e) {
    // 409: another call holds the same Idempotency-Key (a double tap). Its row isn't ours to fail.
    if (e instanceof PaymongoError && e.status === 409) {
      deps.log(`${TAG} ${id} create answered 409: another call is creating it`);
      return await reread(deps, rider, id);
    }
    const reason = e instanceof PaymongoError ? `paymongo ${e.status}` : "paymongo error";
    deps.log(`${TAG} ${id} create failed: ${reason}`);
    await markStartFailed(deps, id, reason);
    return json({ error: ERRORS.provider }, 502);
  }
  deps.log(`${TAG} ${id} checkout session ${session.id}: ${session.status}`);
  if (!session.checkoutUrl || !session.checkoutUrl.startsWith("https://")) {
    deps.log(`${TAG} ${id} checkout session ${session.id} has no https checkout`);
    await markStartFailed(deps, id, "paymongo no checkout");
    return json({ error: ERRORS.provider }, 502);
  }

  // 3. Service key: store what PayMongo returned. The expiry stays Norte's (a session has none).
  const attach = await rest(deps, "rpc/payment_attach_checkout", service(deps), {
    method: "POST",
    body: {
      p_topup_id: id,
      p_provider_payment_id: session.id,
      p_checkout_url: session.checkoutUrl,
      p_expires_at: row.expires_at,
    },
  });
  if (!attach.ok) {
    if (errorMessage(attach.body) === "already attached") {
      deps.log(`${TAG} ${id} already attached by another call`);
      return await reread(deps, rider, id);
    }
    // Left pending: a re-tap gets the same PayMongo session back (same Idempotency-Key); later, a new row replaces it.
    deps.log(`${TAG} ${id} attach failed: ${attach.status}`);
    return json({ error: ERRORS.generic }, 502);
  }
  // A concurrent tap may have cancelled or failed the row meanwhile (attach records whatever the status):
  // hand out the checkout only if the row is still pending.
  return await reread(deps, rider, id);
}

async function markStartFailed(deps: TopupDeps, id: string, reason: string): Promise<void> {
  const res = await rest(deps, "rpc/payment_mark_start_failed", service(deps), {
    method: "POST",
    body: { p_topup_id: id, p_error: reason },
  });
  if (!res.ok) deps.log(`${TAG} ${id} payment_mark_start_failed failed: ${res.status}`);
}
