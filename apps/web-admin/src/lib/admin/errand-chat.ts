import { chatReportReasonLabel, isChatReportReason } from "@norte/shared";

import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";

/*
 * Errand chat for ops (F5.5, ADR-038): messages someone reported, and one errand's thread. Read with the service role
 * after `assertAdmin()`; a report is closed only through `admin_review_message_report`.
 */

const BUCKET = "errand-chat";
const LINK_SECONDS = 60 * 60;

type ProfileJoin = { display_name: string | null; phone: string | null };
type MessageJoin = { body: string | null; photo_path: string | null };

export type MessageReportRow = {
  id: string;
  errandId: string;
  reason: string;
  note: string | null;
  createdAt: string;
  /** What was reported; a photo without text has no body. */
  body: string | null;
  hasPhoto: boolean;
  reporterName: string;
  reportedName: string;
  reportedPhone: string | null;
  /** The side the reported person was on. */
  reportedSide: "rider" | "customer";
};

export type ThreadMessage = {
  id: number;
  side: "rider" | "customer";
  body: string | null;
  photoUrl: string | null;
  hasPhoto: boolean;
  createdAt: string;
  readAt: string | null;
  reportStatus: string | null;
};

function one<T>(value: T | T[] | null): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function name(profile: ProfileJoin | null, fallback: string): string {
  return profile?.display_name?.trim() || profile?.phone?.trim() || fallback;
}

/** Open reports, oldest first. An admin who took part in the errand doesn't see its reports. */
export async function fetchOpenMessageReports(limit = 100): Promise<MessageReportRow[]> {
  const admin = await assertAdmin();
  const { data, error } = await createServiceClient()
    .from("errand_message_reports")
    .select(
      `
      id, errand_id, reason, note, created_at, reporter_id, reported_id,
      message:errand_messages!errand_message_reports_message_id_fkey ( body, photo_path ),
      errand:errands!errand_message_reports_errand_id_fkey ( rider_id ),
      reporter:profiles!errand_message_reports_reporter_id_fkey ( display_name, phone ),
      reported:profiles!errand_message_reports_reported_id_fkey ( display_name, phone )
    `,
    )
    .eq("status", "open")
    .neq("reporter_id", admin.userId)
    .neq("reported_id", admin.userId)
    .order("created_at", { ascending: true })
    .limit(limit);
  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []).map((r) => {
    const message = one(r.message as MessageJoin | MessageJoin[] | null);
    const errand = one(r.errand as { rider_id: string | null } | { rider_id: string | null }[] | null);
    const reported = one(r.reported as ProfileJoin | ProfileJoin[] | null);
    const reportedSide = errand?.rider_id === r.reported_id ? "rider" : "customer";
    return {
      id: r.id as string,
      errandId: r.errand_id as string,
      reason: isChatReportReason(r.reason) ? chatReportReasonLabel[r.reason] : String(r.reason),
      note: (r.note as string | null) ?? null,
      createdAt: r.created_at as string,
      body: message?.body ?? null,
      hasPhoto: !!message?.photo_path,
      reporterName: name(one(r.reporter as ProfileJoin | ProfileJoin[] | null), reportedSide === "rider" ? "Customer" : "Rider"),
      reportedName: name(reported, reportedSide === "rider" ? "Rider" : "Customer"),
      reportedPhone: reported?.phone ?? null,
      reportedSide,
    };
  });
}

export async function reviewMessageReport(reportId: string, note: string): Promise<void> {
  const admin = await assertAdmin();
  const { error } = await createServiceClient().rpc("admin_review_message_report", {
    p_admin_id: admin.userId,
    p_report_id: reportId,
    p_note: note.trim() || null,
  });
  if (error) {
    throw new Error(error.message);
  }
}

/** One errand's whole chat, oldest first, with photo links that last an hour. */
export async function fetchErrandThread(errandId: string): Promise<ThreadMessage[]> {
  const admin = await assertAdmin();
  const supabase = createServiceClient();
  const { data, error } = await supabase.rpc("admin_errand_messages", {
    p_admin_id: admin.userId,
    p_errand_id: errandId,
  });
  if (error) {
    throw new Error(error.message);
  }
  const rows = (data ?? []) as {
    id: number;
    sender_side: string;
    body: string | null;
    photo_path: string | null;
    created_at: string;
    read_at: string | null;
    report_status: string | null;
  }[];

  const paths = rows.flatMap((r) => (r.photo_path ? [r.photo_path] : []));
  const urls = new Map<string, string>();
  if (paths.length > 0) {
    // A photo that can't be linked still shows as "Photo".
    const signed = await supabase.storage.from(BUCKET).createSignedUrls(paths, LINK_SECONDS);
    for (const s of signed.data ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }
  return rows.map((r) => ({
    id: r.id,
    side: r.sender_side === "rider" ? "rider" : "customer",
    body: r.body,
    photoUrl: r.photo_path ? (urls.get(r.photo_path) ?? null) : null,
    hasPhoto: r.photo_path !== null,
    createdAt: r.created_at,
    readAt: r.read_at,
    reportStatus: r.report_status,
  }));
}
