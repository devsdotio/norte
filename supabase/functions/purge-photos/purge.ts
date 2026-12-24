/**
 * purge-photos (F7.7): removes order photos 90 days after the errand ends. Called once a day by pg_cron through
 * `photo_purge_dispatch()` (20260107090000), never by an app.
 *
 *   POST {}   Authorization: Bearer <PURGE_SECRET>  → 202 {started: true}, the purge then runs in the background
 *   (EdgeRuntime.waitUntil; pg_net hangs up after 10 s). Without a background runner (tests) → 200 {removed, rounds,
 *   done}, or 502 when listing or removing fails.
 *
 * Each round asks `photo_purge_candidates(500)` (service role) which files to remove, then removes them through the
 * Storage API, one DELETE /storage/v1/object/{bucket} per bucket. Storage refuses deletes from SQL, which is why this
 * runs here. A path that is already gone is not an error, and the next round no longer lists what was removed, so a
 * retried or overlapping run is harmless. Stops after MAX_ROUNDS (the next night carries on), when nothing is left,
 * or when a round removes nothing (so a Storage problem can't loop).
 *
 * Logs counts only: never paths, tokens or keys. No dependencies, like send-push: tested with `pnpm test:functions`.
 */

import { tokensMatch } from "../_shared/token.ts";

export const BATCH = 500;
export const MAX_ROUNDS = 20;
export const FETCH_TIMEOUT_MS = 15_000;
const TAG = "[purge-photos]";

export const BUCKETS = ["errand-receipts", "job-proofs", "errand-item-photos", "errand-chat"] as const;

export type PurgeEnv = {
  purgeSecret?: string;
  supabaseUrl?: string;
  serviceRoleKey?: string;
};

export type PurgeDeps = {
  env: PurgeEnv;
  fetch: typeof fetch;
  log: (message: string) => void;
  /** Keeps the worker alive until the purge finishes (EdgeRuntime.waitUntil). */
  background?: (work: Promise<unknown>) => void;
};

export type PurgeResult = { ok: boolean; removed: number; rounds: number; done: boolean };

type Candidate = { bucket: string; path: string };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

async function call(
  deps: PurgeDeps,
  url: string,
  init: { method: string; body: unknown },
): Promise<{ ok: boolean; status: number; body: unknown }> {
  const key = deps.env.serviceRoleKey!;
  try {
    const res = await deps.fetch(url, {
      method: init.method,
      headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}` },
      body: JSON.stringify(init.body),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    return { ok: res.ok, status: res.status, body };
  } catch {
    return { ok: false, status: 0, body: null };
  }
}

function readCandidates(body: unknown): Candidate[] | null {
  if (!Array.isArray(body)) return null;
  const out: Candidate[] = [];
  for (const row of body) {
    if (!row || typeof row !== "object") return null;
    const { bucket, path } = row as Record<string, unknown>;
    if (typeof bucket !== "string" || typeof path !== "string" || path.length === 0) return null;
    // Only the four order-photo buckets: never KYC, whatever the database answers.
    if (!(BUCKETS as readonly string[]).includes(bucket)) return null;
    out.push({ bucket, path });
  }
  return out;
}

export async function handlePurge(request: Request, deps: PurgeDeps): Promise<Response> {
  const { env } = deps;
  if (!env.purgeSecret || env.purgeSecret.length < 16 || !env.supabaseUrl || !env.serviceRoleKey) {
    deps.log(`${TAG} not configured: PURGE_SECRET, SUPABASE_URL or the service key missing`);
    return json({ error: "not configured" }, 500);
  }
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const header = request.headers.get("authorization") ?? "";
  const offered = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : null;
  if (offered === null || !(await tokensMatch(offered, env.purgeSecret))) {
    deps.log(`${TAG} wrong or missing bearer`);
    return json({ error: "Unauthorized." }, 401);
  }

  if (deps.background) {
    deps.background(runPurge(deps));
    return json({ started: true }, 202);
  }
  const result = await runPurge(deps);
  if (!result.ok) return json({ error: "Could not remove photos.", removed: result.removed, rounds: result.rounds }, 502);
  return json({ removed: result.removed, rounds: result.rounds, done: result.done });
}

/** The purge itself. Never throws; logs one summary line however it ends. */
export async function runPurge(deps: PurgeDeps): Promise<PurgeResult> {
  const base = deps.env.supabaseUrl!.replace(/\/+$/, "");
  let removed = 0;
  let rounds = 0;
  let done = false;

  while (rounds < MAX_ROUNDS) {
    rounds++;
    const listed = await call(deps, `${base}/rest/v1/rpc/photo_purge_candidates`, {
      method: "POST",
      body: { p_limit: BATCH },
    });
    const candidates = listed.ok ? readCandidates(listed.body) : null;
    if (!candidates) {
      deps.log(`${TAG} listing failed: ${listed.status}`);
      deps.log(`${TAG} stopped: removed ${removed} in ${rounds} round(s)`);
      return { ok: false, removed, rounds, done: false };
    }
    if (candidates.length === 0) {
      done = true;
      break;
    }

    const byBucket = new Map<string, string[]>();
    for (const c of candidates) byBucket.set(c.bucket, [...(byBucket.get(c.bucket) ?? []), c.path]);

    let roundRemoved = 0;
    for (const [bucket, prefixes] of byBucket) {
      const res = await call(deps, `${base}/storage/v1/object/${encodeURIComponent(bucket)}`, {
        method: "DELETE",
        body: { prefixes },
      });
      if (!res.ok) {
        deps.log(`${TAG} delete in ${bucket} failed: ${res.status}`);
        deps.log(`${TAG} stopped: removed ${removed + roundRemoved} in ${rounds} round(s)`);
        return { ok: false, removed: removed + roundRemoved, rounds, done: false };
      }
      roundRemoved += Array.isArray(res.body) ? res.body.length : 0;
    }
    removed += roundRemoved;
    deps.log(`${TAG} round ${rounds}: listed ${candidates.length}, removed ${roundRemoved}`);

    // Listed but nothing removed: the same files would be listed again. Stop instead of looping.
    if (roundRemoved === 0) {
      deps.log(`${TAG} nothing removed in a round; stopping`);
      break;
    }
    if (candidates.length < BATCH) {
      done = true;
      break;
    }
  }

  deps.log(`${TAG} finished: removed ${removed} in ${rounds} round(s)${done ? "" : ", more left for tomorrow"}`);
  return { ok: true, removed, rounds, done };
}
