// Run: pnpm test:functions (node --test; Node 22.18+ strips the TypeScript).
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";

import { BATCH, BUCKETS, handlePurge, MAX_ROUNDS, type PurgeDeps } from "./purge.ts";

const SUPABASE_URL = "https://abcd.supabase.co";
const SERVICE_KEY = "service-role-key";
const SECRET = "purge-secret-0123456789";
const RPC = `${SUPABASE_URL}/rest/v1/rpc/photo_purge_candidates`;
const STORAGE = `${SUPABASE_URL}/storage/v1/object/`;

type Row = { bucket: string; path: string };
type Call = { url: string; method: string; body: any; headers: Headers };

/** A fake project: `stored` is what Storage holds; the RPC lists from it like photo_purge_candidates. */
function fakeProject(stored: Row[], opts: { rpcStatus?: number; deleteStatus?: number; deleteIgnores?: boolean } = {}) {
  const calls: Call[] = [];
  const logs: string[] = [];
  const files = [...stored];
  const deps: PurgeDeps = {
    env: { purgeSecret: SECRET, supabaseUrl: SUPABASE_URL, serviceRoleKey: SERVICE_KEY },
    log: (m) => logs.push(m),
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ url, method: init?.method ?? "GET", body, headers: new Headers(init?.headers) });
      if (url === RPC) {
        if (opts.rpcStatus) return new Response("{}", { status: opts.rpcStatus });
        return new Response(JSON.stringify(files.slice(0, body.p_limit)), { status: 200 });
      }
      if (url.startsWith(STORAGE)) {
        if (opts.deleteStatus) return new Response("{}", { status: opts.deleteStatus });
        const bucket = decodeURIComponent(url.slice(STORAGE.length));
        const gone: Row[] = [];
        if (!opts.deleteIgnores) {
          for (const p of body.prefixes as string[]) {
            const i = files.findIndex((f) => f.bucket === bucket && f.path === p);
            if (i >= 0) gone.push(...files.splice(i, 1));
          }
        }
        return new Response(JSON.stringify(gone.map((g) => ({ name: g.path, bucket_id: bucket }))), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch,
  };
  return { deps, calls, logs, files };
}

function post(token = SECRET): Request {
  return new Request("https://fn/purge-photos", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: "{}",
  });
}

function rows(n: number, bucket = "errand-receipts"): Row[] {
  return Array.from({ length: n }, (_, i) => ({ bucket, path: `00000000-0000-4000-8000-000000000001/p${i}.jpg` }));
}

describe("purge-photos", () => {
  it("removes from exactly the buckets the newest photo_purge_candidates lists", () => {
    const dir = new URL("../../migrations/", import.meta.url);
    const sql =
      readdirSync(dir)
        .filter((f) => f.endsWith(".sql"))
        .sort()
        .reverse()
        .map((f) => readFileSync(new URL(f, dir), "utf8"))
        .find((text) => text.includes("function public.photo_purge_candidates")) ?? "";
    const list = /o\.bucket_id in \(([^)]*)\)\s*and o\.created_at/.exec(sql)?.[1] ?? "";
    const buckets = [...list.matchAll(/'([a-z-]+)'/g)].map((m) => m[1]).sort();
    assert.deepEqual(buckets, [...BUCKETS].sort());
    assert.ok(!buckets.includes("kyc-documents"));
  });

  it("refuses a wrong or missing secret before touching anything", async () => {
    const { deps, calls } = fakeProject(rows(3));
    assert.equal((await handlePurge(post("wrong-secret-0123456789"), deps)).status, 401);
    const bare = new Request("https://fn/purge-photos", { method: "POST", body: "{}" });
    assert.equal((await handlePurge(bare, deps)).status, 401);
    assert.equal(calls.length, 0);
  });

  it("answers 500 when not configured, and 405 to anything but POST", async () => {
    const { deps } = fakeProject([]);
    const unset = { ...deps, env: { ...deps.env, purgeSecret: undefined } };
    assert.equal((await handlePurge(post(), unset)).status, 500);
    assert.equal((await handlePurge(new Request("https://fn/purge-photos"), deps)).status, 405);
  });

  it("removes listed photos with the service key, one request per bucket", async () => {
    const stored = [...rows(2, "errand-receipts"), ...rows(1, "errand-chat")];
    const { deps, calls, files } = fakeProject(stored);
    const res = await handlePurge(post(), deps);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { removed: 3, rounds: 1, done: true });
    assert.equal(files.length, 0);
    const deletes = calls.filter((c) => c.method === "DELETE");
    assert.deepEqual(deletes.map((c) => c.url).sort(), [`${STORAGE}errand-chat`, `${STORAGE}errand-receipts`]);
    assert.ok(calls.every((c) => c.headers.get("authorization") === `Bearer ${SERVICE_KEY}`));
  });

  it("works through more than one batch and stops when nothing is left", async () => {
    const { deps, files } = fakeProject(rows(BATCH + 20));
    const body = await (await handlePurge(post(), deps)).json();
    assert.deepEqual(body, { removed: BATCH + 20, rounds: 2, done: true });
    assert.equal(files.length, 0);
  });

  it("stops after MAX_ROUNDS and leaves the rest for the next night", async () => {
    const { deps, files } = fakeProject(rows(BATCH * (MAX_ROUNDS + 1)));
    const body = await (await handlePurge(post(), deps)).json();
    assert.equal(body.rounds, MAX_ROUNDS);
    assert.equal(body.done, false);
    assert.equal(files.length, BATCH);
  });

  it("does nothing when there is nothing to remove", async () => {
    const { deps, calls } = fakeProject([]);
    assert.deepEqual(await (await handlePurge(post(), deps)).json(), { removed: 0, rounds: 1, done: true });
    assert.equal(calls.filter((c) => c.method === "DELETE").length, 0);
  });

  it("stops instead of looping when Storage removes nothing", async () => {
    const { deps, calls, logs } = fakeProject(rows(BATCH), { deleteIgnores: true });
    const body = await (await handlePurge(post(), deps)).json();
    assert.equal(body.rounds, 1);
    assert.equal(calls.filter((c) => c.method === "DELETE").length, 1);
    assert.ok(logs.some((l) => l.includes("stopping")));
  });

  it("answers 502 when listing or removing fails", async () => {
    assert.equal((await handlePurge(post(), fakeProject(rows(1), { rpcStatus: 500 }).deps)).status, 502);
    assert.equal((await handlePurge(post(), fakeProject(rows(1), { deleteStatus: 500 }).deps)).status, 502);
  });

  it("never removes from a bucket outside the four order-photo buckets", async () => {
    const { deps, calls } = fakeProject([{ bucket: "kyc-documents", path: "00000000-0000-4000-8000-000000000001/id.jpg" }]);
    assert.equal((await handlePurge(post(), deps)).status, 502);
    assert.equal(calls.filter((c) => c.method === "DELETE").length, 0);
  });

  it("logs counts, never paths", async () => {
    const { deps, logs } = fakeProject(rows(2));
    await handlePurge(post(), deps);
    assert.ok(logs.length > 0);
    assert.ok(logs.every((l) => !l.includes(".jpg") && !l.includes(SECRET) && !l.includes(SERVICE_KEY)));
  });

  it("answers cron at once and finishes in the background when a runner is given", async () => {
    const { deps, files } = fakeProject(rows(3));
    let work: Promise<unknown> | undefined;
    const res = await handlePurge(post(), { ...deps, background: (p) => (work = p) });
    assert.equal(res.status, 202);
    assert.ok(work);
    assert.deepEqual(await work, { ok: true, removed: 3, rounds: 1, done: true });
    assert.equal(files.length, 0);
  });

  it("starts nothing in the background for a wrong secret", async () => {
    const { deps } = fakeProject(rows(1));
    let started = false;
    const res = await handlePurge(post("wrong-secret-0123456789"), { ...deps, background: () => (started = true) });
    assert.equal(res.status, 401);
    assert.equal(started, false);
  });

  it("logs a summary line when a run fails", async () => {
    const { deps, logs } = fakeProject(rows(1), { deleteStatus: 500 });
    await handlePurge(post(), deps);
    assert.ok(logs.some((l) => l.includes("stopped: removed 0")));
  });
});
