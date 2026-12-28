/**
 * PayMongo client (F6.3, ADR-066): Checkout Sessions (GCash, Maya, QR Ph) and webhook signatures, shared by
 * paymongo-topup, paymongo-webhook and paymongo-reconcile.
 *
 * Every PayMongo field name lives in this file. PayMongo amounts are already centavos (integers). It never logs,
 * and no error message carries the key, a signature or a response body.
 *
 * A checkout session never expires on its own: it stays `active` until it is paid or Norte expires it
 * (POST /v1/checkout_sessions/{id}/expire). A failed attempt leaves it active, so the rider can try again on the
 * same page. `sessionOutcome` reduces a fetched session to the one status `payment_settle_topup` takes.
 *
 * No dependencies, like send-push: tested with `pnpm test:functions`.
 */

export const PAYMONGO_API_URL = "https://api.paymongo.com";
export const FETCH_TIMEOUT_MS = 10_000;
/** The ways a rider can pay (decided 2026-12-28): no cards, so no chargebacks. */
export const PAYMENT_METHOD_TYPES = ["gcash", "paymaya", "qrph"] as const;
/** A signature older than this is refused (replay); PayMongo signs each delivery afresh. */
export const SIGNATURE_TOLERANCE_SECONDS = 300;

export type PaymongoEnv = { secretKey?: string; mode?: string };
export type PaymongoDeps = { env: PaymongoEnv; fetch: typeof fetch; now?: () => Date };

export type PaidPayment = {
  id: string;
  amountCentavos: number;
  currency: string;
  /** PayMongo's fee (amount − net amount), when it reports one. */
  feeCentavos: number | null;
  /** gcash | paymaya | qrph …, as PayMongo reports it. */
  via: string | null;
  /** refunded / partially_refunded payments count as reversed in the daily check. */
  refunded: boolean;
};

export type CheckoutSession = {
  id: string;
  status: string;
  referenceNumber: string | null;
  checkoutUrl: string | null;
  /** The paid payment, if any (at most one per session). */
  paid: PaidPayment | null;
  /** PayMongo says the session is paid but no payment in it could be read: never credited, flagged for ops. */
  paidUnreadable: boolean;
};

/** `status` is PayMongo's HTTP status; 0 when there was no answer, 500 when we never asked. */
export class PaymongoError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "PaymongoError";
    this.status = status;
  }
}

const KEY_PREFIX: Record<string, string> = { test: "sk_test_", live: "sk_live_" };

/** Refuses a live key in test mode and the other way round. */
export function checkKey(env: PaymongoEnv): string | null {
  const mode = env.mode ?? "";
  if (!Object.hasOwn(KEY_PREFIX, mode)) return "PAYMONGO_MODE must be test or live";
  const key = env.secretKey?.trim() ?? "";
  if (!key) return "PAYMONGO_SECRET_KEY is not set";
  if (!key.startsWith(KEY_PREFIX[mode])) return `PAYMONGO_SECRET_KEY is not a ${mode} key`;
  return null;
}

type Json = Record<string, unknown>;

function record(value: unknown): Json {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {};
}

function text(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

function centavos(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

async function request(
  deps: PaymongoDeps,
  path: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<{ body: Json; status: number }> {
  const problem = checkKey(deps.env);
  if (problem) throw new PaymongoError(problem, 500);

  let res: Response;
  try {
    res = await deps.fetch(`${PAYMONGO_API_URL}${path}`, {
      ...init,
      headers: {
        accept: "application/json",
        authorization: `Basic ${btoa(`${deps.env.secretKey!.trim()}:`)}`,
        ...init.headers,
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch {
    throw new PaymongoError("PayMongo is unreachable", 0);
  }
  if (!res.ok) throw new PaymongoError(`PayMongo answered ${res.status}`, res.status);
  try {
    return { body: record(await res.json()), status: res.status };
  } catch (e) {
    if (e instanceof SyntaxError) throw new PaymongoError("PayMongo answered with something that isn't JSON", res.status);
    throw new PaymongoError("PayMongo is unreachable", 0);
  }
}

/** A payment resource ({id, attributes}) or a bare attributes object. */
function toPayment(value: unknown): { payment: PaidPayment; status: string } | null {
  const outer = record(value);
  const attrs = Object.keys(record(outer.attributes)).length ? record(outer.attributes) : outer;
  const id = text(outer.id) ?? text(attrs.id);
  const amount = centavos(attrs.amount);
  if (!id || amount === null) return null;
  const net = centavos(attrs.net_amount);
  const fee = centavos(attrs.fee) ?? (net !== null && net <= amount ? amount - net : null);
  const status = (text(attrs.status) ?? "").toLowerCase();
  const refundedAmount = centavos(attrs.amount_refunded) ?? 0;
  return {
    status,
    payment: {
      id,
      amountCentavos: amount,
      currency: (text(attrs.currency) ?? "").toUpperCase(),
      feeCentavos: fee,
      via: text(record(attrs.source).type)?.toLowerCase() ?? text(attrs.payment_method_type)?.toLowerCase() ?? null,
      refunded: status.includes("refund") || refundedAmount > 0,
    },
  };
}

/** Paid, or paid and later refunded (still the payment that was made). */
const PAID_STATUSES = new Set(["paid", "refunded", "partially_refunded"]);

/** A checkout session resource, from GET, POST or a webhook's data. */
export function toCheckoutSession(value: unknown): CheckoutSession | null {
  const resource = record(value);
  const data = Object.keys(record(resource.data)).length ? record(resource.data) : resource;
  const attrs = record(data.attributes);
  const id = text(data.id);
  if (!id || !id.startsWith("cs_")) return null;
  const payments = Array.isArray(attrs.payments) ? attrs.payments : [];
  let paid: PaidPayment | null = null;
  for (const raw of payments) {
    const p = toPayment(raw);
    if (p && PAID_STATUSES.has(p.status)) {
      paid = p.payment;
      break;
    }
  }
  const status = (text(attrs.status) ?? "").toLowerCase();
  return {
    id,
    status,
    referenceNumber: text(attrs.reference_number),
    checkoutUrl: text(attrs.checkout_url),
    paid,
    paidUnreadable: !paid && status === "paid",
  };
}

/**
 * The single status `payment_settle_topup` takes for a fetched session. REFUNDED (paid, then refunded before Norte
 * credited it) goes to review, never to credit.
 */
export function sessionOutcome(session: CheckoutSession): "SUCCEEDED" | "REFUNDED" | "EXPIRED" | "PENDING" {
  if (session.paid) return session.paid.refunded ? "REFUNDED" : "SUCCEEDED";
  if (session.status === "expired") return "EXPIRED";
  return "PENDING";
}

export async function createCheckoutSession(
  deps: PaymongoDeps,
  input: {
    referenceNumber: string;
    topupId: string;
    amountCentavos: number;
    successUrl: string;
    cancelUrl: string;
    description: string;
  },
): Promise<CheckoutSession> {
  if (!Number.isSafeInteger(input.amountCentavos) || input.amountCentavos <= 0) {
    throw new RangeError("not a centavo amount");
  }
  const { body, status } = await request(deps, "/v1/checkout_sessions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      // A retried call for the same top-up can't open a second checkout.
      "Idempotency-Key": input.referenceNumber.slice(0, 255),
    },
    body: JSON.stringify({
      data: {
        attributes: {
          line_items: [{ name: input.description, amount: input.amountCentavos, currency: "PHP", quantity: 1 }],
          payment_method_types: [...PAYMENT_METHOD_TYPES],
          success_url: input.successUrl,
          cancel_url: input.cancelUrl,
          reference_number: input.referenceNumber,
          description: input.description,
          metadata: { topup_id: input.topupId },
          send_email_receipt: false,
          show_description: true,
          show_line_items: true,
        },
      },
    }),
  });
  const session = toCheckoutSession(body);
  if (!session) throw new PaymongoError("PayMongo answered without a checkout session", status);
  return session;
}

export async function getCheckoutSession(deps: PaymongoDeps, id: string): Promise<CheckoutSession> {
  const { body, status } = await request(deps, `/v1/checkout_sessions/${encodeURIComponent(id)}`);
  const session = toCheckoutSession(body);
  if (!session) throw new PaymongoError("PayMongo answered without a checkout session", status);
  return session;
}

/**
 * Expires a session so it can take no more payment. PayMongo answers 400 when it is already expired, already paid,
 * or has a payment in progress: the caller fetches it again to see which.
 */
export async function expireCheckoutSession(deps: PaymongoDeps, id: string): Promise<CheckoutSession> {
  const { body, status } = await request(deps, `/v1/checkout_sessions/${encodeURIComponent(id)}/expire`, {
    method: "POST",
  });
  const session = toCheckoutSession(body);
  if (!session) throw new PaymongoError("PayMongo answered without a checkout session", status);
  return session;
}

// ---------------------------------------------------------------------------
// Webhooks
// ---------------------------------------------------------------------------

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Constant-time comparison of two hex strings (lengths compared without an early exit on content). */
function sameHex(a: string, b: string): boolean {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x.charCodeAt(i) || 0) ^ (y.charCodeAt(i) || 0);
  return diff === 0;
}

/**
 * Checks `Paymongo-Signature: t=<unix>,te=<test hmac>,li=<live hmac>`: HMAC-SHA256 with the webhook secret over
 * `${t}.${rawBody}`, compared with `te` in test mode and `li` in live mode. A timestamp more than
 * SIGNATURE_TOLERANCE_SECONDS away from now is refused.
 */
export async function verifySignature(input: {
  header: string | null;
  rawBody: string;
  secret: string;
  mode: string;
  now?: Date;
}): Promise<boolean> {
  if (!input.header || !input.secret) return false;
  const parts = new Map<string, string>();
  for (const piece of input.header.split(",")) {
    const at = piece.indexOf("=");
    if (at > 0) parts.set(piece.slice(0, at).trim(), piece.slice(at + 1).trim());
  }
  const t = parts.get("t") ?? "";
  const expected = parts.get(input.mode === "live" ? "li" : "te") ?? "";
  if (!/^\d{1,12}$/.test(t) || !/^[0-9a-f]{64}$/i.test(expected)) return false;
  const nowSeconds = Math.floor((input.now ?? new Date()).getTime() / 1000);
  if (Math.abs(nowSeconds - Number(t)) > SIGNATURE_TOLERANCE_SECONDS) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(input.secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${input.rawBody}`)));
  return sameHex(mac, expected);
}

export type WebhookEvent = {
  /** evt_…: the dedupe key (PayMongo retries the same event). */
  id: string;
  type: string;
  /** The checkout session the event is about, if any. */
  sessionId: string | null;
};

/**
 * An event body: {data: {id: "evt_…", attributes: {type, data: {id: "cs_…", …}}}}. The docs also show the type
 * and data one level up ({data: {id, type, data}}): both are read.
 */
export function readEvent(body: unknown): WebhookEvent | null {
  const data = record(record(body).data);
  const attrs = record(data.attributes);
  const id = text(data.id);
  const type = text(attrs.type) ?? text(data.type);
  if (!id || !id.startsWith("evt_") || !type) return null;
  const inner = record(Object.keys(record(attrs.data)).length ? attrs.data : data.data);
  const innerId = text(inner.id);
  return { id, type, sessionId: innerId?.startsWith("cs_") ? innerId : null };
}
