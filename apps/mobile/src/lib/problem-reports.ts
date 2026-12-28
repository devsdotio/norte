import { PROBLEM_PHOTOS_BUCKET, canReportProblem, problemReportDeadline, type ProblemKind } from "@norte/shared";

import { friendlyError } from "./friendly-errors";
import { readFileAsArrayBuffer } from "./kyc-upload";
import { supabase } from "./supabase";
import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

/*
 * Post-delivery problem reports (F7.4). Server: 20260114090000_errand_problem_reports.sql. The customer uploads
 * photos to their own folder, then files the report with `customer_report_problem`, which checks the 48-hour window,
 * "once per errand" and the photos; the app only uses the same rule to decide whether to show the link.
 * Ops closes it in web-admin. The errand stays delivered and no money moves.
 */

export type ProblemReport = {
  id: string;
  kind: ProblemKind;
  note: string;
  claimedCentavos: number | null;
  status: "open" | "resolved";
  outcome: string | null;
  refundedCentavos: number | null;
  resolutionNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
};

export type ProblemReportState = {
  errandId: string;
  report: ProblemReport | null;
  /** When the 48 hours end; null without a delivery time. */
  reportBy: string | null;
  /** No report yet and still inside the window (the server checks again). */
  canReport: boolean;
};

export type ProblemReportDbRow = {
  id: string;
  kind: string;
  note: string;
  claimed_centavos: number | string | null;
  status: string;
  outcome: string | null;
  refunded_centavos: number | string | null;
  resolution_note: string | null;
  created_at: string;
  resolved_at: string | null;
};

const REPORT_COLUMNS =
  "id, kind, note, claimed_centavos, status, outcome, refunded_centavos, resolution_note, created_at, resolved_at";

const centavos = (v: number | string | null): number | null => (v == null ? null : Number(v));

export function mapProblemReport(row: ProblemReportDbRow): ProblemReport {
  return {
    id: row.id,
    kind: row.kind as ProblemKind,
    note: row.note,
    claimedCentavos: centavos(row.claimed_centavos),
    status: row.status === "resolved" ? "resolved" : "open",
    outcome: row.outcome,
    refundedCentavos: centavos(row.refunded_centavos),
    resolutionNote: row.resolution_note,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
  };
}

export function problemReportState(input: {
  errandId: string;
  status: string;
  deliveredAt: string | null;
  report: ProblemReport | null;
  now?: Date;
}): ProblemReportState {
  return {
    errandId: input.errandId,
    report: input.report,
    reportBy: problemReportDeadline(input.deliveredAt)?.toISOString() ?? null,
    canReport: canReportProblem({
      status: input.status,
      deliveredAt: input.deliveredAt,
      hasReport: input.report != null,
      now: input.now,
    }),
  };
}

/** The delivered errand's report (the customer's own, by RLS) and whether one can still be filed. Null on error. */
export async function fetchProblemReportState(errandId: string, status: string): Promise<ProblemReportState | null> {
  if (PROTOTYPE_MODE) return proto.fetchProblemReportState(errandId, status);
  const [reportRes, settlementRes] = await Promise.all([
    supabase.from("errand_problem_reports").select(REPORT_COLUMNS).eq("errand_id", errandId).maybeSingle(),
    supabase.from("errand_settlements").select("created_at").eq("errand_id", errandId).maybeSingle(),
  ]);
  if (reportRes.error || settlementRes.error) return null;
  return problemReportState({
    errandId,
    status,
    deliveredAt: (settlementRes.data as { created_at: string } | null)?.created_at ?? null,
    report: reportRes.data ? mapProblemReport(reportRes.data as ProblemReportDbRow) : null,
  });
}

/** Uploads a prepared photo (shrunk and stripped by `preparePhotoForUpload`) to the customer's folder. */
export async function uploadProblemPhoto(
  path: string,
  photo: { uri: string; mimeType: string },
): Promise<{ path?: string; error?: string }> {
  if (PROTOTYPE_MODE) return proto.uploadProblemPhoto(path);
  let bytes: ArrayBuffer;
  try {
    bytes = await readFileAsArrayBuffer(photo.uri);
  } catch {
    return { error: "We couldn't open that photo. Please add it again." };
  }
  const { error } = await supabase.storage
    .from(PROBLEM_PHOTOS_BUCKET)
    .upload(path, bytes, { upsert: false, contentType: "image/jpeg" });
  // Already there: an earlier try uploaded it and then lost the answer.
  if (error && !/already exists|duplicate/i.test(error.message)) return { error: friendlyError(error.message) };
  return { path };
}

/** Removes a photo taken off the report before sending (only possible until it is in a report). Best effort. */
export async function deleteProblemPhoto(path: string): Promise<void> {
  if (PROTOTYPE_MODE) return proto.deleteProblemPhoto(path);
  await supabase.storage.from(PROBLEM_PHOTOS_BUCKET).remove([path]);
}

/** Files the report. A retry with the same input returns the same report. */
export async function reportProblem(input: {
  errandId: string;
  kind: ProblemKind;
  note: string;
  claimedCentavos: number | null;
  photoPaths: string[];
}): Promise<{ report?: ProblemReport; error?: string }> {
  if (PROTOTYPE_MODE) {
    const result = await proto.reportProblem(input);
    return result.error ? { error: friendlyError(result.error) } : result;
  }
  const { data, error } = await supabase.rpc("customer_report_problem", {
    p_errand_id: input.errandId,
    p_kind: input.kind,
    p_note: input.note,
    p_claimed_centavos: input.claimedCentavos,
    p_photo_paths: input.photoPaths,
  });
  if (error) return { error: friendlyError(error.message, "We couldn't send your report. Try again.") };
  return { report: mapProblemReport(data as ProblemReportDbRow) };
}
