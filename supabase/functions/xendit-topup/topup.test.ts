// Run: pnpm test:functions (node --test; Node 22.18+ strips the TypeScript).
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { XENDIT_API_URL } from "../_shared/xendit.ts";
import { DESCRIPTION, handleTopup, type TopupDeps, type TopupEnv } from "./topup.ts";

const SUPABASE_URL = "https://abcd.supabase.co";
const SERVICE_KEY = "service-role-key";
const ANON_KEY = "anon-key";
const RIDER_JWT = "Bearer rider-jwt";
const RETURN_BASE = "https://admin.norte.ph";
const ENV: TopupEnv = {
  secretKey: "xnd_development_abc123",
  mode: "test",
  supabaseUrl: SUPABASE_URL,
  serviceRoleKey: SERVICE_KEY,
  anonKey: ANON_KEY,
  returnBaseUrl: RETURN_BASE,
};

const TOPUP_ID = "11111111-2222-3333-4444-555555555555";
const ROW_EXPIRES = "2026-12-23T10:30:00.000Z";

type Row = {
  id: string;
  status: string;
  amount_centavos: number;
  xendit_reference_id: string;
  xendit_payment_request_id: string | null;
  checkout_url: string | null;
  expires_at: string | null;
};

function row(over: Partial<Row> = {}): Row {
  return {
    id: TOPUP_ID,
    status: "pending",
    amount_centavos: 50_000,
    xendit_reference_id: `norte-topup-${TOPUP_ID}`,
    xendit_payment_request_id: null,
    checkout_url: null,
    expires_at: ROW_EXPIRES,
    ...over,
  };
}

type Answer = { status: number; body?: unknown };
type Call = { url: string; method: string; body: any; headers: Headers };

function fakeServer(opts: {
  start?: Answer;
  xendit?: Answer | "unreachable";
  attach?: Answer;
  markFailed?: Answer;
  reread?: Answer;
} = {}) {
  const calls: Call[] = [];
  /** What attach stored, so the default re-read sees the row as the database would. */
  let attachedUrl: string | null = null;
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url, method: init?.method ?? "GET", body, headers: new Headers(init?.headers) });
    const reply = (a: Answer) =>
      a.body === undefined ? new Response(null, { status: a.status }) : Response.json(a.body, { status: a.status });
    if (url === `${SUPABASE_URL}/rest/v1/rpc/rider_start_xendit_topup`) {
      return reply(opts.start ?? { status: 200, body: row() });
    }
    if (url === `${SUPABASE_URL}/rest/v1/rpc/xendit_attach_payment_request`) {
      const answer = opts.attach ?? { status: 204 };
      if (answer.status < 300) attachedUrl = body.p_checkout_url;
      return reply(answer);
    }
    if (url === `${SUPABASE_URL}/rest/v1/rpc/xendit_mark_start_failed`) {
      return reply(opts.markFailed ?? { status: 204 });
    }
    if (url.startsWith(`${SUPABASE_URL}/rest/v1/rider_credit_topups?`)) {
      return reply(
        opts.reread ?? {
          status: 200,
          body: attachedUrl ? [{ id: TOPUP_ID, status: "pending", checkout_url: attachedUrl }] : [],
        },
      );
    }
    if (url === `${XENDIT_API_URL}/v3/payment_requests`) {
      if (opts.xendit === "unreachable") throw new TypeError("network down");
      return reply(
        opts.xendit ?? {
          status: 201,
          body: {
            payment_request_id: "pr-abc",
            reference_id: body.reference_id,
            status: "REQUIRES_ACTION",
            request_amount: body.request_amount,
            currency: "PHP",
            actions: [{ type: "REDIRECT_CUSTOMER", descriptor: "WEB_URL", value: "https://checkout.xendit.co/pr-abc" }],
            channel_properties: { expires_at: "2026-12-23T10:29:00.000Z" },
          },
        },
      );
    }
    return new Response("unexpected", { status: 404 });
  }) as typeof fetch;
  return { calls, fetchFn };
}

function deps(fetchFn: typeof fetch, env: Partial<TopupEnv> = {}, logs: string[] = []): TopupDeps {
  return { env: { ...ENV, ...env }, fetch: fetchFn, log: (m) => logs.push(m) };
}

function post(body: unknown = { amountCentavos: 50_000 }, auth: string | null = RIDER_JWT): Request {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (auth) headers.authorization = auth;
  return new Request("https://x/functions/v1/xendit-topup", {
    method: "POST",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const callsTo = (calls: Call[], part: string) => calls.filter((c) => c.url.includes(part));
const xenditCalls = (calls: Call[]) => calls.filter((c) => c.url.startsWith(XENDIT_API_URL));

describe("handleTopup", () => {
  it("starts the top-up as the rider, never with the service key", async () => {
    const { calls, fetchFn } = fakeServer();
    await handleTopup(post(), deps(fetchFn));
    const [start] = callsTo(calls, "/rpc/rider_start_xendit_topup");
    assert.equal(start.headers.get("authorization"), RIDER_JWT);
    assert.equal(start.headers.get("apikey"), ANON_KEY);
    assert.deepEqual(start.body, { p_amount_centavos: 50_000 });
    for (const c of calls.filter((c) => !c.url.startsWith(XENDIT_API_URL))) {
      if (c.url.includes("rider_start_xendit_topup") || c.url.includes("/rider_credit_topups?")) {
        assert.ok(!String(c.headers.get("authorization")).includes(SERVICE_KEY));
        assert.notEqual(c.headers.get("apikey"), SERVICE_KEY);
      }
    }
  });

  it("creates the GCash payment with the row's reference, amount, expiry and return URLs", async () => {
    const { calls, fetchFn } = fakeServer();
    const res = await handleTopup(post(), deps(fetchFn));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { topupId: TOPUP_ID, checkoutUrl: "https://checkout.xendit.co/pr-abc" });

    const [create] = xenditCalls(calls);
    assert.equal(create.body.reference_id, `norte-topup-${TOPUP_ID}`);
    assert.equal(create.headers.get("idempotency-key"), `norte-topup-${TOPUP_ID}`);
    assert.equal(create.body.request_amount, 500);
    assert.equal(create.body.description, DESCRIPTION);
    assert.equal(DESCRIPTION, "Norte commission credit");
    assert.equal(create.body.channel_properties.expires_at, ROW_EXPIRES);
    assert.equal(
      create.body.channel_properties.success_return_url,
      `${RETURN_BASE}/pay/return?topup=${TOPUP_ID}&status=success`,
    );
    assert.equal(
      create.body.channel_properties.failure_return_url,
      `${RETURN_BASE}/pay/return?topup=${TOPUP_ID}&status=failure`,
    );
  });

  it("attaches the payment request with the service key and Xendit's expiry", async () => {
    const { calls, fetchFn } = fakeServer();
    await handleTopup(post(), deps(fetchFn));
    const [attach] = callsTo(calls, "/rpc/xendit_attach_payment_request");
    assert.equal(attach.headers.get("authorization"), `Bearer ${SERVICE_KEY}`);
    assert.equal(attach.headers.get("apikey"), SERVICE_KEY);
    assert.deepEqual(attach.body, {
      p_topup_id: TOPUP_ID,
      p_payment_request_id: "pr-abc",
      p_checkout_url: "https://checkout.xendit.co/pr-abc",
      p_expires_at: "2026-12-23T10:29:00.000Z",
    });
  });

  it("attaches with the row's expiry when Xendit returns none", async () => {
    const { calls, fetchFn } = fakeServer({
      xendit: {
        status: 201,
        body: {
          payment_request_id: "pr-abc",
          status: "REQUIRES_ACTION",
          request_amount: 500,
          currency: "PHP",
          actions: [{ descriptor: "WEB_URL", value: "https://checkout.xendit.co/pr-abc" }],
        },
      },
    });
    const res = await handleTopup(post(), deps(fetchFn));
    assert.equal(res.status, 200);
    assert.equal(callsTo(calls, "/rpc/xendit_attach_payment_request")[0].body.p_expires_at, ROW_EXPIRES);
  });

  it("returns a row that already has a checkout without calling Xendit", async () => {
    const { calls, fetchFn } = fakeServer({
      start: {
        status: 200,
        body: row({ xendit_payment_request_id: "pr-old", checkout_url: "https://checkout.xendit.co/pr-old" }),
      },
    });
    const res = await handleTopup(post(), deps(fetchFn));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { topupId: TOPUP_ID, checkoutUrl: "https://checkout.xendit.co/pr-old" });
    assert.equal(xenditCalls(calls).length, 0);
    assert.equal(callsTo(calls, "/rpc/xendit_attach_payment_request").length, 0);
  });

  it("accepts the row as a one-element array too", async () => {
    const { fetchFn } = fakeServer({
      start: { status: 200, body: [row({ checkout_url: "https://checkout.xendit.co/pr-old" })] },
    });
    const res = await handleTopup(post(), deps(fetchFn));
    assert.equal(res.status, 200);
    assert.equal((await res.json()).checkoutUrl, "https://checkout.xendit.co/pr-old");
  });

  it("a Xendit 5xx marks the start failed and answers 502", async () => {
    const { calls, fetchFn } = fakeServer({ xendit: { status: 503, body: { error_code: "SERVER_ERROR" } } });
    const res = await handleTopup(post(), deps(fetchFn));
    assert.equal(res.status, 502);
    assert.deepEqual(await res.json(), { error: "GCash isn't answering. Try again in a minute." });
    const [mark] = callsTo(calls, "/rpc/xendit_mark_start_failed");
    assert.deepEqual(mark.body, { p_topup_id: TOPUP_ID, p_error: "xendit 503" });
    assert.equal(mark.headers.get("authorization"), `Bearer ${SERVICE_KEY}`);
    assert.equal(callsTo(calls, "/rpc/xendit_attach_payment_request").length, 0);
  });

  it("a Xendit 4xx or no answer marks the start failed too", async () => {
    for (const [xendit, reason] of [
      [{ status: 400, body: { error_code: "API_VALIDATION_ERROR", message: "secret detail" } }, "xendit 400"],
      ["unreachable", "xendit 0"],
    ] as const) {
      const { calls, fetchFn } = fakeServer({ xendit });
      const res = await handleTopup(post(), deps(fetchFn));
      assert.equal(res.status, 502);
      assert.equal(callsTo(calls, "/rpc/xendit_mark_start_failed")[0].body.p_error, reason);
    }
  });

  it("a Xendit answer without a checkout link marks the start failed", async () => {
    const { calls, fetchFn } = fakeServer({
      xendit: { status: 201, body: { payment_request_id: "pr-abc", status: "REQUIRES_ACTION", request_amount: 500 } },
    });
    const res = await handleTopup(post(), deps(fetchFn));
    assert.equal(res.status, 502);
    assert.equal(callsTo(calls, "/rpc/xendit_mark_start_failed").length, 1);
    assert.equal(callsTo(calls, "/rpc/xendit_attach_payment_request").length, 0);
  });

  it("passes an RPC refusal's message through with 400", async () => {
    const { calls, fetchFn } = fakeServer({
      start: { status: 400, body: { code: "P0001", message: "Top up at least ₱100." } },
    });
    const res = await handleTopup(post(), deps(fetchFn));
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: "Top up at least ₱100." });
    assert.equal(xenditCalls(calls).length, 0);
  });

  it("answers 500 not configured when checkKey fails, before anything else", async () => {
    for (const env of [{ secretKey: "xnd_production_abc" }, { mode: "sandbox" }, { secretKey: "" }]) {
      const { calls, fetchFn } = fakeServer();
      const res = await handleTopup(post(), deps(fetchFn, env));
      assert.equal(res.status, 500);
      assert.deepEqual(await res.json(), { error: "not configured" });
      assert.equal(calls.length, 0);
    }
  });

  it("answers 500 not configured without Supabase settings or a return URL", async () => {
    for (const env of [{ supabaseUrl: "" }, { serviceRoleKey: "" }, { anonKey: "" }, { returnBaseUrl: "" }]) {
      const { calls, fetchFn } = fakeServer();
      const res = await handleTopup(post(), deps(fetchFn, env));
      assert.equal(res.status, 500);
      assert.equal(calls.length, 0);
    }
  });

  it("answers 401 without an Authorization header", async () => {
    const { calls, fetchFn } = fakeServer();
    const res = await handleTopup(post(undefined, null), deps(fetchFn));
    assert.equal(res.status, 401);
    assert.equal(calls.length, 0);
  });

  it("answers 400 Enter an amount. for a missing or bad amount", async () => {
    for (const body of [{}, { amountCentavos: 0 }, { amountCentavos: -5 }, { amountCentavos: 100.5 }, { amountCentavos: "500" }, "not json", [1]]) {
      const { calls, fetchFn } = fakeServer();
      const res = await handleTopup(post(body), deps(fetchFn));
      assert.equal(res.status, 400);
      assert.deepEqual(await res.json(), { error: "Enter an amount." });
      assert.equal(calls.length, 0);
    }
  });

  it("answers OPTIONS with CORS headers and refuses other methods", async () => {
    const { fetchFn } = fakeServer();
    const pre = await handleTopup(new Request("https://x/f", { method: "OPTIONS" }), deps(fetchFn));
    assert.equal(pre.status, 200);
    assert.match(pre.headers.get("access-control-allow-headers") ?? "", /authorization/);
    const get = await handleTopup(new Request("https://x/f", { method: "GET", headers: { authorization: RIDER_JWT } }), deps(fetchFn));
    assert.equal(get.status, 405);
  });

  it("refuses a returned row that is no longer pending", async () => {
    const { calls, fetchFn } = fakeServer({ start: { status: 200, body: row({ status: "expired" }) } });
    const res = await handleTopup(post(), deps(fetchFn));
    assert.equal(res.status, 409);
    assert.deepEqual(await res.json(), { error: "That payment has ended. Tap Pay with GCash to start again." });
    assert.equal(xenditCalls(calls).length, 0);
  });

  describe("a double tap (another call is setting the payment up)", () => {
    it("Xendit 409 on a reused row → no mark-failed, re-read", async () => {
      const { calls, fetchFn } = fakeServer({
        xendit: { status: 409, body: { error_code: "DUPLICATE_ERROR" } },
        reread: {
          status: 200,
          body: [{ id: TOPUP_ID, status: "pending", checkout_url: "https://checkout.xendit.co/pr-abc" }],
        },
      });
      const res = await handleTopup(post(), deps(fetchFn));
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { topupId: TOPUP_ID, checkoutUrl: "https://checkout.xendit.co/pr-abc" });
      assert.equal(callsTo(calls, "/rpc/xendit_mark_start_failed").length, 0);
      assert.equal(callsTo(calls, "/rpc/xendit_attach_payment_request").length, 0);
      assert.equal(callsTo(calls, "/rest/v1/rider_credit_topups?")[0].headers.get("authorization"), RIDER_JWT);
    });

    it("attach succeeds but row is now cancelled → 409 ended", async () => {
      const { calls, fetchFn } = fakeServer({
        reread: {
          status: 200,
          body: [{ id: TOPUP_ID, status: "cancelled", checkout_url: "https://checkout.xendit.co/pr-abc" }],
        },
      });
      const res = await handleTopup(post(), deps(fetchFn));
      assert.equal(res.status, 409);
      assert.deepEqual(await res.json(), { error: "That payment has ended. Tap Pay with GCash to start again." });
      assert.equal(callsTo(calls, "/rpc/xendit_attach_payment_request").length, 1);
      assert.equal(callsTo(calls, "/rpc/xendit_mark_start_failed").length, 0);
    });

    it("attach succeeds but row is now failed → 409 ended", async () => {
      const { fetchFn } = fakeServer({
        reread: { status: 200, body: [{ id: TOPUP_ID, status: "failed", checkout_url: "https://checkout.xendit.co/pr-abc" }] },
      });
      const res = await handleTopup(post(), deps(fetchFn));
      assert.equal(res.status, 409);
    });

    it("attach raising already attached re-reads the row as the rider and returns its checkout", async () => {
      const { calls, fetchFn } = fakeServer({
        attach: { status: 400, body: { code: "P0001", message: "already attached" } },
        reread: {
          status: 200,
          body: [{ id: TOPUP_ID, status: "pending", checkout_url: "https://checkout.xendit.co/pr-abc" }],
        },
      });
      const res = await handleTopup(post(), deps(fetchFn));
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { topupId: TOPUP_ID, checkoutUrl: "https://checkout.xendit.co/pr-abc" });
      assert.equal(callsTo(calls, "/rpc/xendit_mark_start_failed").length, 0);
      const [reread] = callsTo(calls, "/rest/v1/rider_credit_topups?");
      assert.equal(reread.method, "GET");
      assert.match(reread.url, new RegExp(`id=eq\\.${TOPUP_ID}`));
      assert.equal(reread.headers.get("authorization"), RIDER_JWT);
      assert.equal(reread.headers.get("apikey"), ANON_KEY);
    });

    it("answers 409 still being set up when the re-read has no checkout yet", async () => {
      const { calls, fetchFn } = fakeServer({
        attach: { status: 400, body: { code: "P0001", message: "already attached" } },
        reread: { status: 200, body: [{ id: TOPUP_ID, status: "pending", checkout_url: null }] },
      });
      const res = await handleTopup(post(), deps(fetchFn));
      assert.equal(res.status, 409);
      assert.deepEqual(await res.json(), { error: "Your GCash payment is still being set up. Try again in a few seconds." });
      assert.equal(callsTo(calls, "/rpc/xendit_mark_start_failed").length, 0);
    });

    it("answers 409 ended when the re-read row is no longer pending", async () => {
      const { fetchFn } = fakeServer({
        attach: { status: 400, body: { code: "P0001", message: "already attached" } },
        reread: {
          status: 200,
          body: [{ id: TOPUP_ID, status: "cancelled", checkout_url: "https://checkout.xendit.co/pr-abc" }],
        },
      });
      const res = await handleTopup(post(), deps(fetchFn));
      assert.equal(res.status, 409);
      assert.deepEqual(await res.json(), { error: "That payment has ended. Tap Pay with GCash to start again." });
    });

    it("a returned row with a request id but no checkout is re-read, not sent to Xendit", async () => {
      const { calls, fetchFn } = fakeServer({
        start: { status: 200, body: row({ xendit_payment_request_id: "pr-abc" }) },
        reread: { status: 200, body: [] },
      });
      const res = await handleTopup(post(), deps(fetchFn));
      assert.equal(res.status, 409);
      assert.equal(xenditCalls(calls).length, 0);
      assert.equal(callsTo(calls, "/rpc/xendit_mark_start_failed").length, 0);
    });
  });

  it("logs ids and statuses only, never the rider's token, keys or Xendit's body", async () => {
    const logs: string[] = [];
    const { fetchFn } = fakeServer({ xendit: { status: 400, body: { message: "secret detail" } } });
    await handleTopup(post(), deps(fetchFn, {}, logs));
    const all = logs.join("\n");
    assert.ok(logs.length > 0);
    for (const secret of ["rider-jwt", SERVICE_KEY, ANON_KEY, ENV.secretKey!, "secret detail"]) {
      assert.ok(!all.includes(secret), `log leaks ${secret}`);
    }
  });
});
