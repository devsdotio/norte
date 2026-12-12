// Run: pnpm test:functions (node --test; Node 22.18+ strips the TypeScript).
import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { describe, it } from "node:test";

import {
  OTP_ROUTE_MESSAGE,
  buildOtpMessage,
  handleSendSms,
  isLocalStack,
  maskNumber,
  parseHookSecrets,
  toSemaphoreNumber,
  verifyWebhook,
  type HookEnv,
} from "./sms.ts";

const KEY = randomBytes(32);
const SECRET = `v1,whsec_${KEY.toString("base64")}`;
const NOW_MS = Date.UTC(2026, 11, 10, 6, 0, 0);
const NOW_S = String(Math.floor(NOW_MS / 1000));

/** Signs like Supabase Auth (Standard Webhooks), with Node's own crypto. */
function sign(body: string, opts: { key?: Buffer; id?: string; ts?: string } = {}): Headers {
  const id = opts.id ?? "msg_1";
  const ts = opts.ts ?? NOW_S;
  const sig = createHmac("sha256", opts.key ?? KEY).update(`${id}.${ts}.${body}`).digest("base64");
  return new Headers({
    "content-type": "application/json",
    "webhook-id": id,
    "webhook-timestamp": ts,
    "webhook-signature": `v1,${sig}`,
  });
}

function payload(phone = "639171112233", otp = "482913"): string {
  return JSON.stringify({
    metadata: { uuid: "u", time: "t", name: "send-sms" },
    user: { id: "user-1", phone },
    sms: { otp, sms_type: "signup", phone },
  });
}

type FetchCall = { url: string; body: URLSearchParams };

function fakeFetch(reply: { status?: number; body: unknown } | Error) {
  const calls: FetchCall[] = [];
  const fn = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), body: new URLSearchParams(String(init?.body ?? "")) });
    if (reply instanceof Error) throw reply;
    const text = typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body);
    return new Response(text, { status: reply.status ?? 200 });
  }) as typeof fetch;
  return { fn, calls };
}

const SENT = [{ message_id: 12345, status: "Pending", recipient: "639171112233" }];

function env(over: Partial<HookEnv> = {}): HookEnv {
  return {
    hookSecret: SECRET,
    mode: undefined,
    semaphoreApiKey: "sk_live_abc",
    semaphoreSenderName: undefined,
    semaphoreRoute: undefined,
    supabaseUrl: "https://abcd.supabase.co",
    ...over,
  };
}

async function call(
  body: string,
  opts: {
    env?: Partial<HookEnv>;
    headers?: Headers;
    reply?: { status?: number; body: unknown } | Error;
  } = {},
) {
  const fetch = fakeFetch(opts.reply ?? { body: SENT });
  const logs: string[] = [];
  const response = await handleSendSms(
    new Request("http://localhost/functions/v1/send-sms", {
      method: "POST",
      headers: opts.headers ?? sign(body),
      body,
    }),
    { env: env(opts.env), fetch: fetch.fn, now: () => NOW_MS, log: (m) => logs.push(m) },
  );
  const text = await response.text();
  return { response, json: text ? JSON.parse(text) : null, calls: fetch.calls, logs };
}

describe("message and number", () => {
  it("never starts with TEST (Semaphore drops those) and fits one credit", () => {
    const message = buildOtpMessage("123456");
    assert.match(message, /123456/);
    assert.doesNotMatch(message, /^test/i);
    assert.ok(message.length <= 160, `${message.length} chars`);
    assert.match(message, /^[\x20-\x7e]+$/, "plain ASCII");
    assert.match(OTP_ROUTE_MESSAGE, /\{otp\}/);
  });

  it("accepts only PH mobiles, as Auth stores them", () => {
    assert.equal(toSemaphoreNumber("639171112233"), "639171112233");
    assert.equal(toSemaphoreNumber("+639171112233"), "639171112233");
    assert.equal(toSemaphoreNumber("09171112233"), null);
    assert.equal(toSemaphoreNumber("63917111223"), null);
    assert.equal(toSemaphoreNumber("14155550100"), null);
    assert.equal(toSemaphoreNumber(""), null);
    assert.equal(toSemaphoreNumber(undefined), null);
  });

  it("masks numbers for logs", () => {
    assert.equal(maskNumber("639171112233"), "63917•••••33");
  });

  it("knows the local stack from hosted", () => {
    assert.equal(isLocalStack("http://kong:8000"), true);
    assert.equal(isLocalStack("http://127.0.0.1:54321"), true);
    assert.equal(isLocalStack("https://abcd.supabase.co"), false);
    assert.equal(isLocalStack(undefined), false);
    assert.equal(isLocalStack("not a url"), false);
  });
});

describe("webhook signature", () => {
  it("accepts Supabase's signature, with or without the v1, prefix on the secret", async () => {
    const body = payload();
    assert.deepEqual(await verifyWebhook(parseHookSecrets(SECRET), sign(body), body, NOW_MS), { ok: true });
    const bare = `whsec_${KEY.toString("base64")}`;
    assert.deepEqual(await verifyWebhook(parseHookSecrets(bare), sign(body), body, NOW_MS), { ok: true });
  });

  it("accepts any secret during rotation (a|b)", async () => {
    const old = randomBytes(32);
    const both = `v1,whsec_${old.toString("base64")}|${SECRET}`;
    const body = payload();
    assert.equal((await verifyWebhook(parseHookSecrets(both), sign(body), body, NOW_MS)).ok, true);
    assert.equal((await verifyWebhook(parseHookSecrets(both), sign(body, { key: old }), body, NOW_MS)).ok, true);
  });

  it("accepts the right signature among several in the header", async () => {
    const body = payload();
    const headers = sign(body);
    headers.set("webhook-signature", `v1,AAAA ${headers.get("webhook-signature")}`);
    assert.equal((await verifyWebhook(parseHookSecrets(SECRET), headers, body, NOW_MS)).ok, true);
  });

  it("refuses a tampered body, a wrong key, missing headers, no secret, stale timestamps", async () => {
    const body = payload();
    const secrets = parseHookSecrets(SECRET);
    assert.equal((await verifyWebhook(secrets, sign(body), payload("639179998877"), NOW_MS)).ok, false);
    assert.equal((await verifyWebhook(secrets, sign(body, { key: randomBytes(32) }), body, NOW_MS)).ok, false);
    assert.equal((await verifyWebhook(secrets, new Headers(), body, NOW_MS)).ok, false);
    assert.equal((await verifyWebhook([], sign(body), body, NOW_MS)).ok, false);
    const old = String(Number(NOW_S) - 301);
    assert.equal((await verifyWebhook(secrets, sign(body, { ts: old }), body, NOW_MS)).ok, false);
    const ahead = String(Number(NOW_S) + 301);
    assert.equal((await verifyWebhook(secrets, sign(body, { ts: ahead }), body, NOW_MS)).ok, false);
    const close = String(Number(NOW_S) - 299);
    assert.equal((await verifyWebhook(secrets, sign(body, { ts: close }), body, NOW_MS)).ok, true);
  });
});

describe("handleSendSms", () => {
  it("texts the code through Semaphore's messages route and answers {}", async () => {
    const { response, json, calls, logs } = await call(payload());
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "application/json");
    assert.deepEqual(json, {});
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://api.semaphore.co/api/v4/messages");
    assert.equal(calls[0].body.get("apikey"), "sk_live_abc");
    assert.equal(calls[0].body.get("number"), "639171112233");
    assert.equal(calls[0].body.get("message"), buildOtpMessage("482913"));
    assert.equal(calls[0].body.has("sendername"), false);
    assert.equal(calls[0].body.has("code"), false);
    assert.ok(logs.every((l) => !l.includes("482913") && !l.includes("sk_live_abc")), logs.join("\n"));
    assert.ok(logs.some((l) => l.includes("63917•••••33") && l.includes("12345")));
  });

  it("sends the sender name when one is set", async () => {
    const { calls } = await call(payload(), { env: { semaphoreSenderName: " NORTE " } });
    assert.equal(calls[0].body.get("sendername"), "NORTE");
  });

  it("uses the OTP route with Auth's code when asked, and refuses a different echoed code", async () => {
    const ok = await call(payload(), {
      env: { semaphoreRoute: "otp" },
      reply: { body: [{ message_id: 1, status: "Pending", code: 482913 }] },
    });
    assert.deepEqual(ok.json, {});
    assert.equal(ok.calls[0].url, "https://api.semaphore.co/api/v4/otp");
    assert.equal(ok.calls[0].body.get("code"), "482913");
    assert.equal(ok.calls[0].body.get("message"), OTP_ROUTE_MESSAGE);

    const wrong = await call(payload(), {
      env: { semaphoreRoute: "otp" },
      reply: { body: [{ message_id: 1, status: "Pending", code: 111111 }] },
    });
    assert.equal(wrong.json.error.http_code, 500);
    assert.ok(wrong.logs.some((l) => l.includes("different code")));
  });

  it("uses the phone being verified (sms.phone) over user.phone", async () => {
    const body = JSON.stringify({
      user: { id: "u", phone: "639170000000" },
      sms: { otp: "123456", sms_type: "phone_change", phone: "639171112233" },
    });
    const { calls } = await call(body);
    assert.equal(calls[0].body.get("number"), "639171112233");
  });

  it("refuses unsigned or wrongly signed calls with 401 and sends nothing", async () => {
    const body = payload();
    const unsigned = await call(body, { headers: new Headers({ "content-type": "application/json" }) });
    assert.equal(unsigned.response.status, 401);
    assert.equal(unsigned.calls.length, 0);
    const forged = await call(body, { headers: sign(body, { key: randomBytes(32) }) });
    assert.equal(forged.response.status, 401);
    assert.equal(forged.calls.length, 0);
    const noSecret = await call(body, { env: { hookSecret: undefined } });
    assert.equal(noSecret.response.status, 401);
  });

  it("refuses non-POST", async () => {
    const response = await handleSendSms(new Request("http://localhost/", { method: "GET" }), {
      env: env(),
      fetch: fakeFetch({ body: SENT }).fn,
      now: () => NOW_MS,
      log: () => {},
    });
    assert.equal(response.status, 405);
  });

  it("answers a hook error (400) for a bad payload, a missing code or a non-PH number", async () => {
    for (const body of ["not json", JSON.stringify({ sms: { phone: "639171112233" } }), payload("14155550100")]) {
      const { response, json, calls } = await call(body);
      assert.equal(response.status, 200, body);
      assert.equal(json.error.http_code, 400, body);
      assert.equal(calls.length, 0, body);
    }
  });

  it("fails closed when the API key, mode or route is missing or wrong", async () => {
    for (const over of [
      { semaphoreApiKey: undefined },
      { semaphoreApiKey: "  " },
      { mode: "sned" },
      { semaphoreRoute: "priority" },
    ] satisfies Partial<HookEnv>[]) {
      const { json, calls } = await call(payload(), { env: over });
      assert.equal(json.error.http_code, 500, JSON.stringify(over));
      assert.equal(json.error.message, "SMS is not configured");
      assert.equal(calls.length, 0);
    }
  });

  it("log mode prints the code on a local stack only, and never calls Semaphore", async () => {
    const local = await call(payload(), {
      env: { mode: "log", semaphoreApiKey: undefined, supabaseUrl: "http://kong:8000" },
    });
    assert.deepEqual(local.json, {});
    assert.equal(local.calls.length, 0);
    assert.ok(local.logs.some((l) => l.includes("482913")));

    const hosted = await call(payload(), { env: { mode: "log" } });
    assert.equal(hosted.json.error.message, "SMS is not configured");
    assert.equal(hosted.calls.length, 0);
    assert.ok(hosted.logs.every((l) => !l.includes("482913")));
  });

  it("turns every Semaphore failure into a hook error without leaking the key", async () => {
    const replies: ({ status?: number; body: unknown } | Error)[] = [
      { status: 401, body: { apikey: ["The apikey sk_live_abc is invalid."] } },
      { status: 200, body: { number: ["The number format is invalid."] } },
      { status: 200, body: [] },
      { status: 200, body: "<html>oops</html>" },
      { status: 500, body: "server error" },
      { status: 200, body: [{ message_id: 1, status: "Failed" }] },
      new Error("network down"),
    ];
    for (const reply of replies) {
      const { response, json, logs } = await call(payload(), { reply });
      assert.equal(response.status, 200);
      assert.equal(json.error.http_code, 500, JSON.stringify(reply));
      assert.match(json.error.message, /Couldn't send the code/);
      assert.ok(logs.every((l) => !l.includes("sk_live_abc") && !l.includes("482913")), logs.join("\n"));
    }
  });
});
