/**
 * delete-account (F1.15): a signed-in customer or rider deletes their own account.
 *
 *   POST {confirm: true} with the user's JWT → 200 {result: "deleted"}
 *                                            | 409 {result: <block code>} (nothing changed)
 *                                            | 4xx/5xx {error}.
 *
 * 1. The caller is read from Auth (`GET /auth/v1/user` with their own token), never from the body.
 * 2. `account_delete(p_user_id)` (service key) checks the blocks and anonymises the account in one transaction
 *    (20260106090000). It returns 'already_deleted' on a retry.
 * 3. The auth user is soft-deleted (`should_soft_delete`): the row stays for the history that points at it, the
 *    phone is obfuscated so the number can sign up again, and every session ends.
 *
 * Step 3 is tried twice. A failure after that returns 502; the app's retry runs step 2 again ('already_deleted') and then step 3, so
 * a retry never deletes twice or leaves a working login. Logs the user id and codes only.
 * No dependencies, like send-push: tested with `pnpm test:functions`.
 */

export const FETCH_TIMEOUT_MS = 10_000;

/** Codes `account_delete` returns for a refused deletion; mirrors @norte/shared ACCOUNT_DELETION_BLOCKS. */
export const BLOCK_CODES = [
  "open_order",
  "open_job",
  "open_case",
  "credit_left",
  "credit_owed",
  "topup_pending",
  "customer_on_hold",
] as const;

export const ERRORS = {
  unauthorized: "Unauthorized.",
  confirm: "Confirm that you want to delete your account.",
  admin: "Admin accounts are deleted by Norte, not from the app.",
  notFound: "We couldn't find your account. Contact Norte to delete it.",
  // Sent with the customer_on_hold block too: app builds from before 20260119090000 don't know the code and show
  // this instead. Same words as @norte/shared accountDeletionBlockMessage.customer_on_hold.
  onHold: "Your account is on hold, so it can't be deleted yet. Contact Norte support to sort it out, then try again.",
  generic: "We couldn't delete your account. Check your connection and try again.",
} as const;

export type DeleteEnv = {
  supabaseUrl?: string;
  anonKey?: string;
  serviceRoleKey?: string;
};

export type DeleteDeps = {
  env: DeleteEnv;
  fetch: typeof fetch;
  log: (message: string) => void;
};

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const TAG = "[delete-account]";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "content-type": "application/json" },
  });
}

type Answer = { ok: boolean; status: number; body: unknown };

/** One call to Supabase; never throws. `status` 0 means no answer. */
async function call(
  deps: DeleteDeps,
  path: string,
  auth: { apikey: string; authorization: string },
  init: { method?: string; body?: unknown } = {},
): Promise<Answer> {
  try {
    const res = await deps.fetch(`${deps.env.supabaseUrl}${path}`, {
      method: init.method ?? "GET",
      headers: {
        apikey: auth.apikey,
        authorization: auth.authorization,
        accept: "application/json",
        ...(init.body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const text = await res.text();
    let body: unknown = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = null;
      }
    }
    return { ok: res.ok, status: res.status, body };
  } catch {
    return { ok: false, status: 0, body: null };
  }
}

export async function handleDelete(request: Request, deps: DeleteDeps): Promise<Response> {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const { env } = deps;
  if (!env.supabaseUrl || !env.anonKey || !env.serviceRoleKey) {
    deps.log(`${TAG} missing env`);
    return json({ error: ERRORS.generic }, 500);
  }

  const authorization = request.headers.get("authorization") ?? "";
  if (!/^Bearer \S+/.test(authorization)) return json({ error: ERRORS.unauthorized }, 401);

  let confirmed = false;
  try {
    const body = (await request.json()) as { confirm?: unknown } | null;
    confirmed = body?.confirm === true;
  } catch {
    confirmed = false;
  }
  if (!confirmed) return json({ error: ERRORS.confirm }, 400);

  // 1. Who is asking: Auth checks the token; the id never comes from the body.
  const me = await call(deps, "/auth/v1/user", { apikey: env.anonKey, authorization });
  const userId = me.ok && me.body && typeof me.body === "object" ? (me.body as { id?: unknown }).id : null;
  if (typeof userId !== "string" || !UUID.test(userId)) {
    deps.log(`${TAG} caller not verified: ${me.status}`);
    return json({ error: ERRORS.unauthorized }, 401);
  }

  const service = { apikey: env.serviceRoleKey, authorization: `Bearer ${env.serviceRoleKey}` };

  // 2. Blocks and anonymising, in one transaction.
  const rpc = await call(deps, "/rest/v1/rpc/account_delete", service, {
    method: "POST",
    body: { p_user_id: userId },
  });
  const code = rpc.ok && typeof rpc.body === "string" ? rpc.body : null;
  deps.log(`${TAG} ${userId} account_delete: ${rpc.status} ${code ?? "no code"}`);

  if (code === "customer_on_hold") return json({ result: code, error: ERRORS.onHold }, 409);
  if (code && (BLOCK_CODES as readonly string[]).includes(code)) return json({ result: code }, 409);
  if (code === "admin_account") return json({ error: ERRORS.admin }, 403);
  if (code === "not_found") return json({ error: ERRORS.notFound }, 404);
  if (code !== "deleted" && code !== "already_deleted") return json({ error: ERRORS.generic }, 502);

  // 3. End the login. Soft delete keeps the row the profile points at and frees the phone number.
  // Tried twice: the account is already anonymised, so a working login left behind is worth one more request.
  let auth: Answer = { ok: false, status: 0, body: null };
  for (let attempt = 1; attempt <= 2 && !auth.ok && auth.status !== 404; attempt++) {
    auth = await call(deps, `/auth/v1/admin/users/${userId}`, service, {
      method: "DELETE",
      body: { should_soft_delete: true },
    });
    deps.log(`${TAG} ${userId} auth soft delete (try ${attempt}): ${auth.status}`);
  }
  if (!auth.ok && auth.status !== 404) return json({ error: ERRORS.generic }, 502);

  return json({ result: "deleted" });
}
