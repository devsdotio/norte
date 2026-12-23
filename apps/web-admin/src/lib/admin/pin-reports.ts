import { customerNeedsPinReview, isPinKind, parseEwkbPoint, type LatLng, type PinKind } from "@norte/shared";

import { fetchWrongPinThreshold } from "@/lib/admin/credit";
import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";

/*
 * "Pin was wrong" reports (ADR-031, F3.4). Read with the service role after
 * `assertAdmin()`; closed only through `admin_review_pin_report`.
 */

export type PinReportRow = {
  id: string;
  errandId: string;
  kind: string;
  pin: PinKind;
  jobStatus: string;
  note: string | null;
  createdAt: string;
  riderName: string;
  riderPhone: string | null;
  customerId: string;
  customerName: string;
  customerPhone: string | null;
  /** Reports on this customer's errands, open or reviewed. */
  customerReportCount: number;
  customerFlagged: boolean;
  dropoffLandmark: string;
  pickupHint: string | null;
  /** The pin the customer placed, and where the rider was when reporting. */
  pinPoint: LatLng | null;
  riderPoint: LatLng | null;
  riderPointAt: string | null;
};

type ProfileJoin = { display_name: string | null; phone: string | null };

function one<T>(value: T | T[] | null): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function name(profile: ProfileJoin | null, fallback: string): string {
  return profile?.display_name?.trim() || profile?.phone?.trim() || fallback;
}

/** Open reports, oldest first, with the customer's report count for the flag. */
export async function fetchOpenPinReports(limit = 100): Promise<PinReportRow[]> {
  await assertAdmin();
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("job_pin_reports")
    .select(
      `
      id, job_id, pin, job_status, note, rider_location, rider_location_at, created_at, customer_id,
      rider:profiles!job_pin_reports_rider_id_fkey ( display_name, phone ),
      customer:profiles!job_pin_reports_customer_id_fkey ( display_name, phone )
    `,
    )
    .eq("job_kind", "errand")
    .eq("status", "open")
    .order("created_at", { ascending: true })
    .limit(limit);

  if (error) {
    throw new Error(error.message);
  }
  const reports = data ?? [];
  if (reports.length === 0) return [];

  const errandIds = [...new Set(reports.map((r) => r.job_id as string))];
  const customerIds = [...new Set(reports.map((r) => r.customer_id as string))];
  const [errands, counts, threshold] = await Promise.all([
    supabase
      .from("errands")
      .select("id, kind, dropoff_landmark, pickup_hint, pickup_location, dropoff_location")
      .in("id", errandIds),
    supabase.from("job_pin_reports").select("customer_id, job_id, pin").in("customer_id", customerIds),
    // payment_settings.wrong_pin_flag_reports; the shared default if it can't be read.
    fetchWrongPinThreshold(),
  ]);
  if (errands.error) throw new Error(errands.error.message);
  if (counts.error) throw new Error(counts.error.message);

  const errandById = new Map((errands.data ?? []).map((e) => [e.id as string, e]));
  // One per pin, however many riders reported it (as customer_track_record counts, 20260103110000).
  const pinsByCustomer = new Map<string, Set<string>>();
  for (const row of counts.data ?? []) {
    const id = row.customer_id as string;
    const pins = pinsByCustomer.get(id) ?? new Set<string>();
    pins.add(`${row.job_id as string}:${row.pin as string}`);
    pinsByCustomer.set(id, pins);
  }
  const countByCustomer = new Map([...pinsByCustomer].map(([id, pins]) => [id, pins.size]));

  return reports.map((r) => {
    const errand = errandById.get(r.job_id as string);
    const pin = isPinKind(r.pin) ? r.pin : "dropoff";
    const rider = one(r.rider as ProfileJoin | ProfileJoin[] | null);
    const customer = one(r.customer as ProfileJoin | ProfileJoin[] | null);
    const count = countByCustomer.get(r.customer_id as string) ?? 1;
    return {
      id: r.id as string,
      errandId: r.job_id as string,
      kind: (errand?.kind as string) ?? "pabili",
      pin,
      jobStatus: r.job_status as string,
      note: (r.note as string | null) ?? null,
      createdAt: r.created_at as string,
      riderName: name(rider, "Rider"),
      riderPhone: rider?.phone ?? null,
      customerId: r.customer_id as string,
      customerName: name(customer, "Customer"),
      customerPhone: customer?.phone ?? null,
      customerReportCount: count,
      customerFlagged: customerNeedsPinReview(count, threshold),
      dropoffLandmark: (errand?.dropoff_landmark as string) ?? "",
      pickupHint: (errand?.pickup_hint as string | null) ?? null,
      pinPoint: parseEwkbPoint(pin === "pickup" ? errand?.pickup_location : errand?.dropoff_location),
      riderPoint: parseEwkbPoint(r.rider_location),
      riderPointAt: (r.rider_location_at as string | null) ?? null,
    };
  });
}

export async function reviewPinReport(reportId: string, note: string): Promise<void> {
  const admin = await assertAdmin();
  const { error } = await createServiceClient().rpc("admin_review_pin_report", {
    p_admin_id: admin.userId,
    p_report_id: reportId,
    p_note: note.trim() || null,
  });
  if (error) {
    throw new Error(error.message);
  }
}

/** Signed links (1 hour) to drop-off photos, by errand id. Missing photos are left out. */
export async function fetchDropoffPhotoUrls(errandIds: string[]): Promise<Map<string, string>> {
  await assertAdmin();
  const urls = new Map<string, string>();
  if (errandIds.length === 0) return urls;
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("job_proofs")
    .select("job_id, storage_path")
    .eq("job_kind", "errand")
    .eq("kind", "dropoff")
    .in("job_id", errandIds);
  if (error || !data || data.length === 0) return urls;

  const signed = await supabase.storage
    .from("job-proofs")
    .createSignedUrls(data.map((row) => row.storage_path as string), 60 * 60);
  if (signed.error || !signed.data) return urls;
  const byPath = new Map(signed.data.map((s) => [s.path, s.signedUrl]));
  for (const row of data) {
    const url = byPath.get(row.storage_path as string);
    if (url) urls.set(row.job_id as string, url);
  }
  return urls;
}
