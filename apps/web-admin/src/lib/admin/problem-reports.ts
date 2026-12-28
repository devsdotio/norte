import { PROBLEM_PHOTOS_BUCKET, isProblemKind, type ProblemKind, type ProblemOutcome } from "@norte/shared";

import { signProblemPhotos } from "@/lib/admin/problem-report-photos";
import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";

/*
 * F7.4 problem reports (migration 20260114090000): a customer reported a wrong or missing item, damage or an
 * overcharge within 48 hours of delivery. The errand stays delivered. Read with the service role after
 * `assertAdmin()`; closed only through `admin_resolve_problem_report`. Norte moves no money: a refund is the rider
 * paying the customer back, recorded here as what happened.
 */

export type ProblemReportRow = {
  id: string;
  errandId: string;
  kind: ProblemKind;
  note: string;
  claimedCentavos: number | null;
  /** Signed links (1 hour) to the customer's photos. */
  photoUrls: string[];
  createdAt: string;
  deliveredAt: string | null;
  kindOfErrand: string;
  description: string | null;
  dropoffLandmark: string;
  /** The receipt total (Pabili), for an overcharge claim. */
  receiptGoodsCentavos: number | null;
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

function num(value: unknown): number | null {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Open reports, oldest first. */
export async function fetchOpenProblemReports(limit = 100): Promise<ProblemReportRow[]> {
  await assertAdmin();
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("errand_problem_reports")
    .select("id, errand_id, customer_id, rider_id, kind, note, claimed_centavos, photo_paths, created_at")
    .eq("status", "open")
    .order("created_at", { ascending: true })
    .limit(limit);
  if (error) throw new Error(error.message);
  const reports = (data ?? []).filter((r) => isProblemKind(r.kind));
  if (reports.length === 0) return [];

  const errandIds = [...new Set(reports.map((r) => r.errand_id as string))];
  const people = [...new Set(reports.flatMap((r) => [r.rider_id as string, r.customer_id as string]))];
  const [errands, settlements, receipts, profiles] = await Promise.all([
    supabase.from("errands").select("id, kind, description, dropoff_landmark").in("id", errandIds),
    supabase.from("errand_settlements").select("errand_id, created_at").in("errand_id", errandIds),
    supabase.from("errand_receipts").select("errand_id, goods_total_centavos").in("errand_id", errandIds),
    supabase.from("profiles").select("id, display_name, phone").in("id", people),
  ]);
  if (errands.error) throw new Error(errands.error.message);
  if (profiles.error) throw new Error(profiles.error.message);

  const errandById = new Map((errands.data ?? []).map((e) => [e.id as string, e]));
  const deliveredBy = new Map((settlements.data ?? []).map((s) => [s.errand_id as string, s.created_at as string]));
  const receiptBy = new Map((receipts.data ?? []).map((r) => [r.errand_id as string, num(r.goods_total_centavos)]));
  const profileById = new Map(((profiles.data ?? []) as Profile[]).map((p) => [p.id, p]));

  const photos = await signProblemPhotos(
    reports.map((r) => ({ id: r.id as string, paths: (r.photo_paths as string[] | null) ?? [] })),
    async (paths) => {
      const signed = await supabase.storage.from(PROBLEM_PHOTOS_BUCKET).createSignedUrls(paths, 60 * 60);
      if (signed.error || !signed.data) return new Map();
      return new Map(
        signed.data.filter((s) => s.path && s.signedUrl).map((s) => [s.path as string, s.signedUrl as string]),
      );
    },
  );

  return reports.map((r) => {
    const errand = errandById.get(r.errand_id as string);
    const rider = profileById.get(r.rider_id as string);
    const customer = profileById.get(r.customer_id as string);
    return {
      id: r.id as string,
      errandId: r.errand_id as string,
      kind: r.kind as ProblemKind,
      note: (r.note as string) ?? "",
      claimedCentavos: num(r.claimed_centavos),
      photoUrls: photos.get(r.id as string) ?? [],
      createdAt: r.created_at as string,
      deliveredAt: deliveredBy.get(r.errand_id as string) ?? null,
      kindOfErrand: (errand?.kind as string) ?? "",
      description: (errand?.description as string | null) ?? null,
      dropoffLandmark: (errand?.dropoff_landmark as string) ?? "",
      receiptGoodsCentavos: receiptBy.get(r.errand_id as string) ?? null,
      riderName: label(rider, "Rider"),
      riderPhone: rider?.phone ?? null,
      customerId: r.customer_id as string,
      customerName: label(customer, "Customer"),
      customerPhone: customer?.phone ?? null,
    };
  });
}

export async function resolveProblemReport(input: {
  reportId: string;
  outcome: ProblemOutcome;
  refundedCentavos: number | null;
  riderAtFault: boolean;
  note: string;
}): Promise<void> {
  const admin = await assertAdmin();
  const { error } = await createServiceClient().rpc("admin_resolve_problem_report", {
    p_admin_id: admin.userId,
    p_report_id: input.reportId,
    p_outcome: input.outcome,
    p_refunded_centavos: input.refundedCentavos,
    p_rider_at_fault: input.riderAtFault,
    p_note: input.note.trim(),
  });
  if (error) throw new Error(error.message);
}
