// Run: pnpm test:functions (node --test; Node 22.18+ strips the TypeScript).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { XENDIT_API_URL } from "../_shared/xendit.ts";
import { handleWebhook, readNotification, tokensMatch, type WebhookDeps, type WebhookEnv } from "./webhook.ts";

const SUPABASE_URL = "https://abcd.supabase.co";
const SERVICE_KEY = "service-role-key";
const TOKEN = "callback-token-0123456789abcdef";
const ENV: WebhookEnv = {
  secretKey: "xnd_development_abc123",
  mode: "test",
  webhookToken: TOKEN,
  supabaseUrl: SUPABASE_URL,
  serviceRoleKey: SERVICE_KEY,
};

function fixture(name: string): any {
  return JSON.parse(readFileSync(new URL(`../_shared/fixtures/xendit/${name}`, import.meta.url), "utf8"));
}

const CAPTURE = fixture("payment_capture_webhook.json");
const EXPIRY = fixture("payment_request_expiry_webhook.json");
const SUCCEEDED = fixture("payment_request_succeeded.json");
const PR_ID = CAPTURE.data.payment_request_id as string;

type Answer = { status: number; body?: unknown };
type Call = { url: string; method: string; body: any; headers: Headers };

function fakeServer(opts: {
  record?: Answer;
  finish?: Answer;
  settle?: Answer;
  xendit?: Answer | "unreachable";
} = {}) {
  const calls: Call[] = [];
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url, method: init?.method ?? "GET", body, headers: new Headers(init?.headers) });
    const reply = (a: Answer) =>
      a.body === undefined ? new Response(null, { status: a.status }) : Response.json(a.body, { status: a.status });
    if (url === `${SUPABASE_URL}/rest/v1/rpc/xendit_record_webhook`) return reply(opts.record ?? { status: 200, body: true });
    if (url === `${SUPABASE_URL}/rest/v1/rpc/xendit_finish_webhook`) return reply(opts.finish ?? { status: 204 });
    if (url === `${SUPABASE_URL}/rest/v1/rpc/xendit_settle_topup`) {
      return reply(opts.settle ?? { status: 200, body: "credited" });
    }
    if (url.startsWith(`${XENDIT_API_URL}/v3/payment_requests/`)) {
      if (opts.xendit === "unreachable") throw new TypeError("network down");
      return reply(opts.xendit ?? { status: 200, body: SUCCEEDED });
    }
    return new Response("unexpected", { status: 404 });
  }) as typeof fetch;
  const rpcCalls = () => calls.filter((c) => c.url.startsWith(`${SUPABASE_URL}/rest/v1/rpc/`));
  const call = (name: string) => calls.filter((c) => c.url === `${SUPABASE_URL}/rest/v1/rpc/${name}`);
  const xenditCalls = () => calls.filter((c) => c.url.startsWith(XENDIT_API_URL));
  return { calls, fetchFn, rpcCalls, call, xenditCalls };
}

function deps(fetchFn: typeof fetch, env: Partial<WebhookEnv> = {}, logs: string[] = []): WebhookDeps {
  return { env: { ...ENV, ...env }, fetch: fetchFn, log: (m) => logs.push(m) };
}

function post(body: unknown = CAPTURE, token: string | null = TOKEN, method = "POST"): Request {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (token !== null) headers["x-callback-token"] = token;
  return new Request("https://x/functions/v1/xendit-webhook", {
    method,
    headers,
    body: method === "GET" ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("tokensMatch", () => {
  it("matches equal tokens only", async () => {
    assert.equal(await tokensMatch(TOKEN, TOKEN), true);
    assert.equal(await tokensMatch(TOKEN.slice(0, -1) + "x", TOKEN), false);
    assert.equal(await tokensMatch(TOKEN.slice(0, -1), TOKEN), false);
    assert.equal(await tokensMatch("", TOKEN), false);
  });
});

describe("readNotification", () => {
  it("builds the dedupe key from event, payment request id and payment id", () => {
    assert.deepEqual(readNotification(CAPTURE), {
      event: "payment.capture",
      paymentRequestId: PR_ID,
      dedupeKey: `payment.capture:${PR_ID}:${CAPTURE.data.payment_id}`,
    });
  });

  it("falls back to the status when there is no payment id", () => {
    assert.equal(readNotification(EXPIRY)?.dedupeKey, `payment_request.expiry:${PR_ID}:EXPIRED`);
  });

  it("reads data.id only for payment_request.* events", () => {
    assert.equal(
      readNotification({ event: "payment_request.expiry", data: { id: "pr-x", status: "EXPIRED" } })?.paymentRequestId,
      "pr-x",
    );
    assert.equal(readNotification({ event: "payment.capture", data: { id: "py-x" } }), null);
  });

  it("refuses bodies without an event or payment request id", () => {
    assert.equal(readNotification(null), null);
    assert.equal(readNotification([]), null);
    assert.equal(readNotification({ data: { payment_request_id: "pr-x" } }), null);
    assert.equal(readNotification({ event: "payment.capture", data: {} }), null);
  });
});

describe("handleWebhook", () => {
  it("answers 401 and calls nothing for a missing token", async () => {
    const s = fakeServer();
    const res = await handleWebhook(post(CAPTURE, null), deps(s.fetchFn));
    assert.equal(res.status, 401);
    assert.equal(s.calls.length, 0);
  });

  it("answers 401 and calls nothing for a wrong token of the same or another length", async () => {
    for (const token of [TOKEN.slice(0, -1) + "x", "short", TOKEN + "x"]) {
      const s = fakeServer();
      const logs: string[] = [];
      const res = await handleWebhook(post(CAPTURE, token), deps(s.fetchFn, {}, logs));
      assert.equal(res.status, 401);
      assert.equal(s.calls.length, 0);
      assert.ok(logs.every((l) => !l.includes(token) && !l.includes(TOKEN)));
    }
  });

  it("answers 500 not configured when XENDIT_WEBHOOK_TOKEN is unset, never accepting all", async () => {
    const s = fakeServer();
    const res = await handleWebhook(post(CAPTURE, ""), deps(s.fetchFn, { webhookToken: undefined }));
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { error: "not configured" });
    assert.equal(s.calls.length, 0);
  });

  it("answers 405 for anything but POST", async () => {
    const s = fakeServer();
    const res = await handleWebhook(post(undefined, TOKEN, "GET"), deps(s.fetchFn));
    assert.equal(res.status, 405);
    assert.equal(s.calls.length, 0);
  });

  it("answers 400 and stores nothing for a body that isn't JSON or has no payment request id", async () => {
    for (const body of ["not json", { event: "payment.capture", data: {} }]) {
      const s = fakeServer();
      const res = await handleWebhook(post(body), deps(s.fetchFn));
      assert.equal(res.status, 400);
      assert.equal(s.calls.length, 0);
    }
  });

  it("settles a capture with the values fetched from Xendit and finishes with the outcome", async () => {
    const s = fakeServer();
    const logs: string[] = [];
    const res = await handleWebhook(post(), deps(s.fetchFn, {}, logs));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true, outcome: "credited" });

    const [record] = s.call("xendit_record_webhook");
    assert.deepEqual(record.body, {
      p_dedupe_key: `payment.capture:${PR_ID}:${CAPTURE.data.payment_id}`,
      p_event: "payment.capture",
      p_payload: CAPTURE,
    });
    assert.equal(record.headers.get("apikey"), SERVICE_KEY);
    assert.equal(record.headers.get("authorization"), `Bearer ${SERVICE_KEY}`);

    const [get] = s.xenditCalls();
    assert.equal(get.url, `${XENDIT_API_URL}/v3/payment_requests/${PR_ID}`);
    assert.equal(get.method, "GET");

    assert.deepEqual(s.call("xendit_finish_webhook")[0].body, {
      p_dedupe_key: `payment.capture:${PR_ID}:${CAPTURE.data.payment_id}`,
      p_outcome: "credited",
      p_error: null,
    });
    assert.ok(logs.some((l) => l.includes(PR_ID) && l.includes("credited")));
    assert.ok(logs.every((l) => !l.includes(TOKEN) && !l.includes(SERVICE_KEY) && !l.includes("captures")));
  });

  it("settles with the fetched amount and status even when the notification says another amount", async () => {
    const forged = structuredClone(CAPTURE);
    forged.data.request_amount = 1;
    forged.data.captures[0].capture_amount = 1;
    forged.data.currency = "USD";
    forged.data.reference_id = "someone-else";
    const s = fakeServer();
    const res = await handleWebhook(post(forged), deps(s.fetchFn));
    assert.equal(res.status, 200);
    assert.deepEqual(s.call("xendit_settle_topup")[0].body, {
      p_payment_request_id: PR_ID,
      p_status: "SUCCEEDED",
      p_amount_centavos: 50_000,
      p_currency: "PHP",
      p_reference_id: SUCCEEDED.reference_id,
    });
  });

  it("passes an open status through to settle (the SQL leaves it unchanged)", async () => {
    const s = fakeServer({
      xendit: { status: 200, body: { ...SUCCEEDED, status: "REQUIRES_ACTION" } },
      settle: { status: 200, body: "unchanged" },
    });
    const res = await handleWebhook(post(EXPIRY), deps(s.fetchFn));
    assert.equal(res.status, 200);
    assert.equal(s.call("xendit_settle_topup")[0].body.p_status, "REQUIRES_ACTION");
    assert.equal(s.call("xendit_finish_webhook")[0].body.p_outcome, "unchanged");
  });

  it("answers 200 without calling Xendit for a notification already processed", async () => {
    const s = fakeServer({ record: { status: 200, body: false } });
    const res = await handleWebhook(post(), deps(s.fetchFn));
    assert.equal(res.status, 200);
    assert.equal(s.xenditCalls().length, 0);
    assert.equal(s.call("xendit_settle_topup").length, 0);
    assert.equal(s.call("xendit_finish_webhook").length, 0);
  });

  it("answers 200 with outcome unknown for a payment request Norte doesn't know (stored, nothing credited)", async () => {
    const s = fakeServer({ settle: { status: 200, body: "unknown" } });
    const res = await handleWebhook(post(), deps(s.fetchFn));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true, outcome: "unknown" });
    assert.equal(s.call("xendit_record_webhook").length, 1);
    assert.deepEqual(s.call("xendit_finish_webhook")[0].body.p_outcome, "unknown");
    assert.equal(s.call("xendit_finish_webhook")[0].body.p_error, null);
  });

  it("answers 503 and records the error when the Xendit GET fails, so Xendit retries", async () => {
    for (const [xendit, reason] of [
      [{ status: 500, body: { error_code: "SERVER_ERROR" } }, "xendit 500"],
      ["unreachable", "xendit 0"],
    ] as const) {
      const s = fakeServer({ xendit });
      const res = await handleWebhook(post(), deps(s.fetchFn));
      assert.equal(res.status, 503);
      assert.equal(s.call("xendit_settle_topup").length, 0);
      assert.deepEqual(s.call("xendit_finish_webhook")[0].body, {
        p_dedupe_key: `payment.capture:${PR_ID}:${CAPTURE.data.payment_id}`,
        p_outcome: "error",
        p_error: reason,
      });
    }
  });

  it("answers 500 when the record RPC fails, and goes no further", async () => {
    const s = fakeServer({ record: { status: 503, body: { message: "down" } } });
    const res = await handleWebhook(post(), deps(s.fetchFn));
    assert.equal(res.status, 500);
    assert.equal(s.xenditCalls().length, 0);
    assert.equal(s.rpcCalls().length, 1);
  });

  it("answers 500 and records the error when the settle RPC fails", async () => {
    const s = fakeServer({ settle: { status: 400, body: { message: "boom" } } });
    const res = await handleWebhook(post(), deps(s.fetchFn));
    assert.equal(res.status, 500);
    assert.deepEqual(s.call("xendit_finish_webhook")[0].body.p_error, "settle 400");
    assert.deepEqual(s.call("xendit_finish_webhook")[0].body.p_outcome, "error");
  });

  it("still answers 200 when finish fails after a successful settle", async () => {
    const s = fakeServer({ finish: { status: 500 } });
    const logs: string[] = [];
    const res = await handleWebhook(post(), deps(s.fetchFn, {}, logs));
    assert.equal(res.status, 200);
    assert.ok(logs.some((l) => l.includes("finish failed")));
  });

  it("finishes other events as ignored with 200 and never calls Xendit", async () => {
    const other = { event: "payment.authorization", data: { payment_request_id: PR_ID, status: "AUTHORIZED" } };
    const s = fakeServer();
    const res = await handleWebhook(post(other), deps(s.fetchFn));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true, outcome: "ignored" });
    assert.equal(s.xenditCalls().length, 0);
    assert.equal(s.call("xendit_settle_topup").length, 0);
    assert.deepEqual(s.call("xendit_finish_webhook")[0].body, {
      p_dedupe_key: `payment.authorization:${PR_ID}:AUTHORIZED`,
      p_outcome: "ignored",
      p_error: null,
    });
  });

  it("does not settle when Xendit answers for another payment request id", async () => {
    const s = fakeServer({ xendit: { status: 200, body: { ...SUCCEEDED, payment_request_id: "pr-other" } } });
    const res = await handleWebhook(post(), deps(s.fetchFn));
    assert.equal(res.status, 500);
    assert.equal(s.call("xendit_settle_topup").length, 0);
    assert.deepEqual(s.call("xendit_finish_webhook")[0].body, {
      p_dedupe_key: `payment.capture:${PR_ID}:${CAPTURE.data.payment_id}`,
      p_outcome: "error",
      p_error: "id mismatch",
    });
  });

  it("answers 200 with outcome unknown when Xendit answers 404 for the id (stored, nothing credited)", async () => {
    const s = fakeServer({ xendit: { status: 404, body: { error_code: "DATA_NOT_FOUND" } } });
    const res = await handleWebhook(post(), deps(s.fetchFn));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true, outcome: "unknown" });
    assert.equal(s.call("xendit_record_webhook").length, 1);
    assert.equal(s.call("xendit_settle_topup").length, 0);
    assert.deepEqual(s.call("xendit_finish_webhook")[0].body, {
      p_dedupe_key: `payment.capture:${PR_ID}:${CAPTURE.data.payment_id}`,
      p_outcome: "unknown",
      p_error: null,
    });
  });

  it("logs no untrusted event name on the 400 path", async () => {
    const s = fakeServer();
    const logs: string[] = [];
    const event = "payment.capture<script>" + "x".repeat(200);
    const res = await handleWebhook(post({ event, data: {} }), deps(s.fetchFn, {}, logs));
    assert.equal(res.status, 400);
    assert.ok(logs.every((l) => !l.includes("<script>")));
    assert.ok(logs.some((l) => l.includes("no payment request id")));
  });

  it("reads data.id for a payment_request.expiry event end to end", async () => {
    const s = fakeServer({
      xendit: { status: 200, body: { ...SUCCEEDED, status: "EXPIRED" } },
      settle: { status: 200, body: "expired" },
    });
    const res = await handleWebhook(
      post({ event: "payment_request.expiry", data: { id: PR_ID, status: "EXPIRED" } }),
      deps(s.fetchFn),
    );
    assert.equal(res.status, 200);
    assert.equal(s.call("xendit_record_webhook")[0].body.p_dedupe_key, `payment_request.expiry:${PR_ID}:EXPIRED`);
    assert.equal(s.xenditCalls()[0].url, `${XENDIT_API_URL}/v3/payment_requests/${PR_ID}`);
    assert.equal(s.call("xendit_settle_topup")[0].body.p_payment_request_id, PR_ID);
    assert.equal(s.call("xendit_finish_webhook")[0].body.p_outcome, "expired");
  });

  it("answers 500 and records the error when settle answers 200 without a string", async () => {
    const s = fakeServer({ settle: { status: 200, body: { outcome: "credited" } } });
    const res = await handleWebhook(post(), deps(s.fetchFn));
    assert.equal(res.status, 500);
    assert.deepEqual(s.call("xendit_finish_webhook")[0].body, {
      p_dedupe_key: `payment.capture:${PR_ID}:${CAPTURE.data.payment_id}`,
      p_outcome: "error",
      p_error: "settle 200",
    });
  });

  it("handles payment.failure and payment_request.expiry", async () => {
    for (const [event, status, outcome] of [
      ["payment.failure", "FAILED", "failed"],
      ["payment_request.expiry", "EXPIRED", "expired"],
    ]) {
      const s = fakeServer({
        xendit: { status: 200, body: { ...SUCCEEDED, status } },
        settle: { status: 200, body: outcome },
      });
      const res = await handleWebhook(
        post({ event, data: { payment_request_id: PR_ID, status } }),
        deps(s.fetchFn),
      );
      assert.equal(res.status, 200);
      assert.equal(s.call("xendit_settle_topup")[0].body.p_status, status);
      assert.equal(s.call("xendit_finish_webhook")[0].body.p_outcome, outcome);
    }
  });
});
