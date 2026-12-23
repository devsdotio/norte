import {
  PHASE1_BOGO,
  isTopupStatus,
  normalizeSupportFacebookUrl,
  normalizeSupportPhone,
  phpToCentavos,
  type SupportContact,
  type TopupStatus,
} from "@norte/shared";

import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";

/*
 * Rider commission credit (ADR-028, F6.3 / F7.6). Reads use the service role
 * after `assertAdmin()`; every change goes through an admin RPC that checks
 * the admin again and writes the ledger (no table writes, ADR-016).
 */

export type PaymentSettings = {
  gcashAccountName: string | null;
  gcashNumber: string | null;
  minOnlineCreditCentavos: number;
  topupMinCentavos: number;
  topupMaxCentavos: number;
  updatedAt: string;
};

export type TopupRow = {
  id: string;
  riderId: string;
  riderName: string;
  riderPhone: string | null;
  amountCentavos: number;
  gcashReference: string;
  status: TopupStatus;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
};

export type CreditBalance = { availableCentavos: number; heldCentavos: number };

type ProfileJoin = { display_name: string | null; phone: string | null };

type TopupDbRow = {
  id: string;
  rider_id: string;
  amount_centavos: number;
  gcash_reference: string;
  status: string;
  review_note: string | null;
  reviewed_at: string | null;
  created_at: string;
  rider: ProfileJoin | ProfileJoin[] | null;
};

const TOPUP_SELECT = `
  id, rider_id, amount_centavos, gcash_reference, status, review_note, reviewed_at, created_at,
  rider:profiles!rider_credit_topups_rider_id_fkey ( display_name, phone )
`;

function one<T>(value: T | T[] | null): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function toTopupRow(row: TopupDbRow): TopupRow {
  const rider = one(row.rider);
  return {
    id: row.id,
    riderId: row.rider_id,
    riderName: rider?.display_name?.trim() || rider?.phone?.trim() || "Rider",
    riderPhone: rider?.phone ?? null,
    amountCentavos: Number(row.amount_centavos),
    gcashReference: row.gcash_reference,
    status: isTopupStatus(row.status) ? row.status : "pending",
    reviewNote: row.review_note,
    reviewedAt: row.reviewed_at,
    createdAt: row.created_at,
  };
}

export async function fetchPaymentSettings(): Promise<PaymentSettings> {
  await assertAdmin();
  const { data, error } = await createServiceClient()
    .from("payment_settings")
    .select("gcash_account_name, gcash_number, min_online_credit_centavos, topup_min_centavos, topup_max_centavos, updated_at")
    .eq("id", true)
    .single();

  if (error) {
    throw new Error(error.message);
  }
  return {
    gcashAccountName: data.gcash_account_name,
    gcashNumber: data.gcash_number,
    minOnlineCreditCentavos: Number(data.min_online_credit_centavos),
    topupMinCentavos: Number(data.topup_min_centavos),
    topupMaxCentavos: Number(data.topup_max_centavos),
    updatedAt: data.updated_at,
  };
}

/** F7.4 — Norte's support phone and Facebook link (`payment_settings`, 20251226090000). */
export async function fetchSupportContact(): Promise<SupportContact> {
  await assertAdmin();
  const { data, error } = await createServiceClient()
    .from("payment_settings")
    .select("support_phone, support_facebook_url")
    .eq("id", true)
    .single();

  if (error) {
    throw new Error(error.message);
  }
  return { phone: data.support_phone, facebookUrl: data.support_facebook_url };
}

/** Saved through `admin_set_support_contact`, which checks the same rules (`supportContactProblem`). Blank clears. */
export async function saveSupportContact(input: { phone: string; facebookUrl: string }): Promise<void> {
  const admin = await assertAdmin();
  const { error } = await createServiceClient().rpc("admin_set_support_contact", {
    p_admin_id: admin.userId,
    p_phone: normalizeSupportPhone(input.phone),
    p_facebook_url: normalizeSupportFacebookUrl(input.facebookUrl),
  });

  if (error) {
    throw new Error(error.message);
  }
}

/** Waiting top-ups, oldest first (the order riders sent them). */
export async function fetchPendingTopups(limit = 100): Promise<TopupRow[]> {
  await assertAdmin();
  const { data, error } = await createServiceClient()
    .from("rider_credit_topups")
    .select(TOPUP_SELECT)
    .eq("method", "gcash_manual")
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(limit);

  if (error) {
    throw new Error(error.message);
  }
  return ((data ?? []) as TopupDbRow[]).map(toTopupRow);
}

/** Recently reviewed top-ups, newest review first. */
export async function fetchReviewedTopups(limit = 30): Promise<TopupRow[]> {
  await assertAdmin();
  const { data, error } = await createServiceClient()
    .from("rider_credit_topups")
    .select(TOPUP_SELECT)
    .eq("method", "gcash_manual")
    .neq("status", "pending")
    .order("reviewed_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(error.message);
  }
  return ((data ?? []) as TopupDbRow[]).map(toTopupRow);
}

/** For the sidebar badge; 0 when the count can't be read. */
export async function countPendingTopups(): Promise<number> {
  await assertAdmin();
  const { count, error } = await createServiceClient()
    .from("rider_credit_topups")
    .select("id", { count: "exact", head: true })
    .eq("method", "gcash_manual")
    .eq("status", "pending");

  if (error) {
    return 0;
  }
  return count ?? 0;
}

/** Credit per rider (available = ledger sum; held = open job holds). */
export async function fetchCreditBalances(riderIds: string[]): Promise<Map<string, CreditBalance>> {
  await assertAdmin();
  const balances = new Map<string, CreditBalance>();
  if (riderIds.length === 0) return balances;

  const { data, error } = await createServiceClient().rpc("admin_rider_credit_balances", {
    p_rider_ids: riderIds,
  });

  if (error) {
    throw new Error(error.message);
  }
  for (const row of (data ?? []) as { rider_id: string; available_centavos: number; held_centavos: number }[]) {
    balances.set(row.rider_id, {
      availableCentavos: Number(row.available_centavos),
      heldCentavos: Number(row.held_centavos),
    });
  }
  return balances;
}

/**
 * Manual top-ups only. Approving passes the amount ops sees in Norte's GCash history; the RPC refuses it unless it
 * equals the rider's amount (F6.3, 20260104090000).
 */
export async function reviewTopup(
  topupId: string,
  approve: boolean,
  note: string,
  verifiedAmountCentavos?: number,
): Promise<void> {
  const admin = await assertAdmin();
  const { error } = await createServiceClient().rpc("admin_review_topup", {
    p_admin_id: admin.userId,
    p_topup_id: topupId,
    p_approve: approve,
    p_note: note.trim() || null,
    p_verified_amount_centavos: approve ? (verifiedAmountCentavos ?? null) : null,
  });

  if (error) {
    throw new Error(error.message);
  }
}

export async function adjustRiderCredit(riderId: string, amountCentavos: number, reason: string): Promise<void> {
  const admin = await assertAdmin();
  const { error } = await createServiceClient().rpc("admin_adjust_rider_credit", {
    p_admin_id: admin.userId,
    p_rider_id: riderId,
    p_amount_centavos: amountCentavos,
    p_reason: reason.trim(),
  });

  if (error) {
    throw new Error(error.message);
  }
}

export async function savePaymentSettings(input: {
  gcashAccountName: string;
  gcashNumber: string;
  minOnlineCreditCentavos: number;
  topupMinCentavos: number;
  topupMaxCentavos: number;
}): Promise<void> {
  const admin = await assertAdmin();
  const { error } = await createServiceClient().rpc("admin_set_payment_settings", {
    p_admin_id: admin.userId,
    p_gcash_account_name: input.gcashAccountName.trim() || null,
    p_gcash_number: input.gcashNumber.trim() || null,
    p_min_online_credit_centavos: input.minOnlineCreditCentavos,
    p_topup_min_centavos: input.topupMinCentavos,
    p_topup_max_centavos: input.topupMaxCentavos,
  });

  if (error) {
    throw new Error(error.message);
  }
}

/** New-customer trust numbers on `payment_settings` (F1.2, 20251206100000). */
export type AdminCustomerTrustSettings = {
  goodsCapCentavos: number;
  untilDelivered: number;
  wrongPinFlagReports: number;
};

/** The pilot defaults (`PHASE1_BOGO`), used when the settings row can't be read. */
export const DEFAULT_CUSTOMER_TRUST: AdminCustomerTrustSettings = {
  goodsCapCentavos: phpToCentavos(PHASE1_BOGO.newCustomerGoodsCapPhp),
  untilDelivered: PHASE1_BOGO.newCustomerUntilDelivered,
  wrongPinFlagReports: PHASE1_BOGO.wrongPinFlagReports,
};

export async function fetchCustomerTrustSettings(): Promise<AdminCustomerTrustSettings> {
  await assertAdmin();
  const { data, error } = await createServiceClient()
    .from("payment_settings")
    .select("new_customer_goods_cap_centavos, new_customer_until_delivered, wrong_pin_flag_reports")
    .eq("id", true)
    .single();

  if (error) {
    throw new Error(error.message);
  }
  return {
    goodsCapCentavos: Number(data.new_customer_goods_cap_centavos),
    untilDelivered: Number(data.new_customer_until_delivered),
    wrongPinFlagReports: Number(data.wrong_pin_flag_reports),
  };
}

/** Wrong-pin reports that flag a customer; the shared default if settings can't be read. */
export async function fetchWrongPinThreshold(): Promise<number> {
  try {
    return (await fetchCustomerTrustSettings()).wrongPinFlagReports;
  } catch {
    return DEFAULT_CUSTOMER_TRUST.wrongPinFlagReports;
  }
}

/** Saved through `admin_set_customer_trust_settings`, which checks the same ranges. */
export async function saveCustomerTrustSettings(input: AdminCustomerTrustSettings): Promise<void> {
  const admin = await assertAdmin();
  const { error } = await createServiceClient().rpc("admin_set_customer_trust_settings", {
    p_admin_id: admin.userId,
    p_goods_cap_centavos: input.goodsCapCentavos,
    p_until_delivered: input.untilDelivered,
    p_wrong_pin_flag_reports: input.wrongPinFlagReports,
  });

  if (error) {
    throw new Error(error.message);
  }
}
