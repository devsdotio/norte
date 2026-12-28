// Run: pnpm test:functions (node --test; Node 22.18+ strips the TypeScript).
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";

import {
  checkKey,
  expireCheckoutSession,
  getCheckoutSession,
  PAYMONGO_API_URL,
  PaymongoError,
  readEvent,
  sessionOutcome,
  toCheckoutSession,
  verifySignature,
} from "./paymongo.ts";

const ENV = { secretKey: "sk_test_abc", mode: "test" };

function session(attrs: Record<string, unknown> = {}, id = "cs_1") {
  return { data: { id, type: "checkout_session", attributes: { status: "active", payments: [], ...attrs } } };
}

function payment(attrs: Record<string, unknown> = {}, id = "pay_1") {
  return {
    id,
    type: "payment",
    attributes: { amount: 50_000, currency: "PHP", fee: 1250, net_amount: 48_750, status: "paid", source: { type: "gcash" }, ...attrs },
  };
}

function sign(body: string, secret: string, t: number, part: "te" | "li" = "te"): string {
  const mac = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
  return `t=${t},te=${part === "te" ? mac : ""},li=${part === "li" ? mac : ""}`;
}

describe("checkKey", () => {
  it("needs a mode and a key of that mode", () => {
    assert.equal(checkKey(ENV), null);
    assert.equal(checkKey({ secretKey: "sk_live_x", mode: "live" }), null);
    assert.match(checkKey({ secretKey: "sk_live_x", mode: "test" })!, /not a test key/);
    assert.match(checkKey({ secretKey: "sk_test_x", mode: "live" })!, /not a live key/);
    assert.match(checkKey({ secretKey: "sk_test_x", mode: "prod" })!, /test or live/);
    assert.match(checkKey({ mode: "test" })!, /not set/);
  });
});

describe("toCheckoutSession and sessionOutcome", () => {
  it("reads an open session", () => {
    const s = toCheckoutSession(session({ checkout_url: "https://checkout.paymongo.com/cs_1", reference_number: "norte-topup-x" }))!;
    assert.deepEqual(s, {
      id: "cs_1",
      status: "active",
      referenceNumber: "norte-topup-x",
      checkoutUrl: "https://checkout.paymongo.com/cs_1",
      paid: null,
      paidUnreadable: false,
    });
    assert.equal(sessionOutcome(s), "PENDING");
  });

  it("reads the paid payment with its fee and channel", () => {
    const s = toCheckoutSession(session({ payments: [payment({}, "pay_failed"), payment()] }))!;
    // The first one is paid too here; make it failed to check the pick.
    const picked = toCheckoutSession(session({ payments: [payment({ status: "failed" }, "pay_failed"), payment()] }))!;
    assert.equal(picked.paid!.id, "pay_1");
    assert.deepEqual(picked.paid, { id: "pay_1", amountCentavos: 50_000, currency: "PHP", feeCentavos: 1250, via: "gcash", refunded: false });
    assert.equal(sessionOutcome(picked), "SUCCEEDED");
    assert.equal(s.paid!.id, "pay_failed");
  });

  it("works the fee out from the net amount when no fee is given", () => {
    const s = toCheckoutSession(session({ payments: [payment({ fee: undefined, net_amount: 49_000 })] }))!;
    assert.equal(s.paid!.feeCentavos, 1000);
    const none = toCheckoutSession(session({ payments: [payment({ fee: undefined, net_amount: undefined })] }))!;
    assert.equal(none.paid!.feeCentavos, null);
  });

  it("a failed attempt alone leaves the session open", () => {
    const s = toCheckoutSession(session({ payments: [payment({ status: "failed" })] }))!;
    assert.equal(s.paid, null);
    assert.equal(sessionOutcome(s), "PENDING");
  });

  it("an expired session with no payment is EXPIRED; a paid one stays SUCCEEDED", () => {
    assert.equal(sessionOutcome(toCheckoutSession(session({ status: "expired" }))!), "EXPIRED");
    assert.equal(sessionOutcome(toCheckoutSession(session({ status: "expired", payments: [payment()] }))!), "SUCCEEDED");
  });

  it("a refunded payment is REFUNDED, never SUCCEEDED", () => {
    assert.equal(sessionOutcome(toCheckoutSession(session({ payments: [payment({ status: "refunded" })] }))!), "REFUNDED");
    assert.equal(sessionOutcome(toCheckoutSession(session({ payments: [payment({ amount_refunded: 1 })] }))!), "REFUNDED");
  });

  it("a session PayMongo calls paid with no readable payment is flagged, not paid", () => {
    const s = toCheckoutSession(session({ status: "paid", payments: [{ id: "pay_1", attributes: { amount: "500", status: "paid" } }] }))!;
    assert.equal(s.paid, null);
    assert.equal(s.paidUnreadable, true);
    assert.equal(sessionOutcome(s), "PENDING");
    assert.equal(toCheckoutSession(session({ status: "active" }))!.paidUnreadable, false);
  });

  it("marks a refunded payment", () => {
    const s = toCheckoutSession(session({ payments: [payment({ status: "refunded" })] }))!;
    assert.equal(s.paid!.refunded, true);
    const partial = toCheckoutSession(session({ payments: [payment({ amount_refunded: 100 })] }))!;
    assert.equal(partial.paid!.refunded, true);
  });

  it("refuses anything that isn't a checkout session, and odd amounts", () => {
    assert.equal(toCheckoutSession({ data: { id: "pi_1", attributes: {} } }), null);
    assert.equal(toCheckoutSession(null), null);
    const s = toCheckoutSession(session({ payments: [payment({ amount: 12.5 })] }))!;
    assert.equal(s.paid, null);
    const neg = toCheckoutSession(session({ payments: [payment({ amount: -1 })] }))!;
    assert.equal(neg.paid, null);
  });
});

describe("requests", () => {
  it("fetches with Basic auth and never puts the key in an error", async () => {
    let seen: Request | null = null;
    const fetchFn = (async (url: string, init: RequestInit) => {
      seen = new Request(url, init);
      return new Response(JSON.stringify({ errors: [{ detail: "sk_test_abc leaked?" }] }), { status: 401 });
    }) as typeof fetch;
    await assert.rejects(getCheckoutSession({ env: ENV, fetch: fetchFn }, "cs_1"), (e: unknown) => {
      assert.ok(e instanceof PaymongoError);
      assert.equal(e.status, 401);
      assert.ok(!e.message.includes("sk_test_abc"));
      return true;
    });
    assert.equal(seen!.url, `${PAYMONGO_API_URL}/v1/checkout_sessions/cs_1`);
    assert.equal(seen!.headers.get("authorization"), `Basic ${btoa("sk_test_abc:")}`);
  });

  it("expires with POST …/expire", async () => {
    let seen: { url: string; method?: string } | null = null;
    const fetchFn = (async (url: string, init: RequestInit) => {
      seen = { url, method: init.method };
      return new Response(JSON.stringify(session({ status: "expired" })), { status: 200 });
    }) as typeof fetch;
    const s = await expireCheckoutSession({ env: ENV, fetch: fetchFn }, "cs_1");
    assert.equal(s.status, "expired");
    assert.deepEqual(seen, { url: `${PAYMONGO_API_URL}/v1/checkout_sessions/cs_1/expire`, method: "POST" });
  });

  it("no answer is status 0; a wrong key never reaches PayMongo", async () => {
    const down = (async () => {
      throw new TypeError("down");
    }) as typeof fetch;
    await assert.rejects(getCheckoutSession({ env: ENV, fetch: down }, "cs_1"), (e: unknown) => (e as PaymongoError).status === 0);
    let called = false;
    const spy = (async () => {
      called = true;
      return new Response("{}");
    }) as typeof fetch;
    await assert.rejects(getCheckoutSession({ env: { secretKey: "sk_live_x", mode: "test" }, fetch: spy }, "cs_1"));
    assert.equal(called, false);
  });
});

describe("verifySignature", () => {
  const body = JSON.stringify({ data: { id: "evt_1" } });
  const now = new Date("2026-12-28T00:00:00Z");
  const t = Math.floor(now.getTime() / 1000);

  it("accepts the test part in test mode and the live part in live mode", async () => {
    assert.equal(await verifySignature({ header: sign(body, "whsk_s", t), rawBody: body, secret: "whsk_s", mode: "test", now }), true);
    assert.equal(await verifySignature({ header: sign(body, "whsk_s", t, "li"), rawBody: body, secret: "whsk_s", mode: "live", now }), true);
  });

  it("refuses the other mode's part, another secret, a changed body, a stale time, or a bad header", async () => {
    const ok = sign(body, "whsk_s", t);
    assert.equal(await verifySignature({ header: sign(body, "whsk_s", t, "li"), rawBody: body, secret: "whsk_s", mode: "test", now }), false);
    assert.equal(await verifySignature({ header: ok, rawBody: body, secret: "whsk_other", mode: "test", now }), false);
    assert.equal(await verifySignature({ header: ok, rawBody: body + " ", secret: "whsk_s", mode: "test", now }), false);
    assert.equal(
      await verifySignature({ header: sign(body, "whsk_s", t - 301), rawBody: body, secret: "whsk_s", mode: "test", now }),
      false,
    );
    for (const header of [null, "", "t=abc,te=00", `t=${t}`, `te=${"a".repeat(64)}`]) {
      assert.equal(await verifySignature({ header, rawBody: body, secret: "whsk_s", mode: "test", now }), false);
    }
    assert.equal(await verifySignature({ header: ok, rawBody: body, secret: "", mode: "test", now }), false);
  });
});

describe("readEvent", () => {
  it("reads the documented envelope", () => {
    assert.deepEqual(
      readEvent({ data: { id: "evt_1", type: "event", attributes: { type: "checkout_session.payment.paid", data: { id: "cs_9" } } } }),
      { id: "evt_1", type: "checkout_session.payment.paid", sessionId: "cs_9" },
    );
  });

  it("reads the type and data one level up too", () => {
    assert.deepEqual(readEvent({ data: { id: "evt_2", type: "checkout_session.payment.paid", data: { id: "cs_9" } } }), {
      id: "evt_2",
      type: "checkout_session.payment.paid",
      sessionId: "cs_9",
    });
  });

  it("has no session for events about other things, and refuses bodies without an evt id", () => {
    assert.equal(readEvent({ data: { id: "evt_3", attributes: { type: "payment.paid", data: { id: "pay_1" } } } })!.sessionId, null);
    assert.equal(readEvent({ data: { id: "cs_1", attributes: { type: "x" } } }), null);
    assert.equal(readEvent({}), null);
    assert.equal(readEvent("nope"), null);
  });
});
