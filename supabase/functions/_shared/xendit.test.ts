// Run: pnpm test:functions (node --test; Node 22.18+ strips the TypeScript).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  XenditError,
  centavosFromPesos,
  checkKey,
  createGcashPaymentRequest,
  getPaymentRequest,
  listPaymentTransactions,
  pesosFromCentavos,
  type XenditDeps,
} from "./xendit.ts";

const KEY = "xnd_development_fake-key-for-tests";

const fixture = (name: string): any =>
  JSON.parse(readFileSync(new URL(`./fixtures/xendit/${name}.json`, import.meta.url), "utf8"));

type Call = { url: URL; method: string; headers: Headers; body: any; signal: AbortSignal | null };

/** A fake Xendit: `answer` gets each call in turn. */
function fakeXendit(answer: (call: Call, n: number) => Response) {
  const calls: Call[] = [];
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const call: Call = {
      url: new URL(String(input)),
      method: init?.method ?? "GET",
      headers: new Headers(init?.headers),
      body: init?.body ? JSON.parse(String(init.body)) : null,
      signal: init?.signal ?? null,
    };
    calls.push(call);
    return answer(call, calls.length - 1);
  }) as typeof fetch;
  const deps: XenditDeps = { env: { secretKey: KEY, mode: "test" }, fetch: fetchFn };
  return { calls, deps };
}

const INPUT = {
  referenceId: "7b1f3a52-4c1e-4a8b-9d0f-2e6a5c9b1d34",
  amountCentavos: 50000,
  successUrl: "https://admin.example.test/pay/return?status=success",
  failureUrl: "https://admin.example.test/pay/return?status=failure",
  expiresAt: "2026-12-23T08:15:00.000Z",
  description: "Norte commission credit",
};

const xenditError = (status: number) => (e: unknown) => e instanceof XenditError && e.status === status;

describe("money conversion", () => {
  it("turns centavos into pesos", () => {
    assert.equal(pesosFromCentavos(10000), 100);
    assert.equal(pesosFromCentavos(499999), 4999.99);
    assert.equal(pesosFromCentavos(500000), 5000);
  });

  it("rejects centavos that aren't a whole, non-negative amount", () => {
    for (const bad of [Number.NaN, -1, 100.5, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
      assert.throws(() => pesosFromCentavos(bad), RangeError);
    }
  });

  it("round-trips every amount from 100 to 500000 centavos", () => {
    for (let c = 100; c <= 500000; c++) {
      if (centavosFromPesos(pesosFromCentavos(c)) !== c) assert.fail(`round trip broke at ${c}`);
    }
  });

  it("rejects NaN, negative and infinite pesos", () => {
    for (const bad of [Number.NaN, -0.01, Number.POSITIVE_INFINITY]) assert.throws(() => centavosFromPesos(bad), RangeError);
  });
});

describe("checkKey", () => {
  it("accepts a key that matches the mode", () => {
    assert.equal(checkKey({ secretKey: KEY, mode: "test" }), null);
    assert.equal(checkKey({ secretKey: "xnd_production_x", mode: "live" }), null);
  });

  it("rejects a key of the other mode, a missing key and an unknown mode, without echoing the key", () => {
    for (const env of [
      { secretKey: "xnd_production_x", mode: "test" },
      { secretKey: "xnd_development_x", mode: "live" },
      { mode: "test" },
      { secretKey: "  ", mode: "test" },
      { secretKey: KEY },
      { secretKey: KEY, mode: "prod" },
    ]) {
      const error = checkKey(env);
      assert.ok(error, JSON.stringify(env));
      assert.ok(!error.includes("xnd_development_x") && !error.includes("xnd_production_x") && !error.includes(KEY));
    }
  });

  it("stops a mismatched key before any request is sent", async () => {
    const { calls, deps } = fakeXendit(() => Response.json({}));
    await assert.rejects(getPaymentRequest({ ...deps, env: { secretKey: "xnd_production_x", mode: "test" } }, "pr-1"), XenditError);
    assert.equal(calls.length, 0);
  });
});

describe("createGcashPaymentRequest", () => {
  it("sends the v3 GCash request and maps the answer", async () => {
    const { calls, deps } = fakeXendit(() => Response.json(fixture("payment_request_created"), { status: 201 }));
    const result = await createGcashPaymentRequest(deps, INPUT);

    const [call] = calls;
    assert.equal(call.url.href, "https://api.xendit.co/v3/payment_requests");
    assert.equal(call.method, "POST");
    assert.equal(call.headers.get("authorization"), `Basic ${btoa(`${KEY}:`)}`);
    assert.equal(call.headers.get("idempotency-key"), INPUT.referenceId);
    assert.equal(call.headers.get("api-version"), "2024-11-11");
    assert.ok(call.signal instanceof AbortSignal);
    assert.deepEqual(call.body, {
      reference_id: INPUT.referenceId,
      type: "PAY",
      country: "PH",
      currency: "PHP",
      request_amount: 500,
      capture_method: "AUTOMATIC",
      channel_code: "GCASH",
      channel_properties: {
        success_return_url: INPUT.successUrl,
        failure_return_url: INPUT.failureUrl,
        expires_at: INPUT.expiresAt,
      },
      description: INPUT.description,
    });
    assert.equal(result.checkoutUrl, "https://checkout.xendit.co/web/example");
    assert.equal(result.status, "REQUIRES_ACTION");
  });

  it("falls back to the deeplink, then to null", async () => {
    const body = fixture("payment_request_created");
    const deeplinkOnly = { ...body, actions: body.actions.filter((a: any) => a.descriptor === "DEEPLINK_URL") };
    const first = fakeXendit(() => Response.json(deeplinkOnly));
    assert.equal((await createGcashPaymentRequest(first.deps, INPUT)).checkoutUrl, "gcash://pay/example");
    const second = fakeXendit(() => Response.json({ ...body, actions: [] }));
    assert.equal((await createGcashPaymentRequest(second.deps, INPUT)).checkoutUrl, null);
  });
});

describe("getPaymentRequest", () => {
  it("maps the fetched request", async () => {
    const body = fixture("payment_request_succeeded");
    const { calls, deps } = fakeXendit(() => Response.json(body));
    assert.deepEqual(await getPaymentRequest(deps, body.payment_request_id), {
      id: body.payment_request_id,
      referenceId: body.reference_id,
      status: "SUCCEEDED",
      amountCentavos: 50000,
      currency: "PHP",
      checkoutUrl: null,
      expiresAt: "2026-12-23T08:15:00.000Z",
    });
    assert.equal(calls[0].url.pathname, `/v3/payment_requests/${body.payment_request_id}`);
    assert.equal(calls[0].method, "GET");
    assert.equal(calls[0].headers.get("api-version"), "2024-11-11");
    assert.ok(calls[0].signal instanceof AbortSignal);
  });

  it("throws XenditError with the status on a non-2xx answer", async () => {
    const { deps } = fakeXendit(() => Response.json({ error_code: "DATA_NOT_FOUND" }, { status: 404 }));
    await assert.rejects(getPaymentRequest(deps, "pr-missing"), xenditError(404));
  });

  it("says a 2xx answer that isn't JSON is that, with its status", async () => {
    const { deps } = fakeXendit(() => new Response("<html>"));
    await assert.rejects(getPaymentRequest(deps, "pr-1"), xenditError(200));
  });

  it("treats a body that can't be read as no answer", async () => {
    const body = new ReadableStream({
      pull(controller) {
        controller.error(new DOMException("timed out", "TimeoutError"));
      },
    });
    const { deps } = fakeXendit(() => new Response(body));
    await assert.rejects(getPaymentRequest(deps, "pr-1"), xenditError(0));
  });

  it("keeps an error body out of the message", async () => {
    const { deps } = fakeXendit(() => Response.json({ message: "MARKER-7f3a" }, { status: 400 }));
    await assert.rejects(getPaymentRequest(deps, "pr-1"), (e: unknown) => {
      assert.ok(e instanceof XenditError);
      assert.ok(!e.message.includes("MARKER-7f3a"));
      return true;
    });
  });

  it("throws XenditError when Xendit can't be reached", async () => {
    const { deps } = fakeXendit(() => {
      throw new TypeError("fetch failed");
    });
    await assert.rejects(getPaymentRequest(deps, "pr-1"), xenditError(0));
  });

  it("throws XenditError on an answer without an id or amount", async () => {
    for (const body of [{}, { payment_request_id: "pr-1" }]) {
      const { deps } = fakeXendit(() => Response.json(body));
      await assert.rejects(getPaymentRequest(deps, "pr-1"), XenditError);
    }
  });
});

describe("listPaymentTransactions", () => {
  const FROM = "2026-12-22T16:00:00.000Z";
  const TO = "2026-12-23T16:00:00.000Z";

  it("follows links[rel=next] and maps each transaction", async () => {
    const { calls, deps } = fakeXendit((_, n) => Response.json(fixture(`transactions_page_${n + 1}`)));
    const list = await listPaymentTransactions(deps, FROM, TO);

    assert.equal(calls.length, 2);
    const query = calls[0].url.searchParams;
    assert.equal(calls[0].url.pathname, "/transactions");
    assert.equal(query.get("types"), "PAYMENT");
    assert.equal(query.get("currency"), "PHP");
    assert.equal(query.get("created[gte]"), FROM);
    assert.equal(query.get("created[lte]"), TO);
    assert.equal(query.get("limit"), "50");
    assert.equal(calls[1].url.searchParams.get("after_id"), "txn_0001");
    assert.equal(calls[1].headers.get("authorization"), `Basic ${btoa(`${KEY}:`)}`);
    assert.deepEqual(list[0], {
      paymentRequestId: "pr-90392f42-d98a-49ef-a7f3-1f0c5b2a7d11",
      amountCentavos: 50000,
      feeCentavos: 1288,
      status: "SUCCESS",
      type: "PAYMENT",
      channelCode: "GCASH",
      created: "2026-12-23T08:03:00.000Z",
    });
    assert.equal(list[1].amountCentavos, 499999);
    assert.equal(list[1].feeCentavos, 12879);
    assert.equal(list[1].status, "REVERSED");
  });

  it("leaves out a transaction created exactly at `to`", async () => {
    const page = fixture("transactions_page_2");
    page.data[0].created = TO;
    const { deps } = fakeXendit(() => Response.json(page));
    assert.deepEqual(await listPaymentTransactions(deps, FROM, TO), []);
  });

  it("stops at 200 pages", async () => {
    const page = fixture("transactions_page_1");
    const { calls, deps } = fakeXendit(() => Response.json(page));
    await assert.rejects(listPaymentTransactions(deps, FROM, TO), XenditError);
    assert.equal(calls.length, 200);
  });

  it("never sends the key to another host", async () => {
    const page = fixture("transactions_page_1");
    page.links[0].href = "https://evil.example/transactions";
    const { calls, deps } = fakeXendit(() => Response.json(page));
    await assert.rejects(listPaymentTransactions(deps, FROM, TO), XenditError);
    assert.equal(calls.length, 1);
  });

  it("throws XenditError on a next link that isn't a URL", async () => {
    const page = fixture("transactions_page_1");
    page.links[0].href = "http://[";
    const { deps } = fakeXendit(() => Response.json(page));
    await assert.rejects(listPaymentTransactions(deps, FROM, TO), XenditError);
  });

  it("throws XenditError on a transaction without a readable created time", async () => {
    for (const created of [undefined, "", "yesterday"]) {
      const page = fixture("transactions_page_2");
      page.data[0].created = created;
      const { deps } = fakeXendit(() => Response.json(page));
      await assert.rejects(listPaymentTransactions(deps, FROM, TO), XenditError);
    }
  });

  it("throws rather than return a short list", async () => {
    for (const body of [{ has_more: true, data: [], links: [] }, { message: "no data field" }]) {
      const { deps } = fakeXendit(() => Response.json(body));
      await assert.rejects(listPaymentTransactions(deps, FROM, TO), XenditError);
    }
  });
});
