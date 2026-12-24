// Run: pnpm test:functions (node --test; Node 22.18+ strips the TypeScript).
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { KYC_BATCH, KYC_MAX_ROUNDS } from "./kyc.ts";
import { handlePurge, type PurgeDeps } from "./purge.ts";

const SUPABASE_URL = "https://abcd.supabase.co";
const SERVICE_KEY = "service-role-key";
const SECRET = "purge-secret-0123456789";
const LIST = `${SUPABASE_URL}/rest/v1/rpc/kyc_purge_candidates`;
const FINISH = `${SUPABASE_URL}/rest/v1/rpc/kyc_purge_finish`;
const BEGIN = `${SUPABASE_URL}/rest/v1/rpc/kyc_purge_begin`;
const KYC_STORAGE = `${SUPABASE_URL}/storage/v1/object/kyc-documents`;

type Call = { url: string; method: string; body: any };

function riderId(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

/** A fake project holding riders due for purge, each with files in their folder. */
function fakeProject(
  riders: { id: string; paths: string[] }[],
  opts: {
    listStatus?: number;
    deleteStatus?: number;
    finish?: (id: string) => string;
    begin?: (id: string, paths: string[]) => unknown;
  } = {},
) {
  const calls: Call[] = [];
  const logs: string[] = [];
  const due = new Map(riders.map((r) => [r.id, [...r.paths]]));
  const deps: PurgeDeps = {
    env: { purgeSecret: SECRET, supabaseUrl: SUPABASE_URL, serviceRoleKey: SERVICE_KEY },
    log: (m) => logs.push(m),
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ url, method: init?.method ?? "GET", body });
      if (url === LIST) {
        if (opts.listStatus) return new Response("{}", { status: opts.listStatus });
        const rows = [...due.keys()].slice(0, body.p_limit).map((rider_id) => ({ rider_id }));
        return new Response(JSON.stringify(rows), { status: 200 });
      }
      if (url === BEGIN) {
        const id = body.p_rider_id as string;
        const answer = opts.begin ? opts.begin(id, due.get(id) ?? []) : (due.get(id) ?? null);
        return new Response(JSON.stringify(answer), { status: 200 });
      }
      if (url === KYC_STORAGE) {
        if (opts.deleteStatus) return new Response("{}", { status: opts.deleteStatus });
        for (const [id, paths] of due) due.set(id, paths.filter((p) => !body.prefixes.includes(p)));
        return new Response(JSON.stringify(body.prefixes.map((name: string) => ({ name }))), { status: 200 });
      }
      if (url === FINISH) {
        const id = body.p_rider_id as string;
        const answer = opts.finish?.(id) ?? ((due.get(id)?.length ?? 1) === 0 ? "purged" : "files_left");
        if (answer === "purged") due.delete(id);
        return new Response(JSON.stringify(answer), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch,
  };
  return { deps, calls, logs, due };
}

function post(body: unknown = { job: "kyc" }): Request {
  return new Request("https://fn/purge-photos", {
    method: "POST",
    headers: { Authorization: `Bearer ${SECRET}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("purge-photos KYC job", () => {
  it("removes each due rider's files, then their rows", async () => {
    const a = riderId(1);
    const b = riderId(2);
    const { deps, calls, due } = fakeProject([
      { id: a, paths: [`${a}/government_id/x.jpg`, `${a}/selfie/y.jpg`] },
      { id: b, paths: [] },
    ]);
    const res = await handlePurge(post(), deps);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true, purged: 2, skipped: 0, rounds: 1, done: true });
    assert.equal(due.size, 0);
    const deletes = calls.filter((c) => c.url === KYC_STORAGE);
    assert.equal(deletes.length, 1, "no Storage call for a rider with no files");
    const order = calls
      .filter((c) => c.url !== LIST)
      .map((c) => (c.url === FINISH ? "finish" : c.url === BEGIN ? "begin" : "delete"));
    assert.deepEqual(order, ["begin", "delete", "finish", "begin", "finish"], "lock, then files, then rows");
  });

  it("never touches the order-photo buckets, and order photos never touch KYC", async () => {
    const a = riderId(1);
    const { deps, calls } = fakeProject([{ id: a, paths: [`${a}/government_id/x.jpg`] }]);
    await handlePurge(post(), deps);
    assert.ok(calls.every((c) => !c.url.includes("/storage/") || c.url === KYC_STORAGE));
    const photos = fakeProject([{ id: a, paths: [`${a}/government_id/x.jpg`] }]);
    await handlePurge(post({}), photos.deps);
    assert.ok(photos.calls.every((c) => c.url !== KYC_STORAGE && c.url !== LIST), "{} runs the photo purge only");
  });

  it("skips a rider whose listed file is outside their folder", async () => {
    const a = riderId(1);
    const { deps, calls, logs } = fakeProject([{ id: a, paths: [] }], {
      begin: () => [`${riderId(9)}/government_id/x.jpg`],
    });
    const body = await (await handlePurge(post(), deps)).json();
    assert.equal(body.skipped, 1);
    assert.equal(calls.filter((c) => c.url === KYC_STORAGE || c.url === FINISH).length, 0);
    assert.ok(logs.some((l) => l.includes("outside")));
  });

  it("leaves the rows when the Storage delete fails, and stops instead of looping", async () => {
    const a = riderId(1);
    const { deps, calls, due } = fakeProject([{ id: a, paths: [`${a}/government_id/x.jpg`] }], { deleteStatus: 500 });
    const body = await (await handlePurge(post(), deps)).json();
    assert.equal(body.purged, 0);
    assert.equal(body.rounds, 1);
    assert.equal(calls.filter((c) => c.url === FINISH).length, 0);
    assert.ok(due.has(a));
  });

  it("deletes only the files begin returns, and nothing when the rider is no longer due", async () => {
    const a = riderId(1);
    const b = riderId(2);
    const { deps, calls } = fakeProject(
      [
        { id: a, paths: [`${a}/government_id/old.jpg`] },
        { id: b, paths: [`${b}/selfie/x.jpg`] },
      ],
      { begin: (id, paths) => (id === b ? null : [...paths, `${a}/selfie/fresh.jpg`]) },
    );
    const body = await (await handlePurge(post(), deps)).json();
    const deletes = calls.filter((c) => c.url === KYC_STORAGE);
    assert.equal(deletes.length, 1);
    assert.deepEqual(deletes[0].body.prefixes, [`${a}/government_id/old.jpg`, `${a}/selfie/fresh.jpg`]);
    assert.equal(calls.filter((c) => c.url === FINISH && c.body.p_rider_id === b).length, 0);
    assert.equal(body.skipped, 1);
  });

  it("counts a 'files_left' or 'not_due' answer as skipped", async () => {
    const a = riderId(1);
    const { deps } = fakeProject([{ id: a, paths: [] }], { finish: () => "not_due" });
    const body = await (await handlePurge(post(), deps)).json();
    assert.deepEqual([body.purged, body.skipped], [0, 1]);
  });

  it("works through several batches and stops at the round limit", async () => {
    const many = Array.from({ length: KYC_BATCH * (KYC_MAX_ROUNDS + 1) }, (_, i) => ({ id: riderId(i + 1), paths: [] }));
    const { deps, due } = fakeProject(many);
    const body = await (await handlePurge(post(), deps)).json();
    assert.equal(body.rounds, KYC_MAX_ROUNDS);
    assert.equal(body.done, false);
    assert.equal(due.size, KYC_BATCH);
  });

  it("answers 502 when listing fails", async () => {
    const { deps } = fakeProject([], { listStatus: 500 });
    assert.equal((await handlePurge(post(), deps)).status, 502);
  });

  it("answers cron at once in the background", async () => {
    const a = riderId(1);
    const { deps } = fakeProject([{ id: a, paths: [] }]);
    let work: Promise<unknown> | undefined;
    const res = await handlePurge(post(), { ...deps, background: (p) => (work = p) });
    assert.equal(res.status, 202);
    assert.deepEqual(await res.json(), { started: true, job: "kyc" });
    assert.equal(((await work) as { purged: number }).purged, 1);
  });

  it("logs counts, never ids or paths", async () => {
    const a = riderId(1);
    const { deps, logs } = fakeProject([{ id: a, paths: [`${a}/government_id/x.jpg`] }]);
    await handlePurge(post(), deps);
    assert.ok(logs.every((l) => !l.includes(a) && !l.includes(".jpg") && !l.includes(SECRET)));
  });
});
