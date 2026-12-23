// Run: pnpm test:functions (node --test; Node 22.18+ strips the TypeScript).
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";

import { PUSH_KINDS } from "../../../packages/shared/src/domain/push.ts";
import {
  EXPO_PUSH_URL,
  MESSAGES,
  formatPeso,
  handleSendPush,
  messageFor,
  type PushDeps,
  type PushEnv,
} from "./push.ts";

const SECRET = "push-secret-0123456789abcdef";
const SUPABASE_URL = "https://abcd.supabase.co";
const ENV: PushEnv = { secret: SECRET, supabaseUrl: SUPABASE_URL, serviceRoleKey: "service-key" };

type Call = { url: string; body: unknown; headers: Headers };
type Claimed = { id: number; kind: string; data: Record<string, unknown>; tokens: string[] };

/** A fake Supabase + Expo: claims hand out `batches` in turn; Expo answers with `expo`. */
function fakeServer(opts: {
  batches: Claimed[][];
  expo?: (messages: { to: string }[]) => { status: number; body: unknown };
}) {
  const calls: Call[] = [];
  let claim = 0;
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url, body, headers: new Headers(init?.headers) });
    if (url.endsWith("/rest/v1/rpc/push_claim")) {
      return Response.json(opts.batches[claim++] ?? []);
    }
    if (url.endsWith("/rest/v1/rpc/push_finish")) {
      return new Response(null, { status: 204 });
    }
    if (url === EXPO_PUSH_URL) {
      const answer = opts.expo
        ? opts.expo(body)
        : { status: 200, body: { data: (body as unknown[]).map(() => ({ status: "ok", id: "ticket" })) } };
      return Response.json(answer.body, { status: answer.status });
    }
    return new Response("unexpected", { status: 404 });
  }) as typeof fetch;
  return { calls, fetchFn };
}

function deps(fetchFn: typeof fetch, env: Partial<PushEnv> = {}): PushDeps {
  return { env: { ...ENV, ...env }, fetch: fetchFn, log: () => {} };
}

function post(auth: string | null = `Bearer ${SECRET}`): Request {
  return new Request("https://x/functions/v1/send-push", {
    method: "POST",
    headers: auth ? { authorization: auth, "content-type": "application/json" } : {},
    body: "{}",
  });
}

const finishCalls = (calls: Call[]) => calls.filter((c) => c.url.endsWith("/push_finish")).map((c) => c.body);
const expoCalls = (calls: Call[]) => calls.filter((c) => c.url === EXPO_PUSH_URL);

describe("messages", () => {
  it("has text for every push kind in @norte/shared, and nothing else", () => {
    assert.deepEqual(Object.keys(MESSAGES).sort(), [...PUSH_KINDS].sort());
  });

  it("matches the push_outbox.kind check in the migration", () => {
    // The newest migration that sets the check (F2.8 added "job_offer" in 20251230090000).
    const dir = new URL("../../migrations/", import.meta.url);
    const sql =
      readdirSync(dir)
        .filter((f) => f.endsWith(".sql"))
        .sort()
        .reverse()
        .map((f) => readFileSync(new URL(f, dir), "utf8"))
        .find((text) => text.includes("push_outbox_kind_check check")) ?? "";
    const check = /push_outbox_kind_check check \(kind in \(([\s\S]*?)\)\)/.exec(sql)?.[1] ?? "";
    const kinds = [...check.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort();
    assert.deepEqual(kinds, [...PUSH_KINDS].sort());
  });

  it("says who sent a chat message, and never what it says", () => {
    const rider = messageFor("message", { side: "rider", body: "secret" });
    const customer = messageFor("message", { side: "customer", body: "secret" });
    assert.equal(rider.body, "Your customer sent you a message.");
    assert.equal(customer.body, "Your rider sent you a message.");
    assert.ok(!JSON.stringify([rider, customer]).includes("secret"));
    assert.equal(rider.channelId, "updates");
  });

  it("rings the rider's jobs channel for a pick, the quieter channel otherwise", () => {
    assert.equal(messageFor("job_picked", {}).channelId, "jobs");
    assert.equal(messageFor("job_cancelled", {}).channelId, "jobs");
    assert.equal(messageFor("topup_approved", {}).channelId, "updates");
    assert.equal(messageFor("delivered", {}).channelId, "updates");
  });

  it("says how much was added for an approved top-up", () => {
    assert.match(messageFor("topup_approved", { amountCentavos: 50000 }).body, /₱500 /);
    assert.equal(formatPeso(12345), "₱123.45");
    assert.equal(formatPeso(100000), "₱1,000");
    assert.doesNotMatch(messageFor("topup_approved", {}).body, /undefined|NaN/);
  });

  it("says picking up for a Padeliver step and shopping for Pabili", () => {
    assert.match(messageFor("shopping", {}).title, /shopping/i);
    assert.match(messageFor("picking_up", {}).title, /picking up/i);
  });
});

describe("handleSendPush", () => {
  it("refuses a call without the shared secret", async () => {
    const { calls, fetchFn } = fakeServer({ batches: [] });
    assert.equal((await handleSendPush(post(null), deps(fetchFn))).status, 401);
    assert.equal((await handleSendPush(post("Bearer wrong-secret-0000000000"), deps(fetchFn))).status, 401);
    assert.equal(calls.length, 0);
  });

  it("is a server error when the function is not configured", async () => {
    const { fetchFn } = fakeServer({ batches: [] });
    assert.equal((await handleSendPush(post(), deps(fetchFn, { secret: undefined }))).status, 500);
    assert.equal((await handleSendPush(post(), deps(fetchFn, { serviceRoleKey: "" }))).status, 500);
  });

  it("claims with the service key, sends one message per device, and closes the sent pushes", async () => {
    const { calls, fetchFn } = fakeServer({
      batches: [[
        { id: 7, kind: "job_picked", data: { errandId: "e1" }, tokens: ["ExponentPushToken[a]", "ExponentPushToken[b]"] },
        { id: 8, kind: "delivered", data: { errandId: "e2" }, tokens: ["ExponentPushToken[c]"] },
      ]],
    });
    const res = await handleSendPush(post(), deps(fetchFn));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { claimed: 2, sent: 2, failed: 0, deadTokens: 0 });

    const claim = calls[0];
    assert.equal(claim.url, `${SUPABASE_URL}/rest/v1/rpc/push_claim`);
    assert.equal(claim.headers.get("apikey"), "service-key");
    assert.equal(claim.headers.get("authorization"), "Bearer service-key");

    const [expo] = expoCalls(calls);
    const messages = expo.body as { to: string; data: Record<string, unknown>; channelId: string; priority: string; title: string }[];
    assert.deepEqual(messages.map((m) => m.to), ["ExponentPushToken[a]", "ExponentPushToken[b]", "ExponentPushToken[c]"]);
    assert.deepEqual(messages[0].data, { kind: "job_picked", errandId: "e1" });
    assert.equal(messages[0].priority, "high");
    assert.equal(messages[0].channelId, "jobs");
    assert.equal(messages[2].title, MESSAGES.delivered.title);

    assert.deepEqual(finishCalls(calls), [{ p_sent: [7, 8], p_failed: [], p_error: null, p_dead_tokens: [] }]);
  });

  it("deletes tokens Expo says are gone; a push still counts as sent if another device got it", async () => {
    const { calls, fetchFn } = fakeServer({
      batches: [[
        { id: 1, kind: "rider_accepted", data: {}, tokens: ["ExponentPushToken[old]", "ExponentPushToken[new]"] },
        { id: 2, kind: "rider_accepted", data: {}, tokens: ["ExponentPushToken[gone]"] },
      ]],
      expo: () => ({
        status: 200,
        body: {
          data: [
            { status: "error", message: "not registered", details: { error: "DeviceNotRegistered" } },
            { status: "ok", id: "t2" },
            { status: "error", message: "not registered", details: { error: "DeviceNotRegistered" } },
          ],
        },
      }),
    });
    const res = await handleSendPush(post(), deps(fetchFn));
    assert.deepEqual(await res.json(), { claimed: 2, sent: 1, failed: 1, deadTokens: 2 });
    assert.deepEqual(finishCalls(calls), [{
      p_sent: [1],
      p_failed: [2],
      p_error: "DeviceNotRegistered",
      p_dead_tokens: ["ExponentPushToken[old]", "ExponentPushToken[gone]"],
    }]);
  });

  it("leaves pushes to be retried when Expo is down, and deletes no tokens", async () => {
    const { calls, fetchFn } = fakeServer({
      batches: [[{ id: 3, kind: "shopping", data: {}, tokens: ["ExponentPushToken[a]"] }]],
      expo: () => ({ status: 503, body: { errors: [{ message: "busy" }] } }),
    });
    const res = await handleSendPush(post(), deps(fetchFn));
    assert.equal(res.status, 200);
    assert.deepEqual(finishCalls(calls), [{ p_sent: [], p_failed: [3], p_error: "expo_http_503", p_dead_tokens: [] }]);
  });

  it("sends at most 100 messages per Expo request", async () => {
    const tokens = Array.from({ length: 150 }, (_, i) => `ExponentPushToken[t${i}]`);
    const { calls, fetchFn } = fakeServer({ batches: [[{ id: 9, kind: "delivered", data: {}, tokens }]] });
    await handleSendPush(post(), deps(fetchFn));
    assert.deepEqual(expoCalls(calls).map((c) => (c.body as unknown[]).length), [100, 50]);
  });

  it("keeps claiming while full batches come back, up to a limit", async () => {
    const full = (start: number) =>
      Array.from({ length: 100 }, (_, i) => ({ id: start + i, kind: "delivered", data: {}, tokens: [`ExponentPushToken[x${start + i}]`] }));
    const { calls, fetchFn } = fakeServer({ batches: [full(0), full(100), []] });
    await handleSendPush(post(), deps(fetchFn));
    assert.equal(calls.filter((c) => c.url.endsWith("/push_claim")).length, 3);
  });

  it("sends the Expo access token when one is set", async () => {
    const { calls, fetchFn } = fakeServer({ batches: [[{ id: 1, kind: "delivered", data: {}, tokens: ["ExponentPushToken[a]"] }]] });
    await handleSendPush(post(), deps(fetchFn, { expoAccessToken: "expo-token" }));
    assert.equal(expoCalls(calls)[0].headers.get("authorization"), "Bearer expo-token");
  });

  it("log mode prints instead of sending, and only on a local stack", async () => {
    const lines: string[] = [];
    const local = fakeServer({ batches: [[{ id: 4, kind: "delivered", data: {}, tokens: ["ExponentPushToken[a]"] }]] });
    const res = await handleSendPush(post(), {
      ...deps(local.fetchFn, { mode: "log", supabaseUrl: "http://kong:8000" }),
      log: (m) => lines.push(m),
    });
    assert.equal(res.status, 200);
    assert.equal(expoCalls(local.calls).length, 0);
    assert.ok(lines.some((l) => l.includes("delivered")));
    assert.deepEqual(finishCalls(local.calls)[0], { p_sent: [4], p_failed: [], p_error: null, p_dead_tokens: [] });

    const hosted = fakeServer({ batches: [] });
    assert.equal((await handleSendPush(post(), deps(hosted.fetchFn, { mode: "log" }))).status, 500);
    assert.equal(hosted.calls.length, 0);
  });

  it("retries a lost push_finish, then stops claiming so nothing is sent twice", async () => {
    const full = Array.from({ length: 100 }, (_, i) => ({ id: i, kind: "delivered", data: {}, tokens: [`ExponentPushToken[f${i}]`] }));
    const inner = fakeServer({ batches: [full, full] });
    let finishes = 0;
    const flaky = (async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).endsWith("/push_finish") && finishes++ < 1) return new Response(null, { status: 503 });
      return inner.fetchFn(input, init);
    }) as typeof fetch;
    const ok = await handleSendPush(post(), deps(flaky));
    assert.equal(ok.status, 200);
    assert.equal(finishes, 3, "first round retried once, second round finished first time");

    const down = fakeServer({ batches: [full, full] });
    const noFinish = (async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).endsWith("/push_finish")) return new Response(null, { status: 503 });
      return down.fetchFn(input, init);
    }) as typeof fetch;
    const res = await handleSendPush(post(), deps(noFinish));
    assert.equal(res.status, 502);
    assert.equal(down.calls.filter((c) => c.url.endsWith("/push_claim")).length, 1, "no second claim");
  });

  it("gives every outside call a timeout, and a hung Expo leaves the pushes to retry", async () => {
    const { calls, fetchFn } = fakeServer({ batches: [[{ id: 5, kind: "delivered", data: {}, tokens: ["ExponentPushToken[h]"] }]] });
    const signals: (AbortSignal | null | undefined)[] = [];
    const hung = (async (input: string | URL | Request, init?: RequestInit) => {
      signals.push(init?.signal);
      if (String(input) === EXPO_PUSH_URL) throw new DOMException("timed out", "TimeoutError");
      return fetchFn(input, init);
    }) as typeof fetch;
    const res = await handleSendPush(post(), deps(hung));
    assert.equal(res.status, 200);
    assert.ok(signals.length >= 3 && signals.every((sig) => sig instanceof AbortSignal));
    assert.deepEqual(finishCalls(calls), [{ p_sent: [], p_failed: [5], p_error: "expo_unreachable", p_dead_tokens: [] }]);
  });
});
