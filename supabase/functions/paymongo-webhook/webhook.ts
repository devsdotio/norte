/**
 * paymongo-webhook (F6.3, ADR-066): PayMongo's payment notifications.
 *
 *   POST {data: {id: "evt_…", attributes: {type, data}}} with header `Paymongo-Signature`
 *   → 200 / 4xx / 5xx (PayMongo retries a non-2xx answer).
 *
 * 1. The signature is checked on the raw body before anything is parsed: HMAC-SHA256 with PAYMONGO_WEBHOOK_SECRET
 *    over `${t}.${body}`, compared in constant time with `te` (test mode) or `li` (live mode); a stale timestamp is
 *    refused.
 * 2. `payment_record_webhook` stores the raw notification under its event id (service-role only inbox) and says
 *    whether to process it; one already processed answers 200 at once.
 * 3. For `checkout_session.payment.paid` the checkout session is **fetched** from PayMongo, and
 *    `payment_settle_topup` gets only what the fetched session says (status, amount, currency, reference, payment
 *    id, channel, fee): the notification's own copy is never trusted. Any other event is stored and ignored.
 * 4. `payment_finish_webhook` records the outcome. A failed attempt keeps the event unprocessed so PayMongo's retry
 *    is processed again.
 *
 * Logs the event type, ids and outcome only: never secrets, signatures or payloads.
 * No dependencies, like send-push: tested with `pnpm test:functions`.
 */

import {
  checkKey,
  getCheckoutSession,
  PaymongoError,
  type PaymongoEnv,
  readEvent,
  sessionOutcome,
  verifySignature,
  type WebhookEvent,
} from "../_shared/paymongo.ts";

export const FETCH_TIMEOUT_MS = 10_000;
export const HANDLED_EVENTS = ["checkout_session.payment.paid"] as const;
/** A larger body is refused before it is read into the inbox. */
export const MAX_BODY_BYTES = 256 * 1024;

export type WebhookEnv = PaymongoEnv & {
  webhookSecret?: string;
  supabaseUrl?: string;
  serviceRoleKey?: string;
};

export type WebhookDeps = {
  env: WebhookEnv;
  fetch: typeof fetch;
  log: (message: string) => void;
  now?: () => Date;
};

const TAG = "[paymongo-webhook]";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

type Rest = { ok: boolean; status: number; body: unknown };

/** PostgREST RPC with the service key; never throws. `status` 0 means no answer. */
async function rpc(deps: WebhookDeps, name: string, body: unknown): Promise<Rest> {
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

async function finish(deps: WebhookDeps, event: WebhookEvent, outcome: string, error: string | null): Promise<boolean> {
  const res = await rpc(deps, "payment_finish_webhook", {
    p_dedupe_key: event.id,
    p_outcome: outcome,
    p_error: error,
  });
  if (!res.ok) deps.log(`${TAG} ${event.type} ${event.id} finish failed: ${res.status}`);
  return res.ok;
}

export async function handleWebhook(request: Request, deps: WebhookDeps): Promise<Response> {
  const { env } = deps;
  const keyProblem = checkKey(env);
  if (keyProblem || !env.webhookSecret || !env.supabaseUrl || !env.serviceRoleKey) {
    deps.log(`${TAG} not configured: ${keyProblem ?? "PAYMONGO_WEBHOOK_SECRET, SUPABASE_URL or the service key missing"}`);
    return json({ error: "not configured" }, 500);
  }
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const length = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) return json({ error: "Body too large." }, 413);
  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return json({ error: "Could not read the body." }, 400);
  }
  if (rawBody.length > MAX_BODY_BYTES) return json({ error: "Body too large." }, 413);

  // 1. The signature, on the exact bytes PayMongo signed, before anything is parsed.
  const signed = await verifySignature({
    header: request.headers.get("paymongo-signature"),
    rawBody,
    secret: env.webhookSecret,
    mode: env.mode!,
    now: deps.now?.(),
  });
  if (!signed) {
    deps.log(`${TAG} wrong, stale or missing signature`);
    return json({ error: "Unauthorized." }, 401);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    deps.log(`${TAG} body is not JSON`);
    return json({ error: "Body is not JSON." }, 400);
  }
  const event = readEvent(payload);
  if (!event) {
    deps.log(`${TAG} no event id or type`);
    return json({ error: "No event id." }, 400);
  }
  const tag = `${TAG} ${event.type} ${event.id}`;

  // 2. Inbox.
  const recorded = await rpc(deps, "payment_record_webhook", {
    p_dedupe_key: event.id,
    p_event: event.type,
    p_payload: payload,
  });
  if (!recorded.ok) {
    deps.log(`${tag} record failed: ${recorded.status}`);
    return json({ error: "Could not record the notification." }, 500);
  }
  if (recorded.body === false) {
    deps.log(`${tag} already processed`);
    return json({ ok: true, outcome: "duplicate" });
  }

  if (!(HANDLED_EVENTS as readonly string[]).includes(event.type) || !event.sessionId) {
    await finish(deps, event, "ignored", null);
    deps.log(`${tag} ignored`);
    return json({ ok: true, outcome: "ignored" });
  }

  // 3. What PayMongo says now, not what the notification says.
  let session;
  try {
    session = await getCheckoutSession(deps, event.sessionId);
  } catch (e) {
    const status = e instanceof PaymongoError ? e.status : 0;
    // PayMongo doesn't know the session (another integration, or a forged id): store it, credit nothing.
    if (status === 404) {
      await finish(deps, event, "unknown", null);
      deps.log(`${tag} ${event.sessionId} unknown at PayMongo`);
      return json({ ok: true, outcome: "unknown" });
    }
    const reason = `paymongo ${status}`;
    deps.log(`${tag} ${event.sessionId} fetch failed: ${reason}`);
    await finish(deps, event, "error", reason);
    return json({ error: "PayMongo is not answering." }, 503);
  }

  if (session.id !== event.sessionId) {
    deps.log(`${tag} id mismatch`);
    await finish(deps, event, "error", "id mismatch");
    return json({ error: "PayMongo answered for another checkout session." }, 500);
  }

  if (session.paidUnreadable) {
    // Paid, but no payment Norte can read: retried, and the sweep flags it for ops.
    deps.log(`${tag} ${session.id} paid but unreadable`);
    await finish(deps, event, "error", "paid but unreadable");
    return json({ error: "Could not read the payment." }, 500);
  }

  const status = sessionOutcome(session);
  const settled = await rpc(deps, "payment_settle_topup", {
    p_provider_payment_id: session.id,
    p_status: status,
    p_amount_centavos: session.paid?.amountCentavos ?? null,
    p_currency: session.paid?.currency ?? null,
    p_reference_id: session.referenceNumber,
    p_charge_id: session.paid?.id ?? null,
    p_paid_via: session.paid?.via ?? null,
    p_fee_centavos: session.paid?.feeCentavos ?? null,
  });
  if (!settled.ok || typeof settled.body !== "string") {
    const reason = `settle ${settled.status}`;
    deps.log(`${tag} ${session.id} ${reason}`);
    await finish(deps, event, "error", reason);
    return json({ error: "Could not settle the payment." }, 500);
  }

  // 4. Settle is idempotent: if finish fails, a retry just comes back `unchanged`.
  const outcome = settled.body;
  await finish(deps, event, outcome, null);
  deps.log(`${tag} ${session.id} ${status}: ${outcome}`);
  return json({ ok: true, outcome });
}
