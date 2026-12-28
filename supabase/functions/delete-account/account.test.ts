// Run: pnpm test:functions (node --test; Node 22.18+ strips the TypeScript).
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ERRORS, handleDelete, type DeleteDeps } from "./account.ts";

const SUPABASE_URL = "https://abcd.supabase.co";
const ENV = { supabaseUrl: SUPABASE_URL, anonKey: "anon-key", serviceRoleKey: "service-role-key" };
const USER_ID = "11111111-2222-4333-8444-555555555555";
const USER_JWT = "Bearer user-jwt";

type Seen = { url: string; method: string; headers: Record<string, string>; body: unknown };

/** A fake Supabase: answers by path; records every call. */
function fakeSupabase(answers: {
  user?: [number, unknown];
  rpc?: [number, unknown];
  admin?: [number, unknown];
} = {}) {
  const seen: Seen[] = [];
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>));
    seen.push({ url, method: init?.method ?? "GET", headers, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const [status, body] = url.endsWith("/auth/v1/user")
      ? (answers.user ?? [200, { id: USER_ID }])
      : url.includes("/rest/v1/rpc/account_delete")
        ? (answers.rpc ?? [200, "deleted"])
        : (answers.admin ?? [200, {}]);
    return new Response(body === undefined ? "" : JSON.stringify(body), { status });
  }) as typeof fetch;
  const logs: string[] = [];
  const deps: DeleteDeps = { env: ENV, fetch: fetchFn, log: (m) => logs.push(m) };
  return { deps, seen, logs };
}

function post(body: unknown = { confirm: true }, authorization: string | null = USER_JWT) {
  return new Request("https://fn.example/delete-account", {
    method: "POST",
    headers: authorization ? { authorization, "content-type": "application/json" } : { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("delete-account", () => {
  it("deletes: reads the caller from Auth, anonymises as service, then soft-deletes the login", async () => {
    const { deps, seen } = fakeSupabase();
    const res = await handleDelete(post(), deps);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { result: "deleted" });

    assert.equal(seen[0]?.url, `${SUPABASE_URL}/auth/v1/user`);
    assert.equal(seen[0]?.headers.authorization, USER_JWT, "the caller is checked with their own token");
    assert.equal(seen[1]?.url, `${SUPABASE_URL}/rest/v1/rpc/account_delete`);
    assert.deepEqual(seen[1]?.body, { p_user_id: USER_ID });
    assert.equal(seen[1]?.headers.authorization, "Bearer service-role-key");
    assert.equal(seen[2]?.url, `${SUPABASE_URL}/auth/v1/admin/users/${USER_ID}`);
    assert.equal(seen[2]?.method, "DELETE");
    assert.deepEqual(seen[2]?.body, { should_soft_delete: true }, "soft delete keeps the row the history points at");
  });

  it("never takes the user id from the body", async () => {
    const { deps, seen } = fakeSupabase();
    await handleDelete(post({ confirm: true, p_user_id: "99999999-9999-4999-8999-999999999999" }), deps);
    assert.deepEqual(seen[1]?.body, { p_user_id: USER_ID });
  });

  it("refuses without a token or without the confirmation, before calling anything", async () => {
    for (const req of [post({ confirm: true }, null), post({}), post({ confirm: "yes" })]) {
      const { deps, seen } = fakeSupabase();
      const res = await handleDelete(req, deps);
      assert.ok(res.status === 401 || res.status === 400);
      assert.equal(seen.length, 0);
    }
  });

  it("refuses a token Auth does not accept", async () => {
    const { deps, seen } = fakeSupabase({ user: [401, { message: "invalid JWT" }] });
    const res = await handleDelete(post(), deps);
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), { error: ERRORS.unauthorized });
    assert.equal(seen.length, 1, "no RPC, no auth delete");
  });

  it("returns a block as 409 with its code and leaves the login alone", async () => {
    const { deps, seen } = fakeSupabase({ rpc: [200, "credit_left"] });
    const res = await handleDelete(post(), deps);
    assert.equal(res.status, 409);
    assert.deepEqual(await res.json(), { result: "credit_left" });
    assert.equal(seen.length, 2, "no auth delete");
  });

  it("returns a customer on hold as a 409 block, so they are sent to support (20260119090000)", async () => {
    const { deps, seen } = fakeSupabase({ rpc: [200, "customer_on_hold"] });
    const res = await handleDelete(post(), deps);
    assert.equal(res.status, 409);
    assert.deepEqual(await res.json(), { result: "customer_on_hold", error: ERRORS.onHold });
    assert.equal(seen.length, 2, "no auth delete");
  });

  it("tries the login step a second time before giving up", async () => {
    let calls = 0;
    const { deps, seen } = fakeSupabase();
    const inner = deps.fetch;
    deps.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).includes("/auth/v1/admin/users/") && ++calls === 1) return new Response("{}", { status: 503 });
      return inner(input, init);
    }) as typeof fetch;
    const res = await handleDelete(post(), deps);
    assert.equal(res.status, 200);
    assert.equal(calls, 2);
    assert.equal(seen.filter((s) => s.method === "DELETE").length, 1, "the second try reached the fake");
  });

  it("an account with no profile gets a 404 with copy, not an endless 502", async () => {
    const { deps, seen } = fakeSupabase({ rpc: [200, "not_found"] });
    const res = await handleDelete(post(), deps);
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: ERRORS.notFound });
    assert.equal(seen.length, 2);
  });

  it("refuses an admin account", async () => {
    const { deps, seen } = fakeSupabase({ rpc: [200, "admin_account"] });
    const res = await handleDelete(post(), deps);
    assert.equal(res.status, 403);
    assert.equal(seen.length, 2);
  });

  it("a retry after the login step failed finishes the job", async () => {
    // First try: anonymised, then Auth is down.
    const first = fakeSupabase({ admin: [503, {}] });
    assert.equal((await handleDelete(post(), first.deps)).status, 502);
    assert.equal(first.seen.filter((s) => s.method === "DELETE").length, 2, "both tries failed");
    // Retry: the RPC says already_deleted, and the login is soft-deleted this time.
    const retry = fakeSupabase({ rpc: [200, "already_deleted"] });
    const res = await handleDelete(post(), retry.deps);
    assert.equal(res.status, 200);
    assert.equal(retry.seen[2]?.method, "DELETE");
  });

  it("treats a login that is already gone as done", async () => {
    const { deps } = fakeSupabase({ rpc: [200, "already_deleted"], admin: [404, { msg: "User not found" }] });
    assert.equal((await handleDelete(post(), deps)).status, 200);
  });

  it("an RPC error or no answer is a 502, never a deletion", async () => {
    for (const rpc of [[500, { message: "boom" }], [0, null], [200, "something_else"]] as [number, unknown][]) {
      const { deps, seen } = fakeSupabase({ rpc });
      const res = await handleDelete(post(), deps);
      assert.equal(res.status, 502);
      assert.equal(seen.length, 2);
    }
  });

  it("logs ids and codes, never the token", async () => {
    const { deps, logs } = fakeSupabase();
    await handleDelete(post(), deps);
    assert.ok(logs.every((line) => !line.includes("user-jwt") && !line.includes("service-role-key")));
  });
});
