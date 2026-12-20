import { HANDOFF_PROBLEM_KINDS, type HandoffProblemKind } from "@norte/shared";

import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";

/*
 * Handoff reviews (spec 2026-12-19 §4.6, migration 20251228090000): a rider finished or stopped at the door without
 * the customer's code. Read with the service role after `assertAdmin()`; closed only through
 * `admin_resolve_handoff_review`. The code itself is never read here.
 */

export type HandoffReviewRow = {
  id: string;
  errandId: string;
  kind: HandoffProblemKind;
  receivedBy: string | null;
  note: string | null;
  /** The code was locked by wrong tries when the rider used the fallback. */
  codeLocked: boolean;
  createdAt: string;
  errandStatus: string;
  dropoffLandmark: string;
  arrivedAt: string | null;
  riderName: string;
  riderPhone: string | null;
  customerId: string;
  customerName: string;
  customerPhone: string | null;
};

type Profile = { id: string; display_name: string | null; phone: string | null };

function label(profile: Profile | undefined, fallback: string): string {
  return profile?.display_name?.trim() || profile?.phone?.trim() || fallback;
}

function isKind(value: unknown): value is HandoffProblemKind {
  return typeof value === "string" && (HANDOFF_PROBLEM_KINDS as readonly string[]).includes(value);
}

/** Open reviews, oldest first. */
export async function fetchOpenHandoffReviews(limit = 100): Promise<HandoffReviewRow[]> {
  await assertAdmin();
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("errand_handoff_reviews")
    .select("id, errand_id, rider_id, customer_id, kind, received_by, note, code_locked, created_at")
    .eq("status", "open")
    .order("created_at", { ascending: true })
    .limit(limit);
  if (error) throw new Error(error.message);
  const reviews = (data ?? []).filter((r) => isKind(r.kind));
  if (reviews.length === 0) return [];

  const errandIds = [...new Set(reviews.map((r) => r.errand_id as string))];
  const people = [...new Set(reviews.flatMap((r) => [r.rider_id as string, r.customer_id as string]))];
  const [errands, profiles] = await Promise.all([
    supabase.from("errands").select("id, status, dropoff_landmark, arrived_dropoff_at").in("id", errandIds),
    supabase.from("profiles").select("id, display_name, phone").in("id", people),
  ]);
  if (errands.error) throw new Error(errands.error.message);
  if (profiles.error) throw new Error(profiles.error.message);

  const errandById = new Map((errands.data ?? []).map((e) => [e.id as string, e]));
  const profileById = new Map(((profiles.data ?? []) as Profile[]).map((p) => [p.id, p]));

  return reviews.map((r) => {
    const errand = errandById.get(r.errand_id as string);
    const rider = profileById.get(r.rider_id as string);
    const customer = profileById.get(r.customer_id as string);
    return {
      id: r.id as string,
      errandId: r.errand_id as string,
      kind: r.kind as HandoffProblemKind,
      receivedBy: (r.received_by as string | null) ?? null,
      note: (r.note as string | null) ?? null,
      codeLocked: r.code_locked === true,
      createdAt: r.created_at as string,
      errandStatus: (errand?.status as string) ?? "",
      dropoffLandmark: (errand?.dropoff_landmark as string) ?? "",
      arrivedAt: (errand?.arrived_dropoff_at as string | null) ?? null,
      riderName: label(rider, "Rider"),
      riderPhone: rider?.phone ?? null,
      customerId: r.customer_id as string,
      customerName: label(customer, "Customer"),
      customerPhone: customer?.phone ?? null,
    };
  });
}

export async function resolveHandoffReview(reviewId: string, note: string): Promise<void> {
  const admin = await assertAdmin();
  const { error } = await createServiceClient().rpc("admin_resolve_handoff_review", {
    p_admin_id: admin.userId,
    p_review_id: reviewId,
    p_note: note.trim() || null,
  });
  if (error) throw new Error(error.message);
}

/**
 * The receipt amount from which an order needs the customer's code (payment_settings.handoff_code_min_goods_centavos).
 * `{ centavos: null }` = never; `null` = it could not be read.
 */
export async function fetchHandoffCodeMin(): Promise<{ centavos: number | null } | null> {
  await assertAdmin();
  const { data, error } = await createServiceClient()
    .from("payment_settings")
    .select("handoff_code_min_goods_centavos")
    .eq("id", true)
    .maybeSingle();
  if (error || !data) return null;
  const value = (data as { handoff_code_min_goods_centavos: number | string | null }).handoff_code_min_goods_centavos;
  return { centavos: value == null ? null : Number(value) };
}

export async function setHandoffCodeMin(centavos: number | null): Promise<void> {
  const admin = await assertAdmin();
  const { error } = await createServiceClient().rpc("admin_set_handoff_code_min", {
    p_admin_id: admin.userId,
    p_min_goods_centavos: centavos,
  });
  if (error) throw new Error(error.message);
}
