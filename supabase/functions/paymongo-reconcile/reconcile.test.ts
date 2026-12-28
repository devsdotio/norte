// Run: pnpm test:functions (node --test; Node 22.18+ strips the TypeScript).
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PAYMONGO_API_URL } from "../_shared/paymongo.ts";
import { handleReconcile, manilaDayWindow, manilaYesterday, type ReconcileDeps, type ReconcileEnv } from "./reconcile.ts";

const SUPABASE_URL = "https://abcd.supabase.co";
const SERVICE_KEY = "service-role-key";
const SECRET = "reconcile-secret-0123456789";
const NOW = new Date("2026-12-28T02:00:00Z");
const ENV: ReconcileEnv = {
  reconcileSecret: SECRET,
  secretKey: "sk_test_abc",
  mode: "test",
  supabaseUrl: SUPABASE_URL,
  serviceRoleKey: SERVICE_KEY,
};

type Session = { status?: string; paid?: { amount: number; status?: string; fee?: number } | null; code?: number };

function sessionBody(id: string, s: Session) {
  return {
    data: {
      id,
      attributes: {
        status: s.status ?? "active",
        reference_number: `norte-topup-${id}`,
        payments: s.paid
          ? [{ id: `pay_${id}`, attributes: { amount: s.paid.amount, currency: "PHP", fee: s.paid.fee ?? 100, status: s.paid.status ?? "paid", source: { type: "gcash" } } }]
          : [],
      },
    },
  };
}

type Call = { url: string; method: string; body: any };

function fakeServer(opts: {
  sweep?: unknown[];
  daily?: unknown[];
  sessions?: Record<string, Session>;
  /** What /expire answers per id: a status code (400 = already paid / in progress), or the new session. */
  expire?: Record<string, number | Session>;
  /** Sessions as they are after a refused expire. */
  after?: Record<string, Session>;
  settle?: (body: any) => string;
} = {}) {
  const calls: Call[] = [];
  const expired = new Set<string>();
  const reply = (status: number, body?: unknown) =>
    new Response(body === undefined ? null : JSON.stringify(body), { status });
  const fetchFn = (async (url: string, init: RequestInit = {}) => {
    const body = init.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url, method: init.method ?? "GET", body });
    const rpc = url.startsWith(`${SUPABASE_URL}/rest/v1/rpc/`) ? url.slice(`${SUPABASE_URL}/rest/v1/rpc/`.length) : null;
    if (rpc === "payment_open_reconciliation_run") return reply(200, "run-1");
    if (rpc === "payment_close_reconciliation_run") return reply(204);
    if (rpc === "payment_pending_for_sweep") return reply(200, opts.sweep ?? []);
    if (rpc === "payment_topups_for_daily") return reply(200, opts.daily ?? []);
    if (rpc === "payment_settle_topup") return reply(200, opts.settle?.(body) ?? (body.p_status === "SUCCEEDED" ? "credited" : "expired"));
    if (rpc === "payment_add_reconciliation_item" || rpc === "payment_record_fee") return reply(204);
    const m = url.match(/\/v1\/checkout_sessions\/([^/]+)(\/expire)?$/);
    if (m && url.startsWith(PAYMONGO_API_URL)) {
      const id = decodeURIComponent(m[1]);
      if (m[2]) {
        const e = opts.expire?.[id] ?? { status: "expired" };
        if (typeof e === "number") return reply(e, { errors: [{ code: "resource_failed_state" }] });
        expired.add(id);
        return reply(200, sessionBody(id, e));
      }
      const s = expired.has(id) ? { status: "expired" } : (opts.after && calls.some((c) => c.url.endsWith(`${id}/expire`)) ? opts.after[id] : undefined) ?? opts.sessions?.[id];
      if (!s) return reply(404, { errors: [] });
      if (s.code) return reply(s.code, {});
      return reply(200, sessionBody(id, s));
    }
    return reply(404);
  }) as typeof fetch;
  return { calls, fetchFn };
}

function post(body: unknown, auth = `Bearer ${SECRET}`): Request {
  return new Request("https://x/functions/v1/paymongo-reconcile", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: auth },
    body: JSON.stringify(body),
  });
}

function deps(fetchFn: typeof fetch, logs: string[] = []): ReconcileDeps {
  return { env: ENV, fetch: fetchFn, log: (m) => logs.push(m), now: () => NOW };
}

const callsTo = (calls: Call[], part: string) => calls.filter((c) => c.url.includes(part));
const settles = (calls: Call[]) => callsTo(calls, "/rpc/payment_settle_topup").map((c) => c.body);
const items = (calls: Call[]) => callsTo(calls, "/rpc/payment_add_reconciliation_item").map((c) => c.body);
const future = new Date(NOW.getTime() + 60_000).toISOString();
const past = new Date(NOW.getTime() - 60_000).toISOString();

describe("Manila days", () => {
  it("yesterday in Manila, and its window in UTC", () => {
    assert.equal(manilaYesterday(new Date("2026-12-27T17:00:00Z")), "2026-12-27"); // 01:00 on the 28th in Manila
    assert.equal(manilaYesterday(new Date("2026-12-27T15:00:00Z")), "2026-12-26");
    assert.deepEqual(manilaDayWindow("2026-12-27"), { start: "2026-12-26T16:00:00.000Z", end: "2026-12-27T16:00:00.000Z" });
  });
});

describe("sweep", () => {
  it("settles a paid session, even one Norte cancelled", async () => {
    const { calls, fetchFn } = fakeServer({
      sweep: [{ topup_id: "t1", provider_payment_id: "cs_1", status: "cancelled", expires_at: future }],
      sessions: { cs_1: { paid: { amount: 30_000, fee: 750 } } },
    });
    const res = await handleReconcile(post({ kind: "sweep" }), deps(fetchFn));
    assert.deepEqual(await res.json(), { runId: "run-1", checked: 1, mismatches: 0, errors: 0 });
    assert.deepEqual(settles(calls), [
      {
        p_provider_payment_id: "cs_1",
        p_status: "SUCCEEDED",
        p_amount_centavos: 30_000,
        p_currency: "PHP",
        p_reference_id: "norte-topup-cs_1",
        p_charge_id: "pay_cs_1",
        p_paid_via: "gcash",
        p_fee_centavos: 750,
      },
    ]);
    assert.equal(callsTo(calls, "/expire").length, 0);
  });

  it("leaves an open session Norte still offers", async () => {
    const { calls, fetchFn } = fakeServer({
      sweep: [{ topup_id: "t1", provider_payment_id: "cs_1", status: "pending", expires_at: future }],
      sessions: { cs_1: {} },
    });
    await handleReconcile(post({ kind: "sweep" }), deps(fetchFn));
    assert.equal(callsTo(calls, "/expire").length, 0);
    assert.equal(settles(calls).length, 0);
  });

  it("expires at PayMongo a session past its expiry, or one Norte cancelled, then settles EXPIRED", async () => {
    const { calls, fetchFn } = fakeServer({
      sweep: [
        { topup_id: "t1", provider_payment_id: "cs_1", status: "pending", expires_at: past },
        { topup_id: "t2", provider_payment_id: "cs_2", status: "cancelled", expires_at: future },
      ],
      sessions: { cs_1: {}, cs_2: {} },
    });
    await handleReconcile(post({ kind: "sweep" }), deps(fetchFn));
    assert.deepEqual(callsTo(calls, "/expire").map((c) => c.method), ["POST", "POST"]);
    assert.deepEqual(settles(calls).map((s) => [s.p_provider_payment_id, s.p_status]).sort(), [
      ["cs_1", "EXPIRED"],
      ["cs_2", "EXPIRED"],
    ]);
  });

  it("an expire refused because it was paid meanwhile settles the payment", async () => {
    const { calls, fetchFn } = fakeServer({
      sweep: [{ topup_id: "t1", provider_payment_id: "cs_1", status: "pending", expires_at: past }],
      sessions: { cs_1: {} },
      expire: { cs_1: 400 },
      after: { cs_1: { paid: { amount: 20_000 } } },
    });
    const res = await handleReconcile(post({ kind: "sweep" }), deps(fetchFn));
    assert.equal((await res.json()).errors, 0);
    assert.deepEqual(settles(calls).map((s) => s.p_status), ["SUCCEEDED"]);
  });

  it("an expire refused for a payment in progress is left for the next sweep", async () => {
    const { calls, fetchFn } = fakeServer({
      sweep: [{ topup_id: "t1", provider_payment_id: "cs_1", status: "pending", expires_at: past }],
      sessions: { cs_1: {} },
      expire: { cs_1: 400 },
      after: { cs_1: {} },
    });
    const res = await handleReconcile(post({ kind: "sweep" }), deps(fetchFn));
    assert.equal((await res.json()).errors, 0);
    assert.equal(settles(calls).length, 0);
  });

  it("an already expired session is settled without another expire", async () => {
    const { calls, fetchFn } = fakeServer({
      sweep: [{ topup_id: "t1", provider_payment_id: "cs_1", status: "failed", expires_at: past }],
      sessions: { cs_1: { status: "expired" } },
    });
    await handleReconcile(post({ kind: "sweep" }), deps(fetchFn));
    assert.equal(callsTo(calls, "/expire").length, 0);
    assert.deepEqual(settles(calls).map((s) => s.p_status), ["EXPIRED"]);
  });

  it("a session PayMongo doesn't know (404) is closed as GONE with a finding, so the sweep stops asking", async () => {
    const { calls, fetchFn } = fakeServer({
      sweep: [{ topup_id: "t1", provider_payment_id: "cs_other", status: "pending", expires_at: future }],
      sessions: {},
      settle: () => "expired",
    });
    const res = await handleReconcile(post({ kind: "sweep" }), deps(fetchFn));
    assert.deepEqual(await res.json(), { runId: "run-1", checked: 1, mismatches: 1, errors: 0 });
    assert.deepEqual(settles(calls).map((s) => [s.p_provider_payment_id, s.p_status]), [["cs_other", "GONE"]]);
    assert.deepEqual(items(calls).map((i) => [i.p_kind, i.p_provider_payment_id, i.p_topup_id]), [["unknown_at_provider", "cs_other", "t1"]]);
    assert.equal(callsTo(calls, "/expire").length, 0);
  });

  it("a paid session whose payment can't be read is flagged paid_not_credited, never credited", async () => {
    const { calls, fetchFn } = fakeServer({
      sweep: [{ topup_id: "t1", provider_payment_id: "cs_1", status: "pending", expires_at: past }],
      sessions: { cs_1: { status: "paid" } },
    });
    const res = await handleReconcile(post({ kind: "sweep" }), deps(fetchFn));
    assert.equal((await res.json()).errors, 1);
    assert.equal(settles(calls).length, 0);
    assert.equal(callsTo(calls, "/expire").length, 0);
    assert.deepEqual(items(calls).map((i) => i.p_kind), ["paid_not_credited"]);
  });

  it("a refunded payment is settled as REFUNDED", async () => {
    const { calls, fetchFn } = fakeServer({
      sweep: [{ topup_id: "t1", provider_payment_id: "cs_1", status: "cancelled", expires_at: future }],
      sessions: { cs_1: { paid: { amount: 20_000, status: "refunded" } } },
      settle: () => "review",
    });
    const res = await handleReconcile(post({ kind: "sweep" }), deps(fetchFn));
    assert.equal((await res.json()).mismatches, 1);
    assert.deepEqual(settles(calls).map((s) => s.p_status), ["REFUNDED"]);
  });

  it("an expire answered with a session still open closes nothing", async () => {
    const { calls, fetchFn } = fakeServer({
      sweep: [{ topup_id: "t1", provider_payment_id: "cs_1", status: "pending", expires_at: past }],
      sessions: { cs_1: {} },
      expire: { cs_1: { status: "active" } },
    });
    await handleReconcile(post({ kind: "sweep" }), deps(fetchFn));
    assert.equal(callsTo(calls, "/expire").length, 1);
    assert.equal(settles(calls).length, 0);
  });

  it("a payment still in progress a day after Norte's expiry is reported", async () => {
    const longAgo = new Date(NOW.getTime() - 25 * 60 * 60 * 1000).toISOString();
    const { fetchFn } = fakeServer({
      sweep: [{ topup_id: "t1", provider_payment_id: "cs_1", status: "pending", expires_at: longAgo }],
      sessions: { cs_1: {} },
      expire: { cs_1: 400 },
      after: { cs_1: {} },
    });
    const res = await handleReconcile(post({ kind: "sweep" }), deps(fetchFn));
    assert.equal((await res.json()).errors, 1);
  });

  it("counts a review as a mismatch and a failed fetch as an error, and keeps going", async () => {
    const { fetchFn } = fakeServer({
      sweep: [
        { topup_id: "t1", provider_payment_id: "cs_1", status: "pending", expires_at: future },
        { topup_id: "t2", provider_payment_id: "cs_2", status: "pending", expires_at: future },
      ],
      sessions: { cs_1: { paid: { amount: 1 } }, cs_2: { code: 503 } },
      settle: () => "review",
    });
    const res = await handleReconcile(post({ kind: "sweep" }), deps(fetchFn));
    assert.deepEqual(await res.json(), { runId: "run-1", checked: 2, mismatches: 1, errors: 1 });
  });
});

describe("daily", () => {
  it("asks for yesterday's Manila window by default", async () => {
    const { calls, fetchFn } = fakeServer();
    await handleReconcile(post({ kind: "daily" }), deps(fetchFn));
    assert.deepEqual(callsTo(calls, "/rpc/payment_topups_for_daily")[0].body, {
      p_from: "2026-12-26T16:00:00.000Z",
      p_to: "2026-12-27T16:00:00.000Z",
    });
  });

  it("flags what no longer matches and records missing fees", async () => {
    const { calls, fetchFn } = fakeServer({
      daily: [
        { topup_id: "ok", provider_payment_id: "cs_ok", status: "approved", credited_centavos: 10_000, fee_centavos: null },
        { topup_id: "gone", provider_payment_id: "cs_gone", status: "approved", credited_centavos: 10_000, fee_centavos: 100 },
        { topup_id: "unpaid", provider_payment_id: "cs_unpaid", status: "approved", credited_centavos: 10_000, fee_centavos: 100 },
        { topup_id: "ref", provider_payment_id: "cs_ref", status: "approved", credited_centavos: 10_000, fee_centavos: 100 },
        { topup_id: "amt", provider_payment_id: "cs_amt", status: "approved", credited_centavos: 10_000, fee_centavos: 100 },
        { topup_id: "rev", provider_payment_id: "cs_rev", status: "review", credited_centavos: 9_000, fee_centavos: null },
      ],
      sessions: {
        cs_ok: { paid: { amount: 10_000, fee: 250 } },
        cs_unpaid: { status: "expired" },
        cs_ref: { paid: { amount: 10_000, status: "refunded" } },
        cs_amt: { paid: { amount: 12_000 } },
      },
    });
    const res = await handleReconcile(post({ kind: "daily", day: "2026-12-27" }), deps(fetchFn));
    assert.deepEqual(await res.json(), { runId: "run-1", checked: 6, mismatches: 5, errors: 0 });
    const got = items(calls).map((i) => [i.p_kind, i.p_provider_payment_id, i.p_provider_amount_centavos, i.p_norte_amount_centavos]);
    assert.deepEqual(got.sort(), [
      ["amount_mismatch", "cs_amt", 12_000, 10_000],
      ["credited_not_paid", "cs_gone", null, 10_000],
      ["credited_not_paid", "cs_unpaid", null, 10_000],
      ["open_review", "cs_rev", null, 9_000],
      ["reversed", "cs_ref", 10_000, 10_000],
    ].sort());
    assert.deepEqual(callsTo(calls, "/rpc/payment_record_fee").map((c) => c.body), [
      { p_provider_payment_id: "cs_ok", p_fee_centavos: 250 },
    ]);
    // The daily check never settles or expires anything.
    assert.equal(settles(calls).length, 0);
    assert.equal(callsTo(calls, "/expire").length, 0);
  });

  it("refuses today, the future and bad days", async () => {
    const { fetchFn } = fakeServer();
    for (const day of ["2026-12-28", "2027-01-01", "2026-02-30", "yesterday"]) {
      assert.equal((await handleReconcile(post({ kind: "daily", day }), deps(fetchFn))).status, 400);
    }
  });
});

describe("handleReconcile", () => {
  it("needs the bearer secret", async () => {
    const { calls, fetchFn } = fakeServer();
    assert.equal((await handleReconcile(post({ kind: "sweep" }, "Bearer wrong"), deps(fetchFn))).status, 401);
    assert.equal((await handleReconcile(post({ kind: "sweep" }, ""), deps(fetchFn))).status, 401);
    assert.equal(calls.length, 0);
  });

  it("refuses an unknown kind", async () => {
    const { fetchFn } = fakeServer();
    assert.equal((await handleReconcile(post({ kind: "weekly" }), deps(fetchFn))).status, 400);
  });

  it("always closes the run with its counts", async () => {
    const { calls, fetchFn } = fakeServer({
      sweep: [{ topup_id: "t1", provider_payment_id: "cs_1", status: "pending", expires_at: future }],
      sessions: { cs_1: { code: 500 } },
    });
    await handleReconcile(post({ kind: "sweep" }), deps(fetchFn));
    const [close] = callsTo(calls, "/rpc/payment_close_reconciliation_run");
    assert.deepEqual(close.body, { p_run_id: "run-1", p_checked: 1, p_mismatches: 0, p_error: "1 error: paymongo 500 cs_1" });
  });

  it("logs counts and ids only, never secrets", async () => {
    const logs: string[] = [];
    const { fetchFn } = fakeServer({ sweep: [{ topup_id: "t1", provider_payment_id: "cs_1", status: "pending", expires_at: past }], sessions: { cs_1: {} } });
    await handleReconcile(post({ kind: "sweep" }), deps(fetchFn, logs));
    const all = logs.join("\n");
    for (const secret of [SECRET, SERVICE_KEY, ENV.secretKey!]) assert.ok(!all.includes(secret));
  });
});
