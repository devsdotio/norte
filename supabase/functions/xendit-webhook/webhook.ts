/**
 * xendit-webhook (F6.3): Xendit's payment notifications.
 *
 *   POST {event, data} with header `x-callback-token` → 200 / 4xx / 5xx (Xendit retries on 5xx).
 *
 * 1. The token is compared with XENDIT_WEBHOOK_TOKEN in constant time (SHA-256 digests, compared in full).
 * 2. `xendit_record_webhook` stores the raw notification under its dedupe key (service-role only inbox) and says
 *    whether to process it; one already processed answers 200 at once.
 * 3. For `payment.capture`, `payment.failure` and `payment_request.expiry` the payment request is **fetched** from
 *    Xendit, and `xendit_settle_topup` gets only the fetched status, amount, currency and reference: the
 *    notification's own copy is never trusted. Open statuses (REQUIRES_ACTION, PENDING) come back `unchanged`.
 * 4. `xendit_finish_webhook` records the outcome. A failed attempt keeps the event unprocessed so Xendit's retry
 *    is processed again.
 *
 * Logs the event name, payment request id and outcome only: never tokens, keys or payloads.
 * No dependencies, like send-push: tested with `pnpm test:functions`.
 */

import { checkKey, getPaymentRequest, XenditError, type XenditEnv } from "../_shared/xendit.ts";

export const FETCH_TIMEOUT_MS = 10_000;
export const HANDLED_EVENTS = ["payment.capture", "payment.failure", "payment_request.expiry"] as const;

export type WebhookEnv = XenditEnv & {
  webhookToken?: string;
  supabaseUrl?: string;
  serviceRoleKey?: string;
};

export type WebhookDeps = {
  env: WebhookEnv;
  fetch: typeof fetch;
  log: (message: string) => void;
};

const TAG = "[xendit-webhook]";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/**
 * Equal strings → true. Both sides are hashed to 32 bytes first, so the comparison always reads 32 bytes,
 * whatever the lengths, and never returns early.
 */
export async function tokensMatch(offered: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(offered)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

export type Notification = { event: string; paymentRequestId: string; dedupeKey: string };

function text(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

/**
 * Every field read from Xendit's notification body lives here (the expiry body's shape is from the docs, not seen
 * live). Null when it has no event or no payment request id.
 */
export function readNotification(body: unknown): Notification | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const event = text(b.event);
  const data = b.data && typeof b.data === "object" && !Array.isArray(b.data) ? (b.data as Record<string, unknown>) : {};
  if (!event) return null;
  const paymentRequestId =
    text(data.payment_request_id) ?? (event.startsWith("payment_request.") ? text(data.id) : null);
  if (!paymentRequestId) return null;
  const suffix = text(data.payment_id) ?? text(data.status) ?? "";
  return { event, paymentRequestId, dedupeKey: `${event}:${paymentRequestId}:${suffix}` };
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

async function finish(
  deps: WebhookDeps,
  note: Notification,
  outcome: string,
  error: string | null,
): Promise<boolean> {
  const res = await rpc(deps, "xendit_finish_webhook", {
    p_dedupe_key: note.dedupeKey,
    p_outcome: outcome,
    p_error: error,
  });
  if (!res.ok) deps.log(`${TAG} ${note.event} ${note.paymentRequestId} finish failed: ${res.status}`);
  return res.ok;
}

export async function handleWebhook(request: Request, deps: WebhookDeps): Promise<Response> {
  const { env } = deps;
  const keyProblem = checkKey(env);
  if (keyProblem || !env.webhookToken || !env.supabaseUrl || !env.serviceRoleKey) {
    deps.log(`${TAG} not configured: ${keyProblem ?? "XENDIT_WEBHOOK_TOKEN, SUPABASE_URL or the service key missing"}`);
    return json({ error: "not configured" }, 500);
  }
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  // 1. The token, before anything else is read.
  const offered = request.headers.get("x-callback-token");
  if (offered === null || !(await tokensMatch(offered, env.webhookToken))) {
    deps.log(`${TAG} wrong or missing callback token`);
    return json({ error: "Unauthorized." }, 401);
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    deps.log(`${TAG} body is not JSON`);
    return json({ error: "Body is not JSON." }, 400);
  }
  const note = readNotification(payload);
  if (!note) {
    deps.log(`${TAG} no payment request id`);
    return json({ error: "No payment request id." }, 400);
  }
  const tag = `${TAG} ${note.event} ${note.paymentRequestId}`;

  // 2. Inbox.
  const recorded = await rpc(deps, "xendit_record_webhook", {
    p_dedupe_key: note.dedupeKey,
    p_event: note.event,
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

  if (!(HANDLED_EVENTS as readonly string[]).includes(note.event)) {
    await finish(deps, note, "ignored", null);
    deps.log(`${tag} ignored`);
    return json({ ok: true, outcome: "ignored" });
  }

  // 3. What Xendit says now, not what the notification says.
  let payment;
  try {
    payment = await getPaymentRequest(deps, note.paymentRequestId);
  } catch (e) {
    const status = e instanceof XenditError ? e.status : 0;
    // Xendit doesn't know the id (another integration, or a forged id): store it, credit nothing.
    if (status === 404) {
      await finish(deps, note, "unknown", null);
      deps.log(`${tag} unknown at Xendit`);
      return json({ ok: true, outcome: "unknown" });
    }
    const reason = `xendit ${status}`;
    deps.log(`${tag} fetch failed: ${reason}`);
    await finish(deps, note, "error", reason);
    return json({ error: "Xendit is not answering." }, 503);
  }

  if (payment.id !== note.paymentRequestId) {
    deps.log(`${tag} id mismatch`);
    await finish(deps, note, "error", "id mismatch");
    return json({ error: "Xendit answered for another payment request." }, 500);
  }

  const settled = await rpc(deps, "xendit_settle_topup", {
    p_payment_request_id: payment.id,
    p_status: payment.status,
    p_amount_centavos: payment.amountCentavos,
    p_currency: payment.currency,
    p_reference_id: payment.referenceId,
  });
  if (!settled.ok || typeof settled.body !== "string") {
    const reason = `settle ${settled.status}`;
    deps.log(`${tag} ${reason}`);
    await finish(deps, note, "error", reason);
    return json({ error: "Could not settle the payment." }, 500);
  }

  // 4. Settle is idempotent: if finish fails, a retry just comes back `unchanged`.
  const outcome = settled.body;
  await finish(deps, note, outcome, null);
  deps.log(`${tag} ${outcome}`);
  return json({ ok: true, outcome });
}
