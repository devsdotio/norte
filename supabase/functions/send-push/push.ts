/**
 * send-push (F5.6 part 2, ADR-032): sends waiting pushes from `push_outbox` through the Expo push API.
 *
 * Postgres calls this (pg_net, migration 20251211090000) after a push is queued and once a minute while
 * any wait. Each run claims waiting pushes with the service key (`push_claim`: each push once, with the
 * recipient's device tokens), sends them to Expo in requests of at most 100 messages, and reports back
 * (`push_finish`): sent pushes are closed, failed ones are retried by the next run, and tokens Expo says
 * are no longer registered (app uninstalled) are deleted.
 *
 * No dependencies, like send-sms: tested with `pnpm test:functions`.
 */

export const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
/** Expo accepts at most 100 messages per request. */
export const EXPO_BATCH = 100;
/** Pushes claimed per round, and rounds per run (a run then ends; the next call or cron goes on). */
export const CLAIM_LIMIT = 100;
export const MAX_ROUNDS = 5;
/** Every outside call gives up after this long, so one slow answer can't hold the run (audit 2026-12-21). */
export const FETCH_TIMEOUT_MS = 10_000;
/** push_finish is tried this many times: a push whose finish is lost is claimed and sent again later. */
export const FINISH_TRIES = 3;

export type PushEnv = {
  /** Shared with push_settings.auth_secret; pg_net sends it as a Bearer token. */
  secret?: string;
  supabaseUrl?: string;
  serviceRoleKey?: string;
  /** Optional: only needed if "Enhanced push security" is turned on for the Expo account. */
  expoAccessToken?: string;
  /** "send" (default) or "log" (local stack only: prints instead of sending). */
  mode?: string;
};

export type PushDeps = {
  env: PushEnv;
  fetch: typeof fetch;
  log: (message: string) => void;
};

type Claimed = { id: number; kind: string; data: Record<string, unknown> | null; tokens: string[] | null };

type Message = { title: string; body: string; channelId: "jobs" | "updates" };

type MessageText = { title: string; body: string | ((data: Record<string, unknown>) => string) };

/** Text per kind. Keys must equal PUSH_KINDS in @norte/shared (checked by push.test.ts). */
export const MESSAGES: Record<string, MessageText> = {
  // Rider
  job_picked: { title: "New job for you", body: "A customer picked you. Open Norte to accept before it times out." },
  // F2.8 Fastest rider: first to accept wins.
  job_offer: { title: "New job nearby", body: "A customer needs an errand. Open Norte to accept before it goes to another rider." },
  job_cancelled: { title: "Job cancelled", body: "Your job was cancelled. No need to go." },
  topup_approved: {
    title: "Top-up approved",
    body: (d) => {
      const amount = typeof d.amountCentavos === "number" ? `${formatPeso(d.amountCentavos)} ` : "Your top-up was ";
      return `${amount}added to your commission credit.`;
    },
  },
  topup_rejected: { title: "Top-up not approved", body: "Open Norte to see why." },
  kyc_approved: { title: "You're approved", body: "You can go online and take jobs." },
  kyc_resubmit: { title: "Your registration needs a fix", body: "Open Norte to see what to change." },
  kyc_rejected: { title: "Registration not approved", body: "Open Norte for details." },
  // F6.5. Never the amounts: they show on a locked screen.
  budget_answer: {
    title: "Budget answered",
    body: (d) => (d.approved === true ? "Your customer approved the new total. Go ahead and buy." : "Your customer kept their budget."),
  },
  // Customer
  rider_accepted: { title: "Your rider accepted", body: "Your rider is on your errand." },
  rider_unavailable: { title: "Pick another rider", body: "Your rider can't take this errand. Choose another one." },
  shopping: { title: "Your rider is shopping", body: "Your rider is buying your items." },
  picking_up: { title: "Your rider is picking up", body: "Your rider is on the way to the pickup." },
  on_the_way: { title: "On the way", body: "Your rider is heading to you." },
  delivered: { title: "Delivered", body: "Your errand is done. Thanks for using Norte." },
  errand_cancelled: { title: "Errand cancelled", body: "Your errand was cancelled. Open Norte for details." },
  budget_request: { title: "Your rider needs a bigger budget", body: "Open Norte to approve it or keep your budget." },
  // ADR-051. Never the handoff code: it shows on a locked screen.
  rider_arrived: { title: "Your rider is here", body: "Your rider is at your drop-off. Open Norte to see what to pay." },
  // F7.4. Never the outcome or an amount: it shows on a locked screen.
  problem_resolved: { title: "We looked into your report", body: "Open Norte to see what we found." },
  // Either side (F5.5). The message itself is never in the push: it shows on a locked screen.
  message: {
    title: "New message",
    body: (d) => (d.side === "rider" ? "Your customer sent you a message." : "Your rider sent you a message."),
  },
};

const JOB_KINDS = new Set(["job_picked", "job_offer", "job_cancelled"]);

export function formatPeso(centavos: number): string {
  const pesos = centavos / 100;
  return `₱${pesos.toLocaleString("en-PH", {
    minimumFractionDigits: Number.isInteger(pesos) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function messageFor(kind: string, data: Record<string, unknown>): Message {
  const text = MESSAGES[kind] ?? { title: "Norte", body: "Open Norte for an update." };
  return {
    title: text.title,
    body: typeof text.body === "function" ? text.body(data) : text.body,
    channelId: JOB_KINDS.has(kind) ? "jobs" : "updates",
  };
}

function isLocalStack(supabaseUrl: string | undefined): boolean {
  if (!supabaseUrl) return false;
  try {
    const host = new URL(supabaseUrl).hostname;
    return host === "kong" || host === "localhost" || host === "127.0.0.1" || host === "host.docker.internal";
  } catch {
    return false;
  }
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

async function rpc(deps: PushDeps, name: string, body: unknown): Promise<Response> {
  const key = deps.env.serviceRoleKey ?? "";
  try {
    return await deps.fetch(`${deps.env.supabaseUrl}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch (e) {
    deps.log(`[send-push] ${name} unreachable: ${e instanceof Error ? e.name : "error"}`);
    return new Response(null, { status: 599 });
  }
}

type ExpoTicket = { status?: string; details?: { error?: string } };
type Outcome = { sent: number[]; failed: number[]; error: string | null; deadTokens: string[] };

/** Sends one claimed batch; works out which pushes went out to at least one device. */
async function sendBatch(rows: Claimed[], deps: PushDeps, logMode: boolean): Promise<Outcome> {
  const messages: { pushId: number; to: string; payload: Record<string, unknown> }[] = [];
  for (const row of rows) {
    const data = row.data ?? {};
    const text = messageFor(row.kind, data);
    for (const to of row.tokens ?? []) {
      messages.push({
        pushId: row.id,
        to,
        payload: {
          to,
          title: text.title,
          body: text.body,
          data: { kind: row.kind, ...data },
          sound: "default",
          priority: "high",
          channelId: text.channelId,
        },
      });
    }
  }

  const delivered = new Set<number>();
  const deadTokens: string[] = [];
  let error: string | null = null;

  for (let i = 0; i < messages.length; i += EXPO_BATCH) {
    const chunk = messages.slice(i, i + EXPO_BATCH);
    if (logMode) {
      for (const m of chunk) {
        deps.log(`[send-push] log mode: ${String(m.payload.data && (m.payload.data as { kind?: string }).kind)} → ${m.to.slice(0, 22)}…`);
        delivered.add(m.pushId);
      }
      continue;
    }
    const headers: Record<string, string> = {
      accept: "application/json",
      "accept-encoding": "gzip, deflate",
      "content-type": "application/json",
    };
    if (deps.env.expoAccessToken) headers.authorization = `Bearer ${deps.env.expoAccessToken}`;

    let tickets: ExpoTicket[] = [];
    try {
      const res = await deps.fetch(EXPO_PUSH_URL, {
        method: "POST",
        headers,
        body: JSON.stringify(chunk.map((m) => m.payload)),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!res.ok) {
        error = `expo_http_${res.status}`;
        deps.log(`[send-push] Expo answered ${res.status}`);
        continue;
      }
      const body = (await res.json()) as { data?: ExpoTicket[] };
      tickets = Array.isArray(body.data) ? body.data : [];
    } catch (e) {
      error = "expo_unreachable";
      deps.log(`[send-push] Expo unreachable: ${e instanceof Error ? e.message : String(e)}`);
      continue;
    }

    chunk.forEach((m, j) => {
      const ticket = tickets[j];
      if (ticket?.status === "ok") {
        delivered.add(m.pushId);
      } else {
        const code = ticket?.details?.error ?? "expo_error";
        if (code === "DeviceNotRegistered") deadTokens.push(m.to);
        error = code;
      }
    });
  }

  const sent = rows.filter((r) => delivered.has(r.id)).map((r) => r.id);
  const failed = rows.filter((r) => !delivered.has(r.id)).map((r) => r.id);
  return { sent, failed, error: failed.length ? error : null, deadTokens };
}

export async function handleSendPush(request: Request, deps: PushDeps): Promise<Response> {
  const secret = deps.env.secret?.trim() ?? "";
  if (!secret || !deps.env.supabaseUrl || !deps.env.serviceRoleKey) {
    deps.log("[send-push] PUSH_WEBHOOK_SECRET, SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not set");
    return json({ error: "not configured" }, 500);
  }
  const auth = request.headers.get("authorization") ?? "";
  if (request.method !== "POST" || !constantTimeEqual(auth, `Bearer ${secret}`)) {
    return json({ error: "unauthorized" }, 401);
  }

  const mode = (deps.env.mode ?? "send").trim().toLowerCase();
  const logMode = mode === "log";
  if (logMode && !isLocalStack(deps.env.supabaseUrl)) {
    deps.log("[send-push] PUSH_MODE=log is only allowed on a local stack");
    return json({ error: "log mode is local only" }, 500);
  }

  const total = { claimed: 0, sent: 0, failed: 0, deadTokens: 0 };
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const claimRes = await rpc(deps, "push_claim", { p_limit: CLAIM_LIMIT });
    if (!claimRes.ok) {
      deps.log(`[send-push] push_claim failed: ${claimRes.status}`);
      return json({ error: "claim failed", ...total }, 502);
    }
    const rows = (await claimRes.json()) as Claimed[];
    if (!rows.length) break;

    const outcome = await sendBatch(rows, deps, logMode);
    let finished = false;
    for (let attempt = 0; attempt < FINISH_TRIES && !finished; attempt++) {
      const finishRes = await rpc(deps, "push_finish", {
        p_sent: outcome.sent,
        p_failed: outcome.failed,
        p_error: outcome.error,
        p_dead_tokens: outcome.deadTokens,
      });
      finished = finishRes.ok;
      if (!finished) deps.log(`[send-push] push_finish failed: ${finishRes.status}`);
    }

    total.claimed += rows.length;
    total.sent += outcome.sent.length;
    total.failed += outcome.failed.length;
    total.deadTokens += outcome.deadTokens.length;
    // Unrecorded sends would be claimed and sent again: stop claiming more until the database answers.
    if (!finished) return json({ error: "finish failed", ...total }, 502);
    if (rows.length < CLAIM_LIMIT) break;
  }
  return json(total);
}
