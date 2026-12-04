import {
  isCreditEntry,
  isTopupStatus,
  normalizeGcashReference,
  topupRequestProblem,
  type CreditEntry,
  type TopupStatus,
} from "@norte/shared";

import { friendlyError } from "./friendly-errors";
import { supabase } from "./supabase";
import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

/*
 * Rider commission credit (ADR-028, F6.3 / F6.4). The server owns every
 * number: balance = sum of the rider's ledger rows, top-ups are requests
 * Norte approves. The app only reads and sends requests.
 */

export type CreditSummary = {
  availableCentavos: number;
  heldCentavos: number;
  minOnlineCentavos: number;
  pendingTopupCentavos: number;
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
  gcashReference: string;
  status: TopupStatus;
  reviewNote: string | null;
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

export async function fetchCreditSummary(): Promise<CreditSummary> {
  if (PROTOTYPE_MODE) return proto.fetchCreditSummary();
  const { data, error } = await supabase.rpc("rider_credit_summary");
  if (error) throw new Error(friendlyError(error.message, "We couldn't load your credit."));
  const row = (Array.isArray(data) ? data[0] : data) as
    | { available_centavos: number; held_centavos: number; min_online_centavos: number; pending_topup_centavos: number }
    | undefined;
  return {
    availableCentavos: Number(row?.available_centavos ?? 0),
    heldCentavos: Number(row?.held_centavos ?? 0),
    minOnlineCentavos: Number(row?.min_online_centavos ?? 0),
    pendingTopupCentavos: Number(row?.pending_topup_centavos ?? 0),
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
  const { data, error } = await supabase
    .from("rider_credit_topups")
    .select("id, amount_centavos, gcash_reference, status, review_note, created_at")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(friendlyError(error.message, "We couldn't load your top-ups."));
  return (data ?? []).map((row) => ({
    id: row.id as string,
    amountCentavos: Number(row.amount_centavos),
    gcashReference: row.gcash_reference as string,
    status: isTopupStatus(row.status as string) ? (row.status as TopupStatus) : "pending",
    reviewNote: (row.review_note as string | null) ?? null,
    createdAt: row.created_at as string,
  }));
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
