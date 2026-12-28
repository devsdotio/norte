// Run: pnpm test:functions (node --test; Node 22.18+ strips the TypeScript).
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";

import { PAYMONGO_API_URL } from "../_shared/paymongo.ts";
import { handleWebhook, type WebhookDeps, type WebhookEnv } from "./webhook.ts";

const SUPABASE_URL = "https://abcd.supabase.co";
const SERVICE_KEY = "service-role-key";
const SECRET = "whsk_test_secret";
const NOW = new Date("2026-12-28T02:00:00Z");
const T = Math.floor(NOW.getTime() / 1000);
const ENV: WebhookEnv = {
  webhookSecret: SECRET,
  secretKey: "sk_test_abc",
  mode: "test",
  supabaseUrl: SUPABASE_URL,
  serviceRoleKey: SERVICE_KEY,
};
const REF = "norte-topup-11111111-2222-3333-4444-555555555555";

function event(type = "checkout_session.payment.paid", sessionId = "cs_1", id = "evt_1") {
  return {
    data: {
      id,
      type: "event",
      attributes: {
        type,
        livemode: false,
        // A forged copy: the handler must use the fetched session, not this.
        data: { id: sessionId, attributes: { reference_number: "forged", payments: [{ id: "pay_x", attributes: { amount: 1, status: "paid" } }] } },
      },
    },
  };
}

function paidSession(over: Record<string, unknown> = {}) {
  return {
    data: {
      id: "cs_1",
      attributes: {
        status: "active",
        reference_number: REF,
        payments: [
          {
            id: "pay_1",
            attributes: { amount: 50_000, currency: "PHP", fee: 1250, net_amount: 48_750, status: "paid", source: { type: "paymaya" } },
          },
        ],
        ...over,
      },
    },
  };
}

type Answer = { status: number; body?: unknown };
type Call = { url: string; body: any };

function fakeServer(opts: { record?: Answer; session?: Answer | "unreachable"; settle?: Answer; finish?: Answer } = {}) {
  const calls: Call[] = [];
  const reply = (a: Answer) => new Response(a.body === undefined ? null : JSON.stringify(a.body), { status: a.status });
  const fetchFn = (async (url: string, init: RequestInit = {}) => {
    const body = init.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url, body });
    if (url.endsWith("/rpc/payment_record_webhook")) return reply(opts.record ?? { status: 200, body: true });
    if (url.endsWith("/rpc/payment_settle_topup")) return reply(opts.settle ?? { status: 200, body: "credited" });
    if (url.endsWith("/rpc/payment_finish_webhook")) return reply(opts.finish ?? { status: 204 });
    if (url.startsWith(`${PAYMONGO_API_URL}/v1/checkout_sessions/`)) {
      if (opts.session === "unreachable") throw new TypeError("down");
      return reply(opts.session ?? { status: 200, body: paidSession() });
    }
    return new Response("unexpected", { status: 404 });
  }) as typeof fetch;
  return { calls, fetchFn };
}

function signed(body: unknown, opts: { secret?: string; t?: number; part?: "te" | "li" } = {}): Request {
  const raw = JSON.stringify(body);
  const t = opts.t ?? T;
  const mac = createHmac("sha256", opts.secret ?? SECRET).update(`${t}.${raw}`).digest("hex");
  const part = opts.part ?? "te";
  return new Request("https://x/functions/v1/paymongo-webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "paymongo-signature": `t=${t},te=${part === "te" ? mac : ""},li=${part === "li" ? mac : ""}` },
    body: raw,
  });
}

function deps(fetchFn: typeof fetch, logs: string[] = [], env: Partial<WebhookEnv> = {}): WebhookDeps {
  return { env: { ...ENV, ...env }, fetch: fetchFn, log: (m) => logs.push(m), now: () => NOW };
}

const callsTo = (calls: Call[], part: string) => calls.filter((c) => c.url.includes(part));

describe("handleWebhook", () => {
  it("credits from the fetched session, never the notification's copy", async () => {
    const { calls, fetchFn } = fakeServer();
    const res = await handleWebhook(signed(event()), deps(fetchFn));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true, outcome: "credited" });
    const [settle] = callsTo(calls, "/rpc/payment_settle_topup");
    assert.deepEqual(settle.body, {
      p_provider_payment_id: "cs_1",
      p_status: "SUCCEEDED",
      p_amount_centavos: 50_000,
      p_currency: "PHP",
      p_reference_id: REF,
      p_charge_id: "pay_1",
      p_paid_via: "paymaya",
      p_fee_centavos: 1250,
    });
    assert.deepEqual(callsTo(calls, "/rpc/payment_record_webhook")[0].body.p_dedupe_key, "evt_1");
    assert.deepEqual(callsTo(calls, "/rpc/payment_finish_webhook")[0].body, {
      p_dedupe_key: "evt_1",
      p_outcome: "credited",
      p_error: null,
    });
  });

  it("refuses a bad, stale, other-mode or missing signature before touching anything", async () => {
    for (const req of [
      signed(event(), { secret: "whsk_wrong" }),
      signed(event(), { t: T - 600 }),
      signed(event(), { part: "li" }),
      new Request("https://x", { method: "POST", body: JSON.stringify(event()) }),
    ]) {
      const { calls, fetchFn } = fakeServer();
      const res = await handleWebhook(req, deps(fetchFn));
      assert.equal(res.status, 401);
      assert.equal(calls.length, 0);
    }
  });

  it("checks the live part in live mode", async () => {
    const { fetchFn } = fakeServer();
    const res = await handleWebhook(signed(event(), { part: "li" }), deps(fetchFn, [], { mode: "live", secretKey: "sk_live_x" }));
    assert.equal(res.status, 200);
  });

  it("an event already processed answers at once", async () => {
    const { calls, fetchFn } = fakeServer({ record: { status: 200, body: false } });
    const res = await handleWebhook(signed(event()), deps(fetchFn));
    assert.deepEqual(await res.json(), { ok: true, outcome: "duplicate" });
    assert.equal(callsTo(calls, PAYMONGO_API_URL).length, 0);
    assert.equal(callsTo(calls, "/rpc/payment_settle_topup").length, 0);
  });

  it("other events are stored and ignored", async () => {
    const { calls, fetchFn } = fakeServer();
    const res = await handleWebhook(signed(event("payment.paid", "pay_1")), deps(fetchFn));
    assert.deepEqual(await res.json(), { ok: true, outcome: "ignored" });
    assert.equal(callsTo(calls, "/rpc/payment_record_webhook").length, 1);
    assert.equal(callsTo(calls, "/rpc/payment_settle_topup").length, 0);
    assert.equal(callsTo(calls, "/rpc/payment_finish_webhook")[0].body.p_outcome, "ignored");
  });

  it("a session PayMongo doesn't know is unknown, nothing credited", async () => {
    const { calls, fetchFn } = fakeServer({ session: { status: 404 } });
    const res = await handleWebhook(signed(event()), deps(fetchFn));
    assert.deepEqual(await res.json(), { ok: true, outcome: "unknown" });
    assert.equal(callsTo(calls, "/rpc/payment_settle_topup").length, 0);
  });

  it("PayMongo down → 503 and the event stays unprocessed for the retry", async () => {
    const { calls, fetchFn } = fakeServer({ session: "unreachable" });
    const res = await handleWebhook(signed(event()), deps(fetchFn));
    assert.equal(res.status, 503);
    assert.deepEqual(callsTo(calls, "/rpc/payment_finish_webhook")[0].body, {
      p_dedupe_key: "evt_1",
      p_outcome: "error",
      p_error: "paymongo 0",
    });
  });

  it("an answer for another session is refused", async () => {
    const other = paidSession();
    other.data.id = "cs_2";
    const { calls, fetchFn } = fakeServer({ session: { status: 200, body: other } });
    const res = await handleWebhook(signed(event()), deps(fetchFn));
    assert.equal(res.status, 500);
    assert.equal(callsTo(calls, "/rpc/payment_settle_topup").length, 0);
  });

  it("a session not paid after all settles as PENDING (changes nothing)", async () => {
    const { calls, fetchFn } = fakeServer({
      session: { status: 200, body: paidSession({ payments: [{ id: "pay_1", attributes: { amount: 50_000, status: "failed" } }] }) },
      settle: { status: 200, body: "unchanged" },
    });
    await handleWebhook(signed(event()), deps(fetchFn));
    const [settle] = callsTo(calls, "/rpc/payment_settle_topup");
    assert.equal(settle.body.p_status, "PENDING");
    assert.equal(settle.body.p_amount_centavos, null);
  });

  it("a refunded payment is sent as REFUNDED (review, never credit)", async () => {
    const { calls, fetchFn } = fakeServer({
      session: { status: 200, body: paidSession({ payments: [{ id: "pay_1", attributes: { amount: 50_000, currency: "PHP", status: "refunded" } }] }) },
      settle: { status: 200, body: "review" },
    });
    await handleWebhook(signed(event()), deps(fetchFn));
    assert.equal(callsTo(calls, "/rpc/payment_settle_topup")[0].body.p_status, "REFUNDED");
  });

  it("a paid session whose payment can't be read is not settled and answers 500 for a retry", async () => {
    const { calls, fetchFn } = fakeServer({ session: { status: 200, body: paidSession({ status: "paid", payments: [] }) } });
    const res = await handleWebhook(signed(event()), deps(fetchFn));
    assert.equal(res.status, 500);
    assert.equal(callsTo(calls, "/rpc/payment_settle_topup").length, 0);
    assert.equal(callsTo(calls, "/rpc/payment_finish_webhook")[0].body.p_error, "paid but unreadable");
  });

  it("a failed settle or inbox write answers 500 so PayMongo retries", async () => {
    let { fetchFn } = fakeServer({ settle: { status: 500 } });
    assert.equal((await handleWebhook(signed(event()), deps(fetchFn))).status, 500);
    ({ fetchFn } = fakeServer({ record: { status: 500 } }));
    assert.equal((await handleWebhook(signed(event()), deps(fetchFn))).status, 500);
  });

  it("not configured → 500; GET → 405; not JSON or no event id → 400", async () => {
    const { fetchFn } = fakeServer();
    assert.equal((await handleWebhook(signed(event()), deps(fetchFn, [], { webhookSecret: "" }))).status, 500);
    assert.equal((await handleWebhook(new Request("https://x"), deps(fetchFn))).status, 405);
    assert.equal((await handleWebhook(signed({ data: { id: "nope" } }), deps(fetchFn))).status, 400);
  });

  it("logs ids and outcomes only, never secrets, signatures or payloads", async () => {
    const logs: string[] = [];
    const { fetchFn } = fakeServer();
    const req = signed(event());
    const sig = req.headers.get("paymongo-signature")!;
    await handleWebhook(req, deps(fetchFn, logs));
    const all = logs.join("\n");
    for (const secret of [SECRET, SERVICE_KEY, ENV.secretKey!, sig, "forged", REF]) {
      assert.ok(!all.includes(secret), `log leaks ${secret}`);
    }
  });
});
