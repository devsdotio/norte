/** Shared by the order-photo purge (purge.ts) and the KYC purge (kyc.ts): types and one service-role HTTP call. */

export const FETCH_TIMEOUT_MS = 15_000;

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

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

/** One PostgREST or Storage call with the service key. Never throws: a network failure is status 0. */
export async function call(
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
