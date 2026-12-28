import { CancelCaseKind, isErrandStuck, type ErrandStatus } from "@norte/shared";

import {
  chunks,
  OPEN_ERRAND_STATUSES,
  opsErrandOrder,
  RECENT_ERRANDS_SHOWN,
} from "@/lib/admin/errand-list";
import { allRows } from "@/lib/admin/paged";
import { receiptView, type ReceiptView } from "@/lib/admin/receipt-row";
import { sellerProofView, type SellerProofView } from "@/lib/admin/seller-proof-row";
import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";

export type ErrandListRow = {
  id: string;
  kind: string;
  status: string;
  createdAt: string;
  customerId: string;
  customerName: string;
  riderName: string | null;
  estimatedGoodsCentavos: number;
  deliveryFeeCentavos: number;
  dropoffLandmark: string;
  /** F1.2: the rider confirmed a receipt over the new-customer limit. */
  overCapConfirmedAt: string | null;
  /** When the status last changed (`errands.status_changed_at`). */
  statusChangedAt: string | null;
  /** Shopping or delivering with no status change for `PHASE1_BOGO.stuckJobAfterMinutes`: ops calls both sides. */
  stuck: boolean;
  /** Whole hours since the status changed, read when the page loaded; null when unknown. */
  hoursSinceStatusChange: number | null;
};

/** Whole hours from `iso` to `now`; null when missing or unreadable. */
function hoursSince(iso: string | null, now: Date): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? null : Math.floor((now.getTime() - t) / 3_600_000);
}

type ProfileJoin = { display_name: string | null; phone: string | null };

function normalizeProfileJoin(
  profiles: ProfileJoin | ProfileJoin[] | null,
): ProfileJoin | null {
  if (!profiles) return null;
  if (Array.isArray(profiles)) return profiles[0] ?? null;
  return profiles;
}

function displayName(profile: ProfileJoin | null, fallback: string): string {
  return profile?.display_name?.trim() || profile?.phone?.trim() || fallback;
}

const ERRAND_LIST_SELECT = `
      id,
      kind,
      status,
      status_changed_at,
      created_at,
      customer_id,
      receipt_over_cap_confirmed_at,
      estimated_goods_centavos,
      delivery_fee_centavos,
      dropoff_landmark,
      customer:profiles!errands_customer_id_fkey ( display_name, phone ),
      rider:profiles!errands_rider_id_fkey ( display_name, phone )
    `;

type ErrandListDbRow = Record<string, unknown>;

/** Newest errands across the zone — service role, admin-gated. The dashboard's short list. */
export async function fetchRecentErrands(limit = 50): Promise<ErrandListRow[]> {
  await assertAdmin();
  const { data, error } = await createServiceClient()
    .from("errands")
    .select(ERRAND_LIST_SELECT)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(error.message);
  }
  return mapErrandRows((data ?? []) as ErrandListDbRow[], new Date());
}

/**
 * The Errands page: every open errand, however old (read in pages), then the latest closed ones
 * (`opsErrandOrder`: stuck first). Service role, admin-gated.
 */
export async function fetchOpsErrands(): Promise<{ rows: ErrandListRow[]; openCount: number }> {
  await assertAdmin();
  const supabase = createServiceClient();
  const [open, closed] = await Promise.all([
    allRows<ErrandListDbRow>((from, to) =>
      supabase
        .from("errands")
        .select(ERRAND_LIST_SELECT)
        .in("status", [...OPEN_ERRAND_STATUSES])
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    supabase
      .from("errands")
      .select(ERRAND_LIST_SELECT)
      .not("status", "in", `(${OPEN_ERRAND_STATUSES.join(",")})`)
      .order("created_at", { ascending: false })
      .limit(RECENT_ERRANDS_SHOWN),
  ]);
  if (closed.error) {
    throw new Error(closed.error.message);
  }
  // One clock reading per load, so every row is measured against the same moment.
  const now = new Date();
  const openRows = mapErrandRows(open, now);
  return {
    rows: opsErrandOrder(openRows, mapErrandRows((closed.data ?? []) as ErrandListDbRow[], now)),
    openCount: openRows.length,
  };
}

function mapErrandRows(data: ErrandListDbRow[], now: Date): ErrandListRow[] {
  return data.map((row) => {
    const customer = normalizeProfileJoin(
      row.customer as ProfileJoin | ProfileJoin[] | null,
    );
    const rider = normalizeProfileJoin(row.rider as ProfileJoin | ProfileJoin[] | null);

    return {
      id: row.id as string,
      kind: row.kind as string,
      status: row.status as string,
      createdAt: row.created_at as string,
      customerId: row.customer_id as string,
      customerName: displayName(customer, "Customer"),
      riderName: rider ? displayName(rider, "Rider") : null,
      estimatedGoodsCentavos: Number(row.estimated_goods_centavos ?? 0),
      deliveryFeeCentavos: Number(row.delivery_fee_centavos ?? 0),
      dropoffLandmark: row.dropoff_landmark as string,
      overCapConfirmedAt: (row.receipt_over_cap_confirmed_at as string | null) ?? null,
      statusChangedAt: (row.status_changed_at as string | null) ?? null,
      stuck: isErrandStuck(row.status as ErrandStatus, (row.status_changed_at as string | null) ?? null, now),
      hoursSinceStatusChange: hoursSince((row.status_changed_at as string | null) ?? null, now),
    };
  });
}

/**
 * Store receipts by errand id (F2.5): the total, how far over the budget it is, and a photo link that
 * lasts an hour. A photo that can't be linked still shows its amount.
 */
export async function fetchReceipts(errandIds: string[]): Promise<Map<string, ReceiptView>> {
  await assertAdmin();
  const receipts = new Map<string, ReceiptView>();
  if (errandIds.length === 0) return receipts;
  const supabase = createServiceClient();
  // Every open errand is listed now, so the id list can be long: ask in chunks to keep each URL short.
  const parts = await Promise.all(
    chunks(errandIds, 100).map((ids) =>
      supabase
        .from("errand_receipts")
        .select("errand_id, storage_path, goods_total_centavos, errand:errands!inner ( estimated_goods_centavos )")
        .in("errand_id", ids),
    ),
  );
  const failed = parts.find((part) => part.error);
  if (failed?.error) {
    throw new Error(failed.error.message);
  }
  const data = parts.flatMap((part) => part.data ?? []);
  if (data.length === 0) return receipts;

  const signed = await supabase.storage
    .from("errand-receipts")
    .createSignedUrls(data.map((row) => row.storage_path as string), 60 * 60);
  const byPath = new Map((signed.data ?? []).map((s) => [s.path, s.signedUrl]));
  for (const row of data) {
    const join = row.errand as { estimated_goods_centavos: number } | { estimated_goods_centavos: number }[];
    const errand = Array.isArray(join) ? join[0] : join;
    receipts.set(
      row.errand_id as string,
      receiptView(
        Number(row.goods_total_centavos),
        Number(errand?.estimated_goods_centavos ?? 0),
        byPath.get(row.storage_path as string) || null,
      ),
    );
  }
  return receipts;
}

/**
 * Padeliver seller-paid proofs by errand id (F3.4): the customer's payment screenshot and/or note. Only errands
 * that have one are in the map. Screenshot links last an hour; a refresh renews them.
 */
export async function fetchSellerProofs(errandIds: string[]): Promise<Map<string, SellerProofView>> {
  await assertAdmin();
  const proofs = new Map<string, SellerProofView>();
  if (errandIds.length === 0) return proofs;
  const supabase = createServiceClient();
  const parts = await Promise.all(
    chunks(errandIds, 100).map((ids) =>
      supabase.from("errand_seller_proofs").select("errand_id, storage_path, note").in("errand_id", ids),
    ),
  );
  const failed = parts.find((part) => part.error);
  if (failed?.error) {
    throw new Error(failed.error.message);
  }
  const data = parts.flatMap((part) => part.data ?? []);
  if (data.length === 0) return proofs;

  const paths = data.map((row) => row.storage_path as string | null).filter((p): p is string => p != null);
  const signed = paths.length > 0 ? await supabase.storage.from("job-proofs").createSignedUrls(paths, 60 * 60) : null;
  const byPath = new Map((signed?.data ?? []).map((s) => [s.path, s.signedUrl]));
  for (const row of data) {
    const path = (row.storage_path as string | null) ?? null;
    proofs.set(
      row.errand_id as string,
      sellerProofView((row.note as string | null) ?? null, path, path ? byPath.get(path) || null : null),
    );
  }
  return proofs;
}

/**
 * Ops cancels an open errand (F7.4, `admin_cancel_errand`): releases the rider's
 * reserved float and logs the reason, which the customer and rider can read.
 */
export async function cancelErrandAsAdmin(errandId: string, note: string): Promise<void> {
  const admin = await assertAdmin();
  const { error } = await createServiceClient().rpc("admin_cancel_errand", {
    p_admin_id: admin.userId,
    p_errand_id: errandId,
    p_note: note.trim(),
  });

  if (error) {
    throw new Error(error.message);
  }
}

export type CancelCaseRow = {
  id: string;
  errandId: string;
  /** `goods`: a Pabili the rider paid for · `parcel`: a Padeliver parcel that may be with the rider (no amounts). */
  kind: CancelCaseKind;
  cancelledFrom: string;
  createdAt: string;
  riderName: string;
  riderPhone: string | null;
  customerId: string;
  customerName: string;
  dropoffLandmark: string;
  /** F1.2: the rider confirmed a receipt over the new-customer limit. */
  overCapConfirmedAt: string | null;
  receiptGoodsCentavos: number | null;
  budgetGoodsCentavos: number;
  assumedSpentCentavos: number;
};

/**
 * Open "to settle" cases: a Pabili the rider paid for was cancelled after
 * shopping started (20251204150000), or a Padeliver after "Head to pickup"
 * (20251225090000, parcel case). Oldest first — the longest-waiting rider on top.
 */
export async function fetchOpenCancelCases(): Promise<CancelCaseRow[]> {
  await assertAdmin();
  const { data, error } = await createServiceClient()
    .from("errand_cancel_cases")
    .select(
      `
      id,
      errand_id,
      customer_id,
      kind,
      cancelled_from,
      created_at,
      receipt_goods_centavos,
      budget_goods_centavos,
      assumed_spent_centavos,
      errand:errands!errand_cancel_cases_errand_id_fkey ( dropoff_landmark, receipt_over_cap_confirmed_at ),
      rider:profiles!errand_cancel_cases_rider_id_fkey ( display_name, phone ),
      customer:profiles!errand_cancel_cases_customer_id_fkey ( display_name, phone )
    `,
    )
    .eq("status", "open")
    .order("created_at", { ascending: true })
    .limit(100);

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? []).map((row) => {
    const rider = normalizeProfileJoin(row.rider as ProfileJoin | ProfileJoin[] | null);
    const customer = normalizeProfileJoin(row.customer as ProfileJoin | ProfileJoin[] | null);
    type ErrandJoin = { dropoff_landmark: string; receipt_over_cap_confirmed_at: string | null };
    const errandJoin = row.errand as ErrandJoin | ErrandJoin[] | null;
    const errand = Array.isArray(errandJoin) ? errandJoin[0] : errandJoin;
    return {
      id: row.id as string,
      errandId: row.errand_id as string,
      kind: row.kind === CancelCaseKind.Parcel ? CancelCaseKind.Parcel : CancelCaseKind.Goods,
      cancelledFrom: row.cancelled_from as string,
      createdAt: row.created_at as string,
      riderName: displayName(rider, "Rider"),
      riderPhone: rider?.phone ?? null,
      customerId: row.customer_id as string,
      customerName: displayName(customer, "Customer"),
      dropoffLandmark: errand?.dropoff_landmark ?? "",
      overCapConfirmedAt: errand?.receipt_over_cap_confirmed_at ?? null,
      receiptGoodsCentavos:
        row.receipt_goods_centavos == null ? null : Number(row.receipt_goods_centavos),
      budgetGoodsCentavos: Number(row.budget_goods_centavos ?? 0),
      assumedSpentCentavos: Number(row.assumed_spent_centavos ?? 0),
    };
  });
}

/** Ops closes a case with what happened (`admin_resolve_cancel_case`). */
export async function resolveCancelCase(input: {
  caseId: string;
  outcome: string;
  paidBackCentavos: number | null;
  note: string;
  /** F1.2: was the cancel the customer's fault (no-show, fake order)? Required. */
  customerAtFault: boolean;
}): Promise<void> {
  const admin = await assertAdmin();
  const { error } = await createServiceClient().rpc("admin_resolve_cancel_case", {
    p_admin_id: admin.userId,
    p_case_id: input.caseId,
    p_outcome: input.outcome,
    p_paid_back_centavos: input.paidBackCentavos,
    p_note: input.note.trim() || null,
    p_customer_at_fault: input.customerAtFault,
  });

  if (error) {
    throw new Error(error.message);
  }
}
