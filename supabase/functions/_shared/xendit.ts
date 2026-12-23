/**
 * Xendit client (F6.3): Payments API v3 (GCash) and the transaction list, shared by xendit-topup,
 * xendit-webhook and xendit-reconcile.
 *
 * Every Xendit field name lives in this file. The wire format is pesos; everything this module hands out
 * is centavos. It never logs, and no error message carries the key or a response body.
 *
 * No dependencies, like send-push: tested with `pnpm test:functions`.
 */

export const XENDIT_API_URL = "https://api.xendit.co";
/** Required by the v3 endpoints (not by /transactions). */
export const XENDIT_API_VERSION = "2024-11-11";
export const FETCH_TIMEOUT_MS = 10_000;
/** A list longer than this is taken for a bad answer, so pagination can't loop for ever. */
export const MAX_PAGES = 200;

export type XenditEnv = { secretKey?: string; mode?: string };
export type XenditDeps = { env: XenditEnv; fetch: typeof fetch };

export type PaymentRequest = {
  id: string;
  referenceId: string;
  status: "PENDING" | "SUCCEEDED" | "FAILED" | "EXPIRED" | string;
  amountCentavos: number;
  currency: string;
  checkoutUrl: string | null;
  expiresAt: string | null;
};

export type XenditTransaction = {
  paymentRequestId: string | null;
  amountCentavos: number;
  feeCentavos: number;
  status: string;
  type: string;
  channelCode: string | null;
  created: string;
};

/** `status` is Xendit's HTTP status; 0 when there was no answer, 500 when we never asked. */
export class XenditError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "XenditError";
    this.status = status;
  }
}

export function pesosFromCentavos(c: number): number {
  if (!Number.isSafeInteger(c) || c < 0) throw new RangeError("not a centavo amount");
  return c / 100;
}

export function centavosFromPesos(p: number): number {
  if (!Number.isFinite(p) || p < 0) throw new RangeError("not a peso amount");
  return Math.round(p * 100);
}

const KEY_PREFIX: Record<string, string> = { test: "xnd_development_", live: "xnd_production_" };

/** Refuses a live key in test mode and the other way round. */
export function checkKey(env: XenditEnv): string | null {
  const mode = env.mode ?? "";
  if (!Object.hasOwn(KEY_PREFIX, mode)) return "XENDIT_MODE must be test or live";
  const key = env.secretKey?.trim() ?? "";
  if (!key) return "XENDIT_SECRET_KEY is not set";
  if (!key.startsWith(KEY_PREFIX[mode])) return `XENDIT_SECRET_KEY is not a ${mode} key`;
  return null;
}

type Json = Record<string, unknown>;

function record(value: unknown): Json {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {};
}

function text(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

function centavos(value: unknown, status: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new XenditError("Xendit answered without a usable amount", status);
  }
  return centavosFromPesos(value);
}

async function request(
  deps: XenditDeps,
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<{ body: Json; status: number }> {
  const problem = checkKey(deps.env);
  if (problem) throw new XenditError(problem, 500);

  let res: Response;
  try {
    res = await deps.fetch(url, {
      ...init,
      headers: {
        accept: "application/json",
        authorization: `Basic ${btoa(`${deps.env.secretKey!.trim()}:`)}`,
        ...init.headers,
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch {
    throw new XenditError("Xendit is unreachable", 0);
  }
  if (!res.ok) throw new XenditError(`Xendit answered ${res.status}`, res.status);
  try {
    return { body: record(await res.json()), status: res.status };
  } catch (e) {
    if (e instanceof SyntaxError) throw new XenditError("Xendit answered with something that isn't JSON", res.status);
    // Timeout, abort or a dropped connection while reading the body: there was no answer.
    throw new XenditError("Xendit is unreachable", 0);
  }
}

/** The web page if Xendit offers one, else the app link. */
function checkoutUrlFrom(actions: unknown): string | null {
  const list = Array.isArray(actions) ? actions.map(record) : [];
  for (const wanted of ["WEB_URL", "DEEPLINK_URL"]) {
    const value = text(list.find((a) => a.descriptor === wanted || a.type === wanted)?.value);
    if (value) return value;
  }
  return null;
}

function toPaymentRequest({ body, status }: { body: Json; status: number }): PaymentRequest {
  const id = text(body.payment_request_id) ?? text(body.id);
  const state = text(body.status);
  if (!id || !state) throw new XenditError("Xendit answered without a payment request", status);
  return {
    id,
    referenceId: text(body.reference_id) ?? "",
    status: state,
    amountCentavos: centavos(body.request_amount ?? body.amount, status),
    currency: text(body.currency) ?? "",
    checkoutUrl: checkoutUrlFrom(body.actions),
    expiresAt: text(record(body.channel_properties).expires_at) ?? text(body.expires_at),
  };
}

export async function createGcashPaymentRequest(
  deps: XenditDeps,
  input: {
    referenceId: string;
    amountCentavos: number;
    successUrl: string;
    failureUrl: string;
    expiresAt: string;
    description: string;
  },
): Promise<PaymentRequest> {
  return toPaymentRequest(
    await request(deps, `${XENDIT_API_URL}/v3/payment_requests`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "api-version": XENDIT_API_VERSION,
        // A retried call can't open a second payment.
        "Idempotency-key": input.referenceId,
      },
      body: JSON.stringify({
        reference_id: input.referenceId,
        type: "PAY",
        country: "PH",
        currency: "PHP",
        request_amount: pesosFromCentavos(input.amountCentavos),
        capture_method: "AUTOMATIC",
        channel_code: "GCASH",
        channel_properties: {
          success_return_url: input.successUrl,
          failure_return_url: input.failureUrl,
          expires_at: input.expiresAt,
        },
        description: input.description,
      }),
    }),
  );
}

export async function getPaymentRequest(deps: XenditDeps, id: string): Promise<PaymentRequest> {
  return toPaymentRequest(
    await request(deps, `${XENDIT_API_URL}/v3/payment_requests/${encodeURIComponent(id)}`, {
      headers: { "api-version": XENDIT_API_VERSION },
    }),
  );
}

/** Fee parts Xendit reports per transaction; their sum is what the payment cost Norte. */
const FEE_FIELDS = ["xendit_fee", "value_added_tax", "xendit_withholding_tax", "third_party_withholding_tax"];

function toTransaction(row: unknown, status: number): XenditTransaction {
  const tx = record(row);
  const fee = record(tx.fee);
  const productId = text(tx.product_id);
  const created = text(tx.created);
  if (!created || Number.isNaN(Date.parse(created))) {
    throw new XenditError("Xendit answered without a usable transaction time", status);
  }
  return {
    paymentRequestId:
      text(record(tx.product_data).payment_request_id) ?? (productId?.startsWith("pr-") ? productId : null),
    amountCentavos: centavos(tx.amount, status),
    feeCentavos: FEE_FIELDS.reduce((sum, name) => sum + (fee[name] == null ? 0 : centavos(fee[name], status)), 0),
    status: text(tx.status) ?? "",
    type: text(tx.type) ?? "",
    channelCode: text(tx.channel_code),
    created,
  };
}

function nextPage(body: Json, current: string, status: number): string | null {
  const links = Array.isArray(body.links) ? body.links.map(record) : [];
  const href = text(links.find((l) => l.rel === "next")?.href);
  if (!href) {
    if (body.has_more === true) throw new XenditError("Xendit has more transactions but no next link", status);
    return null;
  }
  let next: URL;
  try {
    next = new URL(href, current);
  } catch {
    throw new XenditError("Xendit's next link isn't a URL", status);
  }
  // The key goes with every page: only ever to Xendit.
  if (next.origin !== XENDIT_API_URL) throw new XenditError("Xendit's next link points elsewhere", status);
  return next.href;
}

/** PHP payment transactions created in [from, to) (ISO 8601). All of them, or it throws. */
export async function listPaymentTransactions(deps: XenditDeps, from: string, to: string): Promise<XenditTransaction[]> {
  const query = new URLSearchParams({
    types: "PAYMENT",
    currency: "PHP",
    "created[gte]": from,
    "created[lte]": to,
    limit: "50",
  });
  let url: string | null = `${XENDIT_API_URL}/transactions?${query}`;
  const all: XenditTransaction[] = [];
  for (let page = 0; page < MAX_PAGES && url; page++) {
    const { body, status }: { body: Json; status: number } = await request(deps, url);
    if (!Array.isArray(body.data)) throw new XenditError("Xendit answered without a transaction list", status);
    all.push(...body.data.map((row) => toTransaction(row, status)));
    url = nextPage(body, url, status);
  }
  if (url) throw new XenditError(`More than ${MAX_PAGES} pages of transactions`, 502);
  // Xendit only filters with "lte"; a transaction exactly at `to` belongs to the next window.
  const end = Date.parse(to);
  return all.filter((tx) => Date.parse(tx.created) < end);
}
