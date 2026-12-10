/**
 * Send SMS Hook → Semaphore (F1.1, ADR-041).
 *
 * Supabase Auth calls this function instead of a built-in SMS provider for every
 * real sign-in code. Numbers listed as test numbers (fixed codes) never reach it:
 * Auth skips the hook for them, so CI, e2e and hosted test numbers keep working.
 *
 * Plain TypeScript with web APIs only, so the same file runs in the Supabase edge
 * runtime (Deno) and under `node --test` (`sms.test.ts`). Keep it free of remote
 * imports and non-erasable TypeScript (no enums, namespaces, parameter properties).
 */

export const SEMAPHORE_BASE_URL = "https://api.semaphore.co/api/v4";

/** Standard Webhooks: refuse calls signed more than 5 minutes away from now. */
export const WEBHOOK_TOLERANCE_SECONDS = 5 * 60;

/** A Philippine mobile number as Supabase Auth stores it: E.164 without "+". */
const PH_MOBILE = /^639\d{9}$/;

export type HookEnv = {
  /** Supabase hook secret(s), "v1,whsec_…"; several separated by "|" during rotation. */
  hookSecret: string | undefined;
  /** "send" (default) calls Semaphore; "log" prints the code, local stack only. */
  mode: string | undefined;
  semaphoreApiKey: string | undefined;
  /** Approved Semaphore sender name; empty uses the account's default sender. */
  semaphoreSenderName: string | undefined;
  /** "messages" (default, 1 credit) or "otp" (Semaphore's OTP route, 2 credits). */
  semaphoreRoute: string | undefined;
  /** Set by the edge runtime; used to tell a local stack from hosted. */
  supabaseUrl: string | undefined;
};

export type HookDeps = {
  env: HookEnv;
  fetch: typeof fetch;
  /** Milliseconds since the epoch. */
  now: () => number;
  log: (message: string) => void;
};

export type SendSmsPayload = {
  user?: { id?: string; phone?: string } | null;
  sms?: { otp?: string; sms_type?: string; phone?: string } | null;
};

// ---------------------------------------------------------------------------
// Message and number
// ---------------------------------------------------------------------------

/**
 * The SMS text. It must not start with "TEST": Semaphore silently drops those.
 * Plain ASCII and under 160 characters, so it is one credit on the messages route.
 */
export function buildOtpMessage(code: string): string {
  return `Norte: your sign-in code is ${code}. Never share it, even with Norte staff or riders.`;
}

/** Semaphore's OTP route replaces "{otp}" with the code it is given. */
export const OTP_ROUTE_MESSAGE = buildOtpMessage("{otp}");

/** "639XXXXXXXXX" (also accepts a leading "+"), or null if it isn't a PH mobile. */
export function toSemaphoreNumber(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.trim().replace(/^\+/, "");
  return PH_MOBILE.test(digits) ? digits : null;
}

/** "63917•••••67": enough to find a send in the logs, not enough to text someone. */
export function maskNumber(number: string): string {
  if (number.length < 7) return "•••";
  return `${number.slice(0, 5)}•••••${number.slice(-2)}`;
}

/** True for the stack `supabase start` runs, where log mode is allowed. */
export function isLocalStack(supabaseUrl: string | undefined): boolean {
  if (!supabaseUrl) return false;
  try {
    const host = new URL(supabaseUrl).hostname;
    return (
      host === "kong" ||
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "host.docker.internal"
    );
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Webhook signature (https://www.standardwebhooks.com/, as Supabase Auth sends it)
// ---------------------------------------------------------------------------

function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

/** Compares two strings in time that depends only on their length. */
function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** The raw key bytes of each configured secret ("v1,whsec_<base64>" or "whsec_<base64>"). */
export function parseHookSecrets(value: string | undefined): Uint8Array<ArrayBuffer>[] {
  if (!value) return [];
  const keys: Uint8Array<ArrayBuffer>[] = [];
  for (const part of value.split("|")) {
    const key = part.trim().replace(/^v1,/, "").replace(/^whsec_/, "");
    if (!key) continue;
    try {
      keys.push(base64ToBytes(key));
    } catch {
      // Not base64: skip it, the call then fails as unsigned.
    }
  }
  return keys;
}

export async function signWebhook(
  key: Uint8Array<ArrayBuffer>,
  id: string,
  timestamp: string,
  body: string,
): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    key,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign(
    "HMAC",
    cryptoKey,
    new TextEncoder().encode(`${id}.${timestamp}.${body}`),
  );
  return bytesToBase64(new Uint8Array(mac));
}

export type WebhookCheck = { ok: true } | { ok: false; reason: string };

export async function verifyWebhook(
  secrets: Uint8Array<ArrayBuffer>[],
  headers: Headers,
  body: string,
  nowMs: number,
): Promise<WebhookCheck> {
  if (secrets.length === 0) return { ok: false, reason: "no hook secret configured" };
  const id = headers.get("webhook-id");
  const timestamp = headers.get("webhook-timestamp");
  const signature = headers.get("webhook-signature");
  if (!id || !timestamp || !signature) return { ok: false, reason: "missing webhook headers" };

  const seconds = Number(timestamp);
  if (!Number.isInteger(seconds)) return { ok: false, reason: "bad webhook timestamp" };
  if (Math.abs(nowMs / 1000 - seconds) > WEBHOOK_TOLERANCE_SECONDS) {
    return { ok: false, reason: "webhook timestamp outside tolerance" };
  }

  const offered = signature
    .split(" ")
    .map((s) => s.trim())
    .filter((s) => s.startsWith("v1,"))
    .map((s) => s.slice(3));
  for (const key of secrets) {
    const expected = await signWebhook(key, id, timestamp, body);
    if (offered.some((sig) => constantTimeEqual(sig, expected))) return { ok: true };
  }
  return { ok: false, reason: "bad webhook signature" };
}

// ---------------------------------------------------------------------------
// Semaphore
// ---------------------------------------------------------------------------

export type SemaphoreResult =
  | { ok: true; messageId: string | null; status: string | null }
  | { ok: false; reason: string };

type SemaphoreMessage = { message_id?: unknown; status?: unknown; code?: unknown };

/** Semaphore's error bodies are not documented, so keep a short, key-free excerpt. */
function excerpt(text: string, apiKey: string): string {
  const cleaned = apiKey ? text.split(apiKey).join("[apikey]") : text;
  return cleaned.replace(/\s+/g, " ").slice(0, 200);
}

export async function sendViaSemaphore(
  fetchFn: typeof fetch,
  options: { apiKey: string; senderName: string; route: "messages" | "otp" },
  number: string,
  code: string,
): Promise<SemaphoreResult> {
  const form = new URLSearchParams({ apikey: options.apiKey, number });
  if (options.route === "otp") {
    form.set("message", OTP_ROUTE_MESSAGE);
    form.set("code", code);
  } else {
    form.set("message", buildOtpMessage(code));
  }
  if (options.senderName) form.set("sendername", options.senderName);

  let response: Response;
  try {
    response = await fetchFn(`${SEMAPHORE_BASE_URL}/${options.route}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    return { ok: false, reason: `Semaphore unreachable: ${String(error)}` };
  }

  const text = await response.text();
  if (!response.ok) {
    return { ok: false, reason: `Semaphore HTTP ${response.status}: ${excerpt(text, options.apiKey)}` };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, reason: `Semaphore sent non-JSON: ${excerpt(text, options.apiKey)}` };
  }
  // Success is an array with one object per recipient; anything else is an error
  // body (e.g. a field → messages map), whatever the HTTP status.
  const first: SemaphoreMessage | undefined =
    Array.isArray(parsed) && parsed.length > 0 && typeof parsed[0] === "object" && parsed[0] !== null
      ? (parsed[0] as SemaphoreMessage)
      : undefined;
  if (!first) {
    return { ok: false, reason: `Semaphore refused: ${excerpt(text, options.apiKey)}` };
  }

  const status = typeof first.status === "string" ? first.status : null;
  if (status && /^(failed|refunded)$/i.test(status)) {
    return { ok: false, reason: `Semaphore status ${status}` };
  }
  // The OTP route echoes the code it texted. If it ignored ours, the customer got a
  // code that Auth will reject: report it so it shows up as a failed send.
  if (options.route === "otp" && first.code != null && String(first.code) !== code) {
    return { ok: false, reason: "Semaphore texted a different code than Auth issued" };
  }

  const messageId = first.message_id != null ? String(first.message_id) : null;
  return { ok: true, messageId, status };
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/**
 * Auth reads `{ "error": { "http_code", "message" } }` in a 200 response as a
 * failed hook and fails the sign-in request; the app shows its generic
 * "couldn't send a code" text. Messages never include the code or the API key.
 */
function hookError(message: string, httpCode = 500): Response {
  return jsonResponse({ error: { http_code: httpCode, message } });
}

export async function handleSendSms(request: Request, deps: HookDeps): Promise<Response> {
  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  const body = await request.text();
  const check = await verifyWebhook(parseHookSecrets(deps.env.hookSecret), request.headers, body, deps.now());
  if (!check.ok) {
    deps.log(`[send-sms] refused: ${check.reason}`);
    // 401 tells Auth the hook needs authorization; nothing about the secret leaks.
    return new Response(JSON.stringify({ error: "unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  let payload: SendSmsPayload;
  try {
    payload = JSON.parse(body) as SendSmsPayload;
  } catch {
    return hookError("Invalid hook payload", 400);
  }

  const code = payload.sms?.otp ?? "";
  if (!/^\d{4,10}$/.test(code)) return hookError("Hook payload has no code", 400);

  // sms.phone is the number being verified (also for a phone change); user.phone
  // is the fallback for older payloads.
  const number = toSemaphoreNumber(payload.sms?.phone || payload.user?.phone);
  if (!number) return hookError("Only Philippine mobile numbers can get a code", 400);

  const mode = (deps.env.mode ?? "send").trim().toLowerCase();
  if (mode === "log") {
    if (!isLocalStack(deps.env.supabaseUrl)) {
      deps.log("[send-sms] SMS_HOOK_MODE=log is only allowed on a local stack");
      return hookError("SMS is not configured");
    }
    deps.log(`[send-sms] log mode: code for ${number} is ${code}`);
    return jsonResponse({});
  }
  if (mode !== "send") {
    deps.log(`[send-sms] unknown SMS_HOOK_MODE "${mode}"`);
    return hookError("SMS is not configured");
  }

  const apiKey = deps.env.semaphoreApiKey?.trim() ?? "";
  if (!apiKey) {
    deps.log("[send-sms] SEMAPHORE_API_KEY is not set");
    return hookError("SMS is not configured");
  }
  const route = (deps.env.semaphoreRoute ?? "messages").trim().toLowerCase();
  if (route !== "messages" && route !== "otp") {
    deps.log(`[send-sms] unknown SEMAPHORE_ROUTE "${route}"`);
    return hookError("SMS is not configured");
  }

  const result = await sendViaSemaphore(
    deps.fetch,
    { apiKey, senderName: deps.env.semaphoreSenderName?.trim() ?? "", route },
    number,
    code,
  );
  if (!result.ok) {
    deps.log(`[send-sms] send to ${maskNumber(number)} failed: ${result.reason}`);
    return hookError("Couldn't send the code. Try again in a few minutes.");
  }
  deps.log(
    `[send-sms] sent to ${maskNumber(number)} via ${route} (message ${result.messageId ?? "?"}, ${result.status ?? "no status"})`,
  );
  return jsonResponse({});
}
