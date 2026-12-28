import {
  isCreditEntry,
  isTopupMethod,
  isTopupStatus,
  normalizeGcashReference,
  topupRequestProblem,
  type CreditEntry,
  type TopupMethod,
  type TopupStatus,
} from "@norte/shared";
import * as Linking from "expo-linking";

import { friendlyError } from "./friendly-errors";
import { supabase } from "./supabase";
import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

/*
 * Rider commission credit (ADR-028, F6.3 / F6.4). The server owns every
 * number: balance = sum of the rider's ledger rows, top-ups are requests
 * Norte approves (manual GCash reference) or confirms with PayMongo (Pay
 * GCash). The app only reads and sends requests.
 */

/** After opening an online checkout, how often the credit screen checks the top-up (F6.3). */
export const ONLINE_TOPUP_POLL_MS = 3_000;
/** …and for how long at most, from when the checkout opened or the rider last came back to the app. */
export const ONLINE_TOPUP_POLL_MAX_MS = 2 * 60_000;

export type TopupPollStep = "keep_polling" | "done" | "give_up";

/**
 * After one check of a watched online top-up: `done` once it has left `pending`; `give_up` when it is still
 * pending (or couldn't be read) and the window has run out; otherwise `keep_polling`. The screen calls this only
 * after a fetch, so it always looks once before giving up, and restarts the window when the app comes back.
 */
export function topupPollStep(status: TopupStatus | null, elapsedMs: number): TopupPollStep {
  if (status != null && status !== "pending") return "done";
  return elapsedMs > ONLINE_TOPUP_POLL_MAX_MS ? "give_up" : "keep_polling";
}

export type CreditSummary = {
  availableCentavos: number;
  heldCentavos: number;
  minOnlineCentavos: number;
  /** Manual GCash reference top-ups waiting for ops (online payments aren't counted). */
  pendingTopupCentavos: number;
};

/** The summary plus the ops switches (payment_settings): Pay online, and the GCash reference form (F6.3). */
export type CreditSummaryWithMethods = CreditSummary & {
  onlineEnabled: boolean;
  manualEnabled: boolean;
};

export type TopupSettings = {
  /** Norte's GCash account; null while top-ups are closed. */
  gcashAccountName: string | null;
  gcashNumber: string | null;
  topupMinCentavos: number;
  topupMaxCentavos: number;
};

export type TopupRequestRow = {
  id: string;
  amountCentavos: number;
  method: TopupMethod;
  /** Only manual top-ups have one. */
  gcashReference: string | null;
  status: TopupStatus;
  reviewNote: string | null;
  /** Online only: the checkout page and when Norte stops offering it. */
  checkoutUrl: string | null;
  expiresAt: string | null;
  createdAt: string;
};

export type CreditLedgerRow = {
  id: string;
  entry: CreditEntry;
  amountCentavos: number;
  jobId: string | null;
  reason: string | null;
  createdAt: string;
};

const TOPUP_SELECT =
  "id, amount_centavos, method, gcash_reference, status, review_note, checkout_url, expires_at, created_at";
/**
 * The columns before F6.3. An app build that reaches a database without the F6.3 migrations (deploy order:
 * `db push` first) retries with these, and every row reads as a manual GCash reference top-up.
 */
const LEGACY_TOPUP_SELECT = "id, amount_centavos, gcash_reference, status, review_note, created_at";

/** PostgREST's answer when a selected column doesn't exist (Postgres 42703). */
function isMissingColumn(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "42703" || /column .* does not exist/i.test(error.message ?? "");
}

/** `method`, `checkout_url` and `expires_at` are missing when read with LEGACY_TOPUP_SELECT. */
type TopupDbRow = {
  id: string;
  amount_centavos: number | string;
  method?: string | null;
  gcash_reference: string | null;
  status: string;
  review_note: string | null;
  checkout_url?: string | null;
  expires_at?: string | null;
  created_at: string;
};

function toTopupRow(row: TopupDbRow): TopupRequestRow {
  return {
    id: row.id,
    amountCentavos: Number(row.amount_centavos),
    method: row.method != null && isTopupMethod(row.method) ? row.method : "gcash_manual",
    gcashReference: row.gcash_reference ?? null,
    status: isTopupStatus(row.status) ? row.status : "pending",
    reviewNote: row.review_note ?? null,
    checkoutUrl: row.checkout_url ?? null,
    expiresAt: row.expires_at ?? null,
    createdAt: row.created_at,
  };
}

export async function fetchCreditSummary(): Promise<CreditSummaryWithMethods> {
  if (PROTOTYPE_MODE) return proto.fetchCreditSummary();
  const { data, error } = await supabase.rpc("rider_credit_summary");
  if (error) throw new Error(friendlyError(error.message, "We couldn't load your credit."));
  const row = (Array.isArray(data) ? data[0] : data) as
    | {
        available_centavos: number;
        held_centavos: number;
        min_online_centavos: number;
        pending_topup_centavos: number;
        online_enabled?: boolean | null;
        manual_enabled?: boolean | null;
      }
    | undefined;
  // Before the F6.3 migrations the summary has neither switch: keep the manual form open, Pay online shut.
  return {
    availableCentavos: Number(row?.available_centavos ?? 0),
    heldCentavos: Number(row?.held_centavos ?? 0),
    minOnlineCentavos: Number(row?.min_online_centavos ?? 0),
    pendingTopupCentavos: Number(row?.pending_topup_centavos ?? 0),
    onlineEnabled: row?.online_enabled === true,
    manualEnabled: row?.manual_enabled !== false,
  };
}

export async function fetchTopupSettings(): Promise<TopupSettings> {
  if (PROTOTYPE_MODE) return proto.fetchTopupSettings();
  const { data, error } = await supabase
    .from("payment_settings")
    .select("gcash_account_name, gcash_number, topup_min_centavos, topup_max_centavos")
    .eq("id", true)
    .single();
  if (error || !data) throw new Error(friendlyError(error?.message, "We couldn't load the top-up details."));
  return {
    gcashAccountName: data.gcash_account_name,
    gcashNumber: data.gcash_number,
    topupMinCentavos: Number(data.topup_min_centavos),
    topupMaxCentavos: Number(data.topup_max_centavos),
  };
}

export async function fetchOwnTopups(limit = 20): Promise<TopupRequestRow[]> {
  if (PROTOTYPE_MODE) return proto.fetchOwnTopups();
  const query = (columns: string) =>
    supabase.from("rider_credit_topups").select(columns).order("created_at", { ascending: false }).limit(limit);
  let { data, error } = await query(TOPUP_SELECT);
  if (isMissingColumn(error)) ({ data, error } = await query(LEGACY_TOPUP_SELECT));
  if (error) throw new Error(friendlyError(error.message, "We couldn't load your top-ups."));
  return ((data ?? []) as unknown as TopupDbRow[]).map(toTopupRow);
}

/** One of the rider's top-ups, for watching an online payment settle (F6.3). */
export async function fetchTopup(topupId: string): Promise<{ row?: TopupRequestRow; error?: string }> {
  if (PROTOTYPE_MODE) return proto.fetchTopup(topupId);
  const query = (columns: string) =>
    supabase.from("rider_credit_topups").select(columns).eq("id", topupId).maybeSingle();
  let { data, error } = await query(TOPUP_SELECT);
  if (isMissingColumn(error)) ({ data, error } = await query(LEGACY_TOPUP_SELECT));
  if (error) return { error: friendlyError(error.message, "We couldn't check your top-up.") };
  if (!data) return { error: friendlyError("top-up not found") };
  return { row: toTopupRow(data as unknown as TopupDbRow) };
}

export async function fetchCreditHistory(limit = 50): Promise<CreditLedgerRow[]> {
  if (PROTOTYPE_MODE) return proto.fetchCreditHistory();
  const { data, error } = await supabase
    .from("rider_credit_ledger")
    .select("id, entry, amount_centavos, job_id, reason, created_at")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(friendlyError(error.message, "We couldn't load your credit history."));
  return (data ?? [])
    .filter((row) => isCreditEntry(row.entry as string))
    .map((row) => ({
      id: row.id as string,
      entry: row.entry as CreditEntry,
      amountCentavos: Number(row.amount_centavos),
      jobId: (row.job_id as string | null) ?? null,
      reason: (row.reason as string | null) ?? null,
      createdAt: row.created_at as string,
    }));
}

/** Send a top-up for Norte to check. Validates first with the same rules as the server. */
export async function requestTopup(
  amountCentavos: number,
  reference: string,
  settings: Pick<TopupSettings, "topupMinCentavos" | "topupMaxCentavos">,
): Promise<{ error?: string }> {
  const problem = topupRequestProblem(amountCentavos, reference, {
    minCentavos: settings.topupMinCentavos,
    maxCentavos: settings.topupMaxCentavos,
  });
  if (problem) return { error: problem };
  if (PROTOTYPE_MODE) return proto.requestTopup(amountCentavos, normalizeGcashReference(reference));
  const { error } = await supabase.rpc("rider_request_topup", {
    p_amount_centavos: amountCentavos,
    p_gcash_reference: normalizeGcashReference(reference),
  });
  if (error) return { error: friendlyError(error.message, "We couldn't send your top-up. Please try again.") };
  return {};
}

const START_FALLBACK = "We couldn't start your GCash payment. Check your connection and try again.";

/**
 * A failed `functions.invoke`: supabase-js puts the Response on `error.context` for a non-2xx answer. The
 * paymongo-topup function answers `{error}` with rider copy; read it, else use the library's message.
 */
async function functionErrorMessage(error: { message?: string; context?: unknown }): Promise<string | undefined> {
  const context = error.context as { json?: () => Promise<unknown> } | null | undefined;
  if (context && typeof context.json === "function") {
    try {
      const body = (await context.json()) as { error?: unknown } | null;
      if (body && typeof body.error === "string" && body.error.trim() !== "") return body.error;
    } catch {
      // Not JSON: fall through.
    }
  }
  return undefined;
}

/**
 * Pay online (F6.3, ADR-066): asks the paymongo-topup Edge Function for a PayMongo checkout (GCash, Maya or QR Ph).
 * Credit is added only after Norte confirms the payment with PayMongo; watch it with `fetchTopup`.
 */
export async function startOnlineTopup(
  amountCentavos: number,
): Promise<{ topupId?: string; checkoutUrl?: string; error?: string }> {
  if (PROTOTYPE_MODE) return proto.startOnlineTopup(amountCentavos);
  const { data, error } = await supabase.functions.invoke("paymongo-topup", { body: { amountCentavos } });
  if (error) {
    const message = await functionErrorMessage(error as { message?: string; context?: unknown });
    return { error: friendlyError(message, START_FALLBACK) };
  }
  const body = data as { topupId?: unknown; checkoutUrl?: unknown } | null;
  if (typeof body?.topupId !== "string" || typeof body.checkoutUrl !== "string") return { error: START_FALLBACK };
  return { topupId: body.topupId, checkoutUrl: body.checkoutUrl };
}

/** Closes an unpaid online payment. A paid or ended one is left as it is. */
export async function cancelOnlineTopup(topupId: string): Promise<{ error?: string }> {
  if (PROTOTYPE_MODE) return proto.cancelOnlineTopup(topupId);
  const { error } = await supabase.rpc("rider_cancel_online_topup", { p_topup_id: topupId });
  if (error) return { error: friendlyError(error.message, "We couldn't cancel that payment. Please try again.") };
  return {};
}

/**
 * Opens the PayMongo checkout in the phone's browser. The rider comes back by switching apps or through
 * `norte://credit?topup=<id>` (the /pay/return bounce). In PROTOTYPE_MODE the checkout is fake: nothing opens.
 */
export async function openOnlineCheckout(checkoutUrl: string): Promise<{ error?: string }> {
  if (!/^https:\/\//.test(checkoutUrl)) return { error: "That payment link doesn't look right. Pull down to refresh." };
  if (PROTOTYPE_MODE) return {};
  try {
    await Linking.openURL(checkoutUrl);
    return {};
  } catch {
    return { error: "We couldn't open GCash. Please try again." };
  }
}
