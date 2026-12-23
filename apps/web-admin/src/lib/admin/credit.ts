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
import type { XenditFilter } from "@/lib/admin/xendit-filter";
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
  /** F6.3: Pay with GCash through Xendit, the manual GCash path, and how long a Xendit checkout stays open. */
  xenditTopupsEnabled: boolean;
  manualTopupsEnabled: boolean;
  xenditPaymentExpiryMinutes: number;
  updatedAt: string;
};

export type TopupRow = {
  id: string;
  riderId: string;
  riderName: string;
  riderPhone: string | null;
  amountCentavos: number;
  /** Manual top-ups always have one; the column is nullable since Xendit rows (20260104090000). */
  gcashReference: string | null;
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
  gcash_reference: string | null;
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
    .select(
      "gcash_account_name, gcash_number, min_online_credit_centavos, topup_min_centavos, topup_max_centavos, xendit_topups_enabled, manual_topups_enabled, xendit_payment_expiry_minutes, updated_at",
    )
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
    xenditTopupsEnabled: Boolean(data.xendit_topups_enabled),
    manualTopupsEnabled: Boolean(data.manual_topups_enabled),
    xenditPaymentExpiryMinutes: Number(data.xendit_payment_expiry_minutes),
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

/**
 * For the sidebar badge: everything on the Top-ups page waiting for ops — manual top-ups to approve,
 * Xendit payments in review and open reconciliation findings. Each part counts 0 when it can't be read,
 * so the manual count still shows before the Xendit migrations are on the database.
 */
export async function countPendingTopups(): Promise<number> {
  await assertAdmin();
  const client = createServiceClient();
  const counts = await Promise.all([
    client
      .from("rider_credit_topups")
      .select("id", { count: "exact", head: true })
      .eq("method", "gcash_manual")
      .eq("status", "pending"),
    client
      .from("rider_credit_topups")
      .select("id", { count: "exact", head: true })
      .eq("method", "xendit")
      .eq("status", "review"),
    client.from("xendit_reconciliation_items").select("id", { count: "exact", head: true }).is("resolved_at", null),
  ]);
  return counts.reduce((sum, { count, error }) => sum + (error ? 0 : (count ?? 0)), 0);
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

export type PaymentSettingsInput = {
  gcashAccountName: string;
  gcashNumber: string;
  minOnlineCreditCentavos: number;
  topupMinCentavos: number;
  topupMaxCentavos: number;
  xenditTopupsEnabled: boolean;
  manualTopupsEnabled: boolean;
  xenditPaymentExpiryMinutes: number;
};

/** `admin_set_payment_settings` checks the same rules, the expiry range (10–1,440 minutes) included. */
export async function savePaymentSettings(input: PaymentSettingsInput): Promise<void> {
  const admin = await assertAdmin();
  const { error } = await createServiceClient().rpc("admin_set_payment_settings", {
    p_admin_id: admin.userId,
    p_gcash_account_name: input.gcashAccountName.trim() || null,
    p_gcash_number: input.gcashNumber.trim() || null,
    p_min_online_credit_centavos: input.minOnlineCreditCentavos,
    p_topup_min_centavos: input.topupMinCentavos,
    p_topup_max_centavos: input.topupMaxCentavos,
    p_xendit_topups_enabled: input.xenditTopupsEnabled,
    p_manual_topups_enabled: input.manualTopupsEnabled,
    p_xendit_payment_expiry_minutes: input.xenditPaymentExpiryMinutes,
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

/*
 * F6.3 — Xendit top-ups (ADR-053). Credited by Norte once it confirms the payment with Xendit; ops only sees them,
 * resolves the ones in review, and resolves what the reconciliation finds.
 */

export type XenditTopupRow = {
  id: string;
  riderId: string;
  riderName: string;
  riderPhone: string | null;
  amountCentavos: number;
  status: TopupStatus;
  paymentRequestId: string | null;
  paidAt: string | null;
  paidAmountCentavos: number | null;
  paidCurrency: string | null;
  /** Xendit's fee: Norte's cost, recorded, never taken off the credit. */
  feeCentavos: number | null;
  flag: string | null;
  resolvedNote: string | null;
  createdAt: string;
};

type XenditTopupDbRow = {
  id: string;
  rider_id: string;
  amount_centavos: number;
  status: string;
  xendit_payment_request_id: string | null;
  paid_at: string | null;
  paid_amount_centavos: number | null;
  paid_currency: string | null;
  fee_centavos: number | null;
  flag: string | null;
  resolved_note: string | null;
  created_at: string;
  rider: ProfileJoin | ProfileJoin[] | null;
};

const XENDIT_TOPUP_SELECT = `
  id, rider_id, amount_centavos, status, xendit_payment_request_id, paid_at, paid_amount_centavos, paid_currency,
  fee_centavos, flag, resolved_note, created_at,
  rider:profiles!rider_credit_topups_rider_id_fkey ( display_name, phone )
`;

function nullableNumber(value: number | null): number | null {
  return value === null || value === undefined ? null : Number(value);
}

function toXenditTopupRow(row: XenditTopupDbRow): XenditTopupRow {
  const rider = one(row.rider);
  return {
    id: row.id,
    riderId: row.rider_id,
    riderName: rider?.display_name?.trim() || rider?.phone?.trim() || "Rider",
    riderPhone: rider?.phone ?? null,
    amountCentavos: Number(row.amount_centavos),
    status: isTopupStatus(row.status) ? row.status : "pending",
    paymentRequestId: row.xendit_payment_request_id,
    paidAt: row.paid_at,
    paidAmountCentavos: nullableNumber(row.paid_amount_centavos),
    paidCurrency: row.paid_currency,
    feeCentavos: nullableNumber(row.fee_centavos),
    flag: row.flag,
    resolvedNote: row.resolved_note,
    createdAt: row.created_at,
  };
}

/** Xendit payments, newest first: the latest `limit`, narrowed by status and Manila day when given. */
export async function fetchXenditTopups(filter?: XenditFilter, limit = 100): Promise<XenditTopupRow[]> {
  await assertAdmin();
  let query = createServiceClient().from("rider_credit_topups").select(XENDIT_TOPUP_SELECT).eq("method", "xendit");
  if (filter?.status) {
    query = query.eq("status", filter.status);
  }
  if (filter?.startIso && filter.endIso) {
    query = query.gte("created_at", filter.startIso).lt("created_at", filter.endIso);
  }
  const { data, error } = await query.order("created_at", { ascending: false }).limit(limit);

  if (error) {
    throw new Error(error.message);
  }
  return ((data ?? []) as XenditTopupDbRow[]).map(toXenditTopupRow);
}

/** Xendit payments confirmed with a different amount, currency or reference: not credited until ops decides. */
export async function fetchTopupsInReview(limit = 100): Promise<XenditTopupRow[]> {
  await assertAdmin();
  const { data, error } = await createServiceClient()
    .from("rider_credit_topups")
    .select(XENDIT_TOPUP_SELECT)
    .eq("method", "xendit")
    .eq("status", "review")
    .order("created_at", { ascending: true })
    .limit(limit);

  if (error) {
    throw new Error(error.message);
  }
  return ((data ?? []) as XenditTopupDbRow[]).map(toXenditTopupRow);
}

export type ReconciliationItemKind =
  | "xendit_paid_not_credited"
  | "credited_not_paid"
  | "amount_mismatch"
  | "reversed"
  | "open_review";

/** Ops words for what the reconciliation found (`xendit_reconciliation_items.kind`). */
export const reconciliationItemLabel: Record<ReconciliationItemKind, string> = {
  xendit_paid_not_credited: "Paid at Xendit, not credited",
  credited_not_paid: "Credited, not paid at Xendit",
  amount_mismatch: "Amounts differ",
  reversed: "Reversed at Xendit",
  open_review: "Still in review",
};

export type ReconciliationItemRow = {
  id: string;
  kind: ReconciliationItemKind | null;
  rawKind: string;
  paymentRequestId: string | null;
  topupId: string | null;
  xenditAmountCentavos: number | null;
  norteAmountCentavos: number | null;
  createdAt: string;
};

type ReconciliationItemDbRow = {
  id: string;
  kind: string;
  payment_request_id: string | null;
  topup_id: string | null;
  xendit_amount_centavos: number | null;
  norte_amount_centavos: number | null;
  created_at: string;
};

function isReconciliationItemKind(value: string): value is ReconciliationItemKind {
  return Object.prototype.hasOwnProperty.call(reconciliationItemLabel, value);
}

/** What the reconciliation found and nobody has resolved yet, newest first. */
export async function fetchOpenReconciliationItems(limit = 100): Promise<ReconciliationItemRow[]> {
  await assertAdmin();
  const { data, error } = await createServiceClient()
    .from("xendit_reconciliation_items")
    .select("id, kind, payment_request_id, topup_id, xendit_amount_centavos, norte_amount_centavos, created_at")
    .is("resolved_at", null)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(error.message);
  }
  return ((data ?? []) as ReconciliationItemDbRow[]).map((row) => ({
    id: row.id,
    kind: isReconciliationItemKind(row.kind) ? row.kind : null,
    rawKind: row.kind,
    paymentRequestId: row.payment_request_id,
    topupId: row.topup_id,
    xenditAmountCentavos: nullableNumber(row.xendit_amount_centavos),
    norteAmountCentavos: nullableNumber(row.norte_amount_centavos),
    createdAt: row.created_at,
  }));
}

/** Credit a top-up in review (the paid amount) or close it without credit; a note of 10+ characters either way. */
export async function resolveTopupReview(topupId: string, credit: boolean, note: string): Promise<void> {
  const admin = await assertAdmin();
  const { error } = await createServiceClient().rpc("admin_resolve_topup_review", {
    p_admin_id: admin.userId,
    p_topup_id: topupId,
    p_credit: credit,
    p_note: note.trim(),
  });

  if (error) {
    throw new Error(error.message);
  }
}

/** Mark a reconciliation finding as handled, with a note of what was done. */
export async function resolveReconciliationItem(itemId: string, note: string): Promise<void> {
  const admin = await assertAdmin();
  const { error } = await createServiceClient().rpc("admin_resolve_reconciliation_item", {
    p_admin_id: admin.userId,
    p_item_id: itemId,
    p_note: note.trim(),
  });

  if (error) {
    throw new Error(error.message);
  }
}
