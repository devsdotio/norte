// Run: pnpm test:functions (node --test; Node 22.18+ strips the TypeScript).
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { XENDIT_API_URL } from "../_shared/xendit.ts";
import {
  handleReconcile,
  manilaDayWindow,
  manilaYesterday,
  type ReconcileDeps,
  type ReconcileEnv,
} from "./reconcile.ts";

const SUPABASE_URL = "https://abcd.supabase.co";
const SERVICE_KEY = "service-role-key";
const SECRET = "reconcile-secret-0123456789";
const ENV: ReconcileEnv = {
  secretKey: "xnd_development_abc123",
  mode: "test",
  reconcileSecret: SECRET,
  supabaseUrl: SUPABASE_URL,
  serviceRoleKey: SERVICE_KEY,
};
const RPC = `${SUPABASE_URL}/rest/v1/rpc/`;
const TOPUPS = `${SUPABASE_URL}/rest/v1/rider_credit_topups`;

type Answer = { status: number; body?: unknown };
type Call = { url: string; method: string; body: any; headers: Headers };

/** A Norte row as PostgREST returns it. */
type Row = {
  id: string;
  status: string;
  amount_centavos: number;
  paid_amount_centavos: number | null;
  xendit_payment_request_id: string | null;
  paid_at: string | null;
  created_at: string;
};

/** A payment request as Xendit returns it (pesos). */
function pr(id: string, status: string, pesos: number, reference = `ref-${id}`) {
  return { payment_request_id: id, reference_id: reference, status, request_amount: pesos, currency: "PHP" };
}

/** A transaction as Xendit's /transactions returns it (pesos). */
function tx(prId: string, status: string, pesos: number, created: string, fee = 11.5) {
  return {
    id: `txn-${prId}-${status}`,
    product_id: `py-${prId}`,
    type: "PAYMENT",
    status,
    channel_code: "GCASH",
    currency: "PHP",
    amount: pesos,
    created,
    fee: { xendit_fee: fee, value_added_tax: 0 },
    product_data: { payment_request_id: prId },
  };
}

function row(id: string, prId: string | null, status: string, amount: number, paidAt: string | null = null): Row {
  return {
    id,
    status,
    amount_centavos: amount,
    paid_amount_centavos: paidAt ? amount : null,
    xendit_payment_request_id: prId,
    paid_at: paidAt,
    created_at: "2026-12-21T17:00:00.000Z",
  };
}

function fakeServer(opts: {
  open?: Answer;
  close?: Answer;
  sweep?: Answer;
  settle?: (prId: string) => Answer;
  fee?: Answer;
  item?: Answer;
  rows?: Row[];
  xenditPr?: (id: string) => Answer | "unreachable";
  transactions?: unknown[] | Answer;
} = {}) {
  const calls: Call[] = [];
  const rows = opts.rows ?? [];
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url, method: init?.method ?? "GET", body, headers: new Headers(init?.headers) });
    const reply = (a: Answer) =>
      a.body === undefined ? new Response(null, { status: a.status }) : Response.json(a.body, { status: a.status });

    if (url === `${RPC}xendit_open_reconciliation_run`) return reply(opts.open ?? { status: 200, body: "run-1" });
    if (url === `${RPC}xendit_close_reconciliation_run`) return reply(opts.close ?? { status: 204 });
    if (url === `${RPC}xendit_pending_for_sweep`) return reply(opts.sweep ?? { status: 200, body: [] });
    if (url === `${RPC}xendit_settle_topup`) {
      return reply(opts.settle?.(body.p_payment_request_id) ?? { status: 200, body: "credited" });
    }
    if (url === `${RPC}xendit_record_fee`) return reply(opts.fee ?? { status: 204 });
    if (url === `${RPC}xendit_add_reconciliation_item`) return reply(opts.item ?? { status: 204 });

    if (url.startsWith(`${TOPUPS}?`)) {
      const q = new URL(url).searchParams;
      if (Number(q.get("offset") ?? 0) > 0) return Response.json([]);
      let found = rows.slice();
      const status = q.get("status");
      if (status) found = found.filter((r) => `eq.${r.status}` === status);
      const paid = q.getAll("paid_at");
      for (const p of paid) {
        const [op, value] = [p.slice(0, p.indexOf(".")), p.slice(p.indexOf(".") + 1)];
        found = found.filter((r) => {
          if (!r.paid_at) return false;
          const t = Date.parse(r.paid_at);
          return op === "gte" ? t >= Date.parse(value) : t < Date.parse(value);
        });
      }
      const ids = q.get("xendit_payment_request_id");
      if (ids) {
        const wanted = ids.replace(/^(in|eq)\.\(?/, "").replace(/\)$/, "").split(",").map((s) => s.replace(/"/g, ""));
        found = found.filter((r) => r.xendit_payment_request_id && wanted.includes(r.xendit_payment_request_id));
      }
      return Response.json(found);
    }

    if (url.startsWith(`${XENDIT_API_URL}/v3/payment_requests/`)) {
      const id = decodeURIComponent(url.slice(`${XENDIT_API_URL}/v3/payment_requests/`.length));
      const a = opts.xenditPr?.(id) ?? { status: 404, body: { error_code: "DATA_NOT_FOUND" } };
      if (a === "unreachable") throw new TypeError("network down");
      return reply(a);
    }
    if (url.startsWith(`${XENDIT_API_URL}/transactions`)) {
      const t = opts.transactions ?? [];
      if (!Array.isArray(t)) return reply(t);
      return Response.json({ data: t, has_more: false, links: [] });
    }
    return new Response("unexpected", { status: 404 });
  }) as typeof fetch;
  const call = (name: string) => calls.filter((c) => c.url === `${RPC}${name}`);
  const items = () => call("xendit_add_reconciliation_item").map((c) => c.body);
  return { calls, fetchFn, call, items };
}

function deps(fetchFn: typeof fetch, env: Partial<ReconcileEnv> = {}, logs: string[] = []): ReconcileDeps {
  return {
    env: { ...ENV, ...env },
    fetch: fetchFn,
    log: (m) => logs.push(m),
    now: () => new Date("2026-12-23T01:00:00.000Z"), // 09:00 on the 23rd in Manila
  };
}

function post(body: unknown, secret: string | null = SECRET, method = "POST"): Request {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (secret !== null) headers.authorization = `Bearer ${secret}`;
  return new Request("https://x/functions/v1/xendit-reconcile", {
    method,
    headers,
    body: method === "GET" ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
}

// The Manila day 2026-12-22 is 2026-12-21T16:00Z .. 2026-12-22T16:00Z.
const DAY = "2026-12-22";
const IN_DAY = "2026-12-22T03:00:00.000Z";

describe("Manila days", () => {
  it("yesterday in Manila, whatever the host's time zone", () => {
    assert.equal(manilaYesterday(new Date("2026-12-23T01:00:00Z")), "2026-12-22");
    // 23:59 on the 22nd UTC is already the 23rd in Manila.
    assert.equal(manilaYesterday(new Date("2026-12-22T16:30:00Z")), "2026-12-22");
    assert.equal(manilaYesterday(new Date("2026-12-22T15:59:00Z")), "2026-12-21");
    assert.equal(manilaYesterday(new Date("2027-01-01T03:00:00Z")), "2026-12-31");
  });

  it("a day runs from 00:00+08:00 to the next 00:00+08:00", () => {
    assert.deepEqual(manilaDayWindow("2026-12-22"), {
      start: "2026-12-21T16:00:00.000Z",
      end: "2026-12-22T16:00:00.000Z",
    });
    assert.deepEqual(manilaDayWindow("2026-12-31"), {
      start: "2026-12-30T16:00:00.000Z",
      end: "2026-12-31T16:00:00.000Z",
    });
  });
});

describe("handleReconcile: the door", () => {
  it("answers 401 and calls nothing for a wrong or missing bearer", async () => {
    for (const secret of [null, "wrong", SECRET + "x", ""]) {
      const s = fakeServer();
      const res = await handleReconcile(post({ kind: "sweep" }, secret), deps(s.fetchFn));
      assert.equal(res.status, 401, `secret ${secret}`);
      assert.equal(s.calls.length, 0);
    }
  });

  it("answers 500 and calls nothing when RECONCILE_SECRET is not set", async () => {
    const s = fakeServer();
    const res = await handleReconcile(post({ kind: "sweep" }), deps(s.fetchFn, { reconcileSecret: "" }));
    assert.equal(res.status, 500);
    assert.equal(s.calls.length, 0);
  });

  it("answers 500 when the Xendit key doesn't match the mode", async () => {
    const s = fakeServer();
    const res = await handleReconcile(post({ kind: "sweep" }), deps(s.fetchFn, { mode: "live" }));
    assert.equal(res.status, 500);
    assert.equal(s.calls.length, 0);
  });

  it("answers 405 to anything but POST", async () => {
    const s = fakeServer();
    const res = await handleReconcile(post(null, SECRET, "GET"), deps(s.fetchFn));
    assert.equal(res.status, 405);
    assert.equal(s.calls.length, 0);
  });

  it("answers 400 to an unknown kind or a malformed day", async () => {
    for (const body of [{}, { kind: "weekly" }, { kind: "daily", day: "22-12-2026" }, { kind: "daily", day: "2026-02-30" }, "x"]) {
      const s = fakeServer();
      const res = await handleReconcile(post(body), deps(s.fetchFn));
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal(s.calls.length, 0);
    }
  });
});

describe("handleReconcile: days not yet finished", () => {
  it("answers 400 to today or a later day in Manila, and accepts yesterday", async () => {
    // now = 09:00 on the 23rd in Manila: yesterday is the 22nd.
    for (const day of ["2026-12-23", "2026-12-24", "2027-01-01"]) {
      const s = fakeServer();
      const res = await handleReconcile(post({ kind: "daily", day }), deps(s.fetchFn));
      assert.equal(res.status, 400, day);
      assert.equal(s.calls.length, 0);
    }
    const s = fakeServer();
    const res = await handleReconcile(post({ kind: "daily", day: "2026-12-22" }), deps(s.fetchFn));
    assert.equal(res.status, 200);
  });
});

describe("handleReconcile: sweep period", () => {
  it("opens the sweep run over the last 5 minutes", async () => {
    const s = fakeServer();
    await handleReconcile(post({ kind: "sweep" }), deps(s.fetchFn));
    assert.deepEqual(s.call("xendit_open_reconciliation_run")[0].body, {
      p_kind: "sweep",
      p_period_start: "2026-12-23T00:55:00.000Z",
      p_period_end: "2026-12-23T01:00:00.000Z",
    });
  });
});

describe("handleReconcile: sweep", () => {
  it("settles each waiting payment with the values fetched from Xendit", async () => {
    const s = fakeServer({
      sweep: {
        status: 200,
        body: [
          { topup_id: "t1", payment_request_id: "pr-1" },
          { topup_id: "t2", payment_request_id: "pr-2" },
        ],
      },
      xenditPr: (id) => ({ status: 200, body: id === "pr-1" ? pr("pr-1", "SUCCEEDED", 300) : pr("pr-2", "EXPIRED", 150.5) }),
      settle: (id) => ({ status: 200, body: id === "pr-1" ? "credited" : "expired" }),
    });
    const res = await handleReconcile(post({ kind: "sweep" }), deps(s.fetchFn));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { runId: "run-1", checked: 2, mismatches: 0, errors: 0 });

    assert.deepEqual(s.call("xendit_pending_for_sweep")[0].body, { p_older_than: "5 minutes" });
    assert.equal(s.call("xendit_open_reconciliation_run")[0].body.p_kind, "sweep");
    const settles = s.call("xendit_settle_topup").map((c) => c.body).sort((a, b) => a.p_payment_request_id.localeCompare(b.p_payment_request_id));
    assert.deepEqual(settles, [
      { p_payment_request_id: "pr-1", p_status: "SUCCEEDED", p_amount_centavos: 30000, p_currency: "PHP", p_reference_id: "ref-pr-1" },
      { p_payment_request_id: "pr-2", p_status: "EXPIRED", p_amount_centavos: 15050, p_currency: "PHP", p_reference_id: "ref-pr-2" },
    ]);
    const close = s.call("xendit_close_reconciliation_run");
    assert.equal(close.length, 1);
    assert.deepEqual(close[0].body, { p_run_id: "run-1", p_checked: 2, p_mismatches: 0, p_error: null });
    // Service key on every PostgREST call.
    for (const c of s.calls.filter((c) => c.url.startsWith(SUPABASE_URL))) {
      assert.equal(c.headers.get("authorization"), `Bearer ${SERVICE_KEY}`);
      assert.equal(c.headers.get("apikey"), SERVICE_KEY);
    }
  });

  it("one Xendit failure doesn't stop the others; the run records the error count", async () => {
    const s = fakeServer({
      sweep: {
        status: 200,
        body: [
          { topup_id: "t1", payment_request_id: "pr-1" },
          { topup_id: "t2", payment_request_id: "pr-2" },
          { topup_id: "t3", payment_request_id: "pr-3" },
        ],
      },
      xenditPr: (id) =>
        id === "pr-1" ? "unreachable" : id === "pr-2" ? { status: 503 } : { status: 200, body: pr(id, "SUCCEEDED", 100) },
    });
    const res = await handleReconcile(post({ kind: "sweep" }), deps(s.fetchFn));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { runId: "run-1", checked: 3, mismatches: 0, errors: 2 });
    assert.deepEqual(s.call("xendit_settle_topup").map((c) => c.body.p_payment_request_id), ["pr-3"]);
    const close = s.call("xendit_close_reconciliation_run")[0].body;
    assert.match(close.p_error, /^2 errors/);
    assert.ok(close.p_error.length <= 1000);
  });

  it("counts a payment settle sent to review as a mismatch, and a failed settle as an error", async () => {
    const s = fakeServer({
      sweep: { status: 200, body: [{ topup_id: "t1", payment_request_id: "pr-1" }, { topup_id: "t2", payment_request_id: "pr-2" }] },
      xenditPr: (id) => ({ status: 200, body: pr(id, "SUCCEEDED", 100) }),
      settle: (id) => (id === "pr-1" ? { status: 200, body: "review" } : { status: 500, body: { message: "boom" } }),
    });
    const res = await handleReconcile(post({ kind: "sweep" }), deps(s.fetchFn));
    assert.deepEqual(await res.json(), { runId: "run-1", checked: 2, mismatches: 1, errors: 1 });
  });

  it("still closes the run when the waiting list can't be read", async () => {
    const s = fakeServer({ sweep: { status: 500 } });
    const res = await handleReconcile(post({ kind: "sweep" }), deps(s.fetchFn));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { runId: "run-1", checked: 0, mismatches: 0, errors: 1 });
    assert.equal(s.call("xendit_close_reconciliation_run").length, 1);
  });

  it("answers 500 when no run can be opened, and touches nothing else", async () => {
    const s = fakeServer({ open: { status: 500 } });
    const res = await handleReconcile(post({ kind: "sweep" }), deps(s.fetchFn));
    assert.equal(res.status, 500);
    assert.equal(s.call("xendit_pending_for_sweep").length, 0);
  });
});

describe("handleReconcile: daily", () => {
  it("asks Xendit for the Manila day D 00:00+08:00 to D+1 00:00+08:00, defaulting to yesterday", async () => {
    const s = fakeServer();
    const res = await handleReconcile(post({ kind: "daily" }), deps(s.fetchFn));
    assert.equal(res.status, 200);
    const list = s.calls.find((c) => c.url.startsWith(`${XENDIT_API_URL}/transactions`));
    assert.ok(list);
    const q = new URL(list.url).searchParams;
    assert.equal(q.get("created[gte]"), "2026-12-21T16:00:00.000Z");
    assert.equal(q.get("created[lte]"), "2026-12-22T16:00:00.000Z");
    assert.deepEqual(s.call("xendit_open_reconciliation_run")[0].body, {
      p_kind: "daily",
      p_period_start: "2026-12-21T16:00:00.000Z",
      p_period_end: "2026-12-22T16:00:00.000Z",
    });

    const s2 = fakeServer();
    await handleReconcile(post({ kind: "daily", day: "2026-12-01" }), deps(s2.fetchFn));
    const q2 = new URL(s2.calls.find((c) => c.url.startsWith(`${XENDIT_API_URL}/transactions`))!.url).searchParams;
    assert.equal(q2.get("created[gte]"), "2026-11-30T16:00:00.000Z");
  });

  it("writes one item per kind and records the fee of each matched payment", async () => {
    const rows = [
      row("t-ok", "pr-ok", "approved", 30000, IN_DAY),          // matched, same amount
      row("t-amt", "pr-amt", "approved", 50000, IN_DAY),        // Xendit says ₱400
      row("t-ghost", "pr-ghost", "approved", 20000, IN_DAY),    // no success at Xendit
      row("t-rev", "pr-rev", "approved", 10000, IN_DAY),        // reversed (also a success earlier)
      row("t-review", "pr-review", "review", 15000, "2026-12-01T03:00:00.000Z"), // any date
    ];
    const s = fakeServer({
      rows,
      transactions: [
        tx("pr-ok", "SUCCESS", 300, IN_DAY),
        tx("pr-amt", "SUCCESS", 400, IN_DAY),
        tx("pr-rev", "SUCCESS", 100, IN_DAY),
        tx("pr-rev", "REVERSED", 100, IN_DAY),
        tx("pr-unknown", "SUCCESS", 250, IN_DAY),             // Norte has no row
        tx("pr-failed", "FAILED", 100, IN_DAY),               // nothing to do
      ],
      xenditPr: (id) =>
        id === "pr-unknown"
          ? { status: 200, body: pr(id, "SUCCEEDED", 250) }
          : id === "pr-ghost"
            ? { status: 200, body: pr(id, "EXPIRED", 200) }
            : { status: 404 },
      settle: () => ({ status: 200, body: "unknown" }),
    });
    const res = await handleReconcile(post({ kind: "daily", day: DAY }), deps(s.fetchFn));
    assert.equal(res.status, 200);
    const out = await res.json();
    assert.equal(out.errors, 0);
    assert.equal(out.mismatches, 5);

    const byKind = Object.fromEntries(s.items().map((i) => [i.p_kind, i]));
    assert.deepEqual(Object.keys(byKind).sort(), [
      "amount_mismatch",
      "credited_not_paid",
      "open_review",
      "reversed",
      "xendit_paid_not_credited",
    ]);
    assert.equal(s.items().length, 5);
    assert.deepEqual(byKind.xendit_paid_not_credited, {
      p_run_id: "run-1",
      p_kind: "xendit_paid_not_credited",
      p_payment_request_id: "pr-unknown",
      p_topup_id: null,
      p_xendit_amount_centavos: 25000,
      p_norte_amount_centavos: null,
    });
    assert.deepEqual(byKind.amount_mismatch, {
      p_run_id: "run-1",
      p_kind: "amount_mismatch",
      p_payment_request_id: "pr-amt",
      p_topup_id: "t-amt",
      p_xendit_amount_centavos: 40000,
      p_norte_amount_centavos: 50000,
    });
    assert.equal(byKind.credited_not_paid.p_payment_request_id, "pr-ghost");
    assert.equal(byKind.credited_not_paid.p_topup_id, "t-ghost");
    assert.equal(byKind.credited_not_paid.p_xendit_amount_centavos, null);
    assert.equal(byKind.credited_not_paid.p_norte_amount_centavos, 20000);
    assert.equal(byKind.reversed.p_payment_request_id, "pr-rev");
    assert.equal(byKind.reversed.p_topup_id, "t-rev");
    assert.equal(byKind.reversed.p_xendit_amount_centavos, 10000);
    assert.equal(byKind.open_review.p_topup_id, "t-review");
    assert.equal(byKind.open_review.p_payment_request_id, "pr-review");

    // The unknown id was settled first with the fetched payment (unknown to Norte → item with no top-up).
    assert.deepEqual(s.call("xendit_settle_topup").map((c) => c.body), [
      { p_payment_request_id: "pr-unknown", p_status: "SUCCEEDED", p_amount_centavos: 25000, p_currency: "PHP", p_reference_id: "ref-pr-unknown" },
    ]);

    // Fees: every matched success, in centavos.
    const fees = s.call("xendit_record_fee").map((c) => c.body).sort((a, b) => a.p_payment_request_id.localeCompare(b.p_payment_request_id));
    assert.deepEqual(fees, [
      { p_payment_request_id: "pr-amt", p_fee_centavos: 1150 },
      { p_payment_request_id: "pr-ok", p_fee_centavos: 1150 },
      { p_payment_request_id: "pr-rev", p_fee_centavos: 1150 },
    ]);

    // Norte rows are read with the service key, only the needed columns, Xendit rows only.
    const reads = s.calls.filter((c) => c.url.startsWith(`${TOPUPS}?`));
    assert.ok(reads.length >= 2);
    for (const r of reads) {
      const q = new URL(r.url).searchParams;
      assert.equal(q.get("method"), "eq.xendit");
      assert.equal(q.get("select"), "id,status,amount_centavos,paid_amount_centavos,xendit_payment_request_id,paid_at,created_at");
    }

    const close = s.call("xendit_close_reconciliation_run");
    assert.equal(close.length, 1);
    assert.equal(close[0].body.p_mismatches, 5);
    assert.equal(close[0].body.p_error, null);
  });

  it("compares a top-up ops credited from review with what was paid, not what was asked", async () => {
    // Asked ₱500, paid ₱450; ops credited the ₱450 from review. Xendit's ₱450 matches: no item.
    const credited = { ...row("t-rv", "pr-rv", "approved", 50000, IN_DAY), paid_amount_centavos: 45000 };
    // Asked ₱300, ops credited ₱250 from review, but Xendit's list says ₱200: a real mismatch against the ₱250.
    const off = { ...row("t-off", "pr-off", "approved", 30000, IN_DAY), paid_amount_centavos: 25000 };
    const s = fakeServer({
      rows: [credited, off],
      transactions: [tx("pr-rv", "SUCCESS", 450, IN_DAY), tx("pr-off", "SUCCESS", 200, IN_DAY)],
    });
    const res = await handleReconcile(post({ kind: "daily", day: DAY }), deps(s.fetchFn));
    assert.equal(res.status, 200);
    assert.deepEqual(s.items(), [
      {
        p_run_id: "run-1",
        p_kind: "amount_mismatch",
        p_payment_request_id: "pr-off",
        p_topup_id: "t-off",
        p_xendit_amount_centavos: 20000,
        p_norte_amount_centavos: 25000,
      },
    ]);
  });

  it("credits a cancelled row Xendit says was paid, and writes no item", async () => {
    const s = fakeServer({
      rows: [row("t-c", "pr-c", "cancelled", 30000)],
      transactions: [tx("pr-c", "SUCCESS", 300, IN_DAY)],
      xenditPr: (id) => ({ status: 200, body: pr(id, "SUCCEEDED", 300) }),
      settle: () => ({ status: 200, body: "credited" }),
    });
    const res = await handleReconcile(post({ kind: "daily", day: DAY }), deps(s.fetchFn));
    assert.deepEqual(await res.json(), { runId: "run-1", checked: 1, mismatches: 0, errors: 0 });
    assert.equal(s.items().length, 0);
    assert.equal(s.call("xendit_settle_topup").length, 1);
    assert.deepEqual(s.call("xendit_record_fee").map((c) => c.body), [{ p_payment_request_id: "pr-c", p_fee_centavos: 1150 }]);
  });

  it("writes xendit_paid_not_credited with the top-up when settle can't credit it", async () => {
    const s = fakeServer({
      rows: [row("t-r", "pr-r", "rejected", 30000)],
      transactions: [tx("pr-r", "SUCCESS", 300, IN_DAY)],
      xenditPr: (id) => ({ status: 200, body: pr(id, "SUCCEEDED", 300) }),
      settle: () => ({ status: 200, body: "unchanged" }),
    });
    const res = await handleReconcile(post({ kind: "daily", day: DAY }), deps(s.fetchFn));
    assert.equal((await res.json()).mismatches, 1);
    assert.deepEqual(s.items().map((i) => [i.p_kind, i.p_topup_id, i.p_norte_amount_centavos]), [
      ["xendit_paid_not_credited", "t-r", 30000],
    ]);
  });

  it("a paid payment in review gets only its open_review item, not xendit_paid_not_credited", async () => {
    const s = fakeServer({
      rows: [row("t-rv", "pr-rv", "review", 30000, IN_DAY)],
      transactions: [tx("pr-rv", "SUCCESS", 300, IN_DAY)],
      xenditPr: (id) => ({ status: 200, body: pr(id, "SUCCEEDED", 300) }),
      settle: () => ({ status: 200, body: "unchanged" }),
    });
    const res = await handleReconcile(post({ kind: "daily", day: DAY }), deps(s.fetchFn));
    assert.deepEqual(await res.json(), { runId: "run-1", checked: 1, mismatches: 1, errors: 0 });
    assert.deepEqual(s.items().map((i) => [i.p_kind, i.p_topup_id]), [["open_review", "t-rv"]]);
  });

  it("records the fee of a paid payment in review, and of a rejected one, though neither is credited", async () => {
    const s = fakeServer({
      rows: [row("t-rv", "pr-rv", "review", 30000, IN_DAY), row("t-rj", "pr-rj", "rejected", 20000)],
      transactions: [tx("pr-rv", "SUCCESS", 300, IN_DAY, 7.25), tx("pr-rj", "SUCCESS", 200, IN_DAY, 4.6)],
      xenditPr: (id) => ({ status: 200, body: pr(id, "SUCCEEDED", id === "pr-rv" ? 300 : 200) }),
      settle: () => ({ status: 200, body: "unchanged" }),
    });
    const res = await handleReconcile(post({ kind: "daily", day: DAY }), deps(s.fetchFn));
    assert.equal((await res.json()).errors, 0);
    const fees = s.call("xendit_record_fee").map((c) => c.body).sort((a, b) => a.p_payment_request_id.localeCompare(b.p_payment_request_id));
    assert.deepEqual(fees, [
      { p_payment_request_id: "pr-rj", p_fee_centavos: 460 },
      { p_payment_request_id: "pr-rv", p_fee_centavos: 725 },
    ]);
    // Neither is an amount_mismatch: that compares credited rows only.
    assert.ok(!s.items().some((i) => i.p_kind === "amount_mismatch"));
  });

  it("a payment settle sends to review just now gets only open_review too", async () => {
    const rows = [row("t-new", "pr-new", "cancelled", 30000)];
    const s = fakeServer({
      rows,
      transactions: [tx("pr-new", "SUCCESS", 250, IN_DAY)],
      xenditPr: (id) => ({ status: 200, body: pr(id, "SUCCEEDED", 250) }),
      settle: () => {
        rows[0].status = "review";
        rows[0].paid_amount_centavos = 25000;
        rows[0].paid_at = IN_DAY;
        return { status: 200, body: "review" };
      },
    });
    const res = await handleReconcile(post({ kind: "daily", day: DAY }), deps(s.fetchFn));
    assert.equal((await res.json()).errors, 0);
    assert.deepEqual(s.items().map((i) => [i.p_kind, i.p_topup_id, i.p_xendit_amount_centavos]), [
      ["open_review", "t-new", 25000],
    ]);
  });

  it("a reversed payment on an approved top-up gets reversed only, not credited_not_paid", async () => {
    const s = fakeServer({
      rows: [row("t-rv2", "pr-rv2", "approved", 10000, IN_DAY)],
      transactions: [tx("pr-rv2", "REVERSED", 100, IN_DAY)],
      xenditPr: (id) => ({ status: 200, body: pr(id, "FAILED", 100) }),
    });
    const res = await handleReconcile(post({ kind: "daily", day: DAY }), deps(s.fetchFn));
    assert.deepEqual(await res.json(), { runId: "run-1", checked: 1, mismatches: 1, errors: 0 });
    assert.deepEqual(s.items().map((i) => [i.p_kind, i.p_topup_id]), [["reversed", "t-rv2"]]);
    // No Xendit lookup for a credited_not_paid check either.
    assert.equal(s.calls.filter((c) => c.url.startsWith(`${XENDIT_API_URL}/v3/payment_requests/`)).length, 0);
  });

  it("doesn't flag a credit whose payment Xendit listed just before the day began", async () => {
    const s = fakeServer({
      rows: [row("t-edge", "pr-edge", "approved", 30000, IN_DAY)],
      transactions: [],
      xenditPr: (id) => ({ status: 200, body: pr(id, "SUCCEEDED", 300) }),
    });
    const res = await handleReconcile(post({ kind: "daily", day: DAY }), deps(s.fetchFn));
    assert.deepEqual(await res.json(), { runId: "run-1", checked: 1, mismatches: 0, errors: 0 });
    assert.equal(s.items().length, 0);
  });

  it("records an error and still closes the run when Xendit's list fails; open reviews are still listed", async () => {
    const s = fakeServer({
      rows: [row("t-review", "pr-review", "review", 15000, IN_DAY)],
      transactions: { status: 503 },
    });
    const res = await handleReconcile(post({ kind: "daily", day: DAY }), deps(s.fetchFn));
    assert.equal(res.status, 200);
    const out = await res.json();
    assert.equal(out.errors, 1);
    assert.deepEqual(s.items().map((i) => i.p_kind), ["open_review"]);
    assert.equal(s.call("xendit_close_reconciliation_run").length, 1);
    assert.match(s.call("xendit_close_reconciliation_run")[0].body.p_error, /xendit 503/);
  });

  it("a failed item write is counted as an error and the rest go on", async () => {
    const s = fakeServer({
      rows: [row("t-a", "pr-a", "review", 100, IN_DAY), row("t-b", "pr-b", "review", 100, IN_DAY)],
      item: { status: 500 },
    });
    const res = await handleReconcile(post({ kind: "daily", day: DAY }), deps(s.fetchFn));
    const out = await res.json();
    assert.equal(out.errors, 2);
    assert.equal(s.items().length, 2);
  });

  it("logs no secrets", async () => {
    const logs: string[] = [];
    const s = fakeServer({ transactions: { status: 401 } });
    await handleReconcile(post({ kind: "daily", day: DAY }), deps(s.fetchFn, {}, logs));
    await handleReconcile(post({ kind: "daily" }, "wrong"), deps(s.fetchFn, {}, logs));
    for (const line of logs) {
      assert.ok(!line.includes(SECRET) && !line.includes(SERVICE_KEY) && !line.includes("xnd_development_abc123"), line);
    }
  });
});
